/** E-posta (yığındaki "işlev@http://…" satırı tutulmaz: alan adında nokta ister) */
const EPOSTA = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,8}/g;
/**
 * Telefon ve kart numarasına benzeyen dizi: 10-19 rakam, aralarında boşluk, tire ya da parantez olabilir (0532 123 45 67,
 * +90 (532) 123-45-67, 4111 1111 1111 1111). Sürüm, IP, tarih ve yığındaki satır:sütun tutulmaz (nokta ve iki nokta böler)
 */
const RAKAM_DIZISI = /(?<!\w|\d[.:])\+?\(?\d(?:[ ()-]{0,2}\d){9,18}(?!\w|[.:]\d)/g;

/**
 * Gizli ve kişisel görünen değerleri maskeler (kayıt destekle paylaşılır): veritabanı hatasının parametreleri (Drizzle
 * "Failed query: … params: …": müşteri adı, telefon, adres, not taşıyabilir), adresteki anahtar türü sorgu değerleri ve
 * kullanıcı:parola, `Bearer`/`Basic` belirteci, e-posta, telefon ve kart numarasına benzeyen rakam dizileri ve 32
 * karakterden uzun belirteç dizileri
 */
export function maskele(metin: string): string {
  return metin
    .replace(/\bparams:[\s\S]*/gi, 'params: …')
    .replace(/([?&][\w.-]{0,40}(?:token|secret|key|sig|signature|imza|parola|password|pass|pin|anahtar|kod|auth)[\w.-]{0,40}=)[^&\s#"']*/gi, '$1…')
    .replace(/\b([a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/@:]{1,256}:[^\s/@]{1,256}@/gi, '$1…@')
    .replace(/\b(Bearer|Basic)\s+[^\s"']+/gi, '$1 …')
    .replace(EPOSTA, '…@…')
    .replace(RAKAM_DIZISI, '…')
    .replace(/[A-Za-z0-9+/_=-]{32,}/g, '…');
}
