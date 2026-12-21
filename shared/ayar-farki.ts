/**
 * Şubelerin ayar farkı (TUT-1 PR-5; sahip: "Tuzla ve Marina'da rapor, biçim ve davranış aynı olsun"). Kasa, Uzaktan
 * özetine (`KontrolDurumu.ayarlar`, yalnız ekleme) seçili ayarlarının okunur karşılığını koyar; AsilPOS Uzaktan "Tümü"de
 * şubeleri karşılaştırır ve farkı listeler. Salt okunur: hiçbir şey yazmaz, önce görmek için. Sır, anahtar, PIN ve kişisel
 * veri listeye girmez (yalnız aşağıdaki alanlar). Her alan "ortak olmalı" ya da "şubeye özgü" (kasıtlı; nedeni yazılı).
 */
import { ALL_PERMISSIONS, PERMISSIONS, type Permission, ROLE_LABELS, type Role, ROLES } from './permissions.js';
import { SETTING_LABEL } from './settings-labels.js';

export interface AyarFarkiAlani {
  key: string;
  /** Şubeye özgü olması doğal (farkı "kasıtlı" sayılır); nedeni */
  kasitli?: string;
  /** Kuruş tutarı (tek sayı ya da dizi): TL ile yazılır */
  kurus?: boolean;
  /**
   * Sonradan eklenen ayarın varsayılanı: kasa ayar varsayılandayken alanı özete koymaz (değiştirmemiş kasanın özeti önceki
   * sürümle aynı), karşılaştırma eksik alanı bu değerle okur. Yoksa şubeler ayrı günlerde güncellenirken alanı bilmeyen
   * eski kasa "bilinmiyor", yenisi değeriyle görünür, aynı ayar farklı sayılırdı
   */
  varsayilan?: boolean | number | string;
}

export const AYAR_FARKI_ALANLARI: readonly AyarFarkiAlani[] = [
  { key: 'businessName' },
  { key: 'businessAddress', kasitli: 'şubenin adresi' },
  { key: 'businessPhone', kasitli: 'şubenin telefonu' },
  { key: 'receiptHeader' },
  { key: 'receiptFooter' },
  { key: 'receiptCustomerName' },
  { key: 'receiptStoreCopy' },
  { key: 'receiptInfoSlip' },
  { key: 'receiptDirect' },
  { key: 'receiptVat', varsayilan: true },
  { key: 'receiptRightMargin', kasitli: 'şubenin fiş yazıcısı', varsayilan: 0 },
  { key: 'serviceMode' },
  { key: 'serviceRate' },
  { key: 'tipsEnabled' },
  { key: 'barEnabled' },
  { key: 'autoLockMinutes' },
  { key: 'keepAwake' },
  { key: 'productImages' },
  { key: 'askOptions' },
  { key: 'voidReasons' },
  { key: 'compReasons' },
  { key: 'odenmezReasons' },
  { key: 'zayiReasons' },
  { key: 'discountReasons' },
  { key: 'discountPresetPct' },
  { key: 'quickCash', kurus: true },
  { key: 'sizeLabels' },
  { key: 'posSizeSuffix' },
  { key: 'requireDayOpen' },
  { key: 'banknoteCount' },
  { key: 'closingTime', kasitli: 'şubenin çalışma saati' },
  { key: 'autoDayEnd' },
  { key: 'autoDayEndHour', kasitli: 'şubenin çalışma saati' },
  { key: 'kitchenWarnMinutes' },
  { key: 'kitchenAlarmMinutes' },
  { key: 'alertDiscountPct' },
  { key: 'alertCashDiffKurus', kurus: true },
  { key: 'backupKeep' },
  { key: 'roomBillingStepMinutes', kasitli: 'karaoke odası yalnız bir şubede' },
  { key: 'roomMinimumMinutes', kasitli: 'karaoke odası yalnız bir şubede' },
  { key: 'stampGoal' },
  { key: 'menuAutoSync' },
  { key: 'onlineOrdersSync' },
  { key: 'remoteControl' },
  { key: 'okcProvider', kasitli: 'şubenin yazarkasa cihazı' },
];

const ALAN = new Map(AYAR_FARKI_ALANLARI.map((a) => [a.key, a]));
/** Bir değerin en uzun yazısı (özet 64 KB sınırında kalsın) */
export const AYAR_DEGERI_EN_COK = 300;

const OKC_ADI: Record<string, string> = { kapali: 'Yok', tokenx: 'TokenX', tokenkablo: 'Token kablolu (Beko)', pavo: 'Pavo', simulator: 'Eğitim cihazı' };
const tlYaz = (k: number) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ₺`;

/** Ayarın okunur karşılığı (karşılaştırma bu metinle yapılır; aynı değer her kasada aynı metni verir) */
export function ayarDegeriMetni(key: string, v: unknown): string {
  const a = ALAN.get(key);
  let out: string;
  if (v === null || v === undefined || v === '') out = 'yok';
  else if (typeof v === 'boolean') out = v ? 'açık' : 'kapalı';
  else if (key === 'okcProvider' && typeof v === 'string') out = OKC_ADI[v] ?? v;
  else if (typeof v === 'number') out = a?.kurus ? tlYaz(v) : String(v);
  else if (typeof v === 'string') out = v.replace(/\s*\n\s*/g, ' / ').trim();
  else if (Array.isArray(v)) out = v.length ? v.map((x) => (a?.kurus && typeof x === 'number' ? tlYaz(x) : String(x))).join(', ') : 'yok';
  else if (typeof v === 'object')
    out = Object.entries(v as Record<string, unknown>)
      .sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))
      .map(([k, x]) => `${k}: ${String(x)}`)
      .join(', ');
  else out = String(v);
  return out.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, AYAR_DEGERI_EN_COK);
}

/** Alanı göndermeyen kasanın değeri: ayarın yazılı varsayılanı (`varsayilan`); yazılı değilse bilinmiyor */
const eksikDeger = (a: AyarFarkiAlani): string => (a.varsayilan === undefined ? 'bilinmiyor' : ayarDegeriMetni(a.key, a.varsayilan));

/**
 * Kasanın özeti için: listedeki ayarların okunur karşılığı (kasa verir; bulut aynı listeyle süzer). Yazılı varsayılanında
 * duran ayar konmaz
 */
export function ayarOzeti(s: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of AYAR_FARKI_ALANLARI) if (Object.hasOwn(s, a.key) && (a.varsayilan === undefined || s[a.key] !== a.varsayilan)) out[a.key] = ayarDegeriMetni(a.key, s[a.key]);
  return out;
}

/** Buluttan gelen özetin temizi: yalnız listedeki anahtarlar ve sınırlı metin; biçimi tutmazsa undefined */
export function ayarOzetiTemiz(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const a of AYAR_FARKI_ALANLARI) {
    const x = (v as Record<string, unknown>)[a.key];
    if (typeof x === 'string') out[a.key] = x.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, AYAR_DEGERI_EN_COK);
  }
  return out;
}

export interface AyarFarkiSubesi {
  id: string;
  ad: string;
  /** Kasanın son özetinin anı; özet yoksa null (şube karşılaştırmaya girmez) */
  at: number | null;
  ayarlar?: Record<string, string>;
  roller?: { rol: Role; izinler: Permission[] }[];
  /** Karşılaştırmaya girmeme nedeni (başka para birimiyle çalışan şube, KP-11); verilmezse karşılaştırılır */
  disarida?: string;
}

export interface AyarFarkiSatiri {
  key: string;
  etiket: string;
  /** Şubeye özgü olması doğal: nedeni; null: ortak olmalı */
  kasitli: string | null;
  /** Şube kimliği → değer (o şubenin özetinde alan yoksa ayarın yazılı varsayılanı, o da yoksa "bilinmiyor") */
  degerler: Record<string, string>;
}

export interface AyarFarki {
  /** Karşılaştırılan şubeler (özeti olan) */
  subeler: { id: string; ad: string; at: number }[];
  /** Özeti gelmeyen, ayar özeti göndermeyen (eski sürüm) ya da karşılaştırma dışı tutulan şubeler */
  eksik: { id: string; ad: string; neden: string }[];
  /** Önce ortak olması gerekenler, sonra kasıtlılar; her grup etikete göre */
  farklar: AyarFarkiSatiri[];
}

const izinAdi = (p: Permission) => PERMISSIONS[p];

/**
 * Şubelerin ayar farkı (saf). En az iki şubenin ayar özeti yoksa fark listesi boştur. Roller yetki yetki karşılaştırılır:
 * bir rolün yetkileri farklıysa satırda her şubenin öteki şubelerde olmayan yetkileri yazar
 */
export function ayarFarki(subeler: readonly AyarFarkiSubesi[]): AyarFarki {
  const ok = subeler.filter((s): s is AyarFarkiSubesi & { at: number; ayarlar: Record<string, string> } => !s.disarida && s.at != null && !!s.ayarlar);
  const eksik = subeler.filter((s) => !ok.includes(s as never)).map((s) => ({ id: s.id, ad: s.ad, neden: s.disarida ? s.disarida : s.at == null ? 'kasadan özet gelmedi' : 'kasa sürümü ayar özetini göndermiyor (güncellenince gelir)' }));
  const farklar: AyarFarkiSatiri[] = [];
  if (ok.length >= 2) {
    for (const a of AYAR_FARKI_ALANLARI) {
      const degerler = Object.fromEntries(ok.map((s) => [s.id, s.ayarlar[a.key] ?? eksikDeger(a)]));
      if (new Set(Object.values(degerler)).size > 1) farklar.push({ key: a.key, etiket: SETTING_LABEL[a.key] ?? a.key, kasitli: a.kasitli ?? null, degerler });
    }
    const rolluler = ok.filter((s) => s.roller?.length);
    if (rolluler.length >= 2) {
      for (const rol of ROLES) {
        const setler = rolluler.map((s) => ({ id: s.id, set: new Set(s.roller!.find((r) => r.rol === rol)?.izinler ?? []) }));
        const ortak = ALL_PERMISSIONS.filter((p) => setler.every((x) => x.set.has(p)));
        const fazla = setler.map((x) => ({ id: x.id, liste: ALL_PERMISSIONS.filter((p) => x.set.has(p) && !ortak.includes(p)) }));
        if (fazla.every((x) => !x.liste.length)) continue;
        farklar.push({
          key: `rol:${rol}`,
          etiket: `Yetkiler: ${ROLE_LABELS[rol]}`,
          kasitli: null,
          degerler: Object.fromEntries(fazla.map((x) => [x.id, x.liste.length ? `yalnız burada: ${x.liste.map(izinAdi).join('; ')}`.slice(0, AYAR_DEGERI_EN_COK * 2) : 'öteki şubede fazlası var'])),
        });
      }
    }
  }
  farklar.sort((p, q) => Number(!!p.kasitli) - Number(!!q.kasitli) || p.etiket.localeCompare(q.etiket, 'tr'));
  return { subeler: ok.map((s) => ({ id: s.id, ad: s.ad, at: s.at })), eksik, farklar };
}
