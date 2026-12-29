import { and, asc, desc, eq, gt, gte, inArray, like, lt, or, sql } from 'drizzle-orm';
import { PAVO_RET_KODU, pavoRetKodu, pavoRetMetni, type PavoKdvRet, retOrani } from '@shared/pavo-kdv-ret';
import { menudenKaldirildi } from '@shared/urun-kaynagi';
import { businessDate } from '@shared/time';
import { db, schema } from '../db/client';
import { getSettings, getSyncState, setSyncState } from '../lib/settings';
import { notify, notifyReady, notifySettings } from '../sync/bildirim';
import { describe, type PavoResponse } from './pavo';

/**
 * Pavo'nun bir KDV oranını reddettiği dönemler (kod 224; shared/pavo-kdv-ret.ts). Ayrı bir kayıt tutulmaz, cihaza giden
 * sepetlerden çıkarılır: güncellemeden önceki retler de görünür, ilk başarılı satışta satır kendiliğinden kalkar, geride
 * bayat durum kalmaz. Yalnız bugünkü cihazın (seri no) sepetleri sayılır
 */
const GUN = 86_400_000;
/** Bundan eski ret aranmaz */
const GERIYE = 90 * GUN;
/** Ürünün ret başlamadan önceki oranı son satışından okunur: en çok bu kadar geriye bakılır */
const SATIS_GERIYE = 30 * GUN;
/** Ret bittikten sonra oranı değişik kalan ürünler bu kadar gösterilir (kalıcı karar olabilir) */
const CEVRILEN_GOSTER = 30 * GUN;

const fr = schema.fiscalReceipts;

/** Sepetteki KDV oranları (`taxPercent` yüzde bir: 1000 = %10) */
function sepetOranlari(basket: unknown): number[] {
  const items = (basket as { items?: { taxPercent?: number }[] } | null)?.items ?? [];
  return [...new Set(items.map((i) => Math.round((i.taxPercent ?? 0) / 100)))];
}

/** Reddedilen oran: cihazın cümlesinden, yoksa sepet tek oranlıysa ondan; bilinmiyorsa null (tahmin edilmez) */
function reddedilenOran(mesaj: string, basket: unknown): number | null {
  const oranlar = sepetOranlari(basket);
  return retOrani(mesaj) ?? (oranlar.length === 1 ? oranlar[0]! : null);
}

/** Sepetin sonucundaki ham yanıt kod 224 ise cihazın sözü */
export function hamRet(result: unknown): string | null {
  const raw = (result as { raw?: PavoResponse } | null)?.raw;
  return raw && raw.HasError && pavoRetKodu(raw.ErrorCode as string | number | null) ? describe(raw) : null;
}

/** Yazım sırası (tablonun kimliği metindir, satır no'su artar): zamana göre dizin yok, bununla yalnız gereken satırlar okunur */
const no = sql<number>`${fr}.rowid`;
const benimki = (terminalId: string) => and(eq(fr.provider, 'pavo'), eq(fr.terminalId, terminalId));
/** Cihaz belgeyi kesti (ödemesi eksik işlenmiş sepet de) */
const kesildi = sql`json_extract(${fr.result}, '$.status') = 'paid'`;
const oranli = (oran: number) => sql`EXISTS (SELECT 1 FROM json_each(${fr.basket}, '$.items') WHERE json_extract(value, '$.taxPercent') = ${oran * 100})`;

interface Ret {
  no: number;
  at: number;
  oran: number;
  mesaj: string;
}

function retler(terminalId: string, now: number): Ret[] {
  return db
    .select({ no, at: fr.createdAt, error: fr.error, basket: fr.basket, result: fr.result })
    .from(fr)
    .where(
      and(
        inArray(fr.status, ['hata', 'iptal', 'silindi']),
        benimki(terminalId),
        gte(fr.createdAt, now - GERIYE),
        or(like(fr.error, `%(kod ${PAVO_RET_KODU})%`), sql`json_extract(${fr.result}, '$.raw.ErrorCode') IN (${Number(PAVO_RET_KODU)}, ${PAVO_RET_KODU})`),
        // Reddedilip belgesi yine de kesilmiş çıkan sepet ret değildir
        sql`coalesce(json_extract(${fr.result}, '$.status'), '') <> 'paid'`,
      ),
    )
    .orderBy(no)
    .all()
    .flatMap((r) => {
      const mesaj = hamRet(r.result) ?? (pavoRetMetni(r.error) ? r.error! : null);
      const oran = mesaj ? reddedilenOran(mesaj, r.basket) : null;
      return mesaj && oran != null ? [{ no: r.no, at: r.at, oran, mesaj }] : [];
    });
}

/** Bu oranla son retten sonraki ilk / önceki son başarılı satış */
function satis(terminalId: string, oran: number, retNo: number, yon: 'sonra' | 'once'): { no: number; at: number } | null {
  const r = db
    .select({ no, at: fr.createdAt, bitti: fr.completedAt })
    .from(fr)
    .where(and(yon === 'sonra' ? gt(no, retNo) : lt(no, retNo), benimki(terminalId), kesildi, oranli(oran)))
    .orderBy(yon === 'sonra' ? asc(no) : desc(no))
    .limit(1)
    .get();
  return r ? { no: r.no, at: r.bitti ?? r.at } : null;
}

/** İlk retten sonra belgesi kesilen satışların öbür KDV oranları */
function gecenOranlar(terminalId: string, oran: number, ilkNo: number): number[] {
  return db
    .select({ yuzdeBir: sql<number>`DISTINCT json_extract(k.value, '$.taxPercent')` })
    .from(sql`${fr}, json_each(${fr.basket}, '$.items') k`)
    .where(and(gt(no, ilkNo), benimki(terminalId), kesildi))
    .all()
    .map((r) => Math.round((r.yuzdeBir ?? 0) / 100))
    .filter((o) => o !== oran)
    .sort((a, b) => a - b);
}

/** Ürünlerin ilk retten önceki son satışındaki oranı; o an geçmişte kaldığı için sonuç değişmez, bir kez okunur */
const sonSatis = new Map<number, Map<string, number>>();
function retOncesiOranlar(an: number): Map<string, number> {
  const bilinen = sonSatis.get(an);
  if (bilinen) return bilinen;
  const oranlar = new Map<string, number>();
  const rows = db
    .select({ id: schema.orderItems.productId, oran: schema.orderItems.kdvRate })
    .from(schema.orderItems)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
    .where(and(gte(schema.orders.openedAt, an - SATIS_GERIYE), lt(schema.orders.openedAt, an)))
    .orderBy(schema.orders.openedAt)
    .all();
  for (const r of rows) if (r.id) oranlar.set(r.id, r.oran);
  if (sonSatis.size > 4) sonSatis.clear();
  sonSatis.set(an, oranlar);
  return oranlar;
}

/** Kasada (ya da Uzaktan'dan) bu oranı ilk retten sonra değiştirilen ürünler: hiç satılmamış ürün de bilinsin */
function kasadaDegisenler(oran: number, an: number): Set<string> {
  const rows = db
    .select({ id: schema.auditLog.entityId })
    .from(schema.auditLog)
    .where(and(gte(schema.auditLog.at, an), eq(schema.auditLog.action, 'menu.price'), sql`json_extract(${schema.auditLog.data}, '$.from.kdvRate') = ${oran}`))
    .all();
  return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
}

/** Kasanın bağlı olduğu Pavo'nun KDV retleri: sürenler ve biteli oranı geri alınmamış ürünü kalanlar */
export function pavoKdvRetleri(terminalId: string | null, now = Date.now()): PavoKdvRet[] {
  if (getSettings().okcProvider !== 'pavo' || !terminalId) return [];
  const hepsi = retler(terminalId, now);
  if (!hepsi.length) return [];
  const urunler = db
    .select({ id: schema.products.id, name: schema.products.name, kdvRate: schema.products.kdvRate, extRemovedAt: schema.products.extRemovedAt })
    .from(schema.products)
    .orderBy(schema.products.sort, schema.products.name)
    .all()
    .filter((p) => !menudenKaldirildi(p));
  return [...new Set(hepsi.map((r) => r.oran))]
    .flatMap((oran): PavoKdvRet[] => {
      const benim = hepsi.filter((r) => r.oran === oran);
      const son = benim.at(-1)!;
      const sonra = satis(terminalId, oran, son.no, 'sonra');
      const suruyor = !sonra;
      if (sonra && now - sonra.at > CEVRILEN_GOSTER) return [];
      const once = satis(terminalId, oran, son.no, 'once');
      const ilk = benim.find((r) => r.no > (once?.no ?? 0))!;
      const satilan = retOncesiOranlar(ilk.at);
      const kasada = kasadaDegisenler(oran, ilk.at);
      const cevrilen = urunler.filter((p) => p.kdvRate !== oran && (satilan.get(p.id) === oran || kasada.has(p.id))).map(({ id, name, kdvRate }) => ({ id, name, kdvRate }));
      if (!suruyor && !cevrilen.length) return [];
      return [
        {
          oran,
          suruyor,
          ilkRet: ilk.at,
          sonRet: son.at,
          sonBasarili: once?.at ?? null,
          gecenOranlar: suruyor ? gecenOranlar(terminalId, oran, ilk.no) : [],
          cihazMesaji: son.mesaj,
          urunSayisi: urunler.filter((p) => p.kdvRate === oran).length,
          cevrilen,
        },
      ];
    })
    .sort((a, b) => Number(b.suruyor) - Number(a.suruyor) || a.oran - b.oran);
}

/** "Son hata" bitmiş bir ret mi: o oranla satış geçti, hata artık geçerli değil */
export function bitmisRet(mesaj: string | null | undefined, kdvRet: PavoKdvRet[]): boolean {
  if (!pavoRetMetni(mesaj)) return false;
  const oran = retOrani(mesaj!);
  return oran != null && !kdvRet.some((r) => r.suruyor && r.oran === oran);
}

const BILDIRIM = 'pavo.kdvRet.bildirim';

/** Patronun telefonuna günde en çok bir haber (iş günü; Yönetim › Telefon bildirimleri'ndeki Pavo ayarıyla) */
export function pavoKdvRetBildir(mesaj: string, basket: unknown, now = Date.now()) {
  if (!notifyReady() || !notifySettings().pavo) return;
  const oran = reddedilenOran(mesaj, basket);
  const gun = businessDate(now);
  if (oran == null || getSyncState<string>(BILDIRIM) === gun) return;
  setSyncState(BILDIRIM, gun);
  void notify({
    kind: 'pavo',
    title: `Pavo %${oran} KDV’li satışı reddetti`,
    body: 'Kod 224. Vergi kaydındaki faaliyet kodlarına bakın, sonra Pavo desteğini arayın; adımlar kasada Yönetim › Yazarkasa POS’ta',
  });
}
