import { fmtDateTime } from './time.js';

/**
 * Pavo'nun kod 224'ü (Marina, 29 Aralık 2026): "NACE faaliyet kodunuza göre %10.0 KDV ile satış yapamazsınız." Cihaz satışı
 * reddeder, belge kesmez. Denetim Pavo'nundur: başka bir kasa programının kullanıcıları da aynı kalıpta yanıt alır ve
 * tanımlamayı Pavo yapar (docs/04-YAZARKASA.md §8.7). Satışın KDV grubu hiçbir halde değişmez
 */
export const PAVO_RET_KODU = '224';

export const pavoRetKodu = (kod: string | number | null | undefined): boolean => kod != null && String(kod) === PAVO_RET_KODU;

/** Sepetin kaydındaki hata metni kod 224 mü (cihazın sözü ve kodu: `describe`, server/okc/pavo.ts) */
export const pavoRetMetni = (metin: string | null | undefined): boolean => !!metin?.includes(`(kod ${PAVO_RET_KODU})`);

/** Cihazın cümlesindeki KDV oranı ("%10.0 KDV" → 10); tam sayı değilse ya da yoksa null */
export function retOrani(metin: string): number | null {
  const m = /%\s*(\d{1,2})(?:[.,](\d{1,2}))?\s*KDV/i.exec(metin);
  return m && Number(m[2] ?? 0) === 0 ? Number(m[1]) : null;
}

/** Bir oranın son ret dönemi (server/okc/kdv-ret.ts sepetlerin kaydından çıkarır; `okcStatus().kdvRet`) */
export interface PavoKdvRet {
  oran: number;
  /** Son retten sonra bu oranla satış geçmedi. false: geçti, yalnız `cevrilen` ürünler için duruyor */
  suruyor: boolean;
  /** Dönemin ilk ve son reddi (sepetin gönderildiği an) */
  ilkRet: number;
  sonRet: number;
  /** İlk retten önceki son başarılı satış; kayıt yoksa null */
  sonBasarili: number | null;
  /** Ret sürerken aynı cihazda geçen öbür KDV oranları */
  gecenOranlar: number[];
  /** Cihazın sözü ve kodu, geldiği gibi */
  cihazMesaji: string;
  /** Menüde bugün bu oranda olan ürün */
  urunSayisi: number;
  /** İlk retten önce bu oranla satılmış (ya da ret başlayınca kasada değiştirilmiş), bugün oranı başka olan ürünler */
  cevrilen: { id: string; name: string; kdvRate: number }[];
}

/**
 * Pavo teknik desteğine okunacak ya da gönderilecek metin. Pavo Türkçe hizmet verir: ekranın dili ne olursa olsun Türkçedir.
 * Yalnız kasanın bildiğini yazar; cihazın kendi ekranındaki denemenin sonucunu arayan söyler
 */
export function pavoyaOkunacak(r: PavoKdvRet, seriNo: string | null): string {
  const gecen = [...r.gecenOranlar].sort((a, b) => a - b).map((o) => `%${o}`);
  return [
    `Pavo cihazımız${seriNo ? ` (seri no ${seriNo})` : ''} kasa programından REST ile gönderilen %${r.oran} KDV’li satışı (/CompleteSale) reddediyor.`,
    `Cihazın yanıtı: “${r.cihazMesaji}”.`,
    `İlk ret: ${fmtDateTime(r.ilkRet)}.`,
    r.sonBasarili != null ? `Aynı cihazda kasadan gönderilen %${r.oran} KDV’li son başarılı satış: ${fmtDateTime(r.sonBasarili)}.` : null,
    gecen.length ? `Retten sonra ${gecen.join(' ve ')} KDV’li satış geçti.` : null,
    '',
    'Sorularımız:',
    '1. Bu cihazda tanımlı faaliyet kodları ve her biriyle satılabilen KDV oranları hangileri?',
    `2. %${r.oran} KDV’li satış neden 224 alıyor? Faaliyet kodumuza göre eksik tanım varsa yapar mısınız?`,
    '3. Bu denetim kasa programından gelen satışta ve cihazın kendi ekranından yapılan satışta aynı mı? Yalnız ana faaliyet koduna mı bakıyor?',
    '4. Cihaz uygulamasında ya da sunucunuzda ilk ret tarihinde bir değişiklik oldu mu?',
    `5. Kalemde TaxGroupCode olarak KDV${r.oran}, belge türü olarak MainDocumentType 1 gönderiyoruz. Cihazımızda %${r.oran} için başka bir grup kodu ya da istekte doldurmamız gereken başka bir alan var mı?`,
  ]
    .filter((x) => x != null)
    .join('\n');
}

/** Kasiyerin iletisi ve cihazın kendi sözü ayrı satırda; `etiket`: ekranın dilinde "Cihazın yanıtı:" */
export function retIletisiBol(ileti: string, etiket: string): { ileti: string; cihaz: string | null } {
  const yer = pavoRetMetni(ileti) ? ileti.indexOf(etiket) : -1;
  return yer <= 0 ? { ileti, cihaz: null } : { ileti: ileti.slice(0, yer).trim(), cihaz: ileti.slice(yer) };
}
