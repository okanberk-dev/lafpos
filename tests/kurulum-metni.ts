/**
 * Kurulum betiklerinin iki dilli iletileri (web-kurucu.ps1, web-kaldir.ps1): `(Metin 'Türkçe' 'English')`. Betik dili
 * çalışırken seçer; burada Türkçe kolu yerine konunca betiğin Türkçe hâli çıkar (iletiler harfi harfine eskisi)
 */
const CIFT = /\(Metin ('(?:[^']|'')*') ('(?:[^']|'')*')\)/g;
export const metinCiftleri = (ps: string): [string, string][] => [...ps.matchAll(CIFT)].map((m) => [m[1]!.slice(1, -1).replaceAll("''", "'"), m[2]!.slice(1, -1).replaceAll("''", "'")]);
/** Türkçe hâli: her `(Metin 'a' 'b')` yerine `'a'` */
export const turkcesi = (ps: string) => ps.replace(CIFT, '$1');

/** asilpos.nsi'deki iki dilli dizeler: `LangString AD ${LANG_TURKISH} "…"` ve İngilizcesi */
export function nsiDizeleri(nsi: string) {
  const oku = (dil: string) => new Map([...nsi.matchAll(new RegExp(`^LangString (\\w+) \\$\\{LANG_${dil}\\} "(.*)"$`, 'gm'))].map((m) => [m[1]!, m[2]!]));
  return { tr: oku('TURKISH'), en: oku('ENGLISH') };
}
const ON_INIT_CIFT = /^( *)\$\{If\} \$DIL == "en"\n *(MessageBox .*)\n *\$\{Else\}\n *(MessageBox .*)\n *\$\{EndIf\}\n/gm;
/** .onInit'in iletileri: [Türkçe satır, İngilizce satır] */
export const nsiOnInitCiftleri = (nsi: string): [string, string][] => [...nsi.matchAll(ON_INIT_CIFT)].map((m) => [m[3]!, m[2]!]);
/** Betiğin Türkçe hâli: iletiler yerinde ve Türkçe, dize tablosu yok */
export function nsiTurkcesi(nsi: string) {
  const { tr } = nsiDizeleri(nsi);
  return nsi
    .replace(ON_INIT_CIFT, '$1$3\n')
    .replace(/^LangString .*\n/gm, '')
    .replace(/\$\((\w+)\)/g, (_, ad: string) => {
      const m = tr.get(ad);
      if (m == null) throw new Error(`asilpos.nsi: Türkçesi olmayan dize ${ad}`);
      return m;
    });
}
