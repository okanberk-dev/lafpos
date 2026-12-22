/**
 * Kasadaki "WhatsApp için kopyala"nın metni (TUT-1 PR-3): Asil yönetim paneline giden gün sonu paketinden
 * (`buildDayPayload`), panelin Kasa raporu metniyle aynı biçimde (shared/kasa-raporu-metni.ts). Panel o paketten aynı
 * eşlemeyle otomatik raporu yazar: iki metin aynı rakamları ve bölümleri yazar. İnternet ve panel gerekmez: paket kasada
 * kurulur, gönderilmez. Fişinin dili İngilizce olan şubede (Kenya mağazası; M-K2) metin İngilizcedir ve ödeme satırları
 * Z'nin dökümündeki türün adıyla yazılır (M-Pesa, Card); Türkçe metin değişmedi.
 */
import { and, asc, desc, eq, gt, isNotNull, lt } from 'drizzle-orm';
import { fisDili } from '@shared/profil';
import { basliktakiIsletme, type GunSonuPaketi, kasaRaporuGirdisi, kasaRaporuMetni } from '@shared/kasa-raporu-metni';
import { db, schema } from '../db/client';
import { kasaProfili } from '../lib/profil';
import { getSettings } from '../lib/settings';
import { subeAdi } from '../lib/sube';
import { buildDayPayload } from './lafmaliyet';

const bd = schema.businessDays;

/**
 * Devrin geldiği gün: bu günden önce kapanan son gün, gerçek günse (açılışta beklenen nakit onun devridir;
 * server/services/devir.ts lastClosedRealDay). Eğitim gününden sonra devir beklenmez: null
 */
function oncekiGun(zNo: number): string | null {
  const prev = db.select({ date: bd.date, trainingDay: bd.trainingDay }).from(bd).where(and(isNotNull(bd.closedAt), lt(bd.zNo, zNo))).orderBy(desc(bd.zNo)).get();
  return prev && prev.trainingDay === false ? prev.date : null;
}

/** Ertesi sayılmış gerçek gün (panelde bu raporun ardından gelen rapor): tarihi ve açılışı (TL) */
function sonrakiGun(zNo: number): { date: string; opening: number } | null {
  const next = db
    .select({ date: bd.date, openingCash: bd.openingCash })
    .from(bd)
    .where(and(isNotNull(bd.closedAt), gt(bd.zNo, zNo), eq(bd.trainingDay, false), isNotNull(bd.countedCash)))
    .orderBy(asc(bd.zNo))
    .get();
  return next ? { date: next.date, opening: next.openingCash / 100 } : null;
}

/** Kapanmış günün metni (sayılmamış günde sayım satırları yok) */
export function gunSonuWhatsapp(dayId: string): string {
  const payload: GunSonuPaketi = buildDayPayload(dayId);
  const day = db.select({ closedBy: bd.closedBy, openedBy: bd.openedBy, zNo: bd.zNo, summary: bd.summary }).from(bd).where(eq(bd.id, dayId)).get();
  const userId = day?.closedBy ?? day?.openedBy ?? null;
  const by = userId ? db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get()?.name : null;
  const sube = subeAdi();
  const isletme = basliktakiIsletme(getSettings().businessName, sube);
  const dil = fisDili(kasaProfili());
  const girdi = kasaRaporuGirdisi(payload, {
    isletme,
    by: by?.trim() || 'AsilPOS',
    // Adını şubesinden alan mağazada aynı ad iki kez yazılmaz
    branchName: isletme === sube ? null : sube,
    onceki: day ? oncekiGun(day.zNo) : null,
    sonraki: day ? sonrakiGun(day.zNo) : null,
    ...(dil === 'tr' ? {} : { dil, odemeler: day?.summary?.payments.map((p) => ({ ad: p.name, tutar: p.amount / 100 })) ?? null }),
  });
  return kasaRaporuMetni(girdi.rapor, girdi.meta, dil);
}
