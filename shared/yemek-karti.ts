/**
 * Yemek kartının yazarkasada karşılığı (saf, testli; sunucu ve yönetim ekranı ortak).
 *
 * Token (Beko): yemek kartı ödemesi `type: 7` ve operatör no'suyla gider, cihaz o yemek kartı uygulamasını açar ve
 * bilgi fişi keser; sonuçta aynı operatör no'su gelir. Operatör no'ları Token geliştirici belgesinden
 * ("Banka / Yemek Uygulamaları"). Pavo'nun ödeme aracı no'ları belgesiz: cihazın kendi listesinden (`/PaymentMediators`)
 * adıyla eşlenir.
 */

/** Ödeme türünün kanalı (lafmaliyet komisyon anahtarı, `PAYMENT_CHANNELS`) → Token yemek kartı operatörü */
export const TOKEN_MEAL_OPERATORS: Record<string, number> = {
  edenred: 1001,
  multinet: 1002,
  setcard: 1003,
  pluxee: 1004,
  metropol: 1006,
};

/** Token'ın ödeme uygulamaları (banka ve yemek kartı) */
export const TOKEN_PAYMENT_APPS: Record<number, string> = {
  0: 'Test uygulaması',
  10: 'Ziraat Bankası',
  12: 'Halkbank',
  15: 'VakıfBank',
  32: 'TEB',
  46: 'Akbank',
  59: 'Şekerbank',
  62: 'Garanti BBVA',
  64: 'İş Bankası',
  67: 'Yapı Kredi',
  103: 'Fibabanka',
  111: 'QNB',
  133: 'ING',
  135: 'Anadolu Bank',
  205: 'Kuveyt Türk',
  206: 'Türkiye Finans',
  210: 'Vakıf Katılım',
  1000: 'Yemek kartı test uygulaması',
  1001: 'Edenred (Ticket)',
  1002: 'Multinet',
  1003: 'Setcard',
  1004: 'Pluxee (Sodexo)',
  1005: 'TokenFlex',
  1006: 'Metropol',
};

export const isMealOperator = (id: number) => id >= 1000 && id < 2000;

interface MethodLike {
  id: string;
  name: string;
  kind: string;
  channel?: string | null;
  active?: boolean;
}

/**
 * Token: yemek kartı ödeme türlerini cihazdaki uygulamalara eşler (operatör no → ödeme türü). Elle yapılmış eşleme
 * korunur; kanalı bilinen (Pluxee, Multinet...) ve cihazda uygulaması olan tür eklenir. Cihaz uygulama listesi
 * vermediyse (eski yazılım) kanalı bilinen her tür eklenir
 */
export function tokenMealMap(current: Record<string, string>, methods: MethodLike[], deviceApps: number[]): Record<string, string> {
  const out = { ...current };
  const mapped = new Set(Object.values(out));
  for (const m of methods) {
    if (m.kind !== 'yemek' || m.active === false || mapped.has(m.id)) continue;
    const op = m.channel ? TOKEN_MEAL_OPERATORS[m.channel] : undefined;
    if (op == null || String(op) in out) continue;
    if (deviceApps.length && !deviceApps.includes(op)) continue;
    out[String(op)] = m.id;
    mapped.add(m.id);
  }
  return out;
}

/** Ödeme türünün Token operatörü: elle eşleme, yoksa kanalından */
export function tokenOperatorFor(methodId: string, channel: string | null | undefined, map: Record<string, string>): number | null {
  const hit = Object.entries(map).find(([, id]) => id === methodId);
  if (hit && /^\d+$/.test(hit[0])) return Number(hit[0]);
  return channel && TOKEN_MEAL_OPERATORS[channel] != null ? TOKEN_MEAL_OPERATORS[channel]! : null;
}

/** Adındaki iz → kanal: Pavo'nun ödeme aracı adından (ör. "MULTINET", "Sodexo Yemek") */
const NAME_HINTS: [RegExp, string][] = [
  [/multinet/i, 'multinet'],
  [/pluxee|sodexo/i, 'pluxee'],
  [/edenred|ticket/i, 'edenred'],
  [/set\s*card/i, 'setcard'],
  [/metropol/i, 'metropol'],
];

export function channelOfName(name: string | null | undefined): string | null {
  if (!name) return null;
  return NAME_HINTS.find(([re]) => re.test(name))?.[1] ?? null;
}

/**
 * Pavo: cihazın ödeme araçlarını (no, ad) yemek kartı türlerine adıyla eşler (araç no → ödeme türü). 1 (nakit) ve 2 (kart)
 * hiç eşlenmez; elle eşleme korunur
 */
export function pavoMealMap(current: Record<string, string>, methods: MethodLike[], mediators: { id: number | null; name: string | null }[]): Record<string, string> {
  const out = { ...current };
  const mapped = new Set(Object.values(out));
  for (const md of mediators) {
    if (md.id == null || md.id === 1 || md.id === 2 || String(md.id) in out) continue;
    const channel = channelOfName(md.name);
    if (!channel) continue;
    const m = methods.find((x) => x.kind === 'yemek' && x.active !== false && !mapped.has(x.id) && (x.channel === channel || channelOfName(x.name) === channel));
    if (!m) continue;
    out[String(md.id)] = m.id;
    mapped.add(m.id);
  }
  return out;
}

// ─── Tahsilat yolu: yazarkasa POS cihazından ya da cihaz dışında ───────────────

/**
 * Yemek kartının parası nereden alınır (Yönetim › Ödeme türleri, tür başına). `cihaz`: yazarkasa POS'taki yemek kartı
 * uygulamasından (eşlemeyle cihazda o uygulama açılır). `harici`: cihaz dışında, telefondaki üye işyeri uygulamasından;
 * yazarkasada kart işlemi başlatılmaz, cihaz en çok fişi keser (`externalMealPlan`). Sahip (29 Kas 2026): "Yemek
 * kartları iki şube için de telden alınıyor; sonradan kolayca POS'a geçebileyim": yemek kartında varsayılan cihaz dışı,
 * tek anahtarla geri dönülür, eşleme silinmez.
 */
export type TahsilatYolu = 'cihaz' | 'harici';

export const TAHSILAT_YOLU_LABEL: Record<TahsilatYolu, string> = {
  cihaz: 'Yazarkasa POS cihazından',
  harici: 'Cihaz dışında (telefon uygulaması)',
};

/**
 * Ödeme türünün tahsilat yolu: yalnız yemek kartı cihaz dışı olabilir. Kayıtta boşsa (güncellemeden önce eklenmiş ya da
 * hiç seçilmemiş) yemek kartında cihaz dışı; nakit, kredi kartı ve öteki türler hep bugünkü gibi
 */
export function tahsilatYolu(m: { kind: string; collectVia?: string | null }): TahsilatYolu {
  if (m.kind !== 'yemek') return 'cihaz';
  return m.collectVia === 'cihaz' ? 'cihaz' : 'harici';
}

/**
 * Cihaz dışı yemek kartının Token operatörü: yemek kartı şirketi (Multinet 1002...), türün komisyon kanalından, yoksa
 * adından. Yazarkasa eşlemesi kullanılmaz (eşleme cihazdaki uygulamayı açmak içindir)
 */
export function externalMealOperator(m: { channel?: string | null; name: string }): number | null {
  const channel = m.channel ?? channelOfName(m.name);
  return channel && TOKEN_MEAL_OPERATORS[channel] != null ? TOKEN_MEAL_OPERATORS[channel]! : null;
}

export type ExternalMealPlan = { send: true; operatorId: number | null } | { send: false; reason: string; why: 'baglanti' | 'secili_degil' | 'karsilik_yok' | 'liste_yok' | 'uygulama_yuklu' };

/**
 * Cihaz dışında alınan yemek kartı yazarkasaya nasıl gider (saf, testli; sunucu, açılış verisi ve yönetim ekranı
 * ortak). Ayrıntı: docs/04-YAZARKASA.md §10.
 *
 * - Token kablolu: Token'ın belgesindeki "ÖKC'nin dışında bir cihazdan yemek kartı ödemesi alındıysa" yolu: ödeme
 *   `type: 7` ve yemek kartı şirketinin operatör no'suyla gider, cihaz o şirketin yemek kartı bilgi fişini matraha
 *   katmadan keser. Aynı istek, o şirketin uygulaması cihazda yüklüyse uygulamayı açar (Token: "cihazda yüklü olması
 *   şartıyla ... yönlendirilir"); bu yüzden yalnız cihazın uygulama listesi okunmuş ve şirketin uygulaması listede
 *   yokken gider. Operatör bilinmiyorsa, liste okunamadıysa, uygulama yüklüyse ya da "Ödeme türü cihazda hazır gelsin"
 *   kapalıysa (kasiyer cihazda seçer, uygulama açılabilir) cihaza gitmez.
 * - Eğitim cihazı: gider (gerçek işlem yok; kasiyer `/cihaz`'da yemek kartını seçer).
 * - Pavo ve Token bulut: Pavo'nun belgesinde işlem başlatmayan yemek kartı kaydı yok (ödeme araçları belgesiz), Token
 *   bulutta ödeme sepetle gitmez: cihaza gitmez.
 *
 * Gitmeyen ödeme AsilPOS'a yemek kartı olarak yazılır, fişi kasiyer cihazdan ayrıca keser.
 */
export function externalMealPlan(i: {
  provider: string;
  /** Token kablolu: "Ödeme türü cihazda hazır gelsin" (`okcTokenOdemeSecili`) */
  tokenPreset: boolean;
  method: { channel?: string | null; name: string };
  /** Token kablolu: cihazın bildirdiği ödeme uygulamaları (operatör no'ları); boşsa okunamadı */
  deviceApps: number[];
}): ExternalMealPlan {
  const op = externalMealOperator(i.method);
  if (i.provider === 'simulator') return { send: true, operatorId: op };
  const manual = 'AsilPOS’a yazılır, fişi cihazdan ayrıca kesin';
  if (i.provider !== 'tokenkablo') return { send: false, why: 'baglanti', reason: `Yemek kartı cihaz dışında alınıyor: ${manual}` };
  if (!i.tokenPreset) return { send: false, why: 'secili_degil', reason: `Yemek kartı cihaz dışında alınıyor ve “Ödeme türü cihazda hazır gelsin” kapalı: ${manual}` };
  if (op == null) return { send: false, why: 'karsilik_yok', reason: `Bu yemek kartının şirketi bilinmiyor (komisyon kanalı yok): ${manual}` };
  if (!i.deviceApps.length) return { send: false, why: 'liste_yok', reason: `Cihazın uygulama listesi okunamadı, cihazda işlem başlayabilir: ${manual}` };
  if (i.deviceApps.includes(op)) return { send: false, why: 'uygulama_yuklu', reason: `Bu yemek kartının uygulaması cihazda yüklü, gönderilirse cihazda işlem başlar: ${manual}` };
  return { send: true, operatorId: op };
}

/** Pavo: ödeme türünün cihazdaki aracı (eşlemeden) */
export function pavoMediatorFor(methodId: string, map: Record<string, string>): number | null {
  const hit = Object.entries(map).find(([, id]) => id === methodId);
  return hit && /^\d+$/.test(hit[0]) ? Number(hit[0]) : null;
}

// ─── POS'tan (tahsilat yolu `cihaz`): yemek kartı yazarkasa POS cihazına nasıl gider ───────────────

/**
 * Yönetim › Ödeme türleri'nin segment adları (sahip, 30 Kas 2026: "Telefondan" / "POS'tan"). Uzun ad
 * (`TAHSILAT_YOLU_LABEL`) denetim kaydında ve ipucunda kalır
 */
export const TAHSILAT_YOLU_KISA: Record<TahsilatYolu, string> = {
  harici: 'Telefondan',
  cihaz: 'POS’tan',
};

/** POS'tan alınan yemek kartının bu kurulumdaki yolu: cihaza gider mi, satırın notu, uyarı mı */
export interface MealPosPlan {
  send: boolean;
  /** Eşleme, araç ya da uygulama eksik: Ödeme türleri satırında uyarı rengiyle */
  warn: boolean;
  note: string;
}

/**
 * POS'tan alınan yemek kartı (tahsilat yolu `cihaz`) yazarkasa POS'a nasıl gider (saf, testli; Yönetim › Ödeme türleri
 * satırı). Gönderimin kendisi `server/okc/service.ts` `sendOrderToDevice`'ta; bu işlev onun kuralını önceden söyler.
 * Ayrıntı: docs/04-YAZARKASA.md §10.2.
 *
 * - Pavo: yalnız cihazın ödeme aracına eşlenmiş kart (`okcPavoMediatorMethods`, §8.6); eşlemesiz kart cihaza gitmez,
 *   kasada AsilPOS'a yazılır (`deviceRoute`). "Ödeme türü cihazda hazır gelsin" kapalıysa araç gitmez, kasiyer seçer.
 * - Token kablolu (Beko): `type: 7` ve operatör no'su (eşleme, yoksa komisyon kanalı). Cihazın uygulama listesi okunmuş
 *   ve kartın uygulaması listede yoksa gönderilmez (cihaz kartı çekmeden fiş keserdi). Operatör bilinmiyorsa sepet
 *   operatörsüz gider, kasiyer cihazda seçer: uyarı.
 * - Token bulut: bulutta ödeme sepetle gitmez; sepet gider, kasiyer yemek kartını cihazda seçer.
 * - Eğitim cihazı: gider (gerçek işlem yok). Yazarkasa kapalı: cihaza bir şey gitmez.
 * - "Ödemeyi alınca cihaza gönder" kapalı ya da liste kipi (`auto` false; ödeme penceresinin `deviceRoute`'u gibi): Öde
 *   ödemeyi AsilPOS'a yazar, cihaza bir şey gitmez; Yazarkasa bölümünden elle gönderilen sepette ödeme türü gitmez.
 */
export function mealPosPlan(i: {
  provider: string;
  /** Öde ödemeyi kendiliğinden cihaza gönderir mi: `okcAutoOn` ve `okcMode` `anlik` (verilmezse açık) */
  auto?: boolean;
  /** Pavo: "Ödeme türü cihazda hazır gelsin" (`okcPavoOdemeSecili`) */
  pavoPreset: boolean;
  /** Token kablolu: "Ödeme türü cihazda hazır gelsin" (`okcTokenOdemeSecili`) */
  tokenPreset: boolean;
  method: { id: string; channel?: string | null; name: string };
  pavoMap: Record<string, string>;
  tokenMap: Record<string, string>;
  /** Token kablolu: cihazın bildirdiği ödeme uygulamaları; boşsa okunamadı */
  deviceApps: number[];
}): MealPosPlan {
  if (i.provider === 'kapali') return { send: false, warn: true, note: 'Yazarkasa POS bağlı değil: kasada AsilPOS’a yazılır, kartı POS’tan ayrıca çekin' };
  if (i.auto === false) return { send: false, warn: true, note: AUTO_OFF_NOTE };
  switch (i.provider) {
    case 'simulator':
      return { send: true, warn: false, note: 'Eğitim cihazına gider (gerçek işlem yok)' };
    case 'pavo': {
      const araci = pavoMediatorFor(i.method.id, i.pavoMap);
      if (araci == null) return { send: false, warn: true, note: 'Pavo’nun ödeme aracına eşlenmedi: cihaza gitmez, kasada AsilPOS’a yazılır. Yönetim › Yazarkasa POS › Yemek kartları cihazda’dan eşleyin' };
      return i.pavoPreset ? { send: true, warn: false, note: `Pavo’ya gider, cihazda ${araci} no’lu ödeme aracıyla açılır` } : { send: true, warn: false, note: 'Pavo’ya gider; “Ödeme türü cihazda hazır gelsin” kapalı: kasiyer yemek kartını cihazda seçer' };
    }
    case 'tokenkablo': {
      if (!i.tokenPreset) return { send: true, warn: false, note: 'Yazarkasaya gider; “Ödeme türü cihazda hazır gelsin” kapalı: kasiyer yemek kartını cihazda seçer' };
      const op = tokenOperatorFor(i.method.id, i.method.channel, i.tokenMap);
      if (op == null) return { send: true, warn: true, note: 'Yemek kartı şirketi bilinmiyor (komisyon kanalı ya da eşleme yok): yazarkasaya gider, kasiyer uygulamayı cihazda seçer' };
      const app = TOKEN_PAYMENT_APPS[op] ?? `${op}`;
      if (i.deviceApps.length && !i.deviceApps.includes(op)) return { send: false, warn: true, note: `${app} uygulaması cihazda yüklü değil: gönderilmez (cihaz kartı çekmeden fiş keserdi). Token’a uygulamayı yükletin ya da Telefondan seçin` };
      return { send: true, warn: false, note: `Yazarkasaya gider, cihazda ${app} uygulaması açılır` };
    }
    case 'tokenx':
      return { send: true, warn: false, note: 'Token bulutta ödeme türü sepetle gitmez: sepet yazarkasaya gider, kasiyer yemek kartını cihazda seçer' };
    default:
      return { send: false, warn: true, note: 'Bu yazarkasa bağlantısında yemek kartı cihaza gitmez: kasada AsilPOS’a yazılır' };
  }
}

/** Otomatik gönderim kapalıyken (ayar ya da liste kipi) yemek kartı satırının notu */
export const AUTO_OFF_NOTE = '“Ödemeyi alınca cihaza gönder” kapalı (Yönetim › Yazarkasa POS): Öde ödemeyi AsilPOS’a yazar, cihaza bir şey gitmez';

/**
 * Ödeme penceresinin uyarısı (saf): Token kablolu'da POS'tan alınan yemek kartının şirketi bilinmiyorsa (komisyon kanalı
 * da eşleme de yok) sepet operatörsüz gider, kasiyer uygulamayı cihazda seçer (`mealPosPlan`'ın uyarısıyla aynı durum).
 * "Ödeme türü cihazda hazır gelsin" kapalıysa kasiyer zaten seçer: uyarı yok
 */
export function mealPosCashierWarning(i: {
  provider: string;
  tokenPreset: boolean;
  method: { id: string; kind: string; channel?: string | null; collectVia?: string | null };
  tokenMap: Record<string, string>;
}): string | null {
  if (i.provider !== 'tokenkablo' || !i.tokenPreset || i.method.kind !== 'yemek' || i.method.collectVia === 'harici') return null;
  if (tokenOperatorFor(i.method.id, i.method.channel, i.tokenMap) != null) return null;
  return 'Bu yemek kartının şirketi bilinmiyor: sepet yazarkasaya ödeme uygulaması seçilmeden gider, uygulamayı cihazda seçin (Yönetim › Ödeme türleri’nde komisyon kanalını seçin)';
}
