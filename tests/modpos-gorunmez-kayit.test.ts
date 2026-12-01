import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { plainHistoryText } from '@shared/gecmis';
import { type Harness, startApp } from './harness';

/**
 * MK4-a inceleme bulgusu: bu sürümden önce yazılmış denetim kayıtları ("Asil yönetim panelinden ModPOS dönemi çekildi") DB'de
 * aynen durur ama Yönetim › Denetim kaydında (ve aramasında) "ModPOS" görünmez: yanıt gösterilirken sadeleşir
 */
let h: Harness;
let kayitId = 0;
beforeAll(async () => {
  h = await startApp();
  const { db, schema } = await import('../server/db/client');
  kayitId = db
    .insert(schema.auditLog)
    .values({ at: Date.now(), action: 'sync.lafmaliyet_modpos', severity: 'info', message: 'Asil yönetim panelinden ModPOS dönemi çekildi: 12 gün (2026-11-01 ile 2026-11-12 arası)', data: { days: 12, changed: true } })
    .returning({ id: schema.auditLog.id })
    .get().id;
});
afterAll(() => h.cleanup());

describe('eski denetim kayıtları ekranda "ModPOS" demez', () => {
  it('yardımcı: "ModPOS dönemi" ve tek başına ModPOS sadeleşir; ModPOS geçmeyen metin aynen kalır', () => {
    expect(plainHistoryText('ModPOS dönemi çekildi: 3 gün')).toBe('AsilPOS öncesi günler çekildi: 3 gün');
    expect(plainHistoryText('Modpos dönemi alınamadı (HTTP 404)')).toBe('AsilPOS öncesi günler alınamadı (HTTP 404)');
    expect(plainHistoryText('ModPOS verisi')).toBe('AsilPOS öncesi verisi');
    expect(plainHistoryText('Patron ayarları değiştirdi: işletme adı')).toBe('Patron ayarları değiştirdi: işletme adı');
  });

  it('GET /admin/audit eski satırı sade verir; DB satırı değişmez', async () => {
    const rows = await h.ok<{ id: number; message: string }[]>('patron', 'GET', '/admin/audit?limit=1000');
    const satir = rows.find((a) => a.id === kayitId);
    expect(satir?.message).toBe('Asil yönetim panelinden AsilPOS öncesi günler çekildi: 12 gün (2026-11-01 ile 2026-11-12 arası)');
    expect(rows.some((a) => /mod\s?pos/i.test(a.message))).toBe(false);
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    expect(db.select().from(schema.auditLog).where(eq(schema.auditLog.id, kayitId)).get()?.message).toContain('ModPOS dönemi çekildi');
  });
});
