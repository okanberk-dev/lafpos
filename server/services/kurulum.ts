import { kapiAcik } from '@shared/profil-ekranlari';
import { kasaProfili } from '../lib/profil';
import { isNotNull } from 'drizzle-orm';
import { db, schema } from '../db/client';
import { DEMO_USERS } from '../db/seed';
import { hashPin } from '../lib/auth';
import { getSettings, getSyncState, setSyncState } from '../lib/settings';
import { TEST_PRINT_KEY } from '../lib/yazici';
import { pavoProvider } from '../okc/providers/pavo';
import { kablo } from '../okc/token-kablo';
import { siteLinked } from '../sync/laffogato-link';

/**
 * Karşılama sihirbazı (Yönetim › Genel bakış): yeni kurulumun adımları ve her birinin durumu, veritabanından. Kart
 * bütün adımlar bitince ya da patron "Gizle" deyince kaybolur. Adım tamamlanmış sayılır:
 * - menü: siteden gelmiş en az bir ürün (site bağı olmayan kasada menüde gizli olmayan bir ürün); masa: en az bir masa (oda hariç); personel: örnek PIN'le açık hesap kalmadı
 *   ve patrondan başka biri var; fiş: en az bir hesap ya da deneme fişi yazdırıldı (Ayarlar ve yedek › Fiş yazıcısı,
 *   Yazarkasa POS › Kurulumu yap); yazarkasa: Pavo seçili ve eşleşti, ya da Token kablolu seçili ve kurulu (cihaz şu an
 *   bağlı ya da son "Kurulumu yap" tamamlandı; yazarkasa kullanılmıyorsa "Kapalı" seçilince geçilir); deneme satışı:
 *   kapanmış bir adisyon; gerçek kullanım: başlangıç yazıldı (`liveSince`)
 */
export interface SetupStep {
  key: 'menu' | 'masa' | 'personel' | 'fis' | 'pavo' | 'deneme' | 'gercek';
  title: string;
  detail: string;
  done: boolean;
  to: string;
}

export function setupSteps(): { steps: SetupStep[]; hidden: boolean } {
  const s = getSettings();
  const fromSite = db.select({ id: schema.products.id }).from(schema.products).where(isNotNull(schema.products.siteMenuId)).all().length;
  const menu = db.select({ hidden: schema.products.hidden }).from(schema.products).all().filter((p) => !p.hidden).length;
  const tables = db.select({ kind: schema.tables.kind }).from(schema.tables).all().filter((t) => t.kind !== 'oda').length;
  const users = db.select({ pinHash: schema.users.pinHash, active: schema.users.active, role: schema.users.role }).from(schema.users).all().filter((u) => u.active);
  const sample = new Set(DEMO_USERS.map((u) => hashPin(u.pin)));
  const withSample = users.filter((u) => sample.has(u.pinHash)).length;
  const billPrinted = db.select({ id: schema.orders.id }).from(schema.orders).where(isNotNull(schema.orders.billPrintedAt)).limit(1).all().length > 0;
  const testPrinted = getSyncState<{ at: number }>(TEST_PRINT_KEY)?.at != null;
  const sales = db.select({ status: schema.orders.status, source: schema.orders.source }).from(schema.orders).all().some((o) => o.status === 'kapali' && o.source === 'pos');
  const pavoPaired = s.okcProvider === 'pavo' && (pavoProvider.status() as { paired?: boolean }).paired === true;
  // Token kablolu kurulu ve çalışır: cihaz şu an bağlı ya da son "Kurulumu yap" tamamlandı (kablo gece çıkarılınca adım
  // geri düşmesin)
  const kabloReady = s.okcProvider === 'tokenkablo' && (kablo.connected || getSyncState<{ ok: boolean | null }>(TOKEN_SETUP_KEY)?.ok === true);
  const steps: SetupStep[] = [
    // Site bağı olmayan kasada (DS-2) menü Asil yönetim panelinden ya da kasada eklenir: adım menüde ürün olunca biter
    siteLinked() || fromSite
      ? { key: 'menu', title: 'Menü siteden geldi', detail: fromSite ? `${fromSite} ürün siteden` : 'Site bağlanınca menü ve fiyatlar kendiliğinden gelir', done: fromSite > 0, to: '/yonetim/menu' }
      : { key: 'menu', title: 'Menü', detail: menu ? `${menu} ürün` : 'Ürünler Asil yönetim panelinden gelir ya da Yönetim › Ürünler’de eklenir', done: menu > 0, to: '/yonetim/menu' },
    { key: 'masa', title: 'Masa planı', detail: tables ? `${tables} masa` : 'Bölümleri ve masaları ekleyin', done: tables > 0, to: '/yonetim/masa-plani' },
    {
      key: 'personel',
      title: 'Personel ve PIN’ler',
      detail: withSample ? `${withSample} hesap hâlâ örnek PIN’le` : `${users.length} kişi`,
      done: withSample === 0 && users.length > 1,
      to: '/yonetim/personel',
    },
    {
      key: 'fis',
      title: 'Fiş yazdırma',
      detail: billPrinted ? 'Hesap yazdırıldı' : testPrinted ? 'Deneme fişi yazdırıldı' : 'Bir adisyonda Hesap yazdır ile ya da Ayarlar ve yedek › Fiş yazıcısı’ndan deneyin',
      done: billPrinted || testPrinted,
      to: '/masalar',
    },
    {
      // Anahtar eski adıyla kalır (arayüz ve testler); adım Pavo ve Token kablolunun ikisini de tanır
      key: 'pavo',
      title: 'Yazarkasa',
      detail:
        s.okcProvider === 'kapali'
          ? 'Kullanılmıyor'
          : pavoPaired
            ? 'Pavo eşleşti'
            : kabloReady
              ? `Token kablolu kuruldu${kablo.connected && kablo.state.model ? ` · ${kablo.state.model}` : ''}`
              : s.okcProvider === 'pavo'
                ? 'Yazarkasa POS › Pavo › Eşleştir'
                : 'Yazarkasa POS › Kurulumu yap',
      done: s.okcProvider === 'kapali' || pavoPaired || kabloReady,
      to: '/yonetim/yazarkasa',
    },
    { key: 'deneme', title: 'Deneme satışı', detail: sales ? 'Satış yapıldı' : 'Küçük bir satış yapıp ödemesini alın', done: sales, to: '/' },
    {
      key: 'gercek',
      title: 'Gerçek kullanıma başla',
      // Yalnız "Denemeyi bitir" ya da "Geçişi tamamla" başlatır (`liveSince`); deneme modunun kapanması yetmez
      detail: s.liveSince != null ? 'Başladı' : s.demoMode ? 'Ayarlar ve yedek › Denemeyi bitir' : 'Ayarlar ve yedek › Geçişi tamamla',
      done: s.liveSince != null,
      to: '/yonetim/ayarlar',
    },
  ];
  // Şube profilinin kapısı kapalı adım (mağazada masa planı, Türkiye dışında yazarkasa; KP-12) yok; fiş adımı masasız
  // kasada tezgâh satışına götürür. Profil varsayılansa liste bugünkü gibi
  const p = kasaProfili();
  const gorunur = steps
    .filter((st) => (st.key !== 'masa' || kapiAcik('masa', p)) && (st.key !== 'pavo' || kapiAcik('yazarkasa', p)))
    .map((st) => (st.key === 'fis' && !kapiAcik('masa', p) ? { ...st, to: '/satis' } : st));
  return { steps: gorunur, hidden: getSyncState<boolean>(HIDDEN) === true };
}

const HIDDEN = 'kurulum.gizli';
/** Token kablolu "Kurulumu yap"ın son koşusu (okc/token-kablo-servis.ts `SETUP_KEY`) */
const TOKEN_SETUP_KEY = 'tokenkablo.kurulum';
/** Patron kartı gizler ya da yeniden açar */
export const setSetupHidden = (hidden: boolean) => setSyncState(HIDDEN, hidden);
