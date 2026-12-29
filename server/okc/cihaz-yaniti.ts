import { maskele } from '../lib/maskele';

/**
 * Yazarkasanın hatalı yanıtının tamamı, saklanacak ve destekle paylaşılacak hâliyle: girintili JSON. Alan adları hep durur
 * (aranan odur), kişi, kart, cihaz ve anahtar alanlarının değeri gizlenir; öbür değerler hata kaydının maskesinden geçer
 * (e-posta, telefon, kart ve kimlik no'suna benzeyen diziler, uzun belirteçler). `Errors`'ın anahtarı alan adı, değeri
 * cihazın açıklamasıdır: orada yalnız değer maskesi uygulanır. Kasanın kendi gönderdiği `TransactionHandle` yazılmaz
 */
const GIZLI_ALAN =
  /customer|musteri|müşteri|buyer|party|person|holder|owner|user|cashier|kasiyer|contact|phone|gsm|mobile|telefon|e-?mail|e-?posta|address|adres|tckn|vkn|tax(payer|number|no|id|office)|identi|kimlik|iban|pan$|card|kart|^bin|lastfour|auth|token|secret|password|parola|pin(code|block)?$|cvv|expir|fingerprint|serial|seri(no)?$|terminal|merchant|signature|imza|image|qr|(first|last|full|sur|ad)name|unvan|title/i;
/** Reddin nedenini taşıyan alan, gizli bir alanın altında da görünür (ör. `Merchant.NaceCodes`); değeri yine maskeden geçer */
const ACIK_ALAN = /nace|activity|faaliyet|tax(group|rate)|kdv|vat|message|mesaj|error|hata|reason/i;
/** Yıldızlı kart no'su (454671******1234) */
const YILDIZLI_KART = /\d{4,6}[ -]?[*xX•]{3,}[ *xX•-]*\d{2,4}/g;
const degerMaskesi = (s: string) => maskele(s).replace(YILDIZLI_KART, '…');
const GIZLI = '(gizli)';
const EN_UZUN_METIN = 400;
const EN_COK_OGE = 20;
const EN_DERIN = 8;
const EN_UZUN = 6000;

const gizliMi = (alan: string, ustu: boolean) => !ACIK_ALAN.test(alan) && (ustu || GIZLI_ALAN.test(alan));

function temizle(v: unknown, gizli: boolean, derinlik: number): unknown {
  if (v == null || typeof v === 'boolean') return v;
  if (typeof v === 'object') {
    if (derinlik >= EN_DERIN) return '…';
    if (Array.isArray(v)) {
      const ilk = v.slice(0, EN_COK_OGE).map((x) => temizle(x, gizli, derinlik + 1));
      return v.length > EN_COK_OGE ? [...ilk, `… +${v.length - EN_COK_OGE}`] : ilk;
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [maskele(k), temizle(x, gizliMi(k, gizli), derinlik + 1)]));
  }
  // Boş değer boş görünür: alanın boş olduğu da bilgidir
  if (v === '') return v;
  if (gizli) return GIZLI;
  if (typeof v === 'number') return maskele(String(v)) === String(v) ? v : '…';
  const metin = degerMaskesi(String(v));
  return metin.length > EN_UZUN_METIN ? `${metin.slice(0, EN_UZUN_METIN - 1)}…` : metin;
}

/** `Errors` ve altı: alan adı ne olursa olsun açıklama görünür, yalnız değer maskelenir */
function aciklama(v: unknown, derinlik: number): unknown {
  if (!v || typeof v !== 'object') return temizle(v, false, derinlik);
  if (derinlik >= EN_DERIN) return '…';
  if (Array.isArray(v)) return v.slice(0, EN_COK_OGE).map((x) => aciklama(x, derinlik + 1));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [maskele(k), aciklama(x, derinlik + 1)]));
}

export function cihazYaniti(res: Record<string, unknown>): string {
  const temiz = Object.fromEntries(
    Object.entries(res)
      .filter(([k]) => k !== 'TransactionHandle')
      .map(([k, v]) => [maskele(k), k === 'Errors' ? aciklama(v, 0) : temizle(v, gizliMi(k, false), 0)]),
  );
  const metin = JSON.stringify(temiz, null, 2);
  return metin.length > EN_UZUN ? `${metin.slice(0, EN_UZUN - 1)}…` : metin;
}
