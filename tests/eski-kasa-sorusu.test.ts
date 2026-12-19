import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answerText } from '../src/lib/lafmaliyet';
import { tr } from '@shared/dil';

/**
 * Eski kasa programı (sahibin isteği, 28 Kasım 2026: "ModPOS kısımlarını kaldır, yani 'direkt başlasın mı' gibisinden"):
 * ayar ve durum metinleri eski programın adını anmaz, Entegrasyon'daki "ModPOS dönemi" bölümü ve raporlardaki "ModPOS" etiketi
 * 1 Aralık 2026'da ekrandan tümüyle kalktı (MK4-a: tests/modpos-gorunmez.test.ts). Veri çekimi ve geçmiş günler aynen
 * sürer (tests/modpos-kasa.test.ts, tests/modpos-gecmis.test.ts). Kasa açılışındaki soru: tests/masaustu-programi.test.ts
 */
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

describe('eski kasa programı: ayar ve durum metinleri', () => {
  it('İlk Z numarası ipucu önceki kasa programını adıyla anmaz', () => {
    const page = src('pages/admin/SettingsAdmin.tsx');
    // Metin sözlükte (KS28): alanın etiketi ve ipucu oradan, Türkçesi bugünkü metin
    expect(page).toContain(`<Field label={t('ayarlar.z.ilk')} hint={t('ayarlar.z.ilkIpucu')} error={zError}>`);
    expect(tr['ayarlar.z.ilk']).toBe('İlk Z numarası');
    expect(tr['ayarlar.z.ilkIpucu']).toMatch(/^Önceki kasa programının son Z numarasının bir fazlası\. Geçiş gününden önce bir kez girilir/);
    expect(page).not.toMatch(/ModPOS/);
    expect(Object.values(tr).filter((v) => /ModPOS/.test(v) && v.includes('Z numarası'))).toEqual([]);
  });

  it('geçiş günü seçilmemiş lafmaliyet yanıtı aynı bilgiyi eski programın adı olmadan verir', () => {
    const t = answerText({ date: '2026-11-03', at: 0, counted: false, switchDay: null });
    expect(t.tone).toBe('idle');
    expect(t.text).toContain('geçiş günü seçilmedi, AsilPOS henüz asıl kasa sayılmıyor');
    expect(t.text).toContain('Gün deneme olarak saklandı, hesaplara girmez');
    expect(t.text).not.toMatch(/ModPOS/i);
    expect(src('lib/lafmaliyet.ts')).not.toMatch(/ModPOS/);
  });
});

describe('Entegrasyon › AsilPOS öncesi günler bölümü ekrandan kalktı (MK4-a)', () => {
  const page = src('pages/admin/IntegrationAdmin.tsx');

  it('bölüm, başlık, durum satırı, açıklama ve elle çekim düğmesi çizilmez; sunucunun durum alanı ekranda okunmaz', () => {
    expect(page).not.toMatch(/ModposSection|ModposStatus|showModpos|modposError|modposNextText|MODPOS_YETKI_METNI/);
    expect(page).not.toMatch(/modpos/i);
    expect(page).not.toContain('dönemini çek');
    // Elle çekim ucu ekrandan çağrılmaz (eski kasa ve Uzaktan çağırabilsin diye uç sunucuda kalır: tests/modpos-oto.test.ts)
    expect(page).not.toContain('/sync/lafmaliyet/modpos/pull');
  });
});
