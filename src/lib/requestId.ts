/**
 * İsteğin (ödeme, tahsilat denemesinin) istemcide üretilen kimliği: yanıtı kaybolan istek yeniden gelirse sunucu
 * ikinci kez yazmaz, ilk sonucu döner. Kafe ağında sayfa http ile açılır; randomUUID yalnız güvenli bağlamda var
 */
export const newRequestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Sunucunun 409'undan sonra deneme kimliği bırakılır mı: kimlik başka bir isteğe ait (`request_reused`) ya da isteği iptal
 * edilmiş (`request_refunded`: ödeme ya da açık hesap tahsilatı iptali). İkisinde de aynı kimlikle yineleme hep 409 alır;
 * sonraki basış yeni kimlikle yeni deneme olur. Yeni kimlik de yanıtı kaybolursa yine bir kez yazılır (sunucu ilk sonucu döner)
 */
export const denemeBirakilir = (code: string | null | undefined) => code === 'request_reused' || code === 'request_refunded';
