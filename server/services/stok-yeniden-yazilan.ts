/**
 * Eksik belgelerden hangileri seçili gelmez (saf; server/services/stok-geri-getir.ts). Eksik belge yalnız, o yokken malına
 * hiçbir belgenin dokunmadığı kesinse seçili gelir: uyarı ucuzdur, sessizce yanlış adet değildir.
 *
 * - **Kural:** belge kasada yokken uygulanmış ya da uygulanmış olabilecek başka bir belge onun bir ürününü yazıyorsa belge
 *   işaretlenir. Belgelerin türüne, yerine ve adedin yönüne bakılmaz; sayımın ürünleri sıfırladıkları dahil adedini belirlediği
 *   her üründür. İki mal kabul, ürünleri başka olsa da çakışır: aynı mal başka ürün kaydına girilmiş olabilir. İkisinden hangisi
 *   eksikse o işaretlenir, ikisi de eksikse eski olan.
 * - **Tek istisna:** eskisi kesin yokken yapılmış bir sayım, ürünün adedini iki belgenin de yazdığı her yerde belirliyorsa
 *   sonucu eski belgeye bağlı değildir. İşaretli ya da geri getirilemeyen sayım istisna olmaz.
 * - **Eşlik edenler:** işaretli belgeyle ortak ürünü olan eksik belge de, aynı istisna yoksa, işaretlenir.
 */
export type BelgeYeri = number | null;

export interface GirilenBelge {
  id: number;
  malKabul: boolean;
  /** Kasada uygulandığı an */
  at: number;
  /** Kasada yok */
  eksik: boolean;
  /** Adedini yazdığı ürünler; bilinmiyorsa hepsi */
  urunler: ReadonlySet<string>;
  /** Yazdığı yerler; bilinmiyorsa null */
  yerler: readonly BelgeYeri[] | null;
  /** Kasada duran ya da geri getirilebilen sayımda, ürünün okutulduğu an (sıfırladığında bitişi); adedini belirlemiyorsa null */
  tutar?: (productId: string) => number | null;
}

/** `belgeler` uygulanma sırasıyla; `yoktu(x, y)`: y uygulanırken x kasada değildi, bilinmiyorsa null. Dönen: seçili gelmeyecek eksik belgeler */
export function yenidenYazilanlar(belgeler: readonly GirilenBelge[], yoktu: (x: GirilenBelge, y: GirilenBelge) => boolean | null): Set<number> {
  const isaretli = new Set<number>();
  const sayimlar = belgeler.flatMap((c, sira) => (c.tutar ? [{ ...c, sira, tutar: c.tutar }] : []));
  /** Belge kesin yokken yapılmış sonraki sayımlar, belgenin sırasıyla */
  const yokken = belgeler.map((x, i) => sayimlar.filter((c) => c.sira > i && yoktu(x, c) === true));
  /** İkisinin de yazdığı (`hepsi`: `x`in yazdığı) ürünlerden birinin adedi `x`e bağlı mı; `y` sonraki, `i` `x`in sırası */
  const bagli = (x: GirilenBelge, i: number, y: GirilenBelge, hepsi: boolean) => {
    const yerler = x.yerler && y.yerler && [...x.yerler, ...y.yerler];
    const tutan = yokken[i]!.filter((c) => !isaretli.has(c.id) && yerler?.every((yer) => c.yerler!.includes(yer)));
    for (const p of x.urunler) if ((hepsi || y.urunler.has(p)) && !tutan.some((c) => (c.tutar(p) ?? -Infinity) > x.at)) return true;
    return false;
  };

  for (let onceki = -1; onceki < isaretli.size; ) {
    onceki = isaretli.size;
    belgeler.forEach((x, i) => {
      for (const y of belgeler.slice(i + 1)) {
        const hedef = x.eksik ? x : y;
        if (hedef.eksik && !isaretli.has(hedef.id) && yoktu(x, y) !== false && bagli(x, i, y, x.malKabul && y.malKabul)) isaretli.add(hedef.id);
        if (x.eksik && y.eksik && isaretli.has(x.id) !== isaretli.has(y.id) && bagli(x, i, y, false)) isaretli.add(x.id).add(y.id);
      }
    });
  }
  return isaretli;
}
