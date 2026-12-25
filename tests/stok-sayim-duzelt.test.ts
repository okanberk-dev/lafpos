import { describe, expect, it } from 'vitest';
import type { StokSayimAyrintisi } from '../server/db/schema';
import {
  anaGoreSira,
  arsivKarari,
  type ArsivKarari,
  type ArsivSatiri,
  bakiyeleriTopla,
  beklenenAdet,
  belgeleriSirala,
  type Defter,
  type DefterBelgesi,
  type DefterDegisikligi,
  type DefterHareketi,
  duzeltmeyiDenetle,
  type EklenenBelge,
  sayimlariDuzelt,
  type SayimDuzeltmesi,
} from '../server/services/stok-sayim-duzelt';

/**
 * Sayımların yeniden hesabı (server/services/stok-sayim-duzelt.ts). Ölçü, modülden bağımsız yazılmış düz bir yeniden
 * oynatmadır (`oynat`): olaylar kasaya geldikleri sırayla işlenir, her belge o ana dek yazılmış hareketlere bakar. Deneme
 * satışlı defterden satışları silip düzeltmek, aynı olayları o satışlar hiç olmadan oynatmakla aynı defteri vermelidir.
 */

// ─── Dünya ve düz yeniden oynatma ───────────────────────────────────────────

/** Sayım satırı: `[perakende kimliği, sayılan, ilk okutma, onaylandı mı]` */
type Satir = [number, number, number, boolean];
type Olay = { an: number } & (
  | { tur: 'satis'; siparis: string; gun: number; deneme: boolean; urun: string; adet: number }
  /** Satışın geri alınması; hasarlı iadede mal rafa dönmez */
  | { tur: 'iptal' | 'iade' | 'hasarli'; siparis: string; gun: number; deneme: boolean; urun: string; adet: number }
  | { tur: 'mal_kabul' | 'cikis'; id: number; yer: number | null; etkin: number; satirlar: [number, number][] }
  | { tur: 'transfer'; id: number; yer: number | null; hedef: number | null; etkin: number; satirlar: [number, number][] }
  | { tur: 'sayim'; id: number; yer: number | null; bitti: number; acilis: boolean; bolum: number[] | null; sifirla: boolean; satirlar: Satir[]; atlanan: string[] }
);
type Belge = Extract<Olay, { id: number }>;
type Sayim = Extract<Olay, { tur: 'sayim' }>;
type Esleme = Record<number, string>;

/** Ürünler: 1 ve 2 numaralı panel ürünleri önce aynı kasa ürününe düşer, katalog bölününce ayrılır */
const ONCE: Esleme = { 1: 'cift', 2: 'cift', 3: 'havlu', 4: 'yastik', 5: 'kumas' };
const BOLUNMUS: Esleme = { ...ONCE, 2: 'ikiz' };
/** Kesirli birimli ve perakende kimliği olmayan ürün sayıma girmez, sıfırlanmaz */
const DISARIDA = ['kumas', 'kasada-acilan'];
const URUNLER = ['cift', 'ikiz', 'havlu', 'yastik', ...DISARIDA];
/** O günkü katalogda sıfırlamanın dokunmadığı ürünler: panel ürününe henüz bağlanmamış kasa ürünü de kimliksizdir */
const dokunulmayan = (esle: Esleme) => URUNLER.filter((u) => DISARIDA.includes(u) || !Object.values(esle).includes(u));

const grupla = (o: Sayim, esle: Esleme) => {
  const g = new Map<string, Satir[]>();
  for (const s of o.satirlar) g.set(esle[s[0]]!, [...(g.get(esle[s[0]]!) ?? []), s]);
  return g;
};

/** Sayımın kasada saklanan ayrıntısı */
function ayrintisi(o: Sayim, esle: Esleme, kaynak: 'kasa' | 'panel'): StokSayimAyrintisi {
  return {
    kaynak,
    yer: o.yer,
    bitti: o.bitti,
    acilis: o.acilis,
    kapsam: o.bolum ? 'bolum' : 'tam',
    kapsamUrunler: (o.bolum ?? []).map((k) => [k, esle[k]!]),
    sayilmayanlar: o.sifirla ? 'sifirla' : 'degistirme',
    satirlar: o.satirlar.filter((s) => s[3] && !DISARIDA.includes(esle[s[0]]!)).map((s) => [s[0], esle[s[0]]!, s[1], s[2]]),
    reddedilen: o.satirlar.filter((s) => !s[3]).map((s) => [s[0], esle[s[0]]!, s[1], s[2]]),
    uygulanmayan: o.satirlar.filter((s) => s[3] && DISARIDA.includes(esle[s[0]]!)).map((s) => [s[0], esle[s[0]]!]),
    disarida: [...dokunulmayan(esle), ...o.atlanan],
  };
}

interface Oynatilan extends Defter {
  hareketler: DefterHareketi[];
  belgeler: DefterBelgesi[];
}

/** Olayları boş (ya da verilen) deftere sırayla işler; her belge yalnız o ana dek yazılanlara bakar */
function oynat(olaylar: readonly Olay[], esleOf: (o: Belge) => Esleme, ilkNo = 0): Oynatilan {
  const hareketler: DefterHareketi[] = [];
  const belgeler: DefterBelgesi[] = [];
  let no = ilkNo;
  const yaz = (m: Partial<DefterHareketi> & Pick<DefterHareketi, 'productId' | 'qty' | 'type' | 'ref' | 'at'>) => hareketler.push({ id: ++no, effectiveAt: null, locationId: null, originalQty: null, ...m });
  for (const o of olaylar) {
    if (o.tur === 'satis') yaz({ productId: o.urun, qty: -o.adet, type: 'satis', ref: o.siparis, at: o.an });
    else if ('siparis' in o) {
      if (o.tur === 'iptal') {
        yaz({ productId: o.urun, qty: o.adet, type: 'iptal', ref: o.siparis, at: o.an });
        continue;
      }
      yaz({ productId: o.urun, qty: o.adet, type: 'iade', ref: `iade-${o.siparis}`, at: o.an });
      if (o.tur === 'hasarli') yaz({ productId: o.urun, qty: -o.adet, type: 'iade_hasarli', ref: `iade-${o.siparis}`, at: o.an });
    } else {
      const esle = esleOf(o);
      const sira = Math.max(0, ...hareketler.map((m) => m.id), ...belgeler.map((b) => b.sira!));
      const ref = String(o.id);
      // Kasa gibi: aynı sıradaki belgenin anı öncekinden büyük (saat ilerlememiş ya da geri alınmış olsa da)
      const an = Math.max(o.an, ...belgeler.filter((b) => b.sira === sira).map((b) => b.appliedAt + 1));
      belgeler.push({ panelDocId: o.id, kind: o.tur, appliedAt: an, sira, detail: o.tur === 'sayim' ? ayrintisi(o, esle, 'kasa') : null });
      if (o.tur !== 'sayim') {
        for (const [k, adet] of o.satirlar) {
          yaz({ productId: esle[k]!, qty: o.tur === 'mal_kabul' ? adet : -adet, type: o.tur, ref, at: an, effectiveAt: o.etkin, locationId: o.yer });
          if (o.tur === 'transfer') yaz({ productId: esle[k]!, qty: adet, type: 'transfer', ref, at: an, effectiveAt: o.etkin, locationId: o.hedef });
        }
        continue;
      }
      const once = [...hareketler];
      const olan = (urun: string, t: number) => once.filter((m) => m.productId === urun && m.locationId === o.yer && (m.effectiveAt ?? m.at) <= t).reduce((n, m) => n + m.qty, 0);
      const type = o.acilis ? 'acilis' : 'sayim';
      const gruplar = grupla(o, esle);
      for (const [urun, satirlar] of gruplar) {
        if (DISARIDA.includes(urun) || !satirlar.some((s) => s[3])) continue;
        const t = Math.min(...satirlar.map((s) => s[2]));
        const bas = [...satirlar].sort((a, b) => a[0] - b[0])[0]!;
        const qty = bas[3] ? satirlar.reduce((n, s) => n + s[1], 0) - olan(urun, t) : 0;
        yaz({ productId: urun, qty, type, ref, at: an, effectiveAt: t, locationId: o.yer });
      }
      if (!o.sifirla) continue;
      for (const urun of URUNLER) {
        if (dokunulmayan(esle).includes(urun) || gruplar.has(urun) || o.atlanan.includes(urun) || (o.bolum && !o.bolum.some((k) => esle[k] === urun))) continue;
        const n = olan(urun, o.bitti);
        if (n) yaz({ productId: urun, qty: -n, type, ref, at: an, effectiveAt: o.bitti, locationId: o.yer });
      }
    }
  }
  return { hareketler, belgeler };
}

/** Düzeltmeyi deftere yazar (kasanın yapacağı gibi), yeni defteri öz denetimden geçirir */
function yaz(d: Defter, degisiklik: DefterDegisikligi, x: SayimDuzeltmesi): Oynatilan {
  const silinen = new Set(degisiklik.silinen ?? []);
  let no = Math.max(0, ...d.hareketler.map((m) => m.id));
  const degisen = new Map(x.degisen.map((m) => [m.id, m]));
  const sira = new Map(x.siralar.map((s) => [s.panelDocId, s.sira]));
  const y = {
    hareketler: [...d.hareketler.filter((m) => !silinen.has(m.id)).map((m) => ({ ...m, ...degisen.get(m.id) })), ...x.eklenen.map((m) => ({ ...m, id: ++no }))],
    belgeler: [...d.belgeler.map((b) => ({ ...b, sira: b.sira ?? sira.get(b.panelDocId)! })), ...x.belgeler],
  };
  duzeltmeyiDenetle(y, x.denetim, bakiyeleriTopla(y.hareketler));
  return y;
}
const duzelt = (d: Defter, degisiklik: DefterDegisikligi) => yaz(d, degisiklik, sayimlariDuzelt(d, degisiklik));

/**
 * Karşılaştırılan hâl: bakiyeler ve belge satırları (0 adetlik satır yok sayılır; satışlar numarasız). `ansiz`: belge
 * satırının yazıldığı an karşılaştırılmaz (saat oynarken an, aynı sıradaki öbür belgelere bağlıdır; satışsız oynatmada başka)
 */
function hal(d: Defter, ansiz = false) {
  const b = bakiyeleriTopla(d.hareketler);
  const dolu = (m: Map<string, number>) => Object.fromEntries([...m].filter((x) => x[1] !== 0).sort((x, y) => (x[0] < y[0] ? -1 : 1)));
  return {
    toplam: dolu(b.toplam),
    depo: dolu(b.depo),
    satirlar: d.hareketler
      .filter((m) => m.qty !== 0)
      .map((m) => [m.ref, m.type, m.productId, m.locationId, m.effectiveAt ?? m.at, ansiz && m.effectiveAt !== null ? '' : m.at, m.qty].join('|'))
      .sort(),
  };
}

// ─── Rastgele dünyalar ──────────────────────────────────────────────────────

function rastgele(tohum: number) {
  let s = tohum >>> 0;
  const r = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const tam = (n: number) => Math.floor(r() * n);
  return { tam, belki: (p: number) => r() < p, sec: <T>(l: readonly T[]) => l[tam(l.length)]! };
}
type Zar = ReturnType<typeof rastgele>;

interface Dunya {
  olaylar: Olay[];
  /** Bu sıradan sonraki belgeler bölünmüş katalogla eşlenir */
  bolunme: number;
}

/** `uzunluk` olay; `an` tekil artar (`saatOynar`: yerinde sayar ya da geri gider), etkin anlar geçmiş olayların anlarından seçilir (eşit anlar ve geç gelen belge) */
function dunya(z: Zar, uzunluk: number, o: { basAn?: number; basId?: number; bolunur?: boolean; denemeOrani?: number; saatOynar?: boolean } = {}): Dunya {
  const olaylar: Olay[] = [];
  let an = o.basAn ?? 100;
  const bas = an;
  const bolunme = o.bolunur && z.belki(0.5) ? z.tam(uzunluk) : uzunluk;
  let id = o.basId ?? 1;
  // Onay sırası uygulama sırası değildir: numaralar karışık
  const idler = Array.from({ length: uzunluk }, (_, i) => id + i).sort(() => z.tam(3) - 1);
  const satislar: Extract<Olay, { tur: 'satis' }>[] = [];
  const acik = new Set<string>();
  const gecmis = (enCok: number) => (z.belki(0.15) ? bas - 5 : enCok - z.tam(Math.min(enCok - bas + 1, z.belki(0.5) ? 4 : 1000)));
  const yer = () => z.sec([null, null, null, 7, 8]);
  for (let i = 0; i < uzunluk; i++) {
    an = o.saatOynar ? Math.max(bas, an + z.sec([0, 0, 1, 2, -1, -6])) : an + 1 + z.tam(2);
    const zar = z.tam(100);
    if (zar < 40) {
      const s = { tur: 'satis' as const, an, siparis: `s${o.basId ?? 0}-${i}`, gun: 1 + Math.floor((i * 4) / uzunluk), deneme: z.belki(o.denemeOrani ?? 0.8), urun: z.sec(URUNLER), adet: 1 + z.tam(4) };
      // Rafı boşaltan satış: sayımda sıfırlanacak bir şey kalmaz, satırı da olmaz
      const raf = z.belki(0.4) ? oynat(olaylar, () => ONCE).hareketler.reduce((n, m) => n + (m.productId === s.urun && m.locationId === null ? m.qty : 0), 0) : 0;
      if (raf > 0) s.adet = raf;
      satislar.push(s);
      acik.add(s.siparis);
      olaylar.push(s);
    } else if (zar < 52) {
      const s = satislar.length ? z.sec(satislar) : null;
      if (!s || !acik.delete(s.siparis)) continue;
      olaylar.push({ ...s, tur: z.sec(['iptal', 'iade', 'hasarli'] as const), an });
    } else if (zar < 78) {
      const satirlar = [1, 2, 3, 4, 5].filter(() => z.belki(0.45)).map((k): [number, number] => [k, 1 + z.tam(9)]);
      const ortak = { id: idler[id++ - (o.basId ?? 1)]!, an, etkin: gecmis(an), satirlar };
      const tur = z.sec(['mal_kabul', 'mal_kabul', 'cikis', 'transfer'] as const);
      if (tur !== 'transfer') olaylar.push({ ...ortak, tur, yer: yer() });
      else {
        const [a, b] = z.sec([[null, 7], [7, null], [7, 8], [8, null]] as const);
        olaylar.push({ ...ortak, tur, yer: a, hedef: b });
      }
    } else {
      const bitti = gecmis(an);
      const satirlar = [1, 2, 3, 4, 5].filter(() => z.belki(0.45)).map((k): Satir => [k, z.tam(8), Math.max(bas - 6, bitti - z.tam(6)), z.belki(0.8)]);
      const bolum = z.belki(0.3) ? [1, 2, 3, 4, 5].filter((k) => satirlar.some((s) => s[0] === k) || z.belki(0.5)) : null;
      olaylar.push({
        tur: 'sayim',
        id: idler[id++ - (o.basId ?? 1)]!,
        an,
        yer: yer(),
        bitti,
        acilis: z.belki(0.2),
        bolum,
        sifirla: z.belki(0.7),
        satirlar,
        atlanan: z.belki(0.1) ? [z.sec(['havlu', 'yastik'])] : [],
      });
    }
  }
  return { olaylar, bolunme: bolunme >= uzunluk ? Infinity : (olaylar[bolunme]?.an ?? Infinity) };
}

const deneme = (o: Olay) => 'deneme' in o && o.deneme;
/** Olayların hareketleri: silinecek satışların numaraları (iade belgesinin hareketleri siparişiyle birlikte) */
const satisNolari = (d: Defter, olaylar: readonly Olay[]) => {
  const ref = new Set(olaylar.flatMap((o) => ('siparis' in o ? [o.siparis, `iade-${o.siparis}`] : [])));
  return d.hareketler.filter((m) => m.ref !== null && ref.has(m.ref)).map((m) => m.id);
};
const N = 2_000;
/** Tohum başına dener; tutmazsa tohumu söyler */
function hepsi(n: number, dene: (z: Zar, tohum: number) => void) {
  for (let t = 1; t <= n; t++) {
    try {
      dene(rastgele(t), t);
    } catch (e) {
      (e as Error).message = `tohum ${t}: ${(e as Error).message}`;
      throw e;
    }
  }
}

describe('düz yeniden oynatmayla aynı sonuç (rastgele defterler)', () => {
  it('deneme satışları tek çağrıda ya da gün gün silinsin, sonuç o satışlar hiç olmamış gibi; sırası boş eski belgelerde de', () => {
    let duzeltilen = 0;
    let eklenen = 0;
    hepsi(N, (z) => {
      const w = dunya(z, 10 + z.tam(30), { bolunur: true });
      const esle = (o: Belge) => (o.an >= w.bolunme ? BOLUNMUS : ONCE);
      const d = oynat(w.olaylar, esle);
      const beklenenHal = hal(oynat(w.olaylar.filter((o) => !deneme(o)), esle));
      const silinen = satisNolari(d, w.olaylar.filter(deneme));
      const x = sayimlariDuzelt(d, { silinen });
      duzeltilen += x.degisen.length;
      eklenen += x.sifirlanan.length;
      expect(x.sifirlanan.every((s) => s.kesin)).toBe(true);
      expect(hal(yaz(d, { silinen }, x))).toEqual(beklenenHal);
      const eski = { ...d, belgeler: d.belgeler.map((b) => ({ ...b, sira: null })) };
      for (const bas of [d, eski]) {
        let g: Defter = bas;
        for (const gun of [1, 2, 3, 4].sort(() => z.tam(3) - 1)) g = duzelt(g, { silinen: satisNolari(g, w.olaylar.filter((o) => deneme(o) && 'gun' in o && o.gun === gun)) });
        expect(hal(g)).toEqual(beklenenHal);
      }
    });
    // Sınama boş dönmüyor
    expect(duzeltilen).toBeGreaterThan(N);
    expect(eklenen).toBeGreaterThan(N / 20);
  });

  it('boşalmış deftere deneme belgeleri bir ya da iki seferde geri konur; ardından gün silinir', () => {
    hepsi(N, (z) => {
      const once = dunya(z, 8 + z.tam(16));
      const sonra = dunya(z, 4 + z.tam(14), { basAn: 1_000, basId: 500, denemeOrani: 0.5 });
      const belgeler = once.olaylar.filter((o): o is Belge => 'id' in o);
      // Katalog deneme bitince bölündü: geri konan belge bugünkü katalogla eşlenir
      const bugun = z.belki(0.5) ? BOLUNMUS : ONCE;
      const simdi = oynat(sonra.olaylar, () => bugun, 300);
      const geri = (l: Belge[]): EklenenBelge[] =>
        l.map((o) => ({
          belge: { panelDocId: o.id, kind: o.tur, appliedAt: o.an, sira: 0, detail: o.tur === 'sayim' ? ayrintisi(o, bugun, 'panel') : null },
          hareketler:
            o.tur === 'sayim'
              ? undefined
              : o.satirlar.flatMap(([k, adet]) => {
                  const m = { productId: bugun[k]!, effectiveAt: o.etkin };
                  if (o.tur === 'transfer') return [{ ...m, qty: -adet, locationId: o.yer }, { ...m, qty: adet, locationId: o.hedef }];
                  return [{ ...m, qty: o.tur === 'cikis' ? -adet : adet, locationId: o.yer }];
                }),
        }));
      const beklenenHal = hal(oynat([...belgeler, ...sonra.olaylar], () => bugun));
      const tek = duzelt(simdi, { eklenen: geri(belgeler) });
      expect(hal(tek)).toEqual(beklenenHal);
      const ilk = belgeler.filter(() => z.belki(0.5));
      const iki = duzelt(duzelt(simdi, { eklenen: geri(ilk) }), { eklenen: geri(belgeler.filter((b) => !ilk.includes(b))) });
      expect(hal(iki)).toEqual(beklenenHal);
      const silinen = sonra.olaylar.filter(deneme);
      const satissiz = hal(oynat([...belgeler, ...sonra.olaylar.filter((o) => !deneme(o))], () => bugun));
      for (const g of [tek, iki]) expect(hal(duzelt(g, { silinen: satisNolari(g, silinen) }))).toEqual(satissiz);
    });
  });

  it('yedekten dönen kasada eksik belgeler uygulandıkları ana göre araya girer; satışlar aynı çağrıda silinebilir', () => {
    hepsi(N, (z) => {
      const w = dunya(z, 10 + z.tam(25));
      const eksik = w.olaylar.filter((o): o is Belge => 'id' in o && z.belki(0.3));
      const d = oynat(w.olaylar.filter((o) => !(eksik as Olay[]).includes(o)), () => ONCE);
      const tam = oynat(w.olaylar, () => ONCE);
      const eklenen = eksik.map(
        (o): EklenenBelge => ({
          belge: { panelDocId: o.id, kind: o.tur, appliedAt: o.an, sira: null, detail: o.tur === 'sayim' ? ayrintisi(o, ONCE, 'panel') : null },
          hareketler: o.tur === 'sayim' ? [] : tam.hareketler.filter((m) => m.ref === String(o.id)).map((m) => ({ productId: m.productId, qty: m.qty, effectiveAt: m.effectiveAt!, locationId: m.locationId })),
        }),
      );
      expect(hal(duzelt(d, { eklenen }))).toEqual(hal(tam));
      const ilk = eklenen.filter(() => z.belki(0.5));
      expect(hal(duzelt(duzelt(d, { eklenen: ilk }), { eklenen: eklenen.filter((e) => !ilk.includes(e)) }))).toEqual(hal(tam));
      expect(hal(duzelt(d, { eklenen, silinen: satisNolari(d, w.olaylar.filter(deneme)) }))).toEqual(hal(oynat(w.olaylar.filter((o) => !deneme(o)), () => ONCE)));
    });
  });

  it('sayımı düzeltmeden silinmiş gün panelin arşiviyle onarılır', () => {
    hepsi(N, (z) => {
      const w = dunya(z, 10 + z.tam(25));
      const d = oynat(w.olaylar, () => ONCE);
      const silinen = new Set(satisNolari(d, w.olaylar.filter(deneme)));
      const bozuk = { ...d, hareketler: d.hareketler.filter((m) => !silinen.has(m.id)) };
      const arsiv = new Map<number, ArsivKarari>();
      for (const o of w.olaylar) {
        if (o.tur !== 'sayim') continue;
        const k = arsivKarari(d.belgeler.find((b) => b.panelDocId === o.id)!, bozuk.hareketler, arsivi(d, o, ONCE), [10_000]);
        expect(k.supheli).toEqual([]);
        arsiv.set(o.id, k);
      }
      const x = sayimlariDuzelt(bozuk, { arsiv });
      expect(x.sifirlanan.every((s) => !s.kesin)).toBe(true);
      expect(hal(yaz(bozuk, {}, x))).toEqual(hal(oynat(w.olaylar.filter((o) => !deneme(o)), () => ONCE)));
    });
  });

  it('saat yerinde sayarken ya da geri alınmışken uygulanan belgeler uygulandıkları sırada kalır', () => {
    let esit = 0;
    hepsi(N, (z) => {
      const w = dunya(z, 10 + z.tam(30), { saatOynar: true });
      const d = oynat(w.olaylar, () => ONCE);
      esit += w.olaylar.filter((o, i) => i && 'id' in o && 'id' in w.olaylar[i - 1]! && o.an <= w.olaylar[i - 1]!.an).length;
      expect(belgeleriSirala(d).map((b) => b.panelDocId)).toEqual(d.belgeler.map((b) => b.panelDocId));
      const beklenenHal = hal(oynat(w.olaylar.filter((o) => !deneme(o)), () => ONCE), true);
      expect(hal(duzelt(d, { silinen: satisNolari(d, w.olaylar.filter(deneme)) }), true)).toEqual(beklenenHal);
      let g: Defter = d;
      for (const gun of [3, 1, 4, 2]) g = duzelt(g, { silinen: satisNolari(g, w.olaylar.filter((o) => deneme(o) && 'gun' in o && o.gun === gun)) });
      expect(hal(g, true)).toEqual(beklenenHal);
    });
    expect(esit).toBeGreaterThan(N);
  });

  /**
   * Eski sayımın ayrıntısı panelin arşivinden, bugünkü katalogla: sonucu tutmayan her ürün listelenmiş olmalı (kesin
   * olmayan sıfırlama satırı ya da `belirsiz`). Bölünen ürün bölünmeden önce de kasada satılır; kapsamı ürün listesinden
   * okunan bölüm sayımı bölünmüş katalogla sınanmaz. Sayımların yarısında baş satır rafı tutar (fark 0)
   */
  const eskiDunya = (z: Zar, birlesir = false) => {
    const w = dunya(z, 10 + z.tam(30), { bolunur: !birlesir });
    const bolundu = birlesir || w.bolunme !== Infinity;
    const ayri = z.belki(0.5) ? BOLUNMUS : { ...ONCE, 1: 'ikiz' };
    // Birleşme: sayım günü iki ürün, bugün tek ürün
    const sonra = birlesir ? ONCE : ayri;
    const esle = (o: Belge) => (birlesir ? ayri : o.an >= w.bolunme ? sonra : ONCE);
    const olaylar: Olay[] = [];
    for (const o of w.olaylar) {
      if (o.tur !== 'sayim') {
        olaylar.push(o);
        continue;
      }
      const s: Sayim = { ...o, bolum: bolundu ? null : o.bolum, satirlar: o.satirlar.map((x): Satir => [...x]) };
      const olan = z.belki(0.5) ? oynat(olaylar, esle).hareketler : [];
      for (const [urun, l] of olan.length ? grupla(s, esle(s)) : []) {
        const t = Math.min(...l.map((x) => x[2]));
        const n = olan.reduce((x, m) => x + (m.productId === urun && m.locationId === s.yer && (m.effectiveAt ?? m.at) <= t ? m.qty : 0), 0);
        l[0]![1] = Math.max(0, n - l.slice(1).reduce((x, r) => x + r[1], 0));
      }
      olaylar.push(s);
    }
    return { olaylar, esle, bugun: bolundu ? sonra : ONCE, bolundu };
  };
  /** Listelenenler dışındaki ürünlerin bakiyesi */
  const kesinler = (d: Defter, liste: ReadonlySet<string>) => {
    const { toplam, depo } = hal(d);
    return [toplam, depo].map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !liste.has(k.split(':').at(-1)!))));
  };

  it.each([['bölünen', false], ['birleşen', true]])('ayrıntısı sonradan panelden gelen sayım, %s katalogla: sonucu tutmayan her ürün listede', (_ad, birlesir) => {
    let tutan = 0;
    let belirsiz = 0;
    hepsi(N, (z) => {
      const { olaylar, esle, bugun, bolundu } = eskiDunya(z, birlesir);
      const d = paneldenDolan(oynat(olaylar, esle), olaylar, bugun);
      const dogru = oynat(olaylar.filter((o) => !deneme(o)), esle);
      const liste = new Set<string>();
      let g: Defter = d;
      const gunler = z.belki(0.5) ? [[1, 2, 3, 4]] : [[2], [4], [1], [3]];
      for (const l of gunler) {
        const silinen = satisNolari(g, olaylar.filter((o) => deneme(o) && 'gun' in o && l.includes(o.gun)));
        const x = sayimlariDuzelt(g, { silinen });
        expect(x.sifirlanan.every((s) => !s.kesin)).toBe(true);
        for (const s of [...x.sifirlanan, ...x.belirsiz]) liste.add(s.productId);
        belirsiz += x.belirsiz.length;
        const eski = g.hareketler;
        const sifir = (b: { belge: number; productId: string }) => eski.some((m) => m.ref === String(b.belge) && m.productId === b.productId && m.qty === 0);
        // Reddedilen satır yoksa hiçbir 0 hareketi belirsiz değildir
        if (!olaylar.some((o) => o.tur === 'sayim' && o.satirlar.some((s) => !s[3]))) expect(x.belirsiz.filter(sifir)).toEqual([]);
        // Katalog aynıysa: 0 hareketi ya da yalnız reddedilen satırı olan sessiz ürün
        const reddedilen = (b: { belge: number; productId: string }) => olaylar.some((o) => o.tur === 'sayim' && o.id === b.belge && o.satirlar.some((r) => !r[3] && bugun[r[0]] === b.productId));
        if (!bolundu) expect(x.belirsiz.every((b) => sifir(b) || reddedilen(b))).toBe(true);
        g = yaz(g, { silinen }, x);
      }
      expect(kesinler(g, liste)).toEqual(kesinler(dogru, liste));
      if (!liste.size) tutan++;
    });
    expect(belirsiz).toBeGreaterThan(N / 100);
    expect(tutan).toBeGreaterThan(N / 2);
  });

  it('onarımda bugünkü katalog başka eşlese de sonucu tutmayan her ürün listede', () => {
    let arsivden = 0;
    let eksik = 0;
    hepsi(N, (z) => {
      const { olaylar, esle, bugun } = eskiDunya(z);
      const d = oynat(olaylar, esle);
      const silinen = new Set(satisNolari(d, olaylar.filter(deneme)));
      const bozuk = paneldenDolan({ ...d, hareketler: d.hareketler.filter((m) => !silinen.has(m.id)) }, olaylar, bugun);
      const arsiv = new Map<number, ArsivKarari>();
      const liste = new Set<string>();
      for (const o of olaylar) {
        if (o.tur !== 'sayim') continue;
        // Arada bir satırın bugün karşılığı yok
        const satirlar = arsivi(d, o, esle(o), bugun).map((s) => (z.belki(0.03) ? { ...s, urun: null } : s));
        const k = arsivKarari(bozuk.belgeler.find((b) => b.panelDocId === o.id)!, bozuk.hareketler, satirlar, [10_000]);
        for (const id of k.supheli) liste.add(id);
        arsivden += k.sayilan.size;
        arsiv.set(o.id, k);
      }
      const x = sayimlariDuzelt(bozuk, { arsiv });
      for (const s of [...x.sifirlanan, ...x.belirsiz]) liste.add(s.productId);
      eksik += x.belirsiz.length;
      expect(kesinler(yaz(bozuk, {}, x), liste)).toEqual(kesinler(oynat(olaylar.filter((o) => !deneme(o)), esle), liste));
    });
    expect(arsivden).toBeGreaterThan(N);
    expect(eksik).toBeGreaterThan(N / 50);
  });
});

/** Eski sayım: ayrıntısı panelin arşivinden, bugünkü katalogla; sayım günü dışarıda bırakılanlar bilinmiyor */
const paneldenDolan = <D extends Defter>(d: D, olaylar: readonly Olay[], bugun: Esleme): D => ({
  ...d,
  belgeler: d.belgeler.map((b) => {
    const o = olaylar.find((x): x is Sayim => x.tur === 'sayim' && x.id === b.panelDocId);
    return o ? { ...b, detail: { ...ayrintisi(o, bugun, 'panel'), disarida: [] } } : b;
  }),
});

/**
 * Sayımın panelde duran satırları: ürünün farkı perakende kimliği en küçük satırda, sıfırlananlar 0 sayılmış. Gruplar sayım
 * günkü katalogla (`esle`), satırların ürünü bugünkü katalogla (`bugun`)
 */
function arsivi(d: Defter, o: Sayim, esle: Esleme, bugun: Esleme = esle): ArsivSatiri[] {
  const qty = new Map(d.hareketler.filter((m) => m.ref === String(o.id)).map((m) => [m.productId, m.qty]));
  const out: ArsivSatiri[] = [];
  for (const [urun, satirlar] of grupla(o, esle)) {
    const bas = Math.min(...satirlar.map((s) => s[0]));
    // Reddedilen baş satırda da panelde sonucun farkı durur (hareketi 0'dır)
    const farki = () => satirlar.reduce((n, s) => n + s[1], 0) - beklenenAdet(d, o.id, urun, o.yer, Math.min(...satirlar.map((s) => s[2])));
    for (const [perakendeId, sayilan, , onay] of satirlar)
      out.push({ perakendeId, urun: { productId: bugun[perakendeId]!, kimlikle: true }, sayilan, fark: perakendeId !== bas ? 0 : onay ? (qty.get(urun) ?? 0) : farki(), durum: !onay ? 'reddedildi' : DISARIDA.includes(urun) ? 'uygulanmadi' : 'uygulandi' });
    qty.delete(urun);
  }
  for (const [urun, n] of qty) out.push({ perakendeId: Number(Object.keys(esle).find((k) => esle[Number(k)] === urun)), urun: { productId: urun, kimlikle: true }, sayilan: 0, fark: n, durum: 'uygulandi' });
  return out;
}

// ─── Tasarımın örnekleri ────────────────────────────────────────────────────

const satis = (an: number, adet: number, o: { urun?: string; siparis?: string } = {}): Olay => ({ tur: 'satis', an, siparis: o.siparis ?? `s${an}`, gun: 1, deneme: true, urun: o.urun ?? 'havlu', adet });
const kabul = (an: number, id: number, satirlar: [number, number][], etkin = an): Olay => ({ tur: 'mal_kabul', an, id, yer: null, etkin, satirlar });
const sayim = (an: number, id: number, satirlar: Satir[], o: Partial<Sayim> = {}): Sayim => ({ tur: 'sayim', an, id, yer: null, bitti: an - 1, acilis: false, bolum: null, sifirla: false, satirlar, atlanan: [], ...o });
/** Deneme satışları silinince: bugünkü bakiye, yeni bakiye ve ürünün sayım satırları */
function dene(olaylar: Olay[], urun = 'havlu', esle: (o: Belge) => Esleme = () => ONCE, ansiz = false) {
  const d = oynat(olaylar, esle);
  const silinen = satisNolari(d, olaylar.filter(deneme));
  const y = duzelt(d, { silinen });
  expect(hal(y, ansiz)).toEqual(hal(oynat(olaylar.filter((o) => !deneme(o)), esle), ansiz));
  const bugun = bakiyeleriTopla(d.hareketler.filter((m) => !silinen.includes(m.id)));
  const b = bakiyeleriTopla(y.hareketler);
  return {
    once: d.hareketler.filter((m) => m.type === 'sayim' && m.productId === urun).map((m) => m.qty),
    satir: y.hareketler.filter((m) => m.type === 'sayim' && m.productId === urun).map((m) => m.qty),
    ilkAdet: y.hareketler.filter((m) => m.type === 'sayim' && m.productId === urun).map((m) => m.originalQty),
    bugun: bugun.toplam.get(urun) ?? 0,
    yeni: b.toplam.get(urun) ?? 0,
    depo: b.depo.get(`7:${urun}`) ?? 0,
  };
}

describe('tasarımın örnekleri', () => {
  it('sayımdan önceki satış', () => {
    expect(dene([kabul(10, 1, [[3, 100]]), satis(20, 5), sayim(30, 2, [[3, 100, 28, true]])])).toEqual({ once: [5], satir: [0], ilkAdet: [5], bugun: 105, yeni: 100, depo: 0 });
  });
  it('sayım sırasındaki satış: ilk okutmadan önceki farka girer, sonraki girmez', () => {
    expect(dene([kabul(10, 1, [[3, 100]]), satis(20, 2), satis(26, 1), sayim(30, 2, [[3, 100, 25, true]], { bitti: 28 })])).toMatchObject({ once: [2], satir: [0], bugun: 102, yeni: 100 });
  });
  it('sıfırlanan ürünün satırı var', () => {
    expect(dene([kabul(10, 1, [[3, 10]]), satis(20, 4), sayim(30, 2, [], { sifirla: true })])).toMatchObject({ once: [-6], satir: [-10], ilkAdet: [-6], bugun: 4, yeni: 0 });
  });
  it('sıfırlanan ürünün satırı yok: eksik satır eklenir', () => {
    expect(dene([kabul(10, 1, [[3, 5]]), satis(20, 5), sayim(30, 2, [], { sifirla: true })])).toMatchObject({ once: [], satir: [-5], ilkAdet: [0], bugun: 5, yeni: 0 });
  });
  it('aynısı, sonra ikinci sayım: ikinci sayım eklenen satırın üstüne hesaplanır', () => {
    expect(dene([kabul(10, 1, [[3, 5]]), satis(20, 5), sayim(30, 2, [], { sifirla: true }), sayim(40, 3, [[3, 3, 38, true]])])).toMatchObject({ once: [3], satir: [3, -5], bugun: 8, yeni: 3 });
  });
  it('dışarıda bırakılan ya da kapsamda olmayan ürüne dokunulmaz', () => {
    const disarida = { satir: [], bugun: 10, yeni: 10 };
    for (const satislar of [[satis(20, 1)], [satis(20, 10)], []]) {
      expect(dene([kabul(10, 1, [[3, 10]]), ...satislar, sayim(30, 2, [], { sifirla: true, atlanan: ['havlu'] })])).toMatchObject(disarida);
      expect(dene([kabul(10, 1, [[3, 10]]), ...satislar, sayim(30, 2, [], { sifirla: true, bolum: [4] })])).toMatchObject(disarida);
    }
  });
  it('sayımdan önceki transfer: Mağaza sayılır, depo kalır', () => {
    const transfer: Olay = { tur: 'transfer', an: 25, id: 2, yer: null, hedef: 7, etkin: 25, satirlar: [[3, 20]] };
    expect(dene([kabul(10, 1, [[3, 50]]), satis(20, 5), transfer, sayim(30, 3, [[3, 30, 28, true]])])).toMatchObject({ once: [5], satir: [0], bugun: 55, yeni: 50, depo: 20 });
  });
  it('sayımdan sonra uygulanan, tarihi sayımdan önceki mal kabul', () => {
    expect(dene([kabul(10, 1, [[3, 100]]), satis(20, 5), sayim(30, 2, [[3, 100, 28, true]]), kabul(40, 3, [[3, 20]], 15)])).toMatchObject({ satir: [0], bugun: 125, yeni: 120 });
  });
  it('iki panel satırı tek ürün; satırlar sonradan iki ürüne ayrılsa da', () => {
    const olaylar = [kabul(10, 1, [[1, 60]]), satis(20, 4, { urun: 'cift' }), sayim(30, 2, [[1, 30, 27, true], [2, 20, 28, true]])];
    const beklenenSonuc = { once: [-6], satir: [-10], bugun: 54, yeni: 50 };
    expect(dene(olaylar, 'cift')).toMatchObject(beklenenSonuc);
    expect(dene([...olaylar, kabul(40, 3, [[2, 7]])], 'cift', (o) => (o.an > 35 ? BOLUNMUS : ONCE))).toMatchObject(beklenenSonuc);
  });
  it('sayımdan önce satılıp sayımdan sonra geri alınan ürün: bakiye sayıldığı gibi kalır', () => {
    const s = satis(20, 2, { siparis: 'x' });
    expect(dene([kabul(10, 1, [[3, 10]]), s, sayim(30, 2, [[3, 8, 28, true]]), { ...s, tur: 'iptal', an: 40 } as Olay])).toMatchObject({ once: [0], satir: [-2], bugun: 10, yeni: 8 });
  });
  it('reddedilen baş satırın 0 hareketi düzeltilmez; baş olmayan reddedilen satır adedin parçasıdır', () => {
    expect(dene([kabul(10, 1, [[1, 60]]), satis(20, 4, { urun: 'cift' }), sayim(30, 2, [[1, 30, 27, false], [2, 20, 28, true]])], 'cift')).toMatchObject({ once: [0], satir: [0], ilkAdet: [null], yeni: 60 });
    expect(dene([kabul(10, 1, [[1, 60]]), satis(20, 4, { urun: 'cift' }), sayim(30, 2, [[1, 30, 27, true], [2, 20, 28, false]])], 'cift')).toMatchObject({ once: [-6], satir: [-10], yeni: 50 });
  });
});

describe('eski sayım: ayrıntısı sonradan panelden, bugünkü katalogla', () => {
  /** Deneme satışları silinir; defter, sonuç ve bakiyeler */
  const sil = (olaylar: Olay[], ayrinti: Partial<StokSayimAyrintisi> = {}, bugun: Esleme = ONCE) => {
    const ham = paneldenDolan(oynat(olaylar, () => ONCE), olaylar, bugun);
    const d = { ...ham, belgeler: ham.belgeler.map((b) => (b.detail ? { ...b, detail: { ...b.detail, ...ayrinti } } : b)) };
    const degisiklik = { silinen: satisNolari(d, olaylar.filter(deneme)) };
    const x = sayimlariDuzelt(d, degisiklik);
    return { x, bakiye: Object.fromEntries(bakiyeleriTopla(yaz(d, degisiklik, x).hareketler).toplam) };
  };
  const iki = (a: boolean, b: boolean, n: [number, number] = [30, 20]) => [kabul(10, 1, [[1, 60]]), satis(20, 4, { urun: 'cift' }), sayim(30, 2, [[1, n[0], 27, a], [2, n[1], 28, b]])];

  it('reddedilen baş satır bugün başka ürüne ya da hiçbir ürüne bağlanıyorsa 0 hareketine dokunulmaz, ürün listeye girer', () => {
    expect(sil(iki(false, true))).toMatchObject({ x: { degisen: [], belirsiz: [] }, bakiye: { cift: 60 } });
    const satirlar: StokSayimAyrintisi['satirlar'] = [[2, 'cift', 20, 28]];
    for (const baska of ['ikiz', null])
      expect(sil(iki(false, true), { satirlar, reddedilen: [[1, baska, 30, 27]] })).toMatchObject({ x: { degisen: [], belirsiz: [{ belge: 2, productId: 'cift' }] }, bakiye: { cift: 60 } });
    // Hangi satırların reddedildiği bilinmiyor
    expect(sil(iki(false, true), { satirlar, reddedilen: null })).toMatchObject({ x: { degisen: [], belirsiz: [{ belge: 2, productId: 'cift' }] }, bakiye: { cift: 60 } });
  });
  it('reddedilen baş satır ürüne sayımdan sonra bağlanmış olabilir: sayılan beklenene eşitse ürün listede', () => {
    // Sayım günü 1 numaralı satır başka ürünündü: onaylı 2 numara 56 saydı, beklenen 56, hareket 0
    const olaylar = [kabul(10, 1, [[2, 60]]), satis(20, 4, { urun: 'cift' }), sayim(30, 2, [[2, 56, 28, true]])];
    const belirsiz = { x: { degisen: [], belirsiz: [{ belge: 2, productId: 'cift' }] }, bakiye: { cift: 60 } };
    const red: StokSayimAyrintisi['reddedilen'] = [[1, 'cift', 9, null]];
    expect(sil(olaylar, { reddedilen: red })).toMatchObject(belirsiz);
    // Adedin bir parçası, onaylı satırdan büyük numaralı reddedilen satırda
    const uc = { satirlar: [[2, 'cift', 50, 28]], reddedilen: [...red, [6, 'cift', 6, null]] } as Partial<StokSayimAyrintisi>;
    expect(sil(olaylar, uc)).toMatchObject(belirsiz);
    expect(sil(olaylar, { ...uc, reddedilen: [...red, [6, 'cift', null, null]] })).toMatchObject(belirsiz);
    // Hiçbir toplam beklenene eşit değil: hareket sayım değildir
    expect(sil(olaylar, { ...uc, reddedilen: [...red, [6, 'cift', 7, null]] })).toMatchObject({ x: { degisen: [], belirsiz: [] } });
  });
  it('ürünün bugün yalnız reddedilen satırı var: baş o satırsa hareketi sayım değildir; baş olabilecek onaylı satır varsa ürün listede', () => {
    expect(sil(iki(false, true), {}, BOLUNMUS)).toMatchObject({ x: { degisen: [], belirsiz: [] }, bakiye: { cift: 60 } });
    const tersi: Partial<StokSayimAyrintisi> = { satirlar: [[1, 'ikiz', 36, 27]], reddedilen: [[2, 'cift', 20, 28]] };
    expect(sil(iki(true, false, [36, 20]), tersi)).toMatchObject({ x: { degisen: [], belirsiz: [{ belge: 2, productId: 'cift' }] }, bakiye: { cift: 60 } });
  });
  it('ürünün onaylı satırlarının hepsi başka yere bağlanmış, reddedilenler onlardan büyük: baş onaylıdır, 0 hareketi düzeltilir', () => {
    const ayrinti: Partial<StokSayimAyrintisi> = { satirlar: [[1, 'ikiz', 36, 27], [2, 'ikiz', 20, 28]], reddedilen: [[3, 'yastik', 1, 29]] };
    expect(sil(iki(true, true, [36, 20]), ayrinti)).toMatchObject({ x: { degisen: [{ qty: -4, originalQty: 0 }], belirsiz: [] }, bakiye: { cift: 56 } });
  });
  it('düzeltilince adedi 0 olan hareketin sayım olduğu bellidir: sonraki silmede yine düzeltilir, listeye girmez', () => {
    const s = (an: number, gun: number, adet: number) => ({ ...satis(an, adet, { urun: 'cift' }), gun }) as Olay;
    const olaylar = [kabul(10, 1, [[1, 60]]), s(20, 1, 4), s(21, 2, 3), sayim(30, 2, [[1, 37, 27, true], [2, 20, 28, true]])];
    const ham = paneldenDolan(oynat(olaylar, () => ONCE), olaylar, ONCE);
    const bugunku: Partial<StokSayimAyrintisi> = { satirlar: [[2, 'cift', 20, 28]], reddedilen: [[1, 'yastik', 1, 27]] };
    let d: Defter = { ...ham, belgeler: ham.belgeler.map((b) => (b.detail ? { ...b, detail: { ...b.detail, ...bugunku } } : b)) };
    for (const [i, qty] of [[1, 0], [2, -3]] as const) {
      const degisiklik = { silinen: satisNolari(d, [olaylar[i]!]) };
      const x = sayimlariDuzelt(d, degisiklik);
      expect(x).toMatchObject({ degisen: [{ qty, originalQty: 4 }], belirsiz: [] });
      d = yaz(d, degisiklik, x);
    }
  });
  it('0 olmayan hareketi onaylı satır taşır: satırlar bugün nereye bağlanırsa bağlansın sayımdır', () => {
    for (const ayrinti of [
      { satirlar: [[1, 'ikiz', 30, 27]], reddedilen: [[2, 'cift', 20, 28]] },
      { satirlar: [[1, 'ikiz', 30, 27], [3, 'cift', 0, 28]], reddedilen: [[2, 'cift', 20, 28]] },
    ] as Partial<StokSayimAyrintisi>[])
      expect(sil(iki(true, false), ayrinti)).toMatchObject({ x: { degisen: [{ qty: -10, originalQty: -6 }], belirsiz: [] }, bakiye: { cift: 50 } });
  });
  it('farkı 0 çıkan sayım, belgede ilgisiz bir satır reddedildi diye düzeltmesiz kalmaz; listede de görünür', () => {
    const olaylar = [kabul(10, 1, [[3, 100], [4, 9]]), satis(20, 5), sayim(30, 2, [[1, 3, 27, false], [3, 95, 28, true], [4, 9, 28, true]])];
    const s = sil(olaylar);
    expect(s).toMatchObject({ x: { degisen: [{ qty: -5, originalQty: 0 }], belirsiz: [{ belge: 2, productId: 'havlu' }] }, bakiye: { havlu: 95, yastik: 9 } });
    expect(s.x.belirsiz).toHaveLength(1);
  });
  it('sessiz ürünün ölçüsü bitişte tam 0 beklenmesidir: dışarıda bırakılanlar bilinmiyorken adedi olan ürüne dokunulmaz', () => {
    const olaylar = (n: number) => [kabul(10, 1, [[3, 10]]), satis(20, n), sayim(30, 2, [], { sifirla: true, atlanan: ['havlu'] })];
    expect(sil(olaylar(1))).toMatchObject({ x: { sifirlanan: [] }, bakiye: { havlu: 10 } });
    expect(sil(olaylar(10))).toMatchObject({ x: { sifirlanan: [{ belge: 2, productId: 'havlu', qty: -10, kesin: false }] }, bakiye: { havlu: 0 } });
  });
  it('sessiz ürüne sayımdan sonra bağlanmış satır onu sayılmış göstermez: sıfırlama satırı eklenmez, ürün listede', () => {
    // Sayım günü 1 numaralı satır başka ürünündü; bugün havluya bağlı, havlunun belgede hareketi yok
    const olaylar = [kabul(10, 1, [[3, 10], [4, 5]]), satis(20, 10), sayim(30, 2, [[4, 5, 27, true]], { sifirla: true })];
    const listede = { x: { sifirlanan: [], belirsiz: [{ belge: 2, productId: 'havlu' }] }, bakiye: { havlu: 10 } };
    expect(sil(olaylar, { satirlar: [[4, 'yastik', 5, 27], [1, 'havlu', 3, 27]] })).toMatchObject(listede);
    expect(sil(olaylar, { reddedilen: [[1, 'havlu', 3, null]] })).toMatchObject(listede);
  });
  it('uygulanmayan satırın ürünü sıfırlanmaz', () => {
    const olaylar = [kabul(10, 1, [[5, 10]]), satis(20, 10, { urun: 'kumas' }), sayim(30, 2, [[5, 0, 27, true]], { sifirla: true })];
    expect(sil(olaylar)).toMatchObject({ x: { sifirlanan: [] }, bakiye: { kumas: 10 } });
  });
  it('geri konan sayımın hareketleri kendi eşlemesiyle yazılır: sonraki silmede belirsizlik yok', () => {
    const o = sayim(30, 2, [[1, 3, 27, false], [3, 100, 28, true]]);
    const d = oynat([kabul(10, 1, [[3, 100]]), satis(40, 5)], () => ONCE);
    const x = sayimlariDuzelt(d, { eklenen: [{ belge: { panelDocId: 2, kind: 'sayim', appliedAt: 30, sira: 1, detail: ayrintisi(o, ONCE, 'panel') } }] });
    expect(x.belgeler[0]!.detail!.kaynak).toBe('geri');
  });
});

it('ilk düzeltmeden önceki adet, satır ikinci kez düzeltilince de korunur', () => {
  const s = (an: number, gun: number, adet: number) => ({ ...satis(an, adet), gun }) as Olay;
  const olaylar = [kabul(10, 1, [[3, 100]]), s(20, 1, 5), s(21, 2, 3), sayim(30, 2, [[3, 90, 28, true]])];
  let d: Defter = oynat(olaylar, () => ONCE);
  const satir = () => d.hareketler.find((m) => m.type === 'sayim')!;
  expect([satir().qty, satir().originalQty]).toEqual([-2, null]);
  for (const [i, qty] of [[1, -7], [2, -10]] as const) {
    d = duzelt(d, { silinen: satisNolari(d, [olaylar[i]!]) });
    expect([satir().qty, satir().originalQty]).toEqual([qty, -2]);
  }
});

// ─── Sıra, öz denetim, arşiv kuralı ─────────────────────────────────────────

describe('sıra ve beklenen', () => {
  it('eşit sırada önce uygulanan; boş sıra ilk hareketin bir eksiği, hareketsiz belgede uygulandığı an', () => {
    const d = oynat([kabul(10, 1, [[3, 5]]), satis(20, 1), sayim(30, 9, []), sayim(31, 4, []), satis(40, 1), sayim(50, 5, [[3, 2, 45, true]])], () => ONCE);
    const sirali = belgeleriSirala(d).map((b) => [b.panelDocId, b.sira]);
    expect(sirali).toEqual([[1, 0], [9, 2], [4, 2], [5, 3]]);
    expect(belgeleriSirala({ ...d, belgeler: d.belgeler.map((b) => ({ ...b, sira: null })) }).map((b) => [b.panelDocId, b.sira])).toEqual(sirali);
    expect(anaGoreSira(d.hareketler, belgeleriSirala(d), 30)).toBe(2);
    // Etkin anı t'ye eşit hareket içindedir; belgeden sonraki satış değildir
    expect(beklenenAdet(d, 9, 'havlu', null, 20)).toBe(4);
    expect(beklenenAdet(d, 9, 'havlu', null, 19)).toBe(5);
    expect(beklenenAdet(d, 9, 'havlu', null, 99)).toBe(4);
    expect(beklenenAdet(d, 5, 'havlu', 7, 99)).toBe(0);
    expect(() => beklenenAdet(d, 77, 'havlu', null, 1)).toThrow();
  });

  it('kasanın saati geri alınsa da sıra numaradadır: sayımdan sonraki satış beklenene girmez', () => {
    const olaylar = [kabul(10, 1, [[3, 10]]), satis(20, 2), sayim(30, 2, [[3, 8, 28, true]]), satis(15, 3)];
    expect(dene(olaylar)).toMatchObject({ once: [0], satir: [-2], yeni: 8 });
    const d = oynat(olaylar, () => ONCE);
    expect(bakiyeleriTopla(duzelt(d, { silinen: satisNolari(d, [olaylar[1]!]) }).hareketler).toplam.get('havlu')).toBe(5);
  });

  it('aynı sıradaki iki sayım, saat aynı anda ya da geride olsa da uygulandıkları sırada', () => {
    for (const an of [50, 49, 12]) {
      const olaylar = [kabul(10, 1, [[3, 5]]), satis(20, 5), sayim(49, 9, [], { sifirla: true, bitti: 30 }), sayim(an, 4, [[3, 3, 31, true]])];
      const d = oynat(olaylar, () => ONCE);
      expect(belgeleriSirala(d).map((b) => [b.panelDocId, b.sira])).toEqual([[1, 0], [9, 2], [4, 2]]);
      expect(dene(olaylar, 'havlu', () => ONCE, true)).toMatchObject({ once: [3], satir: [3, -5], yeni: 3 });
    }
  });

  it('boş sıra düzeltmeyle birlikte sabitlenir: eklenen satır belgenin yerini değiştirmez', () => {
    const olaylar = [kabul(10, 1, [[3, 5]]), satis(20, 5), sayim(30, 2, [], { sifirla: true }), satis(40, 3), kabul(50, 3, [[3, 9]])];
    const ham = oynat(olaylar, () => ONCE);
    const d = { ...ham, belgeler: ham.belgeler.map((b) => ({ ...b, sira: null })) };
    const x = sayimlariDuzelt(d, { silinen: satisNolari(d, [olaylar[1]!]) });
    expect(x.siralar).toEqual([{ panelDocId: 1, sira: 0 }, { panelDocId: 2, sira: 2 }, { panelDocId: 3, sira: 3 }]);
  });

  it('ayrıntısı olmayan sayımın satırları düzeltilir, sıfırlama satırı eklenmez', () => {
    const olaylar = [kabul(10, 1, [[3, 5], [4, 10]]), satis(20, 5), satis(21, 2, { urun: 'yastik' }), sayim(30, 2, [[4, 6, 25, true]], { sifirla: true })];
    const ham = oynat(olaylar, () => ONCE);
    const y = duzelt({ ...ham, belgeler: ham.belgeler.map((b) => ({ ...b, detail: null })) }, { silinen: satisNolari(ham, olaylar) });
    expect(Object.fromEntries(bakiyeleriTopla(y.hareketler).toplam)).toEqual({ havlu: 5, yastik: 6 });
  });

  it('belge hareketi silinemez; belge iki kez konamaz; sayım ayrıntısız geri konamaz', () => {
    const d = oynat([kabul(10, 1, [[3, 5]])], () => ONCE);
    expect(() => sayimlariDuzelt(d, { silinen: [1] })).toThrow();
    expect(() => sayimlariDuzelt(d, { eklenen: [{ belge: d.belgeler[0]! }] })).toThrow();
    expect(() => sayimlariDuzelt(d, { eklenen: [{ belge: { panelDocId: 2, kind: 'sayim', appliedAt: 5, sira: 0, detail: null } }] })).toThrow();
  });
});

describe('öz denetim', () => {
  const olaylar = [kabul(10, 1, [[3, 10], [4, 5]]), satis(20, 4), satis(21, 5, { urun: 'yastik' }), sayim(30, 2, [[3, 7, 28, true]], { sifirla: true })];
  const d = oynat(olaylar, () => ONCE);
  const degisiklik = { silinen: satisNolari(d, olaylar) };
  const x = sayimlariDuzelt(d, degisiklik);
  const y = yaz(d, degisiklik, x);
  const b = () => bakiyeleriTopla(y.hareketler);

  it('doğru defter geçer; bozulan satır, eksik satır ve bozulan bakiye yakalanır', () => {
    expect(() => duzeltmeyiDenetle(y, x.denetim, b())).not.toThrow();
    for (const [i, m] of y.hareketler.entries()) {
      const bozuk = y.hareketler.map((r, j) => (i === j ? { ...r, qty: r.qty + 1 } : r));
      expect(() => duzeltmeyiDenetle({ ...y, hareketler: bozuk }, x.denetim, bakiyeleriTopla(bozuk)), `${m.type} ${m.productId}`).toThrow(/Sayım satırı/);
    }
    const eksik = y.hareketler.filter((m) => m.originalQty !== 0);
    expect(eksik).toHaveLength(y.hareketler.length - 1);
    expect(() => duzeltmeyiDenetle({ ...y, hareketler: eksik }, x.denetim, bakiyeleriTopla(eksik))).toThrow(/eksik/);
    const toplam = b();
    toplam.toplam.set('havlu', 8);
    expect(() => duzeltmeyiDenetle(y, x.denetim, toplam)).toThrow(/Bakiye/);
    const depo = b();
    depo.depo.set('7:havlu', 1);
    expect(() => duzeltmeyiDenetle(y, x.denetim, depo)).toThrow(/Bakiye/);
  });
});

describe('arşiv kuralı', () => {
  const o = sayim(30, 2, [[1, 30, 27, true], [2, 20, 28, true], [3, 8, 28, true]]);
  const d = oynat([kabul(10, 1, [[1, 60], [3, 10]]), satis(20, 4, { urun: 'cift' }), satis(21, 1), o], () => ONCE);
  const belge = d.belgeler[1]!;
  const satirlar = arsivi(d, o, ONCE);
  const karar = (l: ArsivSatiri[], an = [31]) => arsivKarari(belge, d.hareketler, l, an);

  it('üç koşul tutunca sayılan adet arşivden', () => {
    const k = karar(satirlar);
    expect(k).toMatchObject({ onarim: true, supheli: [] });
    expect(Object.fromEntries(k.sayilan)).toEqual({ cift: 50, havlu: 8 });
  });
  it('sayımdan sonra gün silinmediyse defter; hiçbir ürün şüpheli değil', () => {
    for (const an of [[], [29], [30]]) expect(karar(satirlar, an)).toMatchObject({ onarim: false, supheli: [], sayilan: new Map() });
  });
  it('satırlardan biri belgede hareketi olmayan ürüne bağlanıyorsa (katalog bölündü ya da ürün yok) bütün belge defterden', () => {
    for (const urun of [{ productId: 'ikiz', kimlikle: true }, null]) {
      const k = karar(satirlar.map((s) => (s.perakendeId === 2 ? { ...s, urun } : s)));
      expect(k).toMatchObject({ onarim: true, sayilan: new Map(), eksik: urun === null });
      expect(k.supheli.sort()).toEqual(['cift', 'havlu']);
    }
  });
  it('reddedilen satır sayım günü ürünün satırı olabilirse sayılan adet arşivden alınmaz', () => {
    // Belge panelden dolmuş ayrıntıyla: reddedilen satırların sayım günkü ürünü bilinmiyor
    const eski = (l: ArsivSatiri[], x: Defter) => arsivKarari({ ...x.belgeler[1]!, detail: null }, x.hareketler, l, [31]);
    for (const [a, b] of [[false, true], [true, false]] as const) {
      const s = sayim(30, 2, [[1, 30, 27, a], [2, 20, 28, b], [3, 8, 28, true]]);
      const x = oynat([kabul(10, 1, [[1, 60], [3, 10]]), satis(20, 4, { urun: 'cift' }), s], () => ONCE);
      const red = a ? 2 : 1;
      const l = arsivi(x, s, ONCE);
      const ayir = (urun: ArsivSatiri['urun']) => l.map((r) => (r.perakendeId === red ? { ...r, urun } : r));
      expect(eski(l, x).supheli).toEqual([]);
      for (const urun of [{ productId: 'ikiz', kimlikle: true }, null]) expect(eski(ayir(urun), x).supheli).toContain('cift');
      // Farkı 0 olmayan satır başka satırın grubunda olamazdı (farkı baş taşır)
      if (a) expect(eski(ayir(null).map((r) => (r.perakendeId === red ? { ...r, fark: 5 } : r)), x).supheli).not.toContain('cift');
      // Bugünkü ürününün sayımdan önce de hareketi olması satırın o gün onun olduğunu göstermez: kasada satılan ürün panel
      // ürününe sonradan bağlanmış olabilir. Belgede hareketi olan ürüne kimliğiyle bağlanan satır onundur
      const satilan = { ...x, hareketler: [...x.hareketler, { ...x.hareketler[0]!, id: 99, productId: 'ikiz', qty: -1, type: 'satis' as const, ref: 's5', at: 5, effectiveAt: null }] };
      const k = eski(ayir({ productId: 'ikiz', kimlikle: true }), satilan);
      expect([k.supheli.includes('cift'), k.sayilan.has('cift')]).toEqual([true, false]);
      expect(eski(ayir({ productId: 'havlu', kimlikle: true }), x).supheli).not.toContain('cift');
    }
  });
  it('bugün yalnız reddedilen satırı olan ürün: başı onaylı satır olabilirse şüpheli, olamazsa hareketi sayım değildir', () => {
    const k = (satirlar: Satir[]) => {
      const s = sayim(30, 2, satirlar);
      const x = oynat([kabul(10, 1, [[1, 60]]), satis(20, 4, { urun: 'cift' }), s], () => ONCE);
      const bugun = Object.fromEntries(satirlar.map((r) => [r[0], r[3] ? 'ikiz' : 'cift']));
      return arsivKarari({ ...x.belgeler[1]!, detail: null }, x.hareketler, arsivi(x, s, ONCE, bugun), [31]).supheli;
    };
    expect(k([[1, 30, 27, true], [2, 20, 28, false]])).toEqual(['cift']);
    expect(k([[1, 36, 27, true], [2, 20, 28, false]])).toEqual(['cift']);
    expect(k([[1, 30, 27, false], [2, 20, 28, true]])).toEqual([]);
  });
  it('reddedilen baş satır ürüne koduyla bağlanıyorsa o gün başka ürünün olabilirdi: ürün şüpheli; kasanın kendi ayrıntısı ne diyorsa o', () => {
    const s = sayim(30, 2, [[1, 30, 27, false], [2, 20, 28, true]]);
    const x = oynat([kabul(10, 1, [[1, 60]]), satis(20, 4, { urun: 'cift' }), s], () => ONCE);
    const l = arsivi(x, s, ONCE).map((r) => (r.perakendeId === 1 ? { ...r, urun: { ...r.urun!, kimlikle: false } } : r));
    const k = (detail: StokSayimAyrintisi | null) => arsivKarari({ ...x.belgeler[1]!, detail }, x.hareketler, l, [31]).supheli;
    expect(k(null)).toEqual(['cift']);
    expect(k(x.belgeler[1]!.detail)).toEqual([]);
    expect(k({ ...x.belgeler[1]!.detail!, reddedilen: [[1, 'ikiz', 30, 27]] })).toEqual(['cift']);
  });
  it('onarımda eksik sıfırlama satırı: kasanın kendi ayrıntısında bütün satırlar bir ürüne bağlanıyorsa eklenir; bağlanmıyorsa ve ayrıntı panelden dolmuşsa ürün listelenir', () => {
    const s = sayim(30, 2, [[1, 30, 27, true], [2, 20, 28, true]], { sifirla: true });
    const olaylar = [kabul(10, 1, [[1, 60], [3, 5]]), satis(20, 5), s];
    const ham = oynat(olaylar, () => ONCE);
    const kasadan = { ...ham, hareketler: ham.hareketler.filter((m) => m.type !== 'satis') };
    const l = arsivi(ham, s, ONCE);
    const onar = (satir: ArsivSatiri[], bozuk: Defter = kasadan) => {
      const k = arsivKarari(bozuk.belgeler[1]!, bozuk.hareketler, satir, [31]);
      const x = sayimlariDuzelt(bozuk, { arsiv: new Map([[2, k]]) });
      return { k, x, havlu: bakiyeleriTopla(yaz(bozuk, {}, x).hareketler).toplam.get('havlu') };
    };
    const ikinci = (urun: ArsivSatiri['urun']) => l.map((r) => (r.perakendeId === 2 ? { ...r, urun } : r));
    const eklenir = { sifirlanan: [{ belge: 2, productId: 'havlu', qty: -5, kesin: false }], belirsiz: [] };
    const listelenir = { sifirlanan: [], belirsiz: [{ belge: 2, productId: 'havlu' }] };
    expect(onar(l)).toMatchObject({ k: { supheli: [] }, x: eklenir, havlu: 0 });
    // Bugünkü katalogdan dolan ayrıntı, ürünün o gün dışarıda bırakılmadığını göstermez
    expect(onar(l, paneldenDolan(kasadan, olaylar, ONCE))).toMatchObject({ k: { supheli: [] }, x: listelenir, havlu: 5 });
    expect(onar(ikinci({ productId: 'ikiz', kimlikle: true }))).toMatchObject({ k: { supheli: ['cift'] }, x: eklenir, havlu: 0 });
    expect(onar(ikinci(null))).toMatchObject({ k: { supheli: ['cift'] }, x: listelenir, havlu: 5 });
  });
  it('perakende kimliğiyle bağlanmayan ya da farkı tutmayan ürün defterden, öbürü arşivden', () => {
    const kodla = karar(satirlar.map((s) => (s.perakendeId === 2 ? { ...s, urun: { ...s.urun!, kimlikle: false } } : s)));
    expect([Object.fromEntries(kodla.sayilan), kodla.supheli]).toEqual([{ havlu: 8 }, ['cift']]);
    const fark = karar(satirlar.map((s) => (s.perakendeId === 3 ? { ...s, fark: s.fark + 1 } : s)));
    expect([Object.fromEntries(fark.sayilan), fark.supheli]).toEqual([{ cift: 50 }, ['havlu']]);
  });
});

it('geniş katalog: 10.000 ürünlük sayımlar saniyeler içinde düzeltilir', () => {
  const n = 10_000;
  const esle: Esleme = Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, `u${i + 1}`]));
  const urun = (i: number) => `u${i + 1}`;
  const hareketler: DefterHareketi[] = [];
  const ekle = (m: Omit<DefterHareketi, 'id' | 'originalQty' | 'locationId'>) => hareketler.push({ ...m, id: hareketler.length + 1, originalQty: null, locationId: null });
  for (let i = 0; i < n; i++) ekle({ productId: urun(i), qty: 10, type: 'mal_kabul', ref: '1', at: 1, effectiveAt: 1 });
  for (let i = 0; i < n; i++) ekle({ productId: urun(i), qty: -(1 + (i % 10)), type: 'satis', ref: `s${i % 100}`, at: 2, effectiveAt: null });
  const o = sayim(3, 2, Array.from({ length: n / 2 }, (_, i): Satir => [i + 1, 9, 2, true]), { bitti: 3, sifirla: true });
  const sira = hareketler.length;
  for (let i = 0; i < n; i++) {
    const kalan = 9 - (i % 10);
    if (i < n / 2) ekle({ productId: urun(i), qty: 9 - kalan, type: 'sayim', ref: '2', at: 3, effectiveAt: 2 });
    else if (kalan) ekle({ productId: urun(i), qty: -kalan, type: 'sayim', ref: '2', at: 3, effectiveAt: 3 });
  }
  const d: Defter = {
    hareketler,
    belgeler: [
      { panelDocId: 1, kind: 'mal_kabul', appliedAt: 1, sira: 0, detail: null },
      { panelDocId: 2, kind: 'sayim', appliedAt: 3, sira, detail: { ...ayrintisi(o, esle, 'kasa'), disarida: [] } },
    ],
  };
  const y = duzelt(d, { silinen: hareketler.filter((m) => m.type === 'satis').map((m) => m.id) });
  const b = bakiyeleriTopla(y.hareketler).toplam;
  expect([b.get('u1'), b.get(`u${n / 2}`), b.get(`u${n / 2 + 1}`), b.get(`u${n}`)]).toEqual([9, 9, 0, 0]);
});
