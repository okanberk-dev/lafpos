import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SUBE_YOK_ACILIS, YALNIZ_ASIL_ACAR } from '@shared/acilis';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { SITE_SUBELER_ENV } from '@shared/eski-adlar';
import { PANEL_ANAHTAR_METNI } from '@shared/pos-env';
import { ANA_SUBE_TUKENDI_NOTU, type AvailabilityResultDTO, availabilityNotice } from '@shared/tukendi';
import { ASIL_PANELI, SITE_PANELI } from '@shared/urun-kaynagi';
import { sunucuCevirisi, sunucuMetni } from '../src/lib/sunucu-metni';
import { terimsiz } from './dil-terimleri';
import { kaynakOku, metinler, sabitleriOku } from './ileti-metinleri';
import { PANELIN_CUMLELERI } from './panel-cumleleri';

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
      expect(terimsiz(en[k]!), k).not.toMatch(TURKCE_HARF);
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

/**
 * Kaynakta parçadan kurulan metinler (`Getir Yemek’e ulaşılamadı`, `barkodu geçersiz`, `bağlantı pavo → …`) ve Asil yönetim panelinin
 * kurulum yanıtının nedenleri: tests/yonetim-dil-kafe.test.ts üretileniyle karşılaştırır (gün sonu gövdesinin tam birim
 * hatası tests/sunucu-turkce.test.ts'te)
 */
const URETILEN = /^sunucu\.(panelPlatform\.ag\.|panelMagaza\.neden\.(barkod|stokKodu|grupKodu)(Uzun)?$|yaziciAdimi\.(kendiliginden|secildi)$|kabloUygula\.baglanti\.|kurulumKodu\.neden\.|gunParasi\.)/;

/** Uzaktan işlemin cümleleri koşullu parçalardan kurulur: bu kaynakların şablonlarının alabileceği bütün metinler */
function kurulanMetinler(): string[] {
  const kaynaklar = ['server/sync/kontrol.ts', 'server/sync/menu-ikiz.ts', 'shared/menu-ikiz.ts', 'api/_kontrol.ts', 'api/_panel-kasa.ts'].map(kaynakOku);
  sabitleriOku(kaynaklar);
  const out: string[] = [];
  const gez = (n: ts.Node): void => {
    if (ts.isTemplateExpression(n) || (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken)) out.push(...metinler(n, false, 'yedek').filter((m) => m != null));
    // `[…].join('')`: parçalar sırayla eklenir
    if (ts.isCallExpression(n) && /\.join\(''\)$/.test(n.getText()) && ts.isPropertyAccessExpression(n.expression) && ts.isArrayLiteralExpression(n.expression.expression))
      out.push(...n.expression.expression.elements.reduce<string[]>((a, x) => a.flatMap((s) => metinler(x, true, 'yedek').map((m) => s + (m ?? ''))).slice(0, 512), ['']));
    ts.forEachChild(n, gez);
  };
  kaynaklar.forEach(gez);
  return out;
}

describe('sunucunun bilinen metinleri', () => {
  it("`sunucu.` anahtarlarının Türkçe parçaları sunucunun ve betiklerin kaynağında harfi harfine var", () => {
    const altindakiler = (dizin: string): string[] =>
      readdirSync(join(root, dizin)).flatMap((ad) => {
        const yol = `${dizin}/${ad}`;
        return statSync(join(root, yol)).isDirectory() ? (yol === 'shared/dil' ? [] : altindakiler(yol)) : /\.(ts|mjs|ps1)$/.test(ad) ? [yol] : [];
      });
    const ham = [...altindakiler('server'), ...altindakiler('shared'), ...altindakiler('api'), 'scripts/kasa/windows/kurulum/guncelle.mjs', 'scripts/kasa/windows/kurulum/kurulum-yenile.mjs', 'scripts/kasa/windows/kurulum/kasa-bilgisayari.ps1']
      .map(read)
      // Betiğin Türkçe harfleri `Tr` ile ({g} → ğ)
      .map((x) => x.replace(/\{([cgiosu])\}/g, (_, h: string) => 'çğıöşü'['cgiosu'.indexOf(h)]!))
      .join('\n')
      // Kaynakta tırnak kaçışlı yazılan kesme (Merkez\'e)
      .replace(/\\'/g, "'");
    // Metne konan adlı sabitler (`${PANEL_ADI}`) sözlükte değeriyle durur
    const SABIT: Record<string, string> = {
      PANEL_ADI: 'Asil yönetim paneli',
      RESEND: 'Kasa › Geçmiş günler › Z › Gönder',
      SITE_SUBELER_ENV,
      SITE_NOT_LINKED: 'Site bağlantısı kurulmadı',
      NOT_LISTED_TEXT: 'Bu ürün bu şubenin menüsünde değil; Asil yönetim panelinden eklenir',
      PANEL_ANAHTAR_METNI,
      PANEL_BEKLER: 'bekleyen kayıtlar kasada durur, panel açılınca kendiliğinden gider',
      PANEL_DENEYIN: 'birkaç dakika sonra yeniden deneyin',
      MENU_BEKLER: 'kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak',
      SITE_PANELI,
      ASIL_PANELI,
    };
    // `${sonu}`: panelin yanıt veremediği metnin sonu, gönderimde ve okumada ayrı (server/sync/lafmaliyet.ts)
    const acik = (sonu: string) => ham.replace(/\$\{(\w+)\}/g, (tam, ad: string) => (ad === 'sonu' ? sonu : SABIT[ad]) ?? tam);
    const kaynak = [acik(SABIT.PANEL_BEKLER!), acik(SABIT.PANEL_DENEYIN!), ...kurulanMetinler()].join('\n');
    const eksik = anahtarlar
      .filter((a) => a.startsWith('sunucu.') && !URETILEN.test(a) && !(a in PANELIN_CUMLELERI))
      .flatMap((k) => tr[k].split(/\{\w+\}/).filter((p) => p.trim().length > 3 && !kaynak.includes(p.replace(/^[.;:] /, '').replace(/(: | \()$/, ''))).map((p) => `${k}: ${p}`));
    expect(eksik).toEqual([]);
    // Kaynağı bu depoda olmayan anahtar, panelin yazdığı cümlenin kendisiyle durur
    for (const [k, cumle] of Object.entries(PANELIN_CUMLELERI)) for (const p of tr[k as DilAnahtari].split(/\{\w+\}/)) expect(cumle, k).toContain(p);
  });

  it('İngilizcede çevrilir (yakalanan parça da bilinen metinse), Türkçede ve bilinmeyen metinde olduğu gibi', () => {
    expect(sunucuMetni('en', 'Bu sürüm zaten kurulu')).toBe(en['sunucu.surum.zatenKurulu']);
    expect(sunucuMetni('en', 'Yeni sürüm indirilemedi: ECONNRESET')).toBe(cevir('en', 'sunucu.guncelleme.indirilemedi', { hata: 'ECONNRESET' }));
    expect(sunucuMetni('en', `Önceki sürüme dönülmedi: ${tr['sunucu.guncelleme.mesgul']}`)).toBe(cevir('en', 'sunucu.guncelleme.donulmedi', { neden: en['sunucu.guncelleme.mesgul']! }));
    expect(sunucuMetni('en', 'Sistemin kendi iletisi')).toBe('Sistemin kendi iletisi');
    // Adı gelmeyen kalem: adın yerine yazılan söz de İngilizce, gerçek ad aynen
    expect(sunucuMetni('en', '3 kalem eksik ya da bozuk geldi, atlandı (adsız kalem: fiyatı geçersiz (0); kalem 42: fiyatı geçersiz (0); kalem kutusu: fiyatı geçersiz (0)). Öteki ürünler eşitlendi; Asil yönetim panelinde ürünü denetleyin')).toBe(
      cevir('en', 'sunucu.panelMenu.atlandi', { atlanan: 3, join: ['unnamed item', 'item 42', 'kalem kutusu'].map((ad) => `${ad}: ${sunucuMetni('en', 'fiyatı geçersiz (0)')}`).join('; '), ek: '' }),
    );
    expect(sunucuMetni('en', 'adsız kalem')).toBe('unnamed item');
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
