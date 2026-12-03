/**
 * Kasadaki "WhatsApp için kopyala"nın metni (TUT-1 PR-3): Asil yönetim paneline giden gün sonu paketinden
 * (`buildDayPayload`), panelin Kasa raporu metniyle aynı biçimde (shared/kasa-raporu-metni.ts). Panel o paketten aynı
 * eşlemeyle otomatik raporu yazar: iki metin aynı rakamları ve bölümleri yazar. İnternet ve panel gerekmez: paket kasada
 * kurulur, gönderilmez.
 */
import { eq } from 'drizzle-orm';
import { basliktakiIsletme, type GunSonuPaketi, kasaRaporuGirdisi, kasaRaporuMetni } from '@shared/kasa-raporu-metni';
import { db, schema } from '../db/client';
import { getSettings } from '../lib/settings';
import { subeAdi } from '../lib/sube';
import { buildDayPayload } from './lafmaliyet';

/** Kapanmış günün metni (sayılmamış günde sayım satırları yok) */
export function gunSonuWhatsapp(dayId: string): string {
  const payload: GunSonuPaketi = buildDayPayload(dayId);
  const day = db.select({ closedBy: schema.businessDays.closedBy, openedBy: schema.businessDays.openedBy }).from(schema.businessDays).where(eq(schema.businessDays.id, dayId)).get();
  const userId = day?.closedBy ?? day?.openedBy ?? null;
  const by = userId ? db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get()?.name : null;
  const sube = subeAdi();
  const girdi = kasaRaporuGirdisi(payload, { isletme: basliktakiIsletme(getSettings().businessName, sube), by: by?.trim() || 'AsilPOS', branchName: sube });
  return kasaRaporuMetni(girdi.rapor, girdi.meta);
}
