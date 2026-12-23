import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MENU_KIP_SEVIYESI, MENU_KIPLERI, UYGULANAN_KIPLER } from '../shared/panel-menu';
import { MENU_GECIS_ADLARI, PANELLE_AYNI, TERIM_BOLUMLERI, TERIMLER, TERIMLER_EN, type TerimAdi, terimlerBolumlu, terimTanimi } from '../shared/terimler';
import { ARA_PX, balonKonumu, BALON_GENISLIK_PX, KENAR_PX, kaydirmaSonrasiAcikMi, terimAcikMi, type TerimOlay, UST_YER_PX } from '../src/components/ui/terim-core';
import { faqFor } from '../src/lib/faq';
import { ROLE_DEFAULTS } from '../shared/permissions';
import { turkceKaynak } from './turkce-kaynak';

/**
 * TERİM-1 (kasa payı): kasada ve AsilPOS Uzaktan'da teknik sözcükler sade Türkçe ya da açıklamalı. Tek sözlük
 * (shared/terimler.ts), açıklama bileşeni (src/components/ui/Terim.tsx), görünen adlar ve iç değerlerin değişmemesi.
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// Bileşenler (.tsx) yol değişkeniyle yüklenir: testlerin tsconfig'i (sunucu) JSX ve DOM tiplerini derlemez, vitest çizer
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
const { Terim } = (await load('src/components/ui/Terim.tsx')) as { Terim: FC<{ ad: TerimAdi | string; children?: ReactNode; className?: string; blok?: boolean }> };
const { SurumEtiketi } = (await load('src/components/ui/SurumEtiketi.tsx')) as { SurumEtiketi: FC<{ surum: string | null; build: number | null }> };
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);
// Etiketleri atıp yalnız metni bırakır (karakter karakter: düzenli ifadeyle etiket süzmek eksik temizleme sayılır)
const duzMetin = (h: string) => {
  let icinde = false;
  let cikti = '';
  for (const c of h) {
    if (c === '<') icinde = true;
    else if (c === '>') icinde = false;
    else if (!icinde) cikti += c;
  }
  return cikti;
};

function files(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
}

/** Satır ve blok yorumları atılmış kod (görünen metin yorumda aranmaz) */
const kod = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('sözlük', () => {
  it('her terimin adı, 1–2 cümlelik açıklaması ve bölümü var; iç ad ve eski ad geçmez', () => {
    const keys = Object.keys(TERIMLER) as TerimAdi[];
    expect(keys.length).toBeGreaterThanOrEqual(15);
    for (const k of keys) {
      const t = TERIMLER[k] as { ad: string; aciklama: string; bolum: string };
      expect(t.ad.length, k).toBeGreaterThanOrEqual(2);
      expect(TERIM_BOLUMLERI as readonly string[], k).toContain(t.bolum);
      expect(t.aciklama.length, `${k}: uzunluk`).toBeGreaterThanOrEqual(40);
      expect(t.aciklama.length, `${k}: uzunluk`).toBeLessThanOrEqual(320);
      // Cümle sayısı: nokta, soru ya da ünlemden (ve kapanış tırnağından) sonra büyük harfle başlayan sözcük
      expect(t.aciklama.split(/(?<=[.!?”])\s+(?=[A-ZÇĞİÖŞÜ])/).length, `${k}: cümle`).toBeLessThanOrEqual(2);
      expect(t.aciklama, `${k}: noktayla biter`).toMatch(/\.$/);
      expect(`${t.ad} ${t.aciklama}`, k).not.toMatch(/lafmaliyet|ladmin|modpos/i);
      // Geliştirici dili yok: iç kip adı, uç yolu, alan adı
      expect(t.aciklama, k).not.toMatch(/\bkarma\b|\/api\/|_|`/i);
      // Kimlik küçük harf (ÖKC kısaltması hariç)
      if (k !== 'ÖKC') expect(k, `${k}: kimlik küçük harf`).toBe(k.toLocaleLowerCase('tr-TR'));
    }
    expect(terimTanimi('olmayan terim')).toBeNull();
    expect(terimTanimi('constructor')).toBeNull();
  });

  it('panelin sözlüğüyle aynı satırlar harfi harfine panelinki (lafmaliyet src/lib/terimler.ts, 2 Aralık 2026, 0.16.0)', () => {
    // Panelin metninin kopyası: panel metni değişirse shared/terimler.ts'teki satır ve burası birlikte güncellenir
    const PANEL: Record<(typeof PANELLE_AYNI)[number], { ad: string; aciklama: string }> = {
      'geçiş dönemi': {
        ad: 'Geçiş dönemi',
        aciklama:
          'Menünün siteden panele taşındığı ara dönemdir. Kasa hem sitedeki ürünleri hem panelden eklediğiniz yeni ürünleri alır; hiçbir şey kaybolmaz ve istediğiniz an eski düzene dönebilirsiniz.',
      },
      'geçiş raporu': {
        ad: 'Geçiş raporu',
        aciklama:
          'Kasanın “şimdi panele geçsek ne olur?” diye yaptığı deneme karşılaştırmasıdır. Hiçbir şeyi değiştirmez; yalnız panelle kasadaki ürünlerin tuttuğunu ya da tutmadığını gösterir.',
      },
      engel: {
        ad: 'Engel',
        aciklama: 'Menüyü tamamen panele almayı durduran sorundur; örneğin aynı ürünün iki ayrı kayıtta olması. Engel çözülmeden geçiş yapılmaz.',
      },
      'kör sayım': {
        ad: 'Kör sayım',
        aciklama:
          'Kasiyer çekmecedeki parayı, “olması gereken” rakamı görmeden önce sayıp kilitler; fark ancak sayım kilitlendikten sonra görünür. Böylece sayım rakama uydurulamaz.',
      },
      devir: {
        ad: 'Devir',
        aciklama: 'Önceki günün kapanış nakdinin ertesi günün açılışı olarak aktarılmasıdır. Açılış devirle tutmuyorsa arada kayıtsız para girmiş ya da çıkmış olabilir.',
      },
    };
    expect([...PANELLE_AYNI].sort()).toEqual(Object.keys(PANEL).sort());
    for (const k of PANELLE_AYNI) {
      expect(TERIMLER[k].ad, k).toBe(PANEL[k].ad);
      expect(TERIMLER[k].aciklama, k).toBe(PANEL[k].aciklama);
    }
  });

  it('geçiş raporu satırlarının açıklaması shared/panel-menu.ts tanımlarıyla aynı anlamda', () => {
    expect(TERIMLER['eşleşen'].aciklama).toMatch(/eşleştirilmiş/);
    expect(TERIMLER['alan farkı'].aciklama).toMatch(/Fiyat, boy \(L\) ya da KDV/);
    expect(TERIMLER['alan farkı'].aciklama).toMatch(/ad ya da kategori/);
    expect(TERIMLER['çakışan'].aciklama).toMatch(/iki yerde/);
    expect(TERIMLER['eski site ürünü'].aciklama).toMatch(/menüden kaldırılmış sayılır/);
    expect(TERIMLER['yerel ürün'].aciklama).toMatch(/elle açılmış/);
    const tanim = read('shared/panel-menu.ts');
    expect(tanim).toContain('Aynı site kalemi iki yerde');
    expect(tanim).toContain('fiyat, L ya da KDV farklı');
  });

  it('her terimin İngilizcesi var: Türkçe harf ve iç ad yok, 1–2 cümle; Türkçesi değişmez', () => {
    expect(Object.keys(TERIMLER_EN).sort()).toEqual(Object.keys(TERIMLER).sort());
    for (const k of Object.keys(TERIMLER) as TerimAdi[]) {
      const e = TERIMLER_EN[k];
      expect(`${e.ad} ${e.aciklama}`, k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]|KDV|ÖKC|lafmaliyet|ladmin|modpos|\/api\/|_|`/i);
      expect(e.aciklama.length, k).toBeGreaterThanOrEqual(40);
      expect(e.aciklama.length, k).toBeLessThanOrEqual(320);
      expect(e.aciklama.split(/(?<=[.!?”])\s+(?=[A-Z])/).length, `${k}: cümle`).toBeLessThanOrEqual(2);
      expect(e.aciklama, k).toMatch(/\.$/);
      expect(terimTanimi(k, 'en'), k).toEqual({ ...TERIMLER[k], ...e });
      expect(terimTanimi(k), k).toBe(TERIMLER[k]);
      expect(terimTanimi(k, 'tr'), k).toBe(TERIMLER[k]);
    }
    expect(terimTanimi('constructor', 'en')).toBeNull();
  });

  it('bölümler sırayla ve dolu (Yardım sayfasındaki Terimler bölümü)', () => {
    const b = terimlerBolumlu();
    expect(b.map((x) => x.bolum)).toEqual([...TERIM_BOLUMLERI]);
    expect(b.flatMap((x) => x.terimler.map((t) => t.id)).sort()).toEqual((Object.keys(TERIMLER) as string[]).sort());
  });
});

describe('görünen adlar: eski teknik adlar ekranda kalmadı, iç değerler değişmedi', () => {
  it('menüyü panelden alma düğmeleri panelin sözcükleriyle', () => {
    expect(MENU_GECIS_ADLARI).toEqual({
      dene: 'Menüyü panelden almayı dene',
      gec: 'Menüyü tamamen panelden al',
      geri: 'Menüyü yine siteden al',
      baslik: 'Menüyü panelden alma',
    });
    // Adlar ekranın dilinde sözlükten; Türkçesi ortak adların aynısı
    const kart = turkceKaynak('src/pages/admin/IntegrationAdmin.tsx');
    for (const [ad, metin] of Object.entries(MENU_GECIS_ADLARI)) {
      expect(kart).toContain(`{GECIS_ADI.${ad}}`);
      expect(kart).toContain(`${ad}: '${metin}'`);
    }
    expect(kart).toContain('<Terim ad="geçiş dönemi">');
    expect(kart).toContain('<Terim ad="geçiş raporu">');
  });

  it('ekran kodunda (yorum dışı) "Karma", "karma kip", eski düğme adları yok; iç değer yalnız tırnaklı küçük harf', () => {
    const yasak = [/Panele geçişi dene/, /Panele geç\b/, /Menüyü yeniden siteden al/, /\bKarma\b/, /karma kip/i, /Karma'ya al/, /Panel'e al/, /Siteye geri al/];
    const kotu: string[] = [];
    for (const f of [...files('src'), ...files('shared'), ...files('server'), ...files('api')]) {
      if (f.endsWith('terimler.test.ts') || f.endsWith(join('shared', 'terimler.ts'))) continue;
      const c = kod(read(f));
      for (const re of yasak) if (re.test(c)) kotu.push(`${f}: ${re}`);
    }
    expect(kotu).toEqual([]);
  });

  it('kip değerleri, seviye ve uç adları aynen', () => {
    expect([...MENU_KIPLERI]).toEqual(['site', 'karma', 'panel']);
    expect([...UYGULANAN_KIPLER]).toEqual(['site', 'karma', 'panel']);
    expect(MENU_KIP_SEVIYESI).toBe(1);
    const sync = read('server/routes/sync.ts');
    for (const uc of ['/sync/panel-menu/gecis/dene', '/sync/panel-menu/gecis', '/sync/panel-menu/geri']) {
      expect(read('src/pages/admin/IntegrationAdmin.tsx')).toContain(uc);
    }
    expect(sync).toMatch(/panel-menu\/gecis\/dene/);
    expect(sync).toMatch(/panel-menu\/geri/);
  });

  it('sürüm dönüşünün reddi yeni düğme adını söyler', () => {
    expect(read('shared/surum-donusu.ts')).toContain('Menüyü yine siteden al');
    expect(read('shared/surum-donusu.ts')).not.toContain('Menüyü yeniden siteden al');
  });
});

describe('<Terim> bileşeni', () => {
  it('kapalıyken gerçek bir düğme: klavyeyle odaklanır, açıklama sayfada yok, adı görünen sözcük', () => {
    const m = html(createElement(Terim, { ad: 'kör sayım' }, 'Kör sayım'));
    expect(m).toMatch(/^<button\b/);
    expect(m).toContain('type="button"');
    expect(m).toContain('aria-expanded="false"');
    expect(m).toContain('data-terim="kör sayım"');
    expect(m).not.toContain('aria-describedby');
    expect(m).not.toContain('role="tooltip"');
    expect(m).not.toContain(TERIMLER['kör sayım'].aciklama);
    expect(m).not.toMatch(/tabindex="-1"/i);
    expect(m).toMatch(/>Kör sayım<\/button>$/);
  });

  it('çocuk verilmezse sözlükteki yazılış görünür; kesik alt çizgi ve yardım imleci var', () => {
    const m = html(createElement(Terim, { ad: 'devir' }));
    expect(m).toMatch(/>Devir<\/button>$/);
    expect(m).toContain('decoration-dashed');
    expect(m).toContain('cursor-help');
    expect(m).toContain('focus-visible:ring-2');
  });

  it('ekranın dili İngilizceyken çocuksuz terim İngilizce adıyla; balonun metni de oradan', async () => {
    const { useDil } = (await load('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };
    useDil.setState({ dil: 'en' });
    try {
      expect(html(createElement(Terim, { ad: 'devir' }))).toMatch(/>Carry-over<\/button>$/);
    } finally {
      useDil.setState({ dil: 'tr' });
    }
    expect(read('src/components/ui/Terim.tsx')).toContain('{tanim.aciklama}');
  });

  it('sözlükte olmayan kimlik açıklamasız düz metin (düğme yok)', () => {
    expect(html(createElement(Terim, { ad: 'yok böyle' }, 'düz'))).toBe('düz');
    expect(html(createElement(Terim, { ad: 'constructor' }, 'düz'))).toBe('düz');
  });

  it('44 px: cümle içindeki sözcüğün dokunma halkası vardır (e2e satır içi istisnası), blok gerçek 44 px hedeftir', () => {
    const satir = html(createElement(Terim, { ad: 'z raporu' }, 'Z raporu'));
    expect(satir).toContain('data-tap-ok');
    expect(satir).toContain('pointer-coarse:after:h-11');
    const blok = html(createElement(Terim, { ad: 'z raporu', blok: true }, 'Z raporu'));
    expect(blok).not.toContain('data-tap-ok');
    expect(blok).toContain('min-h-11');
  });

  it('kaynak: açıkken aria-describedby ile role=tooltip balonuna bağlı; Esc, dışarı dokunma, kaydırma kapatır; açık pencereye çizilir', () => {
    const src = read('src/components/ui/Terim.tsx');
    expect(src).toContain('aria-describedby={open ? id : undefined}');
    expect(src).toContain('role="tooltip"');
    expect(src).toContain("tur: 'disari-dokunma'");
    expect(src).toContain("e.key !== 'Escape'");
    expect(src).toContain("tur: 'kaydirma'");
    expect(src).toContain('[role="dialog"]');
    // Esc balonu kapatırken içinde durulan pencereyi (Modal, window dinleyicisi) kapatmaz: yakalama aşaması + olay durdurma
    expect(src).toMatch(/if \(e\.key !== 'Escape'\) return;\s*e\.stopPropagation\(\);/);
    expect(src).toContain("document.addEventListener('keydown', onKey, true);");
    expect(src).toContain("document.removeEventListener('keydown', onKey, true);");
    // Kaydırma yalnız sözcük görünümden çıkınca kapatır (odak kaydırması klavye kullanıcısının balonunu kapatmaz)
    expect(src).toContain('kaydirmaSonrasiAcikMi(r, window.innerHeight)');
    expect(src).toContain('createPortal');
    // Koyu ve açık tema: balon belirteçle boyanır, sabit renk yok
    expect(src).toContain('bg-ink');
    expect(src).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });

  it('SurumEtiketi buildLabel ile aynı metin, yalnız "derleme" sözcüğü işaretli', () => {
    const m = html(createElement(SurumEtiketi, { surum: '0.2.0', build: 1763754120 }));
    expect(duzMetin(m)).toMatch(/^Sürüm 0\.2\.0 · .+ derlemesi$/);
    expect(m).toContain('data-terim="derleme"');
    const eski = html(createElement(SurumEtiketi, { surum: '0.1.0', build: 412 }));
    expect(duzMetin(eski)).toBe('Sürüm 0.1.0 · derleme 412');
    expect(html(createElement(SurumEtiketi, { surum: null, build: null }))).toBe('Sürüm bilinmiyor');
  });
});

describe('terim-core: açılış ve yerleşim', () => {
  const dizi = (basla: boolean, olaylar: TerimOlay[]) => olaylar.reduce((a, o) => terimAcikMi(a, o), basla);
  it('bilgisayar: yalnız fare üzerine gelince açar, çıkınca kapatır; dokunmatik üzerine gelme açmaz', () => {
    expect(dizi(false, [{ tur: 'giris', pointer: 'mouse' }])).toBe(true);
    expect(dizi(true, [{ tur: 'cikis', pointer: 'mouse' }])).toBe(false);
    expect(dizi(false, [{ tur: 'giris', pointer: 'touch' }])).toBe(false);
    expect(dizi(true, [{ tur: 'cikis', pointer: 'touch' }])).toBe(true);
  });
  it('dokunmatik: dokununca açar, yine dokununca kapatır; fare tıklaması açık tutar', () => {
    expect(dizi(false, [{ tur: 'tikla', pointer: 'touch' }])).toBe(true);
    expect(dizi(false, [{ tur: 'tikla', pointer: 'touch' }, { tur: 'tikla', pointer: 'touch' }])).toBe(false);
    expect(dizi(true, [{ tur: 'tikla', pointer: 'mouse' }])).toBe(true);
  });
  it('klavye: görünür odak açar, Enter ve Boşluk aç/kapar, Esc ve odak kaybı kapatır', () => {
    expect(dizi(false, [{ tur: 'odak', gorunurOdak: true }])).toBe(true);
    expect(dizi(false, [{ tur: 'odak', gorunurOdak: false }])).toBe(false);
    expect(dizi(true, [{ tur: 'tus', tus: 'Enter' }])).toBe(false);
    expect(dizi(false, [{ tur: 'tus', tus: ' ' }])).toBe(true);
    expect(dizi(true, [{ tur: 'tus', tus: 'Escape' }])).toBe(false);
    expect(dizi(true, [{ tur: 'tus', tus: 'a' }])).toBe(true);
    expect(dizi(true, [{ tur: 'odak-kaybi' }])).toBe(false);
  });
  it('dışarı dokunma, kaydırma ve boyutlandırma kapatır', () => {
    for (const tur of ['disari-dokunma', 'kaydirma', 'boyutlandirma'] as const) expect(dizi(true, [{ tur }]), tur).toBe(false);
  });
  it('kaydırma: sözcük görünümde kalıyorsa balon açık kalıp izler, görünümden çıkınca kapanır', () => {
    expect(kaydirmaSonrasiAcikMi({ top: 300, bottom: 320 }, 800)).toBe(true);
    expect(kaydirmaSonrasiAcikMi({ top: 790, bottom: 810 }, 800)).toBe(true); // kısmen görünür
    expect(kaydirmaSonrasiAcikMi({ top: -30, bottom: -10 }, 800)).toBe(false);
    expect(kaydirmaSonrasiAcikMi({ top: 800, bottom: 820 }, 800)).toBe(false);
  });
  it('balon sözcüğün üstüne ortalanır; üstte yer yoksa alta; dar ekranda kenardan taşmaz', () => {
    const ust = balonKonumu({ left: 400, top: 500, width: 80, bottom: 520 }, 1200);
    expect(ust).toEqual({ x: 440, y: 500 - ARA_PX, below: false });
    const alt = balonKonumu({ left: 400, top: UST_YER_PX - 1, width: 80, bottom: 120 }, 1200);
    expect(alt.below).toBe(true);
    expect(alt.y).toBe(120 + ARA_PX);
    // 390 px ekranda sol kenardaki sözcük: balonun sol kenarı en az 12 px içeride
    const dar = balonKonumu({ left: 4, top: 300, width: 60, bottom: 320 }, 390);
    const yari = Math.min(BALON_GENISLIK_PX / 2, 390 * 0.4);
    expect(dar.x - yari).toBeGreaterThanOrEqual(KENAR_PX - 0.001);
    const sag = balonKonumu({ left: 380, top: 300, width: 60, bottom: 320 }, 390);
    expect(sag.x + yari).toBeLessThanOrEqual(390 - KENAR_PX + 0.001);
  });
});

describe('ekranlar aynı sözlükten okur', () => {
  it('kullanılan her <Terim ad="…"> sözlükte var', () => {
    const bulunan = new Set<string>();
    for (const f of files('src')) for (const m of read(f).matchAll(/<Terim\b[^>]*\bad="([^"]+)"/g)) bulunan.add(m[1]!);
    expect(bulunan.size).toBeGreaterThanOrEqual(12);
    for (const ad of bulunan) expect(terimTanimi(ad), ad).not.toBeNull();
  });

  it('kapsamdaki ekranlar terimi işaretliyor: menü kaynağı, kasa, gün sonu, cihaz, güncelleme', () => {
    const beklenen: [string, string][] = [
      ['src/pages/admin/IntegrationAdmin.tsx', 'geçiş dönemi'],
      ['src/pages/admin/IntegrationAdmin.tsx', 'engel'],
      ['src/pages/admin/IntegrationAdmin.tsx', 'eşleşen'],
      ['src/pages/cash/CashCount.tsx', 'kör sayım'],
      ['src/pages/cash/CashCount.tsx', 'vardiya devri'],
      ['src/pages/cash/CashPage.tsx', 'kör kasa'],
      ['src/pages/cash/ZView.tsx', 'z no'],
      ['src/pages/cash/DayCloseSummary.tsx', 'z raporu'],
      ['src/pages/DevicePage.tsx', 'ÖKC'],
      ['src/pages/MerkezPage.tsx', 'sürüm sabitleme'],
      ['src/pages/kontrol/SurumBolumu.tsx', 'sürüm sabitleme'],
      ['src/components/admin/UpdateCard.tsx', 'güncelleme kanalı'],
      ['src/pages/admin/PaymentsAdmin.tsx', 'komisyon kanalı'],
      ['src/pages/admin/NetworkAdmin.tsx', 'anahtar'],
      ['src/components/ui/SurumEtiketi.tsx', 'derleme'],
    ];
    for (const [f, ad] of beklenen) expect(read(f), `${f}: ${ad}`).toMatch(new RegExp(`(?:ad="|terim: ')${ad}["']`));
  });

  it('sayfa başlığının açıklamasında (telefonda 2-3 satırda kesilir) terim ilk satırda: kesik kalan satırdaki düğmeye ulaşılamaz', () => {
    for (const f of files('src')) {
      for (const m of read(f).matchAll(/\b(?:description|subtitle)=\{<>([\s\S]*?)<\/>\}/g)) {
        const govde = m[1]!;
        const i = govde.indexOf('<Terim');
        if (i >= 0) expect(i, `${f}: ${govde.slice(0, 60)}`).toBeLessThanOrEqual(45);
      }
    }
  });

  it('Yardım sayfası Terimler bölümünü sözlükten çizer', () => {
    const yardim = read('src/pages/HelpPage.tsx');
    expect(yardim).toContain("from '@shared/terimler'");
    expect(yardim).toContain('terimlerBolumlu(dil)');
    expect(yardim).toContain("title={t('yardim.terimler')}");
  });

  it('sık sorulan sorular aynı sözcüklere uyar: devir, vardiya devri, kör kasa açıklamalı', () => {
    const hepsi = new Set<string>();
    for (const perms of Object.values(ROLE_DEFAULTS)) for (const tips of [false, true]) for (const i of faqFor({ can: (p) => perms.includes(p), tips, bar: true })) hepsi.add(i.answer);
    const metin = [...hepsi].join('\n');
    expect(metin).toContain('devri (kapanış nakdinin ertesi güne aktarılması)');
    expect(metin).toContain('vardiya devri');
    expect(metin).toContain('kör kasa açık (kasa rakamlarını görmeden sayarsınız)');
    expect(metin).not.toMatch(/Karma|karma kip/);
  });
});
