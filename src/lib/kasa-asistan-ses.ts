/**
 * Kasa asistanıyla sesle konuşma (K3; docs/ASISTAN-SES.md "Sesle konuşma"): bas konuş. Düğme ya da F8 basılıyken dinlenir,
 * bırakınca yanıt beklenir; kısa dokunuş açar, ikinci dokunuş ya da susmak kapatır. Görüşme ilk basışta açılır, 60 saniye
 * sessizlikte ya da 10 dakikada kapanır. Mikrofon basış dışında susturulur: sürekli dinleme yoktur.
 *
 * Para işi bu dosyada onaylanmaz: kişinin dökümü (`sorular.dokum`) ve ekrandaki dokunuş src/lib/sesli-onay.ts'nin kuralına
 * gider; ajanın iletileri yalnız ekrana yazılır. Kasada bir şey yazan araç kişinin sözünün bitmesini bekler (`sozuBekle`).
 * Soru ekrana gelince araç ajana hemen "onay bekliyor" der (soruyu ajan okusun diye, tutar gitmez); işin sonucu sonra
 * `[KASA]` önekli iletiyle söylenir. Görüşme koparsa soru ekranda kalır ve iş dokunarak biter, yinelenmez.
 *
 * Yazılı görüşme açıkken basılırsa izin ve oturum alınana dek o sürer (`devral`): ses açılamazsa kişi yazmaya devam eder.
 *
 * ElevenLabs'in paketi (`@elevenlabs/client`) yalnız ilk basışta yüklenir. Ağ, paket ve mikrofon dışarıdan verilir
 * (tests/kasa-asistan-ses.test.ts sahtesini verir); bu dosya DOM'a dokunmaz.
 */
import { type DilAnahtari, type Dil } from '@shared/dil';
import { KASA_ARAC_ADLARI, KASA_BOSTA_MS, KASA_SESLI_KILIT_DK, KASA_YANIT_DILLERI, type KasaAsistanOturumu, TEK_ISLEM_ARACLARI } from '@shared/kasa-asistan';
import type { AsistanSorulari } from './asistan-sorusu';
import { type AracCalismasi, type AracKuyrugu, type AsistanOrtami, aracCagrisi, aracCalistir, type GorusmeKusagi, ISLEM_BEKLIYOR, type SonucKarti } from './kasa-asistan';
import { type SozEngeli, sozDegisti, sozuBekle } from './sesli-onay';

/** Bundan kısa basış dokunuştur: dinleme açık kalır, sonraki dokunuş kapatır */
export const KISA_BASIS_MS = 350;
/** Bırakınca mikrofon bu kadar daha açık: son hece kesilmesin */
const KUYRUK_MS = 200;
/** Tek basışta en çok dinleme */
export const BASIS_EN_COK_MS = 30_000;
/** Dokunarak açılan dinleme: söz dökülüp kişi bu kadar susunca kapanır; hiç konuşulmazsa daha geç */
const SUSUNCA_MS = 1500;
const SESSIZ_DOKUNUS_MS = 12_000;
/** ElevenLabs bu süre içinde görüşmeyi başlatmazsa vazgeçilir: paket mikrofonu bağlanmadan önce açar, süre sınırı yoktur */
export const BAGLANMA_MS = 15_000;
/** Görüşme en çok bu kadar sürer (ses dakikayla ücretli) */
export const GORUSME_EN_COK_MS = 10 * 60_000;
/** Sessizlikte ElevenLabs'e etkinlik bildirimi: ajan boş durana kendiliğinden seslenmez */
const ETKINLIK_MS = 10_000;
const TIK_MS = 250;
/** Yazılan iletinin yankısı bu süre içinde gelirse kişinin sözü sayılmaz */
const YANKI_MS = 15_000;

/** İşin sonucunu ajana söyleyen iletinin öneki: kişiden değil kasadan geldiğini ajanın istemi bilir (shared/kasa-asistan.ts) */
export const KASA_ILETISI = '[KASA]';

/** Kasada bir şey yazan araçlar: kişinin sözünün bitmesini bekler */
const YAZAN_ARACLAR: readonly string[] = [...TEK_ISLEM_ARACLARI, 'kasa_tukendi', 'kasa_etiket_bas'];

const SOZ_ENGELI: Record<SozEngeli, string> = {
  dokum_yok: 'Kişinin söylediği anlaşılmadı; hiçbir şey yapılmadı. Yeniden söylemesini iste',
  soz_uzadi: 'Kişi konuşmayı sürdürdü; bu istek yapılmadı. Sözünün tamamına göre davran',
  ret: 'Kişi vazgeçti; hiçbir şey yapılmadı',
  eski: 'Kişinin son sözünün üzerinden çok geçti; hiçbir şey yapılmadı. Yeniden söylemesini iste',
  bitti: 'Görüşme bitti; bu istek yapılmadı',
};
/** Para sorusu ekrana geldi: ajan soruyu okur, tutarı bilmez */
const ODEME_SORULDU = {
  tamam: false,
  onayBekliyor: true,
  durum: 'Henüz yapılmadı. Tutar ve onay kişinin ekranında; sonucu [KASA] iletisiyle gelecek. Kişiye YALNIZ şunu sor, başka bir şey söyleme, tutar söyleme',
  sor: { tr: 'Ekrandaki ödemeyi alayım mı?', en: 'Shall I take the payment on the screen?' },
};
const DOKUNUS_SORULDU = { tamam: false, onayBekliyor: true, durum: 'Henüz yapılmadı. Kişinin ekranında soruldu; ekrana dokunmasını iste. Sonucu [KASA] iletisiyle gelecek' };

// ─── ElevenLabs paketinin kullanılan parçası ─────────────────────────────────

export interface SesGorusmesi {
  endSession(): Promise<void>;
  setMicMuted(susturuldu: boolean): void;
  sendUserMessage(metin: string): void;
  sendUserActivity(): void;
}
export interface SesSecenekleri {
  signedUrl: string;
  connectionType: 'websocket';
  dynamicVariables: Record<string, string>;
  clientTools: Record<string, (p: Record<string, unknown>) => Promise<string>>;
  useWakeLock: boolean;
  onConversationCreated: (g: SesGorusmesi) => void;
  onMessage: (m: { role: 'user' | 'agent'; message: string }) => void;
  onModeChange: (m: { mode: 'speaking' | 'listening' }) => void;
  onDisconnect: (d: { reason: 'error' | 'agent' | 'user' }) => void;
}
export interface SesPaketi {
  startSession(o: SesSecenekleri): Promise<SesGorusmesi>;
}
/** Paket ayrı parçada: ana betiğe girmez, ilk basışta iner */
export const sesPaketi = async (): Promise<SesPaketi> => (await import('@elevenlabs/client')).Conversation as unknown as SesPaketi;

// ─── Açılamadığı durumlar ────────────────────────────────────────────────────

/** Ekranda sözlükten yazılan neden */
export class SesHatasi extends Error {
  constructor(readonly anahtar: DilAnahtari) {
    super(anahtar);
  }
}

/** `getUserMedia` hatası → neden */
export function mikrofonHatasi(e: unknown): SesHatasi {
  const ad = (e as { name?: unknown } | null)?.name;
  if (ad === 'NotAllowedError' || ad === 'SecurityError') return new SesHatasi('asistan.ses.izinYok');
  if (ad === 'NotFoundError' || ad === 'OverconstrainedError') return new SesHatasi('asistan.ses.mikrofonYok');
  return new SesHatasi('asistan.ses.mikrofonMesgul');
}

/**
 * Bu cihazda ses açılabilir mi; açılamıyorsa düğme yerine yazılan neden. `ornekleme`: tarayıcı mikrofonun örnekleme hızını
 * ayarlayabiliyor (ayarlayamayanda paket dış bir adresten kitaplık indirir: orada ses açılmaz). Otomatik kilit kapalıyken
 * (ya da çok uzunken) ses yok: açık bırakılan kasada başkası konuşarak iş yaptırmasın
 */
export function sesEngeli(i: { guvenli: boolean; mikrofonVar: boolean; ornekleme: boolean; kilitDk: number }): DilAnahtari | null {
  if (!i.guvenli) return 'asistan.ses.guvensiz';
  if (!i.mikrofonVar || !i.ornekleme) return 'asistan.ses.destekYok';
  return i.kilitDk >= 1 && i.kilitDk <= KASA_SESLI_KILIT_DK ? null : 'asistan.ses.kilit';
}

/**
 * Düğmeye ya da F8'e basıldı. `pin`: yetkili PIN'i penceresi açık, hiçbir şey olmaz (pencere de açılmaz); `yazili`: açık
 * görüşme yazılı, `mesgul`: işi ya da sorusu sürüyor, ses açılmaz, yalnız asistan penceresi görünür
 */
export const basisKarari = (i: { pin: boolean; yazili: boolean; mesgul: boolean }): 'yok' | 'pencere' | 'bas' => (i.pin ? 'yok' : i.yazili && i.mesgul ? 'pencere' : 'bas');

// ─── Görüşme ─────────────────────────────────────────────────────────────────

export interface SesGorunumu {
  asama: 'kapali' | 'baglaniyor' | 'acik';
  /** Mikrofon açık (düğme basılı ya da dokunarak açıldı) */
  dinliyor: boolean;
  /** Ajan konuşuyor */
  konusuyor: boolean;
}
export type SesBitisi = 'sessizlik' | 'sure' | 'koptu' | 'bitti';

/** Görüşme kurulurken paketin açtığı mikrofon akışları (aşağıda `mikrofonuTut`) */
export interface MikrofonTutucu {
  /** Açılanları ve kurulum bitene dek açılacakları kapatır */
  durdur(): void;
  /** Kurulum sonuçlandı: akışlar artık paketindir */
  bitti(): void;
}

export interface SesBagi {
  mikrofon: () => Promise<void>;
  tut: () => MikrofonTutucu;
  /** Ses açılmak üzere: açık yazılı görüşmeyi kapatır; onun işi ya da sorusu sürüyorsa false (ses açılmaz) */
  devral: () => boolean;
  yukle: () => Promise<SesPaketi>;
  /** Kasa sunucusundan sesli görüşmenin imzalı adresi */
  oturum: () => Promise<KasaAsistanOturumu>;
  sorular: AsistanSorulari;
  kuyruk: AracKuyrugu;
  /** Görüşmenin ve kişinin (oturumun) kuşağı: yazılı görüşmeyle ortak */
  kusak: GorusmeKusagi;
  oturumKusagi: GorusmeKusagi;
  /** Aracı başlatan kişiye bağlı ortam (`oturumaBagla`) */
  ortam: () => AsistanOrtami;
  dil: () => Dil;
  calistir?: typeof aracCalistir;
  hataMetni: (e: unknown) => string;
  cikis: {
    gorunum: (g: SesGorunumu) => void;
    satir: (kim: 'ben' | 'asistan', metin: string) => void;
    kart: (k: SonucKarti) => void;
    calisiyor: (fark: 1 | -1) => void;
    /** Açık görüşme kendiliğinden bitti (kişi bitirince çağrılmaz) */
    bitti: (neden: SesBitisi) => void;
    /** Görüşme açılamadı: `SesHatasi` ya da sunucunun hatası */
    hata: (e: unknown) => void;
  };
}

/** Görüşmeyi bırakır; kapanırken çıkan hata yalnız kayda (mikrofon zaten susturulmuştur) */
const birakildi = (g: SesGorusmesi): void => void g.endSession().catch((e: unknown) => console.error('[kasa asistanı] görüşme kapanmadı', e));

export function sesIstemcisi(b: SesBagi) {
  const { sorular } = b;
  const defter = sorular.defter;
  const calistir = b.calistir ?? aracCalistir;
  let g: SesGorusmesi | null = null;
  /** Bu görüşmenin kuşağı; hazırlanırken (izin, oturum) null: kuşak yazılı görüşmenin olabilir */
  let benim: number | null = null;
  /** Açma denemesi: kapatınca yenilenir, eskisi sürmez */
  let deneme = 0;
  let tutucu: MikrofonTutucu | null = null;
  let gorunum: SesGorunumu = { asama: 'kapali', dinliyor: false, konusuyor: false };
  /** Düğmenin üstündeki parmak (ya da basılı F8); `kapatir`: dokunarak açılmış dinlemeyi kapatan dokunuş */
  let parmak: { an: number; kapatir: boolean } | null = null;
  /** Dokunarak açıldı: parmak kalkınca dinleme sürer */
  let acikKaldi = false;
  let engelli = false;
  let dinlemeBasi = 0;
  /** Kişinin son dökümünün geldiği an (hangi basışa yazıldığından bağımsız) */
  let dokumAni = 0;
  let baslangic = 0;
  let etkinlik = 0;
  let bildirim = 0;
  let saat: ReturnType<typeof setInterval> | null = null;
  let kuyruk: ReturnType<typeof setTimeout> | null = null;
  let yazilanlar: { metin: string; an: number }[] = [];

  const goster = (d: Partial<SesGorunumu>) => {
    gorunum = { ...gorunum, ...d };
    b.cikis.gorunum(gorunum);
  };
  const gecerli = () => benim != null && b.kusak.gecerli(benim);

  const dinle = () => {
    if (kuyruk) clearTimeout(kuyruk);
    kuyruk = null;
    g?.setMicMuted(false);
    defter.basti();
    sorular.basti();
    dinlemeBasi = etkinlik = Date.now();
    goster({ dinliyor: true });
  };
  const sus = (hemen = false) => {
    acikKaldi = false;
    // Az önce bırakılan düğmenin kuyruğu da beklemez (PIN penceresi, odağın gitmesi)
    if (hemen && kuyruk) {
      clearTimeout(kuyruk);
      kuyruk = null;
      g?.setMicMuted(true);
    }
    if (!gorunum.dinliyor) return;
    defter.birakti();
    etkinlik = Date.now();
    const kapat = () => g?.setMicMuted(true);
    if (hemen) kapat();
    else kuyruk = setTimeout(kapat, KUYRUK_MS);
    goster({ dinliyor: false });
  };

  /** Görüşmeyi kapatır; ekrandaki soruya dokunmaz (kişi bitirdiyse bileşen vazgeçer) */
  const kapat = (neden?: SesBitisi) => {
    if (gorunum.asama === 'kapali') return;
    sus(true);
    if (kuyruk) clearTimeout(kuyruk);
    if (saat) clearInterval(saat);
    kuyruk = saat = null;
    deneme++;
    tutucu?.durdur();
    tutucu = null;
    if (benim != null) b.kusak.yeni();
    benim = null;
    const eski = g;
    g = null;
    parmak = null;
    yazilanlar = [];
    if (eski) birakildi(eski);
    goster({ asama: 'kapali', konusuyor: false });
    if (neden) b.cikis.bitti(neden);
  };

  function tik() {
    const an = Date.now();
    if (gorunum.dinliyor) {
      const sustu = dokumAni >= dinlemeBasi ? an - dokumAni >= SUSUNCA_MS : an - dinlemeBasi >= SESSIZ_DOKUNUS_MS;
      if (an - dinlemeBasi >= BASIS_EN_COK_MS || (acikKaldi && !parmak && sustu)) sus();
    }
    if (an - baslangic >= GORUSME_EN_COK_MS) return kapat('sure');
    if (gorunum.dinliyor || gorunum.konusuyor) return;
    if (an - etkinlik >= KASA_BOSTA_MS.sesli) return kapat('sessizlik');
    if (an - Math.max(etkinlik, bildirim) >= ETKINLIK_MS) {
      bildirim = an;
      g?.sendUserActivity();
    }
  }

  /** İşin sonucu ajana: kalem ve ürün adı gitmez */
  const sonucuSoyle = (ajana: Record<string, unknown>) => {
    if (!g || !gecerli()) return;
    const { tamam, belirsiz, durum, hata, tutar, odemeTuru, paraUstu } = ajana;
    g.sendUserMessage(`${KASA_ILETISI} ${JSON.stringify({ tamam, belirsiz, durum, hata, tutar, odemeTuru, paraUstu })}`);
  };

  const arac = (ad: string, p: Record<string, unknown>): Promise<string> =>
    new Promise((coz) => {
      let yanitlandi = false;
      const yanitla = (ajana: Record<string, unknown>) => {
        if (yanitlandi) return sonucuSoyle(ajana);
        yanitlandi = true;
        coz(JSON.stringify(ajana));
      };
      // Soru açıkken ajan hiçbir şey yapamaz: okuma da sıranın arkasında beklemez
      if (sorular.acikMi()) return yanitla({ tamam: false, hata: ISLEM_BEKLIYOR, bekleyenIslem: true });
      const buGorusme = benim ?? -1;
      // Söz çağrı anında alınır, sıra gelince bir daha bakılır: sırada beklerken uzayan ya da düzeltilen söz çağrıyı bayatlatır
      const soz = YAZAN_ARACLAR.includes(ad) ? sozuBekle(defter, () => b.kusak.gecerli(buGorusme)) : null;
      const ortam = b.ortam();
      const sesli: AsistanOrtami = {
        ...ortam,
        sor: (soru) => {
          const yanit = sorular.para(soru, true);
          yanitla({ ...ODEME_SORULDU, sor: ODEME_SORULDU.sor[b.dil() === 'en' ? 'en' : 'tr'] });
          return yanit;
        },
        teyit: (is) => {
          const yanit = sorular.teyit(is);
          yanitla(DOKUNUS_SORULDU);
          return yanit;
        },
      };
      void aracCagrisi(
        { kuyruk: b.kuyruk, kusak: b.kusak, benim: buGorusme, oturum: { kusak: b.oturumKusagi, benim: b.oturumKusagi.simdi() } },
        { ad, cagriId: '' },
        async (): Promise<AracCalismasi> => {
          const s = await soz;
          const engel = s && ('neden' in s ? s.neden : sozDegisti(defter, s.soz));
          if (engel) return { ajana: { tamam: false, hata: SOZ_ENGELI[engel] } };
          return calistir(sesli, ad, p);
        },
        {
          calisiyor: (fark) => {
            etkinlik = Date.now();
            b.cikis.calisiyor(fark);
          },
          kart: b.cikis.kart,
          gonder: (_id, ajana) => yanitla(ajana),
          hataMetni: b.hataMetni,
        },
      );
    });

  const ileti = (m: { role: 'user' | 'agent'; message: string }) => {
    const metin = m.message.trim();
    if (!gecerli() || !metin) return;
    etkinlik = Date.now();
    if (m.role === 'agent') return b.cikis.satir('asistan', metin);
    // Kasanın ve yazının yankısı kişinin sesi değildir
    if (metin.startsWith(KASA_ILETISI)) return;
    yazilanlar = yazilanlar.filter((y) => etkinlik - y.an < YANKI_MS);
    const yanki = yazilanlar.findIndex((y) => y.metin === metin);
    if (yanki >= 0) return void yazilanlar.splice(yanki, 1);
    if (!sorular.dokum(metin)) return;
    dokumAni = etkinlik;
    b.cikis.satir('ben', metin);
  };

  const baslat = async () => {
    const bu = ++deneme;
    const surer = () => deneme === bu && (benim == null || gecerli());
    goster({ asama: 'baglaniyor', dinliyor: false, konusuyor: false });
    let kabul = false;
    let sure: ReturnType<typeof setTimeout> | undefined;
    try {
      await b.mikrofon();
      if (!surer()) return;
      const [paket, oturum] = await Promise.all([b.yukle(), b.oturum()]);
      if (!surer()) return;
      if (!b.devral()) return kapat();
      benim = b.kusak.yeni();
      goster({ asama: 'baglaniyor' });
      const tut = (tutucu = b.tut());
      const kurulan = paket.startSession({
        signedUrl: oturum.signedUrl,
        connectionType: 'websocket',
        // İstem ve ses ajanda; buradan yalnız değişkenler gider (yanıt dili kişinin dili)
        dynamicVariables: { ...oturum.dinamikDegiskenler, yanit_dili: KASA_YANIT_DILLERI[b.dil()] ?? KASA_YANIT_DILLERI.tr },
        clientTools: Object.fromEntries(KASA_ARAC_ADLARI.map((ad) => [ad, (p: Record<string, unknown>) => arac(ad, p)])),
        useWakeLock: false,
        // Paket mikrofonu açık başlatır: basılana dek sustur
        onConversationCreated: (y) => y.setMicMuted(true),
        onMessage: (m) => surer() && ileti(m),
        onModeChange: ({ mode }) => {
          if (!surer()) return;
          etkinlik = Date.now();
          goster({ konusuyor: mode === 'speaking' });
          if (mode === 'speaking') sorular.okuma();
          else sorular.okundu();
        },
        onDisconnect: ({ reason }) => {
          if (kabul && surer()) kapat(reason === 'error' ? 'koptu' : 'bitti');
        },
      });
      // Vazgeçildikten (kapatma, süre) sonra kurulan görüşme hemen bırakılır
      void kurulan.then(
        (y) => {
          tut.bitti();
          if (!surer()) birakildi(y);
        },
        () => tut.bitti(),
      );
      const gorusme = await Promise.race([kurulan, new Promise<never>((_, ret) => (sure = setTimeout(() => ret(new SesHatasi('asistan.ses.acilamadi')), BAGLANMA_MS)))]);
      if (!surer()) return;
      kabul = true;
      tutucu = null;
      g = gorusme;
      baslangic = etkinlik = bildirim = Date.now();
      saat = setInterval(tik, TIK_MS);
      goster({ asama: 'acik' });
      // Kapatan basış sürüyorsa dinlenmez: bırakılınca da susturan olmazdı
      if (!engelli && ((parmak && !parmak.kapatir) || acikKaldi)) dinle();
    } catch (e) {
      if (!surer()) return;
      kapat();
      b.cikis.hata(e);
    } finally {
      clearTimeout(sure);
    }
  };

  return {
    gorunum: () => gorunum,
    /** Düğmeye ya da F8'e basıldı */
    bas() {
      if (engelli || parmak) return;
      // Dokunarak açıldıysa ikinci dokunuş kapatır; bağlanırken de (bağlanınca dinlemez)
      if (acikKaldi && gorunum.asama !== 'kapali') {
        parmak = { an: Date.now(), kapatir: true };
        sus();
        return;
      }
      parmak = { an: Date.now(), kapatir: false };
      if (gorunum.asama === 'kapali') void baslat();
      else if (gorunum.asama === 'acik') dinle();
    },
    /** Düğme ya da F8 bırakıldı */
    birak() {
      const p = parmak;
      parmak = null;
      if (!p || p.kapatir || engelli) return;
      if (Date.now() - p.an < KISA_BASIS_MS) acikKaldi = true;
      else sus();
    },
    /** Pencere odağı gitti: bırakılışı görülmez, dokunarak açılmış dinleme de sürmez */
    odakGitti() {
      parmak = null;
      sus(true);
    },
    /** Kilit ya da yetkili PIN'i penceresi açık: mikrofon kapalı, basış işlemez */
    engelle(acik: boolean) {
      engelli = acik;
      if (!acik) return;
      parmak = null;
      sus(true);
    },
    /** Sesli görüşmede yazılan ileti */
    yaz(metin: string): boolean {
      const m = (metin.startsWith(KASA_ILETISI) ? metin.slice(KASA_ILETISI.length) : metin).trim();
      if (!g || !m) return false;
      etkinlik = Date.now();
      yazilanlar.push({ metin: m, an: etkinlik });
      sorular.yazdi(m);
      g.sendUserMessage(m);
      return true;
    },
    kapat: () => kapat(),
  };
}
export type SesIstemcisi = ReturnType<typeof sesIstemcisi>;

// ─── Bağlanırken açılan mikrofon ───

/** Tarayıcının `navigator.mediaDevices`'inden gereken kadarı (sunucu derlemesinde DOM türleri yok) */
interface Akis {
  getTracks(): { stop(): void }[];
}
interface Medya {
  getUserMedia(kisit?: { audio?: unknown; video?: unknown }): Promise<Akis>;
}
interface Tutulan {
  durdu: boolean;
  akislar: Akis[];
}
const tutulanlar = new Map<Medya, { asil: PropertyDescriptor | undefined; liste: Tutulan[] }>();
const sustur = (a: Akis) => {
  for (const t of a.getTracks()) t.stop();
};

/**
 * ElevenLabs'in paketi mikrofonu bağlanmadan önce kendisi açar; bağlantı yanıtsız kalırsa kapatmanın yolu yoktur. Kurulum
 * sürerken `getUserMedia`'dan alınan akışlar burada tutulur: vazgeçilince (bitir, kilit, süre) hepsi, sonradan açılan da,
 * kapatılır. Kurulum sonuçlanınca tarayıcının kendi işlevi geri gelir
 */
export function mikrofonuTut(medya: Medya): MikrofonTutucu {
  let m = tutulanlar.get(medya);
  if (!m) {
    const yeni = { asil: Object.getOwnPropertyDescriptor(medya, 'getUserMedia'), liste: [] as Tutulan[] };
    const ac = medya.getUserMedia.bind(medya);
    m = yeni;
    tutulanlar.set(medya, m);
    medya.getUserMedia = async (kisit) => {
      const akis = await ac(kisit);
      // Kamera (barkod okuma) bu işin dışında
      if (!kisit?.audio || kisit.video) return akis;
      // Akış son denemenindir; vazgeçilmiş deneme yanıt beklerken yenisi açıldıysa yenisi kapanmaz
      const sahibi = yeni.liste.at(-1);
      if (sahibi?.durdu) sustur(akis);
      else sahibi?.akislar.push(akis);
      return akis;
    };
  }
  const { asil, liste } = m;
  const ben: Tutulan = { durdu: false, akislar: [] };
  liste.push(ben);
  return {
    durdur() {
      ben.durdu = true;
      ben.akislar.splice(0).forEach(sustur);
    },
    bitti() {
      ben.akislar.length = 0;
      const i = liste.indexOf(ben);
      if (i < 0) return;
      liste.splice(i, 1);
      if (liste.length) return;
      tutulanlar.delete(medya);
      if (asil) Object.defineProperty(medya, 'getUserMedia', asil);
      else delete (medya as Partial<Medya>).getUserMedia;
    },
  };
}
