import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUBE_YOK_ACILIS, YALNIZ_ASIL_ACAR } from '@shared/acilis';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { ANA_SUBE_TUKENDI_NOTU, type AvailabilityResultDTO, availabilityNotice } from '@shared/tukendi';
import { sunucuCevirisi, sunucuMetni } from '../src/lib/sunucu-metni';

/**
 * İngilizce mağazada kalan yönetim ekranları (KS37): Denetim kaydı, Ağ ve uzaktan erişim, Hata kaydı, komut paleti,
 * Tükenen ürünler penceresi, kasa açılışının 1. ve 2. adımı; sunucunun ve kasa bilgisayarı betiklerinin yazdığı bilinen
 * Türkçe metinler (`sunucu.`) istemcide ekranın diline çevrilir, yanıt ve kayıt değişmez. Türkçesi eski metnin harfi
 * harfine aynısı (Türkçe çizim önceki sürümle bayt bayt aynı; geçici aynılık koşusu PR'da)
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const TURKCE_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const ONEKLER = ['sunucu.', 'tukenen.', 'palet.', 'hataKaydi.', 'denetim.', 'ag.', 'kasaAcilis.'];
const anahtarlar = (Object.keys(tr) as DilAnahtari[]).filter((k) => ONEKLER.some((o) => k.startsWith(o)));
const yt = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('sözlük', () => {
  it('yeni anahtarların İngilizcesi var, Türkçe harf yok, yer tutucular aynı', () => {
    expect(anahtarlar.length).toBeGreaterThan(350);
    for (const k of anahtarlar) {
      expect(en[k], k).toBeTruthy();
      expect(en[k]!, k).not.toMatch(TURKCE_HARF);
      expect(yt(en[k]!), k).toEqual(yt(tr[k]));
    }
  });

  it('Denetim kaydının eylem ve önek adlarının Türkçesi sayfadaki listelerin aynısı (iki yön)', () => {
    const sayfa = read('src/pages/admin/AuditAdmin.tsx');
    const liste = (ad: string) => {
      const i = sayfa.indexOf(`const ${ad}`);
      const govde = sayfa.slice(i, sayfa.indexOf('};', i));
      return Object.fromEntries([...govde.matchAll(/^\s*'?([\w.-]+)'?: (['"])(.*?)\2,?/gm)].map((m) => [m[1], m[3]]));
    };
    const eylem = liste('ACTION_LABEL');
    const onek = liste('PREFIX_LABEL');
    expect(Object.keys(eylem).length).toBeGreaterThan(100);
    expect(Object.keys(onek).length).toBeGreaterThan(20);
    const sozluk = (o: string) => Object.fromEntries((Object.keys(tr) as DilAnahtari[]).filter((k) => k.startsWith(o)).map((k) => [k.slice(o.length), tr[k]]));
    expect(sozluk('denetim.eylem.')).toEqual(eylem);
    expect(sozluk('denetim.onek.')).toEqual(onek);
    expect(sayfa).toContain(
      `const UNCOMP_LABEL: Record<string, string> = { ikram: '${tr['denetim.geriAlma.ikram']}', odenmez: '${tr['denetim.geriAlma.odenmez']}', zayi: '${tr['denetim.geriAlma.zayi']}' };`,
    );
  });

  it('ortak sabitlerle aynı: kasa açılışının notları, ana şubenin Tükendi notu', () => {
    expect(tr['kasaAcilis.yalnizAsil']).toBe(YALNIZ_ASIL_ACAR);
    expect(tr['kasaAcilis.sube.yokNot']).toBe(SUBE_YOK_ACILIS);
    expect(tr['tukenen.anaSubeNotu']).toBe(ANA_SUBE_TUKENDI_NOTU);
  });
});

describe('sunucunun bilinen metinleri', () => {
  it("`sunucu.` anahtarlarının Türkçe parçaları sunucunun ve betiklerin kaynağında harfi harfine var", () => {
    const kaynak = [
      'shared/surum-donusu.ts',
      'server/routes/admin.ts',
      'server/services/ilk-personel.ts',
      'server/services/deneme.ts',
      'server/delivery/live.ts',
      'server/delivery/service.ts',
      'server/delivery/simulator.ts',
      'server/delivery/trendyol.ts',
      'server/delivery/yemeksepeti.ts',
      'server/delivery/getir.ts',
      'server/delivery/adapter.ts',
      'server/okc/service.ts',
      'server/okc/basket.ts',
      'server/okc/pavo.ts',
      'server/okc/token-kablo.ts',
      'server/okc/token-kablo-servis.ts',
      'server/okc/tokenx.ts',
      'server/okc/providers/pavo.ts',
      'server/okc/providers/tokenkablo.ts',
      'server/okc/providers/tokenx.ts',
      'server/sync/laffogato-karaoke.ts',
      'shared/pos-yonlendirme.ts',
      'shared/yemek-karti.ts',
      'shared/gun-fotografi.ts',
      'scripts/kasa/windows/kurulum/guncelle.mjs',
      'scripts/kasa/windows/kurulum/kasa-bilgisayari.ps1',
    ]
      .map(read)
      // Betiğin Türkçe harfleri `Tr` ile ({g} → ğ)
      .map((x) => x.replace(/\{([cgiosu])\}/g, (_, h: string) => 'çğıöşü'['cgiosu'.indexOf(h)]!))
      .join('\n')
      // Kaynakta tırnak kaçışlı yazılan kesme (Merkez\'e)
      .replace(/\\'/g, "'");
    const eksik = anahtarlar
      .filter((a) => a.startsWith('sunucu.'))
      .flatMap((k) => tr[k].split(/\{\w+\}/).filter((p) => p.trim().length > 3 && !kaynak.includes(p.replace(/^[.;:] /, '').replace(/(: | \()$/, ''))).map((p) => `${k}: ${p}`));
    expect(eksik).toEqual([]);
  });

  it('İngilizcede çevrilir (yakalanan parça da bilinen metinse), Türkçede ve bilinmeyen metinde olduğu gibi', () => {
    expect(sunucuMetni('en', 'Bu sürüm zaten kurulu')).toBe(en['sunucu.surum.zatenKurulu']);
    expect(sunucuMetni('en', 'Yeni sürüm indirilemedi: ECONNRESET')).toBe(cevir('en', 'sunucu.guncelleme.indirilemedi', { hata: 'ECONNRESET' }));
    expect(sunucuMetni('en', `Önceki sürüme dönülmedi: ${tr['sunucu.guncelleme.mesgul']}`)).toBe(cevir('en', 'sunucu.guncelleme.donulmedi', { neden: en['sunucu.guncelleme.mesgul']! }));
    expect(sunucuMetni('en', 'Sistemin kendi iletisi')).toBe('Sistemin kendi iletisi');
    expect(sunucuCevirisi('en', 'Sistemin kendi iletisi')).toBeNull();
    expect(sunucuMetni('tr', 'Bu sürüm zaten kurulu')).toBe('Bu sürüm zaten kurulu');
    expect(sunucuMetni('en', null)).toBeNull();
    expect(sunucuMetni('en', '')).toBe('');
  });
});

describe('Tükendi bildirimi', () => {
  it('Türkçesi ortak bildirimle (availabilityNotice) aynı', async () => {
    const { tukendiBildirimi } = await load('src/components/SoldOutDialog.tsx');
    const t = (k: DilAnahtari, d?: Record<string, string | number>) => cevir('tr', k, d);
    const sonuclar: AvailabilityResultDTO[] = [
      { site: 'anahtar_yok' } as AvailabilityResultDTO,
      { site: 'guncellendi' } as AvailabilityResultDTO,
      { site: 'kuyrukta', neden: 'site' } as AvailabilityResultDTO,
      { site: 'kuyrukta', neden: 'internet' } as AvailabilityResultDTO,
    ];
    const secenekler = [{}, { anaSube: true }, { anaSube: false, subeAdi: 'Kadıköy' }];
    for (const r of sonuclar) for (const active of [true, false]) for (const o of secenekler) expect(tukendiBildirimi(t, 'Çay', active, r, o), JSON.stringify([r, active, o])).toEqual(availabilityNotice('Çay', active, r, o));
  });
});
