/**
 * Kurulum betiklerinin iki dilli iletileri (web-kurucu.ps1, web-kaldir.ps1): `(Metin 'Türkçe' 'English')`. Betik dili
 * çalışırken seçer; burada Türkçe kolu yerine konunca betiğin Türkçe hâli çıkar (iletiler harfi harfine eskisi)
 */
const CIFT = /\(Metin ('(?:[^']|'')*') ('(?:[^']|'')*')\)/g;
export const metinCiftleri = (ps: string): [string, string][] => [...ps.matchAll(CIFT)].map((m) => [m[1]!.slice(1, -1).replaceAll("''", "'"), m[2]!.slice(1, -1).replaceAll("''", "'")]);
/** Türkçe hâli: her `(Metin 'a' 'b')` yerine `'a'` */
export const turkcesi = (ps: string) => ps.replace(CIFT, '$1');
