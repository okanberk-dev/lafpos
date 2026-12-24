import { and, eq, gt } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { kasadaEkAcik } from '../lib/profil-kapisi';
import { printerAddress } from '../lib/escpos';
import { etiketKuyruklari } from '../lib/etiket-ayar';
import { getSettings, getSyncState, setSyncState } from '../lib/settings';
import { etiketYaziciAdlari, pickReceiptPrinter, PRINTERS_KEY, type WinPrinter, YAZICI_YANIT_KEY } from '../lib/yazici';

interface Bildirim {
  at: number;
  printers: WinPrinter[];
}

/** Fiş yazıcısı seçiminin denetim kaydı (server/routes/admin.ts `PUT /yazici`) */
const SECIM_KAYDI = 'ayar.yazici';

/**
 * Son bildirimden sonra Windows'un varsayılan yazıcısı; `undefined`: bilinmiyor. Kayıt yalnız kendi bildirimi için
 * geçerlidir. Son bildirim etiket basımı kapalıyken (ya da eski sürüme) geldiyse kayıt yoktur: betiğe o gün etiket
 * yazıcıları ayrılmadan seçilen ad söylendi. Bilinmeyen durumlar: o gün ad çıkmadı (betik varsayılanı sabitlemedi), seçim
 * bildirimden sonra değişti, ya da seçilen yazıcı o bildirimde yoktu ve varsayılan bir etiket yazıcısı
 */
function windowsVarsayilani(son: Bildirim, chosen: string | null, etiketAdlari: ReadonlySet<string>): string | undefined {
  const kayit = getSyncState<{ name: string | null; at: number }>(YAZICI_YANIT_KEY);
  if (kayit?.at === son.at) return kayit.name ?? undefined;
  const A = schema.auditLog;
  if (db.select({ id: A.id }).from(A).where(and(gt(A.at, son.at), eq(A.action, SECIM_KAYDI))).limit(1).get()) return undefined;
  const { name } = pickReceiptPrinter(son.printers, chosen);
  if (!name) return undefined;
  // Seçilen yazıcı son sıradaysa bildirimde olmayıp listede tutulmuş olabilir (server/app.ts): o zaman betik onu
  // varsayılan yapamadı, varsayılan bildirilendir. Tutulan satırda eski işaret kalabilir: başka satırın işareti önce gelir
  const sonuncu = son.printers.at(-1);
  if (name === chosen && sonuncu?.name === name) {
    const baska = son.printers.find((p) => p.isDefault && p.name !== name);
    if (baska ? etiketAdlari.has(baska.name) : !sonuncu.isDefault) return undefined;
  }
  return name;
}

/**
 * Bu kasanın fiş yazıcısı: kasa betiğinin bildirdiği liste, yönetimden yapılan seçim ve etiket yazıcısı koruması tek yerde
 * (seçim kuralları lib/yazici.ts, saf). Yazıcıya bakan her uç buradan okur, hepsi aynı cevabı verir.
 *
 * Tarayıcıdan basılan fiş Windows'un varsayılan yazıcısına gider; onu kasa betiği, sunucunun yanıtıyla yalnız kasa penceresi
 * açılırken ya da yazıcı listesi değişince ayarlar. Varsayılan bir etiket yazıcısıysa (ya da bilinmiyorsa) `yenidenAc`
 * doğrudur: kasa penceresi yeniden açılana dek kendiliğinden fiş basılmaz (`otomatikFis`). Fiş doğrudan ağdaki yazıcıya
 * gidiyorsa sürer, ama yazıcıya ulaşılamazsa tarayıcıya düşmez (`yalnizDogrudan`). Etiket basımı kapalı kasada (her kafe)
 * küme boştur, yanıt saklanmaz
 */
export function fisYazicisi() {
  const seen = getSyncState<Bildirim>(PRINTERS_KEY);
  const printers = seen?.printers ?? [];
  const { receiptPrinter: chosen, receiptDirect } = getSettings();
  const etiketAcik = kasadaEkAcik('magazaEtiket');
  const etiketAdlari = etiketYaziciAdlari(printers, etiketAcik, etiketAcik ? etiketKuyruklari() : []);
  const pick = pickReceiptPrinter(printers, chosen, etiketAdlari);
  const address = printerAddress(printers.find((p) => p.name === pick.name)?.port);
  const varsayilan = etiketAcik && seen ? windowsVarsayilani(seen, chosen, etiketAdlari) : null;
  const yanlisVarsayilan = varsayilan === undefined ? !!pick.name && !etiketAdlari.has(pick.name) : varsayilan !== pick.name && etiketAdlari.has(varsayilan ?? '');
  const yenidenAc = etiketAdlari.size > 0 && !!pick.name && yanlisVarsayilan;
  const yalnizDogrudan = yenidenAc && receiptDirect && !!address;
  const otomatikFis = !!pick.name && (!yenidenAc || yalnizDogrudan);
  return { reportedAt: seen?.at ?? null, printers, chosen, pick, address, etiketAcik, etiketAdlari, varsayilan, yenidenAc, yalnizDogrudan, otomatikFis };
}

/**
 * Bildirimin ardından Windows'un varsayılanını saklar (yalnız etiket basımı açıkken; liste kaydedildikten sonra çağrılır).
 * Betik ad alınca "varsayılanı Windows yönetsin"i kapatır ve listesinde gördüğü yazıcıyı varsayılan yapar: söylenen bu
 * bildirimde yoksa (henüz bağlanmamış ağ yazıcısı) varsayılan bildirilendir. Ad söylenmediyse betik hiçbir şeyi
 * sabitlemez, Windows varsayılanı son kullanılan yazıcıya çevirebilir: bilinmiyor (null) saklanır. Bildirimde varsayılan
 * yazmıyorsa da öyle. Boş bildirim hiçbir şey söylemez
 */
export function yaziciYanitiniSakla(name: string | null, reported: readonly WinPrinter[]) {
  const at = getSyncState<Bildirim>(PRINTERS_KEY)?.at;
  if (at === undefined || !reported.length || !kasadaEkAcik('magazaEtiket')) return;
  const varsayilan = name && !reported.some((p) => p.name === name) ? (reported.find((p) => p.isDefault)?.name ?? null) : name;
  setSyncState(YAZICI_YANIT_KEY, { name: varsayilan, at });
}
