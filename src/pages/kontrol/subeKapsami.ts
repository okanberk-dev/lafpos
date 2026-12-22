/** Formdaki seçim: `kip` seçilene dek null (hepsi varsayılmaz) */
export interface SubeKapsami {
  kip: 'hepsi' | 'secili' | null;
  idler: string[];
}
/** Kayıttaki kapsamdan formun seçimi: alan yoksa bütün şubeler */
export const kapsamdan = (subeler: string[] | undefined): SubeKapsami => (subeler ? { kip: 'secili', idler: subeler } : { kip: 'hepsi', idler: [] });
export const SECILMEDI: SubeKapsami = { kip: null, idler: [] };
/** Buluta giden biçim: null bütün şubeler; seçim eksikse undefined */
export const istekKapsami = (k: SubeKapsami): string[] | null | undefined => (k.kip === 'hepsi' ? null : k.kip === 'secili' && k.idler.length ? k.idler : undefined);
