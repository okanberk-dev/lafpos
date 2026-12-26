import { createContext, createElement, Fragment, isValidElement, type ReactNode, useCallback, useContext, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { cevir, type Degerler, type Dil, type DilAnahtari, dilEtiketi, etkinDiliKur, gecerliDil, VARSAYILAN_DIL } from '@shared/dil';
import type { SubeProfili } from '@shared/profil';
import { fmtDateLong, fmtDateShort } from '@shared/time';
import { getToken } from './api';
import { ekranProfili, REMOTE, storedShop } from './remote';
import { onSessionEnd } from './sessionEnd';
import { readLocalPref, removeLocalPref, writeLocalPref } from './tercih';

export { buyuk, kucuk, t, type Dil, type DilAnahtari } from '@shared/dil';

/** Cihaz tercihinin anahtarı (`asilpos.pref.dil`; tema ve bar teması gibi bu cihazda saklanır) */
export const DIL_PREF = 'dil';

/**
 * Son bilinen şube dilinin anahtarı (`asilpos.pref.subeDili`): şube profilinin dili (KS04), cihazın seçimi değil. Yalnız
 * şubenin dili Türkçe değilse yazılır; profilsiz kasada (Tuzla, Marina) hiç yazılmaz. Tarayıcı demosu aynı adreste
 * açılabildiği için kendi anahtarında (src/lib/api.ts TOKEN_KEY gibi): demonun şubesi kasanınkini ezmez
 */
export const SUBE_DILI_PREF = import.meta.env.MODE === 'demo' ? 'demo.subeDili' : 'subeDili';

/**
 * Giriş ekranındaki TR | EN'in anahtarı (`asilpos.pref.girisDili`): yalnız oturum yokken okunur. Ortak tablette düğmeyi
 * kullanan kişinin seçimi sonraki kişinin oturumuna ve hesabına geçmez; kilitlenen ekran yine o dilde bekler
 */
export const GIRIS_DILI_PREF = 'girisDili';

/**
 * AsilPOS Uzaktan'ın giriş sayfasındaki TR | EN'in anahtarı (`asilpos.pref.uzaktanDil`): kasanınkinden ayrı (aynı adreste
 * demo da açılabilir). Kişisi olan (üye) oturumda okunmaz; ortak parolada kişi yoktur, oturumda da bu geçer
 */
export const UZAKTAN_DIL_PREF = 'uzaktanDil';

const kayitliDil = (anahtar: string): Dil | null => {
  const v = readLocalPref<unknown>(anahtar, null);
  return gecerliDil(v) ? v : null;
};

/** Cihazda seçilen dil; seçim yoksa (ya da bozuksa) null */
const seciliDil = () => kayitliDil(DIL_PREF);

/**
 * Cihazın bu sayfadaki seçimi (`setDil`, ya da açılışta okunan). Seçim yerel depoya yazılamazsa (özel pencere, dolu depo)
 * bellekte kalır; şubenin dili onu oturum boyunca ezmesin diye `subeDiliniKur` buna da bakar
 */
let bellektekiSecim: Dil | null = null;

/** Oturumdaki kişinin kendi dili uygulandı: şubenin ve cihazın dili ekranı değiştirmez */
let kisiVar = false;

/** Oturum açık mı: kapalıyken giriş ekranının dili geçer */
let oturumVar = false;

/** Giriş ekranındaki düğmeyle bu girişte seçilen dil; girişte bir kez okunur, oturum kapanınca silinir */
let akistaSecilen: Dil | null = null;

/**
 * Cihazda seçim yoksa dil: şubenin dili (KS04; şube profilinin `dil`'i). Giriş ekranı onu GET /auth/users yanıtından,
 * girişten sonra ekran açılış verisinin profilinden öğrenir (`subeDiliniKur`); bu cihazda saklanan son bilinen değer
 * okunur, sunucuya ulaşılamayan açılış da o dilde olur. Hiç gelmediyse Türkçe
 */
export function varsayilanDil(): Dil {
  if (REMOTE) return VARSAYILAN_DIL;
  const v = readLocalPref<unknown>(SUBE_DILI_PREF, null);
  return gecerliDil(v) ? v : VARSAYILAN_DIL;
}

/**
 * Bu cihazın dili: kayıtlı ve geçerli tercih, yoksa varsayılan. AsilPOS Uzaktan Türkçe açılır: cihazın seçimi orada yok
 * sayılır (dil seçimi kasanın; aynı adreste açılan demonun seçimi oraya taşınmaz), dili seçili şubenin açılış verisi
 * kurar (`uzaktanDiliniKur`)
 */
export function dilOku(): Dil {
  if (REMOTE) return VARSAYILAN_DIL;
  return seciliDil() ?? bellektekiSecim ?? varsayilanDil();
}

/** Oturum yokken kasanın dili: giriş ekranında seçilen, yoksa cihazınki */
const oturumsuzDil = (): Dil => akistaSecilen ?? kayitliDil(GIRIS_DILI_PREF) ?? dilOku();

function ekranaUygula(dil: Dil) {
  dilUygula(dil);
  useDil.setState({ dil });
}

/** AsilPOS Uzaktan: üyenin hesabındaki dil ve seçili mağaza şubesinin dili; ikisi de yalnız bellekte */
let hesapDili: Dil | null = null;
let magazaDili: Dil | null = null;

/** Üyenin kapsamı tek şube (sunucunun `tekSube`si): hesap ekranları da o şubenin dilinde */
let tekSubeli = false;

/** Oturum bir üyenin mi (belirtecinde e-postası var, api/uzaktan.ts `issueMemberToken`); ortak parolada kişi yok */
const uyeOturumu = (): boolean => !!getToken()?.includes('~');

/**
 * AsilPOS Uzaktan'ın dili: üyenin hesabındaki, yoksa seçili mağaza şubesininki, yoksa Türkçe. Kişisi olmayan ekranda
 * (giriş sayfası, ortak parola) hesabın yerine bu cihazın giriş dili. Hesap ekranları (`HesapDilinde`) şubeye bakmaz;
 * yalnız kapsamı tek şube olan üyede onlar da şubenin dilinde (gördüğü her şey o şubenin)
 */
function uzaktanUygula() {
  const kendi = hesapDili ?? (uyeOturumu() ? null : (akistaSecilen ?? kayitliDil(UZAKTAN_DIL_PREF)));
  const dil = kendi ?? magazaDili ?? VARSAYILAN_DIL;
  const hesap = kendi ?? (tekSubeli ? magazaDili : null) ?? VARSAYILAN_DIL;
  const simdi = useDil.getState();
  if (simdi.dil !== dil) dilUygula(dil);
  if (simdi.dil !== dil || simdi.hesap !== hesap) useDil.setState({ dil, hesap });
}

/**
 * Kişi girdi (giriş, sayfa açılışındaki /auth/me ya da kişinin dili değişti): kendi dili (`me.dil`) üstündür; seçmemiş
 * kişide cihazın, yoksa şubenin dili. Giriş ekranında seçilen dil oturuma geçmez. Yerel depoya yazılmaz: ortak tablette
 * sonraki kişi kendi dilini görür. AsilPOS Uzaktan'da kişi üyenin hesabıdır; seçmemişse dili `uzaktanDiliniKur` kurar.
 * `tekSube`: üye tek şubeyle sınırlı (yalnız Uzaktan)
 */
export function kisiDiliniKur(dil: Dil | null | undefined, tekSube?: boolean): void {
  oturumVar = true;
  kisiVar = gecerliDil(dil);
  if (REMOTE) {
    hesapDili = gecerliDil(dil) ? dil : null;
    tekSubeli = tekSube === true;
    uzaktanUygula();
    return;
  }
  ekranaUygula(gecerliDil(dil) ? dil : dilOku());
}

/** Oturum kapandı (çıkış, kilit, sunucunun 401'i): kişinin dili bırakılır, giriş ekranı cihazın giriş dilinde */
export function kisiDiliniBirak(): void {
  // Oturum hiç açılmadıysa (Uzaktan'ın girişinde yanlış parolanın 401'i) bu girişteki seçim durur: girince sorulur
  if (oturumVar) akistaSecilen = null;
  oturumVar = false;
  kisiVar = false;
  if (REMOTE) {
    hesapDili = null;
    magazaDili = null;
    tekSubeli = false;
    uzaktanUygula();
  } else ekranaUygula(oturumsuzDil());
}

/** Giriş ekranındaki TR | EN: bu cihazın giriş ekranını çevirir, cihazın ve kişinin dilini değiştirmez */
export function girisDiliniSec(dil: Dil): void {
  akistaSecilen = dil;
  if (REMOTE) {
    writeLocalPref(UZAKTAN_DIL_PREF, dil);
    uzaktanUygula();
    return;
  }
  writeLocalPref(GIRIS_DILI_PREF, dil);
  ekranaUygula(dil);
}

/**
 * Az önce giren kişiye bir kez sorulacak dil ("Hesabınızda da bu dil kullanılsın mı?"): giriş ekranındaki düğmeyi bu
 * girişte kullandıysa, kendi dili yoksa ve açılan ekran o dilde değilse. Okununca silinir: sonraki kişiye sorulmaz
 */
export function girisTeklifiniAl(): Dil | null {
  const dil = akistaSecilen;
  akistaSecilen = null;
  return dil && !kisiVar && dil !== useDil.getState().dil ? dil : null;
}

/**
 * Şubenin dili geldi (giriş ekranının yanıtı ya da açılış verisinin profili; alan yoksa Türkçe). Son bilinen değer
 * saklanır: Türkçe olmayan dil yazılır, Türkçeye dönen şubenin kaydı silinir; değişmediyse yerel depoya dokunulmaz.
 * Cihazda seçim yoksa ekran hemen o dile geçer; seçim varsa o üstündür. Oturumdaki kişinin kendi dili ve giriş ekranında
 * seçilen dil de üstündür. Seçim yazılmaz (`setDil` değil): şube dili
 * cihazın seçimi sayılmaz. AsilPOS Uzaktan'da bir şey yapmaz: orada dil `uzaktanDiliniKur`'dan, son bilinen değer de
 * saklanmaz (kasanın anahtarı)
 */
export function subeDiliniKur(dil: Dil | null | undefined): void {
  if (REMOTE) return;
  const sube = gecerliDil(dil) ? dil : VARSAYILAN_DIL;
  const kayitli = readLocalPref<unknown>(SUBE_DILI_PREF, null);
  if (sube === VARSAYILAN_DIL) {
    if (kayitli !== null) removeLocalPref(SUBE_DILI_PREF);
  } else if (kayitli !== sube) writeLocalPref(SUBE_DILI_PREF, sube);
  if (kisiVar || (!oturumVar && (akistaSecilen ?? kayitliDil(GIRIS_DILI_PREF)))) return;
  if (seciliDil() || bellektekiSecim || useDil.getState().dil === sube) return;
  ekranaUygula(sube);
}

/** Oturumun sırası: her oturum sonunda artar (`uzaktanDiliniKur`'un yarış koruması) */
let oturumSirasi = 0;
export const uzaktanOturumSirasi = (): number => oturumSirasi;

/**
 * AsilPOS Uzaktan'ın ekran dili (S-08; KS-U1). Üyenin hesabında dil seçiliyse hep o; seçili değilse seçili tek mağaza
 * şubesinin profil dili (`ekranProfili`; tek şubeli
 * hesapta kasanınki). "Tümü", kafe şubesi, profilsiz şube (Tuzla, Marina) ve profil gelmeyen durum Türkçe. Açılış verisi
 * her gelişinde para biçimiyle aynı noktada kurulur (src/lib/boot.ts `acilisiTamamla`) ve aynı yarış korumasıyla: `sube`
 * isteğin gittiği şube; seçim bu arada değiştiyse geç dönen yanıt yeni şubenin dilini ezmez. Şube değişince
 * (src/components/RemoteShopPicker.tsx) profilsiz çağrılır: yeni şubenin açılış verisi gelene dek Türkçe. `oturum` isteğin
 * gittiği oturumun sırası (`uzaktanOturumSirasi`, istek anında tutulur): istek sürerken oturum kapandıysa geç dönen yanıt
 * giriş ekranını önceki şubenin diline çevirmez. Cihazın dil seçimi de şubenin son bilinen dili de okunmaz ve yazılmaz
 * (yerel depoya dokunulmaz). Kasada bir şey yapmaz
 */
export function uzaktanDiliniKur(profil: SubeProfili | null | undefined, sube: string | null = storedShop(), oturum = oturumSirasi): void {
  if (!REMOTE || sube !== storedShop() || oturum !== oturumSirasi) return;
  const p = ekranProfili(profil, sube);
  magazaDili = p && p.isTuru === 'perakende' && gecerliDil(p.dil) ? p.dil : null;
  uzaktanUygula();
}

// Uzaktan'da oturum kapanınca giriş ekranı Türkçe (önceki şubenin dili kalmaz); sıra artar, kapanmadan önce giden
// açılış isteğinin yanıtı dili yeniden kurmaz
onSessionEnd(() => {
  oturumSirasi++;
  uzaktanDiliniKur(null);
  kisiDiliniBirak();
});

/**
 * Seçimi sayfaya uygular: `<html lang>` (CSS `uppercase` ve tarayıcının büyük harfi İngilizcede "i"yi "İ" yapmasın)
 * ve ortak `t()`'nin dili. index.html'deki `lang="tr"` kaynakta aynen kalır; Türkçede değer yine "tr"
 */
export function dilUygula(dil: Dil) {
  etkinDiliKur(dil);
  sayfaDiliniYaz(dil);
}

function sayfaDiliniYaz(dil: Dil) {
  // DOM türü olmadan (açılış verisinin yolu bu modülü sunucunun tsconfig'iyle denetlenen testlerde de içe aktarır)
  const { document } = globalThis as unknown as { document?: { documentElement: { lang: string } } };
  if (document) document.documentElement.lang = dilEtiketi(dil);
}

/** Sayfanın dilini geçici olarak değiştiren ekran (çağrı ekranı) kapanınca: `<html lang>` yine ekranın o anki dili */
export function sayfaDiliniGeriVer() {
  sayfaDiliniYaz(useDil.getState().dil);
}

export const useDil = create<{ dil: Dil; hesap: Dil; setDil: (d: Dil) => void }>((set) => ({
  dil: VARSAYILAN_DIL,
  // AsilPOS Uzaktan'ın hesap ekranlarının dili (`HesapDilinde`); kasada kullanılmaz
  hesap: VARSAYILAN_DIL,
  // Bu cihazın dili (Araçlar'da ayar yetkisiyle; tarayıcı demosunda herkes): kendi dili olan kişinin ekranını değiştirmez
  setDil: (dil) => {
    bellektekiSecim = dil;
    writeLocalPref(DIL_PREF, dil);
    if (kisiVar) return;
    dilUygula(dil);
    set({ dil });
  },
}));

/**
 * Açılışta (main.tsx) cihazın tercihini okur ve uygular; oturum yoksa giriş ekranının dilini. Açık oturumda kişinin dili
 * /auth/me yanıtıyla gelir (src/lib/auth.ts)
 */
export function initDil() {
  bellektekiSecim = seciliDil();
  akistaSecilen = null;
  kisiVar = false;
  oturumVar = false;
  if (REMOTE) {
    hesapDili = null;
    magazaDili = null;
    tekSubeli = false;
    uzaktanUygula();
  } else ekranaUygula(getToken() ? dilOku() : oturumsuzDil());
}

export type Ceviri = (anahtar: DilAnahtari, degerler?: Degerler) => string;

/** Türkçe çeviri (Uzaktan'ın yardımcılarının varsayılanı: hesap ekranları çeviriyi vermez, Türkçe kalır) */
export const trCeviri: Ceviri = (anahtar, degerler) => cevir(VARSAYILAN_DIL, anahtar, degerler);

const anlikDil = () => useDil.getState().dil;

/** Alt ağacın sabit dili (`SabitDil`); yoksa null: ekranın dili */
const SabitDilBaglami = createContext<Dil | null>(null);

/**
 * Alt ağaç ekranın dilinden bağımsız bu dilde çizilir (S-08, 2. dilim): AsilPOS Uzaktan'da şubeye ait olmayan hesap
 * ekranları (`HesapDilinde`: Ekip, Erişim, Merkez, Asistan) ve bu ekranlardan açılan pencereler.
 * `useT`, `useDilDegeri` ve onları kullanan ortak bileşenler (alanın "Zorunlu"su, hata durumunun "Yeniden dene"si ve
 * iletisi) bunu okur; ortak `t()` ve `etkinDil()` okumaz (pencereler `dil` seçeneğiyle, hata iletisi `errorMessage(e, dil)`)
 */
export function SabitDil({ dil, children }: { dil: Dil; children?: ReactNode }) {
  return createElement(SabitDilBaglami.Provider, { value: dil }, children);
}

const anlikHesap = () => useDil.getState().hesap;

/**
 * AsilPOS Uzaktan'ın hesap ekranlarının dili: hesabın dili, seçilmediyse Türkçe (seçili mağaza şubesi İngilizceyken de);
 * tek şubeyle sınırlı üyede seçilmediyse o şubenin dili.
 * Ortak parolada giriş sayfasında seçilen
 */
export const useHesapDili = (): Dil => useSyncExternalStore(useDil.subscribe, anlikHesap, anlikHesap);

/** Hesap ekranının çevirisi, `HesapDilinde`'nin dışında kurulan metinler için (sekme adı, neden, duyuru) */
export function useHesapT(): Ceviri {
  const dil = useHesapDili();
  return useCallback((anahtar, degerler) => cevir(dil, anahtar, degerler), [dil]);
}

/** Hesap ekranı (Ekip, Roller, Erişim, Geçmiş, Hesabım, sürüm seçimi): seçili şubenin değil hesabın dilinde */
export function HesapDilinde({ children }: { children?: ReactNode }) {
  return createElement(SabitDil, { dil: useHesapDili() }, children);
}

/**
 * Bileşenin dili: değişince bileşen yeniden çizilir. Sunucuda çizimde de (testlerin renderToStaticMarkup'ı) bugünkü
 * dil okunur; zustand'ın kancası orada ilk durumu (Türkçe) verirdi. `SabitDil` altında onun dili
 */
export function useDilDegeri(): Dil {
  const sabit = useContext(SabitDilBaglami);
  const dil = useSyncExternalStore(useDil.subscribe, anlikDil, anlikDil);
  return sabit ?? dil;
}

/** Bileşenin çevirisi: dil değişince bileşen yeniden çizilir, sayfa yenilenmez */
export function useT(): Ceviri {
  const dil = useDilDegeri();
  return (anahtar, degerler) => cevir(dil, anahtar, degerler);
}

/**
 * Çevrilmiş metni yer tutucularından bölüp değerleri araya koyar (`{klasor}` yerine `<code>`, `{adisyon}` yerine sayı):
 * parçalar JSX'te metinle ifade yan yana yazılmış gibi ayrı çizilir, Türkçe ekranın çizimi eski JSX'iyle aynı kalır.
 * Değeri verilmeyen yer tutucu olduğu gibi kalır
 */
export function parcala(metin: string, degerler: Record<string, ReactNode>): ReactNode[] {
  const out: ReactNode[] = [];
  const secili = metin.replace(/\{(\w+)\?([^{}:]*):([^{}]*)\}/g, (m, ad: string, bir: string, cok: string) => (Object.hasOwn(degerler, ad) ? (Number(degerler[ad]) === 1 ? bir : cok) : m));
  secili.split(/\{(\w+)\}/).forEach((p, i) => {
    if (i % 2 === 0) {
      if (p) out.push(p);
    } else if (!Object.hasOwn(degerler, p)) out.push(`{${p}}`);
    else {
      const v = degerler[p];
      out.push(isValidElement(v) ? createElement(Fragment, { key: i }, v) : v);
    }
  });
  return out;
}

/** "2026-10-26" → Türkçede "26 Ekim 2026 Pazartesi", İngilizcede "Monday, 26 October 2026" (shared/time.ts fmtDateLong) */
export function uzunTarih(date: string, dil: Dil): string {
  return fmtDateLong(date, dil);
}

/** "2026-12-09" → Türkçede "9 Ara Çar", İngilizcede "Wed 9 Dec" (shared/time.ts fmtDateShort) */
export function kisaTarih(date: string, dil: Dil): string {
  return fmtDateShort(date, dil);
}

/** Bileşenin kısa tarihi (dil değişince yeniden çizilir) */
export function useKisaTarih(): (date: string) => string {
  const dil = useDilDegeri();
  return (date) => kisaTarih(date, dil);
}
