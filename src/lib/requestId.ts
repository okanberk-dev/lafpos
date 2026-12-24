/**
 * İsteğin (ödeme, tahsilat denemesinin) istemcide üretilen kimliği: yanıtı kaybolan istek yeniden gelirse sunucu
 * ikinci kez yazmaz, ilk sonucu döner. Kafe ağında sayfa http ile açılır; randomUUID yalnız güvenli bağlamda var
 */
export const newRequestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** uuid (sürüm 4): karşı tarafın uuid istediği kimlik (stok belgesine okutma); `newRequestId` gibi http sayfasında da üretilir */
export function newUuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Sunucunun 409'undan sonra deneme kimliği bırakılır mı: kimlik başka bir isteğe ait (`request_reused`) ya da isteği iptal
 * edilmiş (`request_refunded`: ödeme ya da açık hesap tahsilatı iptali). İkisinde de aynı kimlikle yineleme hep 409 alır;
 * sonraki basış yeni kimlikle yeni deneme olur. Yeni kimlik de yanıtı kaybolursa yine bir kez yazılır (sunucu ilk sonucu döner)
 */
export const denemeBirakilir = (code: string | null | undefined) => code === 'request_reused' || code === 'request_refunded';
