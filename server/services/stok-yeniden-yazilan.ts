import type { StokBelgeTuru } from '@shared/stok-belgesi';

/**
 * Eksik belgelerden hangileri malı ikinci kez yazabilir (saf; server/services/stok-geri-getir.ts). Belgeler kasadan
 * gittikten sonra mal yeniden girilmişse eski belge de yenisi de gelince adet rafta olanın üstüne çıkar.
 *
 * - **Çakışma:** eski belge kasada yokken uygulanmış bir mal kabul aynı ürünü yazıyor. Eski belgenin türüne bakılmaz: sayım
 *   ve transfer de o malı yazar. Aynı türden mal kabul ürünü başka olsa da sayılır (aynı mal başka ürün kaydına girilmiş
 *   olabilir); aynı ürünün iki çıkışı ve iki transferi de. Eski mal kabulün ya da sayımın yazdığı yere ürünü getiren transfer
 *   de: mal başka yere yeniden girilip oraya taşınmış olabilir. Hangisi eksikse o işaretlenir, ikisi de eksikse eski olan.
 * - **Sayım malı tutar:** ürünü o yerde sonradan sayan, gelen ya da kasada duran bir sayım varsa önceki belgenin adedi
 *   sonucu değiştirmez. Eski belgenin yazdığı bir yer açıkta kalıyorsa yeniden girilen mal oraya transferle gelmiş olabilir:
 *   malın girildiği yerin sayımı yetmez, belge işaretlenir. İşaretlenen sayım bir şey tutmaz.
 * - **Birlikte:** işaretlenen belgenin ürününü yazan, onunla birlikte kasada durmuş öbür belgeler de işaretlenir. Mal kabulü
 *   gelmeyen ürünün çıkışı ya da sayımı gelmeyen ürünün mal kabulü tek başına yanlış adet verir.
 * - **Bilinmiyorsa uyarılır:** önceki belgenin sonrakinden önce gidip gitmediği bilinmiyorsa çakışma sayılır, belgeler
 *   birlikte durmuş sayılır (çakışan ikisi hariç), sayım kayıptan sonra yapılmış sayılmaz.
 */
export type BelgeYeri = number | null;

export interface GirilenBelge {
  id: number;
  tur: StokBelgeTuru;
  /** Kasada uygulandığı an */
  at: number;
  /** Kasada yok */
  eksik: boolean;
  /** Kasada ya da geri getirilebilir */
  hazir: boolean;
  /** Belgenin adedini yazdığı ürünler ve yerleri; sayımda rafta bulunanlar */
  mal: ReadonlyMap<string, ReadonlySet<BelgeYeri>>;
  /** Transferin malı getirdiği yer */
  varis?: BelgeYeri;
  /** Sayımın adedini belirlediği ürünün okutulduğu an (sıfırladığında bitişi); belirlemiyorsa null */
  tutar?: (productId: string, yer: BelgeYeri) => number | null;
}

interface Cift {
  x: GirilenBelge;
  y: GirilenBelge;
  hedef: GirilenBelge;
  /** Mal kabulle ya da malı getiren transferle çakışma: birlikte duran belgelere de geçer */
  mal: boolean;
  /** İkisinin de yazdığı ürünler; `yer` varsa yalnız orada */
  ortak: string[];
  yer?: BelgeYeri;
}

/** `belgeler` uygulanma sırasıyla; `yoktu(x, y)`: y uygulanırken x kasada değildi, bilinmiyorsa null. Dönen: seçili gelmeyecek eksik belgeler */
export function yenidenYazilanlar(belgeler: readonly GirilenBelge[], yoktu: (x: GirilenBelge, y: GirilenBelge) => boolean | null): Set<number> {
  const sira = new Map(belgeler.map((b, i) => [b.id, i]));
  const once = (a: GirilenBelge, b: GirilenBelge) => sira.get(a.id)! < sira.get(b.id)!;
  const sayimlar = belgeler.filter((b) => b.tutar && b.hazir);
  /** Belge → öbür belgelere de geçer mi */
  const isaretli = new Map<number, boolean>();
  const tutulur = (x: GirilenBelge, p: string, yer: BelgeYeri, kayiptanSonra: boolean) =>
    sayimlar.some((c) => once(x, c) && !isaretli.has(c.id) && (c.tutar!(p, yer) ?? -Infinity) > x.at && (!kayiptanSonra || yoktu(x, c) === true));
  /** Belgenin, gelince bir yerin adedini değiştireceği ürünler; bir sayım işaretlenince yeniden bakılır */
  const etkiler = new Map<number, Set<string>>();
  const etkileri = (x: GirilenBelge) => {
    let l = etkiler.get(x.id);
    if (!l) etkiler.set(x.id, (l = new Set([...x.mal].flatMap(([p, yerler]) => ([...yerler].some((yer) => !tutulur(x, p, yer, false)) ? [p] : [])))));
    return l;
  };
  const isaretle = (b: GirilenBelge, mal: boolean) => {
    if (b.tutar && !isaretli.has(b.id)) etkiler.clear();
    isaretli.set(b.id, mal);
  };
  /** `y`nin yazdığı mal, `x`in yerlerinde ya da girildiği yerde kayıptan sonraki bir sayımla tutulmuyor */
  const girilmis = (x: GirilenBelge, y: GirilenBelge, p: string) => [...y.mal.get(p)!, ...[...x.mal.values()].flatMap((yerler) => [...yerler])].some((yer) => !tutulur(x, p, yer, true));

  const ciftler: Cift[] = [];
  belgeler.forEach((y, j) => {
    for (const x of belgeler.slice(0, j)) {
      const hedef = x.eksik ? x : y;
      if (!hedef.eksik || !hedef.hazir) continue;
      const { varis } = y;
      if (varis !== undefined && (x.tur === 'mal_kabul' || x.tur === 'sayim')) {
        const ortak = [...x.mal].flatMap(([p, yerler]) => (yerler.has(varis) && y.mal.has(p) ? [p] : []));
        if (ortak.length && yoktu(x, y) !== false) ciftler.push({ x, y, hedef, mal: true, ortak, yer: varis });
        continue;
      }
      const mal = y.tur === 'mal_kabul' && (x.eksik || x.tur !== 'cikis');
      if (!mal && (x.tur !== y.tur || (x.tur !== 'cikis' && x.tur !== 'transfer'))) continue;
      const ortak = [...x.mal.keys()].filter((p) => y.mal.has(p));
      if ((ortak.length || (x.eksik && x.tur === 'mal_kabul')) && yoktu(x, y) !== false) ciftler.push({ x, y, hedef, mal, ortak });
    }
  });
  const cakisir = ({ x, y, mal, ortak, yer }: Cift) =>
    ortak.some((p) => (yer === undefined ? etkileri(x).has(p) : !tutulur(x, p, yer, false))) ||
    (mal && y.tur === 'mal_kabul' && x.eksik && x.tur === 'mal_kabul' && etkileri(x).size > 0 && [...y.mal.keys()].some((p) => girilmis(x, y, p)));
  const cakisabilir = new Set(ciftler.map(({ x, y }) => `${x.id}:${y.id}`));
  const birlikte = (x: GirilenBelge, y: GirilenBelge) => {
    const yok = yoktu(x, y);
    return yok === null ? !cakisabilir.has(`${x.id}:${y.id}`) : !yok;
  };
  /** `x`, işaretli `f` gelmeyince yanlış adet verir */
  const bagli = (f: GirilenBelge, x: GirilenBelge) =>
    [...etkileri(x)].some((p) => etkileri(f).has(p) || (once(x, f) && !!f.tutar && [...x.mal.get(p)!].some((yer) => f.tutar!(p, yer) !== null))) && (once(f, x) ? birlikte(f, x) : birlikte(x, f));

  for (let degisti = true; degisti; ) {
    degisti = false;
    for (const c of ciftler) {
      const eski = isaretli.get(c.hedef.id);
      if (eski === true || eski === c.mal || !cakisir(c)) continue;
      isaretle(c.hedef, c.mal);
      degisti = true;
    }
    for (const f of belgeler) {
      if (isaretli.get(f.id) !== true) continue;
      for (const x of belgeler) {
        if (!x.eksik || !x.hazir || isaretli.get(x.id) === true || !bagli(f, x)) continue;
        isaretle(x, true);
        degisti = true;
      }
    }
  }
  return new Set(isaretli.keys());
}
