import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { asilposDemo } from './demo/vite-plugin';
import { ESKI_ENV_ONEKI } from './shared/eski-adlar';
import { KIMLIK_DOSYALARI, SITESIZ_KIMLIK_ISARETI, SITESIZ_KIMLIK_KLASORU } from './shared/kimlik';
import { posEnv } from './shared/pos-env';
import { ASILPOS_ISARET, ASILPOS_KARO } from './src/lib/imza';

const API_PORT = Number(posEnv(process.env, 'PORT') ?? 4000);

/**
 * Açılış ekranı ilk karede (DESIGN.md §3 "Açılış ekranı"): derlenen biçem dosyası sayfanın çizimini bekletmez. Açılış
 * ekranı index.html'in kendi satır içi biçemiyle çizilir; uygulamanın biçemi önden yüklenir, yüklenince uygulanır.
 * React bu arada ekranın altında çizer, açılış ekranı biçem yerine oturmadan kalkmaz (src/lib/acilis.ts bicemHazir).
 * Biçem yüklenemezse index.html'in betiği "AsilPOS açılamadı" ve Yeniden dene gösterir
 */
export function acilisBicemi(): Plugin {
  return {
    name: 'asilpos-acilis-bicemi',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/<link rel="stylesheet"( crossorigin)? href="([^"]+\.css)">/g, `<link rel="preload" as="style"$1 href="$2" onload="this.onload=null;this.rel='stylesheet'">`),
    },
  };
}

/** Uzaktan derlemesi mi: src/lib/remote.ts `REMOTE` ile aynı kural (yeni ad, eski ad, tarayıcı demosunda kapalı) */
export function uzaktanDerlemesi(env: Record<string, string | undefined>, mode: string): boolean {
  return (env.VITE_ASILPOS_UZAKTAN ?? env[`VITE_${ESKI_ENV_ONEKI}UZAKTAN`]) === '1' && mode !== 'demo';
}

/**
 * Uzaktan bayrağı derleme anında sabit (10 Aralık 2026, kasa hız ölçümü): src/lib/remote.ts eski adı
 * `import.meta.env[...]` ile okur, derleyici bunu çözemez; `REMOTE` sabit olmadığından Uzaktan'ın girişi, Kontrol ve
 * şube seçici kasanın açılış betiğine giriyordu. Yeni adın değeri burada `uzaktanDerlemesi` ile yazılır ('1' ya da '0'):
 * `??` eski ada bakmaz, `REMOTE` sabit olur, kullanılmayan taraf derlemeden düşer. Kural aynı kalır
 */
export function uzaktanSabiti(env: Record<string, string | undefined>, mode: string): Record<string, string> {
  return { 'import.meta.env.VITE_ASILPOS_UZAKTAN': JSON.stringify(uzaktanDerlemesi(env, mode) ? '1' : '0') };
}

/**
 * Sekmenin kendi sürümü ve commit'i: uyarının "Kopyala" metnine yazılır (src/lib/uyari-baglami.ts). Sunucunun sürümü
 * değildir: güncellemeden sonra açık kalan eski sekme eski sürümünü söyler. Commit bilinmiyorsa (git yok) boş kalır, ekranda
 * yalnız sürüm yazar
 */
export function surumSabiti(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const surum = (JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8')) as { version?: string }).version ?? '';
  let commit = env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA || '';
  if (!commit) {
    try {
      commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
    } catch {
      // Kurulum paketinden derlemede git yok
    }
  }
  return {
    'import.meta.env.VITE_ASILPOS_SURUM': JSON.stringify(surum),
    'import.meta.env.VITE_ASILPOS_COMMIT': JSON.stringify(/^[0-9a-f]{7,40}$/.test(commit) ? commit.slice(0, 7) : ''),
  };
}

const surumYaz = (): Plugin => ({ name: 'asilpos-sekme-surumu', config: () => ({ define: surumSabiti() }) });

/** Açılış ekranında AsilPOS işaretinin bir katmanı: gövde noktaları harflerin, turuncu çizgi çekirdeğin yerinde */
function isaretKatmani(sinif: string): string {
  const cizgi = sinif === 'acilis-cekirdek';
  const noktalar = ASILPOS_ISARET.filter((n) => !!n[2] === cizgi).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${ASILPOS_KARO.r}" />`);
  return `<svg class="${sinif}" viewBox="0 0 ${ASILPOS_KARO.kare} ${ASILPOS_KARO.kare}" fill="${cizgi ? ASILPOS_KARO.cizgi : ASILPOS_KARO.nokta}" focusable="false">${noktalar.join('')}</svg>`;
}

/**
 * AsilPOS karosunun açılış biçemi, index.html'in biçeminin sonuna eklenir: karo asilpos.com'un uygulama simgesi
 * (`AsilPosKaro`: gece zemini, ince açık çizgi), işaret kare ve karonun %62'si. İnce çizgi kenarlıkla çizilir: gölge
 * listesindeki `--a-golge` gecede `none` olur, liste geçersiz kalır ve çizgi de düşerdi; gece karosu gece zemininde bu
 * çizgiyle görünür. Uzaktan ve sitesiz kasa aynı kuralları yazar, yalnız baştaki yorum satırı ayrı
 */
const asilposAcilisBicemi = (kim: string, islev: string) => `      /* ${kim}: karo asilpos.com'un uygulama simgesi, işaret kare (vite.config.ts ${islev}) */
      .acilis-marka {
        border: 1px solid rgb(255 255 255 / 0.1);
        background: ${ASILPOS_KARO.zemin};
        box-shadow: var(--a-golge);
      }
      .acilis-harf,
      .acilis-cekirdek {
        width: calc(var(--karo) * 0.62);
        height: calc(var(--karo) * 0.62);
      }
`;
/** Uzaktan'ın açılış biçemi */
export const UZAKTAN_ACILIS_BICEMI = asilposAcilisBicemi('AsilPOS Uzaktan', 'uzaktanAcilisi');
/** Sitesiz kasanın açılış biçemi (Uzaktan'ınkiyle aynı kurallar) */
export const SITESIZ_ACILIS_BICEMI = asilposAcilisBicemi('Sitesiz kasa', 'sitesizAcilisi');

/**
 * Açılış ekranının karosunu AsilPOS işaretine çevirir ve biçemi ekler (Uzaktan ve sitesiz kasa). Aranan yapı
 * bulunamazsa derleme durur: AsilPOS kimliği sessizce kasanınkiyle çıkmaz
 */
function asilposKarosu(html: string, bicem: string, islev: string): string {
  let katman = 0;
  const cikti = html.replace(/<svg class="(acilis-harf|acilis-cekirdek)"[^>]*>[\s\S]*?<\/svg>/g, (_, sinif: string) => {
    katman++;
    return isaretKatmani(sinif);
  });
  const yer = /^[ \t]*<\/style>/m.exec(cikti);
  if (katman !== 2 || !yer) throw new Error(`index.html'de açılış ekranının karosu ya da biçemi bulunamadı (vite.config.ts ${islev})`);
  return cikti.slice(0, yer.index) + bicem + cikti.slice(yer.index);
}

/**
 * index.html'in açılış ekranını Uzaktan'ın kimliğine çevirir: karodaki L'Af harfleri ve çekirdeği yerine AsilPOS işareti
 * (noktalar `ASILPOS_ISARET`; turuncu çizgi çekirdeğin katmanında, açılışta o yerine düşer) ve kare işaretin biçemi.
 * Sayfanın gerisi aynen kalır. Aranan yapı bulunamazsa derleme durur: Uzaktan sessizce kasanın kimliğiyle çıkmaz.
 * React'teki eş aynı katmanları çizer (src/components/Acilis.tsx; tests/uzaktan-kimlik.test.ts ikisini karşılaştırır)
 */
export function uzaktanAcilisi(html: string): string {
  return asilposKarosu(html, UZAKTAN_ACILIS_BICEMI, 'uzaktanAcilisi');
}

/**
 * AsilPOS kimlik dosyalarının kaynağı (public/ dışında: kasanın adreslerine yalnız Uzaktan derlemesinde yazılır; kasa
 * derlemesi simgeleri sitesiz kasanın klasörüne kopyalar, `sitesizKimligi`)
 */
export const UZAKTAN_KIMLIK_KLASORU = 'public-uzaktan';
/**
 * Uzaktan çıktısında kasanınkilerin (public/) yerini alan dosyalar, aynı adreslerde: ana ekrana eklenmiş Uzaktan aynı
 * uygulama kalır, public/sw.js değişmeden bildirim simgesi de AsilPOS olur. Simgeleri scripts/uzaktan-simge.mjs üretir
 */
export const UZAKTAN_KIMLIK_DOSYALARI = KIMLIK_DOSYALARI;
const KIMLIK_TURLERI: Record<string, string> = { '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

/** Etiketin harf ana hatları (shared/etiket-yazi.ts) arayüzün paketine de girer; küçültme bildirimi sildiği için lisansı yanında durur */
export function yaziLisansi(): Plugin {
  let root = '';
  return {
    name: 'asilpos-yazi-lisansi',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'lisanslar/Inter-OFL.txt', source: readFileSync(join(root, 'shared/etiket-yazi.OFL.txt'), 'utf8') });
    },
  };
}

/** Kimlik dosyalarını çıktı klasörüne yazar (kasanınkilerin üstüne); eksik dosya derlemeyi durdurur */
export function uzaktanKimliginiKopyala(kaynak: string, hedef: string): void {
  for (const dosya of UZAKTAN_KIMLIK_DOSYALARI) {
    mkdirSync(dirname(join(hedef, dosya)), { recursive: true });
    copyFileSync(join(kaynak, dosya), join(hedef, dosya));
  }
}

/**
 * AsilPOS Uzaktan'ın kimliği (30 Kasım 2026; DESIGN.md §3 "Açılış ekranı", docs/07-UZAKTAN-ERISIM.md §4): kasa ile
 * Uzaktan aynı index.html'den ve aynı public/ klasöründen derlenir. Siteye bağlı kasada açılış ekranı, simge ve manifest
 * işletmenin markasıdır (L'Af); Uzaktan ürünün kendi yüzüdür (AsilPOS), sitesiz kasa da (`sitesizKimligi`). Kaynak
 * dosyalar kasanın hâliyle kalır, fark yalnız Uzaktan derlemesinin çıktısında yapılır: açılış ekranının karosu
 * (`uzaktanAcilisi`) ve kimlik dosyaları (public-uzaktan/).
 * Kasa derlemelerinde (npm run build, Windows paketi, güncelleme kanalı) ve tarayıcı demosunda hiçbir şey yapmaz
 */
export function uzaktanKimligi(): Plugin {
  let etkin = false;
  let kaynak = '';
  let cikti = '';
  let bildir = (_: string) => {};
  return {
    name: 'asilpos-uzaktan-kimligi',
    configResolved(config) {
      // config.env arayüzün import.meta.env'idir: eklenti tam olarak REMOTE'un açık olduğu derlemede çalışır
      etkin = uzaktanDerlemesi(config.env, config.mode);
      kaynak = join(config.root, UZAKTAN_KIMLIK_KLASORU);
      cikti = resolve(config.root, config.build.outDir);
      bildir = (m) => config.logger.info(m);
    },
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => (etkin ? uzaktanAcilisi(html) : html),
    },
    // Paket yazıldıktan sonra: Vite public/'i paketi yazmadan önce kopyalar, AsilPOS dosyaları onların üstüne yazılır
    writeBundle(options) {
      if (!etkin) return;
      uzaktanKimliginiKopyala(kaynak, options.dir ?? cikti);
      // Derleme günlüğünde (Vercel) kimliğin yazıldığı görünsün
      bildir(`AsilPOS Uzaktan kimliği: açılış ekranı, simge ve manifest (${UZAKTAN_KIMLIK_KLASORU}/, ${UZAKTAN_KIMLIK_DOSYALARI.length} dosya)`);
    },
    // Geliştirmede (bayrakla açılan vite) aynı adresler: public/'ten önce yanıtlanır
    configureServer(server) {
      if (!etkin) return;
      server.middlewares.use((req, res, next) => {
        const dosya = (req.url ?? '').split('?')[0]!.slice(1);
        if (!(UZAKTAN_KIMLIK_DOSYALARI as readonly string[]).includes(dosya)) return next();
        res.setHeader('content-type', KIMLIK_TURLERI[extname(dosya)] ?? 'application/octet-stream');
        res.setHeader('cache-control', 'no-cache');
        res.end(readFileSync(join(kaynak, dosya)));
      });
    },
  };
}

/**
 * Sitesiz kasanın açılış sayfası (KS32): karo AsilPOS işareti ve kare işaretin biçemi (Uzaktan'ınkiyle aynı katmanlar),
 * `<html>`'de `data-kimlik` işareti (React'teki eş karoyu buna göre çizer, src/components/Acilis.tsx). Sayfanın gerisi
 * (betikler, biçem bağlantıları) derlenen index.html'in aynısı: sunucunun sürüm denetimi aynı ana betiği görür
 */
export function sitesizAcilisi(html: string): string {
  const cikti = asilposKarosu(html, SITESIZ_ACILIS_BICEMI, 'sitesizAcilisi');
  let isaret = 0;
  const sonuc = cikti.replace(/^<html\b([^>]*)>/m, (_, oz: string) => {
    isaret++;
    return `<html${oz} data-kimlik="${SITESIZ_KIMLIK_ISARETI}">`;
  });
  if (isaret !== 1 || /data-kimlik=/.test(cikti)) throw new Error("index.html'de <html> etiketi bulunamadı (vite.config.ts sitesizAcilisi)");
  return sonuc;
}

/**
 * Sitesiz kasanın manifest'i: kasanınkinin aynısı (kimlik, kapsam, görünüm, renkler, simge adresleri), yalnız adı ve
 * açıklaması AsilPOS. Ana ekrana eklenen kasa aynı uygulama kalır; işletmenin adı geçmez
 */
export function sitesizManifesti(kasaManifesti: string): string {
  const m = JSON.parse(kasaManifesti) as Record<string, unknown>;
  return `${JSON.stringify({ ...m, name: 'AsilPOS', description: 'AsilPOS satış noktası' }, null, 2)}\n`;
}

/**
 * Sitesiz kasanın kimliği (KS32; docs/KALANLAR.md §4): siteye bağlı olmayan kasa (mağaza, Türkiye dışındaki şube)
 * açılışta, sekmede ve ana ekrana eklenen uygulamada işletmenin markası (L'Af) yerine AsilPOS'u gösterir. Kasa derlemesi
 * (npm run build, Windows paketi, güncelleme kanalı) dist/web/asilpos-kimligi/ klasörüne açılış sayfasını
 * (`sitesizAcilisi`), manifest'i (`sitesizManifesti`) ve public-uzaktan/'ın AsilPOS simgelerini yazar; kasanın kendi
 * dosyaları ve index.html değişmez. Hangisinin verileceğine kasa sunucusu şubenin site bağına göre karar verir
 * (server/app.ts). Uzaktan derlemesinde ve tarayıcı demosunda hiçbir şey yapmaz
 */
export function sitesizKimligi(): Plugin {
  let etkin = false;
  let root = '';
  let cikti = '';
  let bildir = (_: string) => {};
  return {
    name: 'asilpos-sitesiz-kimligi',
    apply: 'build',
    configResolved(config) {
      etkin = config.mode !== 'demo' && !uzaktanDerlemesi(config.env, config.mode);
      root = config.root;
      cikti = resolve(config.root, config.build.outDir);
      bildir = (m) => config.logger.info(m);
    },
    writeBundle(options, bundle) {
      if (!etkin) return;
      const sayfa = bundle['index.html'];
      if (!sayfa || sayfa.type !== 'asset') throw new Error('derlemede index.html yok (vite.config.ts sitesizKimligi)');
      const hedef = join(options.dir ?? cikti, SITESIZ_KIMLIK_KLASORU);
      mkdirSync(hedef, { recursive: true });
      for (const dosya of KIMLIK_DOSYALARI) {
        if (dosya === 'manifest.webmanifest') continue;
        mkdirSync(dirname(join(hedef, dosya)), { recursive: true });
        copyFileSync(join(root, UZAKTAN_KIMLIK_KLASORU, dosya), join(hedef, dosya));
      }
      writeFileSync(join(hedef, 'manifest.webmanifest'), sitesizManifesti(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8')));
      writeFileSync(join(hedef, 'index.html'), sitesizAcilisi(String(sayfa.source)));
      bildir(`Sitesiz kasanın kimliği: açılış sayfası, simge ve manifest (${SITESIZ_KIMLIK_KLASORU}/, ${KIMLIK_DOSYALARI.length + 1} dosya)`);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Tarayıcı demosu (docs/DEMO.md): sunucu da pakete girer, /demo altında yayınlanır
  const demo = mode === 'demo';
  return {
    base: demo ? '/demo/' : '/',
    define: uzaktanSabiti(loadEnv(mode, process.cwd(), 'VITE_'), mode),
    plugins: [react(), tailwindcss(), surumYaz(), yaziLisansi(), asilposDemo({ server: demo, builtins: demo }), sitesizKimligi(), acilisBicemi(), uzaktanKimligi()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
      },
    },
    server: {
      host: true,
      port: 5173,
      proxy: {
        '/api': { target: `http://localhost:${API_PORT}` },
        '/uploads': { target: `http://localhost:${API_PORT}` },
      },
    },
    build: {
      outDir: demo ? 'dist/web/demo' : 'dist/web',
      emptyOutDir: true,
      chunkSizeWarningLimit: 1200,
    },
  };
});
