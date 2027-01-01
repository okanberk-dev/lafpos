/**
 * Kasa asistanının para koruması (K3; docs/ASISTAN-SES.md "Sesle konuşma"): basış, söz, iki aşamalı onay, söz başına tek
 * para işi ve kısa sürede yineleme. Yazılı ve sesli asistan aynı kuralla çalışır.
 *
 * Onayı ajan (model) değil bu kod işler: ajanın "onaylandı" demesi hiçbir şey yapmaz, buraya ulaşmaz bile. Satış ve ödeme
 * iki kez sorulur. Birinci onay ekrana dokunarak ya da soru okunduktan sonra başlayan YENİ bir basışta tam "evet"le;
 * ikincisi yalnız ekrana dokunarak. Ret her aşamada ve her yolla geçerlidir. Emin olunmayan her durumda iş yapılmaz.
 *
 * Saf: tarayıcı, mikrofon ve ElevenLabs yok. Saat `Date.now`, testte sahte (tests/sesli-onay.test.ts).
 */
import { anahtar } from '@shared/kasa-asistan';

/** Bırakılan basışın dökümünden sonra bu kadar sessizlik olunca söz bitmiştir */
export const SOZ_BITIS_MS = 700;
/** Bırakıştan sonra dökümün gelmesi en çok bu kadar beklenir; sonrasında gelen döküm o basışın değildir */
export const DOKUM_BEKLE_MS = 3000;
/** Sesli sözün ardından ajan işi bu süre içinde istemeli: eski söze dayanan iş yapılmaz */
export const SOZ_GECERLI_MS = 60_000;
/** Arka arkaya iki basışta ilk basışın dökümü beklenirken geçen en uzun ara */
const ARDISIK_BASIS_MS = 1500;
/** Birinci onay düğmesi soru açıldıktan sonra bu kadar kapalı: pencere parmağın altında açılabilir */
export const BIRINCI_ACILIS_MS = 500;
/** İkinci onay düğmesi birinci onaydan sonra bu kadar kapalı: tutar okunsun, çift dokunuş geçmesin */
export const IKINCI_ACILIS_MS = 2000;
/** Ajan soruyu okumaya hiç başlamadıysa soru bu süreden sonra okunmuş sayılır */
export const OKUMA_YEDEK_MS = 4000;
/** Birinci onay bu süre içinde tamamlanmazsa düşer, baştan sorulur */
export const BIRINCI_GECERLI_MS = 120_000;
/** Yanıtlanmayan soru kapanır; iş yapılmaz */
export const SORU_EN_COK_MS = 5 * 60_000;
/** Aynı adisyonun ödemesi, aynı tutar ya da aynı ekleme bu süre içinde yinelenirse ayrıca sorulur */
export const YINELEME_MS = 60_000;
/** Adisyona ekleme bu kadar bekler: kişi "Dur"a basabilir ya da söyleyebilir */
export const GERI_SAYIM_MS = 4000;

// ─── Sözler ──────────────────────────────────────────────────────────────────

const EVET: ReadonlySet<string> = new Set(['evet', 'onayliyorum', 'yap', 'kesin', 'yes', 'confirm']);
const RET: ReadonlySet<string> = new Set(['hayir', 'vazgec', 'vazgectim', 'dur', 'durdur', 'iptal', 'yok', 'olmaz', 'no', 'cancel', 'stop']);

/** Söz bütünüyle tek bir onay sözü mü: cümlenin içindeki, yinelenen ya da soru olan ("Evet?") onay değildir */
export const evetMi = (s: string): boolean => !s.includes('?') && EVET.has(anahtar(s));
const ONAY_SOZCUKLERI: ReadonlySet<string> = new Set([...EVET, 'tamam', 'olur', 'al', 'tabii', 'tabi', 'lutfen', 'ok', 'okay', 'sure', 'please']);
/**
 * Söz yalnız onay sözcüklerinden mi oluşuyor ("tamam", "evet al", "Evet?"): onay adımını ilerletmez (`evetMi`) ama sorunun
 * yanıtıdır, yeni iş istemez. İçinde başka sözcük varsa ("iki olsun") düzeltmedir, hakkı sürer
 */
export const onaySozuMu = (s: string): boolean => {
  const k = anahtar(s);
  return !!k && k.split(' ').every((w) => ONAY_SOZCUKLERI.has(w));
};
/** Açık soruda ret: ilk sözcük yeter ("hayır yanlış masa"). Fazla geniş olması zararsızdır, iş yapılmaz */
export const retMi = (s: string): boolean => RET.has(anahtar(s).split(' ')[0]!);
/** Söz yalnız retten mi oluşuyor ("dur", "yok dur"): "hayır, iki latte" düzeltmedir, ret değil */
export const retSozu = (s: string): boolean => {
  const k = anahtar(s);
  return !!k && k.split(' ').every((w) => RET.has(w));
};

// ─── Basış ve söz ────────────────────────────────────────────────────────────

/** Kişinin sözü: mikrofon düğmesine bir basış ya da yazılan bir ileti */
export interface Soz {
  id: number;
  kaynak: 'ses' | 'yazi';
  /** Basışın başladığı an (mikrofon açılınca) */
  basladi: number;
  /** Düğmenin bırakıldığı an; basılıyken null */
  birakildi: number | null;
  /** Basışın dökümleri, geldikleri sırayla birleşik */
  metin: string;
  /** Son dökümün geldiği an; henüz gelmediyse null */
  sonDokum: number | null;
}

/**
 * Sözlerin defteri. Döküm yalnız bir basışa yazılır: düğme basılıyken ya da bırakıştan kısa süre sonra. Basışsız gelen
 * döküm (ajanın kendi sesi, ortamdaki konuşma) söz değildir, `null` döner
 */
export function sozDefteri() {
  let n = 0;
  let onceki: Soz | null = null;
  let son: Soz | null = null;
  const yeni = (s: Omit<Soz, 'id'>): Soz => {
    onceki = son;
    son = { ...s, id: ++n };
    return son;
  };
  /** Dökümün basışı: bırakılmış basış bekleme süresi içinde dökümünü alır, süre her dökümde yeniden başlar */
  const alir = (s: Soz, an: number) => s.kaynak === 'ses' && (s.birakildi == null || an - Math.max(s.birakildi, s.sonDokum ?? 0) <= DOKUM_BEKLE_MS);
  return {
    son: () => son,
    /** Düğmeye basıldı: yeni söz; önceki basış bırakılmadıysa bırakılmış sayılır */
    basti(): number {
      const an = Date.now();
      if (son && son.birakildi == null) son.birakildi = an;
      return yeni({ kaynak: 'ses', basladi: an, birakildi: null, metin: '', sonDokum: null }).id;
    },
    birakti() {
      if (son && son.birakildi == null) son.birakildi = Date.now();
    },
    dokum(metin: string): Soz | null {
      const m = metin.replace(/\s+/g, ' ').trim();
      if (!m || !son) return null;
      const an = Date.now();
      // Hemen önceki basışın dökümü hiç gelmediyse bu onundur: eski "evet" yeni basışın sözü sayılmasın
      const bekleyen = onceki && onceki.sonDokum == null && onceki.birakildi != null && son.basladi - onceki.birakildi < ARDISIK_BASIS_MS && alir(onceki, an) ? onceki : null;
      const s = bekleyen ?? (alir(son, an) ? son : null);
      if (!s) return null;
      s.metin = s.metin ? `${s.metin} ${m}` : m;
      s.sonDokum = an;
      return s;
    },
    /** Yazılan ileti: söz hemen biter */
    yazdi(metin: string): Soz {
      const an = Date.now();
      if (son && son.birakildi == null) son.birakildi = an;
      return yeni({ kaynak: 'yazi', basladi: an, birakildi: an, metin: metin.trim(), sonDokum: an });
    },
    /** Oturum kapandı: önceki kişinin sözüyle iş yapılmaz */
    sil() {
      onceki = null;
      son = null;
    },
    bitti: (s: Soz): boolean => s.kaynak === 'yazi' || (s.birakildi != null && s.sonDokum != null && Date.now() - Math.max(s.birakildi, s.sonDokum) >= SOZ_BITIS_MS),
  };
}
export type SozDefteri = ReturnType<typeof sozDefteri>;

/** `dokum_yok`: kişinin sözü yok; `soz_uzadi`: çağrıdan sonra kişi konuşmayı sürdürdü; `ret`: söz yalnız ret; `eski`: söz eskidi; `bitti`: görüşme bitti */
export type SozEngeli = 'dokum_yok' | 'soz_uzadi' | 'ret' | 'eski' | 'bitti';
const BAKMA_ARALIGI_MS = 100;
/** Sesli söz ajanın işi istemesi için çok mu eskidi */
const eskidi = (s: Soz): boolean => s.kaynak === 'ses' && Date.now() - Math.max(s.birakildi ?? 0, s.sonDokum ?? 0) > SOZ_GECERLI_MS;

/**
 * Kasada bir şey yazan araç, kişinin sözünün bitmesini bekler: düğme bırakılmadan ve dökümü gelmeden hiçbir istek gitmez.
 * Çağrıdan sonra söz uzadıysa ya da kişi yeniden konuşmaya başladıysa çağrı bayattır ("bir latte… yok, iki"). Çağrı
 * geldiği anda çağrılır (sırada beklerken geçen süre de sözün uzaması sayılır)
 */
export async function sozuBekle(d: SozDefteri, gecerli: () => boolean): Promise<{ soz: Soz } | { neden: SozEngeli }> {
  const s = d.son();
  if (!s) return { neden: 'dokum_yok' };
  // Basılı ve dökümü yok: kişi yeni konuşmaya başladı, bu çağrı önceki sözün
  if (s.birakildi == null && !s.metin) return { neden: 'soz_uzadi' };
  const ilkMetin = s.metin;
  for (;;) {
    if (!gecerli()) return { neden: 'bitti' };
    if (d.son() !== s || (ilkMetin && s.metin !== ilkMetin)) return { neden: 'soz_uzadi' };
    if (d.bitti(s)) {
      if (retSozu(s.metin)) return { neden: 'ret' };
      return eskidi(s) ? { neden: 'eski' } : { soz: { ...s } };
    }
    if (s.birakildi != null && s.sonDokum == null && Date.now() - s.birakildi >= DOKUM_BEKLE_MS) return { neden: 'dokum_yok' };
    await new Promise((r) => setTimeout(r, BAKMA_ARALIGI_MS));
  }
}

/**
 * Araç sırasını beklerken (önünde başka araç, ekranda soru) kişi sözünü düzelttiyse ya da söz eskidiyse nedeni. Aracı
 * çalıştırmadan hemen önce bakılır: `sozuBekle` sözün bittiği anda sonuçlanır, sonrasını görmez
 */
export function sozDegisti(d: SozDefteri, s: Soz): SozEngeli | null {
  const son = d.son();
  if (!son || son.id !== s.id || son.metin !== s.metin) return 'soz_uzadi';
  return eskidi(son) ? 'eski' : null;
}

// ─── İki aşamalı onay ────────────────────────────────────────────────────────

/** `uyari`: az önce aynısı yapıldı (yalnız yinelemede); sonra iki onay */
export type OnayAsamasi = 'uyari' | 'birinci' | 'ikinci';
export interface OnayDurumu {
  asama: OnayAsamasi;
  sonuc: null | 'onay' | 'vazgecildi' | 'sure';
  acildi: number;
  /** Aşamanın başladığı an */
  asamaAni: number;
  /** Ajan soruyu okuyor */
  okunuyor: boolean;
  /** Sorunun okunması bitti: yalnız bundan sonra BAŞLAYAN basış birinci onayı verebilir */
  okundu: number | null;
  /** Birinci onayı veren basış (dokunarak verildiyse null): sözü uzarsa onay geri alınır */
  basis: number | null;
}
export type OnayOlayi =
  | { tur: 'okuma' | 'okundu' | 'vazgec' | 'tik' }
  /** Ekrana dokunuş; düğmenin aşaması da gelir (çift dokunuş sonraki aşamanın düğmesi sayılmaz) */
  | { tur: 'dokun'; asama: OnayAsamasi }
  | { tur: 'soz'; soz: Soz; bitti: boolean };

export const onayBaslat = (i: { yineleme: boolean; simdi: number }): OnayDurumu => ({
  asama: i.yineleme ? 'uyari' : 'birinci',
  sonuc: null,
  acildi: i.simdi,
  asamaAni: i.simdi,
  okunuyor: false,
  okundu: null,
  basis: null,
});

/** Birinci aşamaya dönüş: yeni onay, dönüşten sonra başlayan basışla ya da dokunarak */
const basaDon = (d: OnayDurumu, simdi: number): OnayDurumu => ({ ...d, asama: 'birinci', asamaAni: simdi, okunuyor: false, okundu: simdi, basis: null });

/** Aşamanın düğmesi açık mı */
export const dugmeAcik = (d: OnayDurumu, simdi: number): boolean => d.sonuc == null && simdi - d.asamaAni >= (d.asama === 'ikinci' ? IKINCI_ACILIS_MS : BIRINCI_ACILIS_MS);

/** Sorunun sonraki durumu. `sonuc` `onay` yalnız ikinci aşamada ekrana dokununca olur */
export function onayIlerle(d: OnayDurumu, o: OnayOlayi, simdi: number): OnayDurumu {
  if (d.sonuc) return d;
  if (o.tur === 'vazgec') return { ...d, sonuc: 'vazgecildi' };
  if (simdi - d.acildi > SORU_EN_COK_MS) return { ...d, sonuc: 'sure' };
  // Süresi geçen birinci onay düşer: o anki dokunuş ikinci onay sayılmaz
  if (d.asama === 'ikinci' && simdi - d.asamaAni > BIRINCI_GECERLI_MS) return basaDon(d, simdi);
  switch (o.tur) {
    case 'okuma':
      return d.okundu == null && !d.okunuyor ? { ...d, okunuyor: true } : d;
    case 'okundu':
      return d.okundu == null ? { ...d, okunuyor: false, okundu: simdi } : d;
    case 'tik':
      return d.okundu == null && !d.okunuyor && simdi - d.acildi >= OKUMA_YEDEK_MS ? { ...d, okundu: simdi } : d;
    case 'dokun':
      if (o.asama !== d.asama || !dugmeAcik(d, simdi)) return d;
      if (d.asama === 'uyari') return basaDon(d, simdi);
      if (d.asama === 'birinci') return { ...d, asama: 'ikinci', asamaAni: simdi, basis: null };
      return { ...d, sonuc: 'onay' };
    case 'soz': {
      if (retMi(o.soz.metin)) return { ...d, sonuc: 'vazgecildi' };
      const evet = evetMi(o.soz.metin);
      if (d.asama === 'ikinci') return !evet && (o.bitti || o.soz.id === d.basis) ? basaDon(d, simdi) : d;
      const yeniBasis = o.soz.kaynak === 'ses' && d.okundu != null && o.soz.basladi > d.okundu;
      return d.asama === 'birinci' && evet && o.bitti && yeniBasis ? { ...d, asama: 'ikinci', asamaAni: simdi, basis: o.soz.id } : d;
    }
  }
}

// ─── Ekleme geri sayımı ──────────────────────────────────────────────────────

export interface GeriSayim {
  sonuc: null | 'yap' | 'dur';
  /** Sayımın sürdüğü parçanın başı; kişi konuşurken null */
  basladi: number | null;
  /** Bu parçadan önce sayılan süre */
  gecen: number;
}
export type GeriSayimOlayi = { tur: 'tik' | 'dur' | 'basti' } | { tur: 'soz'; metin: string; bitti: boolean };

export const geriSayimBaslat = (simdi: number): GeriSayim => ({ sonuc: null, basladi: simdi, gecen: 0 });
export const geriSayimKalan = (s: GeriSayim, simdi: number): number => Math.max(0, GERI_SAYIM_MS - s.gecen - (s.basladi == null ? 0 : simdi - s.basladi));

export function geriSayimIlerle(s: GeriSayim, o: GeriSayimOlayi, simdi: number): GeriSayim {
  if (s.sonuc) return s;
  if (o.tur === 'dur' || (o.tur === 'soz' && retMi(o.metin))) return { ...s, sonuc: 'dur' };
  // Kişi düğmeye bastı: "dur" diyecek olabilir, sayım sözü bitene dek bekler
  if (o.tur === 'basti') return s.basladi == null ? s : { ...s, basladi: null, gecen: s.gecen + simdi - s.basladi };
  if (o.tur === 'soz') return o.bitti && s.basladi == null ? { ...s, basladi: simdi } : s;
  return s.basladi != null && geriSayimKalan(s, simdi) <= 0 ? { ...s, sonuc: 'yap' } : s;
}

// ─── Söz başına tek iş, yineleme ─────────────────────────────────────────────

export interface Yineleme {
  ayni: 'adisyon' | 'tutar';
  /** Öncekinin üzerinden geçen saniye */
  sn: number;
}

/** Araçların sorduğu koruma (src/lib/kasa-asistan.ts). Yineleme kaydı görüşmeler arasında da sürer */
export function asistanKorumasi(defter: SozDefteri) {
  let paraSozu: number | null = null;
  /** Ekrandaki soru açıkken başlayan son söz: yalnız onay sözüyse ("evet", "tamam") o sorunundur */
  let onaySozu: number | null = null;
  const odemeler: { adisyonId: string; tutar: number; an: number }[] = [];
  const eklemeler = new Map<string, number>();
  const belirsizler = new Map<string, { adisyonId: string; kimlik: string; an: number }>();
  const ekAnahtari = (hedef: string, imza: string) => JSON.stringify([hedef, imza]);
  const istendi = (hedef: string, imza: string) => {
    if (eklemeler.size > 50) eklemeler.delete(eklemeler.keys().next().value!);
    eklemeler.set(ekAnahtari(hedef, imza), Date.now());
  };
  return {
    /**
     * Kişinin son sözüyle bir para işi yapılabilir mi; yapılabilirse hak kullanılır (bir söz en çok bir satış ya da ödeme).
     * Ekrandaki soruya söylenen "evet" ya da "tamam" o sorunundur: yeni satışa hak vermez ("hayır, iki latte kart" verir)
     */
    paraHakki(): boolean {
      const s = defter.son();
      if (!s || s.id === paraSozu || (s.id === onaySozu && onaySozuMu(s.metin))) return false;
      paraSozu = s.id;
      return true;
    },
    /** Ekrandaki soru kapandı. Dökümü sonra gelen "evet" de o sorunundur: söz metniyle değil, başladığı anla bilinir */
    soruKapandi(acildi: number) {
      const s = defter.son();
      if (s && s.basladi >= acildi) onaySozu = s.id;
    },
    /** Adlardan birinin bütün sözcükleri kişinin son sözünde geçiyor mu (ek alabilir: "latteyi") */
    sozdeGecer(adlar: readonly string[]): boolean {
      const soz = anahtar(defter.son()?.metin ?? '').split(' ').filter(Boolean);
      return adlar.some((a) => {
        const k = anahtar(a).split(' ').filter(Boolean);
        return k.length > 0 && k.every((w) => soz.some((x) => x.startsWith(w)));
      });
    },
    /** Son bir dakikada aynı adisyondan ya da aynı tutarda alınan ödeme (en yakını) */
    odemeTekrari(i: { adisyonId: string; tutar: number }): Yineleme | null {
      const simdi = Date.now();
      const yakin = odemeler.filter((x) => simdi - x.an <= YINELEME_MS && (x.adisyonId === i.adisyonId || x.tutar === i.tutar)).at(-1);
      return yakin ? { ayni: yakin.adisyonId === i.adisyonId ? 'adisyon' : 'tutar', sn: Math.round((simdi - yakin.an) / 1000) } : null;
    },
    /** Alınan, cihaza giden ya da sonucu bilinmeyen ödeme */
    odemeOldu(i: { adisyonId: string; tutar: number }) {
      odemeler.push({ ...i, an: Date.now() });
      if (odemeler.length > 50) odemeler.shift();
    },
    eklemeTekrari: (hedef: string, imza: string): boolean => Date.now() - (eklemeler.get(ekAnahtari(hedef, imza)) ?? -Infinity) <= YINELEME_MS,
    eklendi(hedef: string, imza: string) {
      istendi(hedef, imza);
      belirsizler.delete(ekAnahtari(hedef, imza));
    },
    /**
     * Eklemenin yanıtı gelmedi: kasa yazmış olabilir. Gönderim kimliği saklanır; aynı adisyona aynı içerik bir dakika içinde
     * yeniden istenirse aynı kimlikle gider, kasa ikinci kez yazmaz (server/routes/pos.ts `firstSend`)
     */
    eklemeBelirsiz(hedef: string, imza: string, i: { adisyonId: string; kimlik: string }) {
      istendi(hedef, imza);
      if (belirsizler.size > 50) belirsizler.delete(belirsizler.keys().next().value!);
      belirsizler.set(ekAnahtari(hedef, imza), { ...i, an: Date.now() });
    },
    /**
     * Yanıtı gelmeyen ekleme; masada artık başka adisyon varsa null (o adisyona yazılmamıştır). `kimlik` bir dakikadan sonra
     * null: aynı söz artık yineleme değil yeni istek olabilir, eski kimlikle gitseydi kasa eklemezdi; kişiye sorulur
     */
    belirsizEkleme(hedef: string, imza: string, adisyonId: string): { kimlik: string | null } | null {
      const i = belirsizler.get(ekAnahtari(hedef, imza));
      return i?.adisyonId === adisyonId ? { kimlik: Date.now() - i.an <= YINELEME_MS ? i.kimlik : null } : null;
    },
  };
}
export type AsistanKorumasi = ReturnType<typeof asistanKorumasi>;
