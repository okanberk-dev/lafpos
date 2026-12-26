/**
 * Yeni kurulan kasanın ilk açılışı: kurulum kodu Asil yönetim paneline verilmeyi bekliyor ve şubenin dili daha bilinmiyor.
 * Giriş ekranı bu sürdükçe GET /auth/users'ı yeniden sorar. Türkçe şubede dil alanı hiç gelmez: sorma, kod panele
 * verilince (`kodBekliyor` kalkınca) biter
 */
export const ilkKurulumSuruyor = (yanit: { kodBekliyor?: boolean; dil?: string } | undefined): boolean => !!yanit?.kodBekliyor && !yanit.dil;
