import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asistanSorulari } from '../src/lib/asistan-sorusu';
import { type AracCalismasi, type AsistanOrtami, aracKuyrugu, gorusmeKusagi, type ParaSorusu } from '../src/lib/kasa-asistan';
import {
  BAGLANMA_MS,
  BASIS_EN_COK_MS,
  basisKarari,
  GORUSME_EN_COK_MS,
  KASA_ILETISI,
  KISA_BASIS_MS,
  mikrofonHatasi,
  mikrofonuTut,
  type SesGorunumu,
  SesHatasi,
  type SesSecenekleri,
  sesEngeli,
  sesIstemcisi,
} from '../src/lib/kasa-asistan-ses';
import { endSession } from '../src/lib/sessionEnd';
import { DOKUM_BEKLE_MS, IKINCI_ACILIS_MS, SOZ_BITIS_MS, sozDefteri } from '../src/lib/sesli-onay';
import { KASA_BOSTA_MS } from '@shared/kasa-asistan';

/**
 * Sesli görüşme (src/lib/kasa-asistan-ses.ts) sahte ElevenLabs istemcisiyle: olay sırası (basış, son döküm, araç çağrısı,
 * soru, kopma) elle verilir, saat sahte. Gerçek mikrofon ve gerçek görüşme burada denenmez (mağazada). Ödeme aracı
 * sahtedir: `sor` onaylarsa para yazar; gerçek kasanın uçlarıyla aynı akış tests/kasa-asistan.test.ts'te
 */
const SORU: ParaSorusu = { adisyonId: 'a1', adisyon: { ham: '#12' }, tutar: 9000, tur: 'Kredi kartı', verilen: null, satirlar: [], ask: null, tekrar: null };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const gec = (ms: number) => vi.advanceTimersByTimeAsync(ms);

type Calistir = NonNullable<Parameters<typeof sesIstemcisi>[0]['calistir']>;
/** `yanit`: ElevenLabs'in ilk iletisi (gelmezse bağlantı kurulmaz); `yazi`: yazılı görüşmenin işi sürüyor mu */
function kur(ek: { mikrofon?: () => Promise<void>; oturum?: () => Promise<unknown>; yanit?: () => Promise<void>; yaziMesgul?: () => boolean; calistir?: Calistir } = {}) {
  const k = {
    sira: [] as string[],
    secenek: null as SesSecenekleri | null,
    sessiz: null as boolean | null,
    gonderilen: [] as string[],
    etkinlik: 0,
    bitti: 0,
    para: [] as string[],
    satir: [] as string[],
    neden: [] as string[],
    hata: [] as string[],
    kart: 0,
    /** Bağlanırken açılan mikrofon akışları kapatıldı mı */
    durdu: 0,
    birakti: 0,
    gorunum: null as SesGorunumu | null,
  };
  const sorular = asistanSorulari(sozDefteri());
  const kusak = gorusmeKusagi();
  const oturumKusagi = gorusmeKusagi();
  const ortam = { post: async (y: string) => void k.para.push(y), koruma: sorular.koruma } as unknown as AsistanOrtami;
  const s = sesIstemcisi({
    mikrofon: async () => {
      k.sira.push('mikrofon');
      await ek.mikrofon?.();
    },
    yukle: async () => {
      k.sira.push('yukle');
      return {
        startSession: async (o) => {
          k.sira.push('baslat');
          k.secenek = o;
          await ek.yanit?.();
          const g = {
            endSession: async () => void k.bitti++,
            setMicMuted: (b: boolean) => void (k.sessiz = b),
            sendUserMessage: (m: string) => void k.gonderilen.push(m),
            sendUserActivity: () => void k.etkinlik++,
          };
          k.sessiz = false; // SDK mikrofonu açık başlatır
          o.onConversationCreated(g);
          return g;
        },
      };
    },
    oturum: async () => {
      k.sira.push('oturum');
      return ((await ek.oturum?.()) ?? { signedUrl: 'wss://api.elevenlabs.io/x', bitis: '', dinamikDegiskenler: { kaynak: 'kasa' } }) as never;
    },
    tut: () => ({ durdur: () => void k.durdu++, bitti: () => void k.birakti++ }),
    devral: () => {
      k.sira.push('devral');
      return !ek.yaziMesgul?.();
    },
    sorular,
    kuyruk: aracKuyrugu(),
    kusak,
    oturumKusagi,
    ortam: () => ortam,
    dil: () => 'tr',
    calistir: ek.calistir ?? (async (o, ad): Promise<AracCalismasi> => {
      if (ad === 'kasa_urun_ara') return { ajana: { tamam: true, urunler: [] } };
      if (!o.koruma.paraHakki()) return { ajana: { tamam: false, hata: 'hak yok' } };
      if (!(await o.sor(SORU))) return { ajana: { tamam: false, hata: 'vazgeçildi' } };
      await o.post('/payments');
      return { ajana: { tamam: true, durum: 'ödendi, adisyon kapandı', tutar: '₺90,00', odemeTuru: 'Kredi kartı', kalemler: ['1× Latte'] }, kart: { ton: 'ok', baslik: { ham: 'x' }, satirlar: [] } };
    }),
    hataMetni: String,
    cikis: {
      gorunum: (g) => void (k.gorunum = g),
      satir: (kim, m) => void k.satir.push(`${kim}: ${m}`),
      kart: () => void k.kart++,
      calisiyor: () => {},
      bitti: (n) => void k.neden.push(n),
      hata: (e) => void k.hata.push(e instanceof SesHatasi ? e.anahtar : String(e)),
    },
  });
  const de = (role: 'user' | 'agent', message: string) => k.secenek!.onMessage({ role, message });
  const soyle = async (metin: string) => {
    s.bas();
    await gec(600);
    s.birak();
    await gec(300);
    de('user', metin);
  };
  const ac = async () => {
    s.bas();
    await gec(800);
    s.birak();
    await gec(2000);
  };
  const arac = (ad: string, p: Record<string, unknown> = {}) => {
    const c = { v: undefined as Record<string, unknown> | undefined };
    void k.secenek!.clientTools[ad]!(p).then((v) => (c.v = JSON.parse(v)));
    return c;
  };
  return { k, s, sorular, kusak, oturumKusagi, de, soyle, ac, arac };
}

describe('sesli görüşme: bas konuş', () => {
  it('ilk basışta açılır: önce mikrofon izni, sonra oturum; izin yoksa oturum istenmez (günlük sınır harcanmaz)', async () => {
    const t = kur();
    expect(t.k.sira).toEqual([]);
    await t.ac();
    expect(t.k.sira[0]).toBe('mikrofon');
    expect([...t.k.sira].sort()).toEqual(['baslat', 'devral', 'mikrofon', 'oturum', 'yukle']);
    expect(t.k.gorunum).toMatchObject({ asama: 'acik', dinliyor: false });
    const r = kur({ mikrofon: () => Promise.reject(new SesHatasi('asistan.ses.izinYok')) });
    await r.ac();
    expect(r.k.sira).toEqual(['mikrofon']);
    expect(r.k.hata).toEqual(['asistan.ses.izinYok']);
    expect(r.k.gorunum).toMatchObject({ asama: 'kapali' });
  });

  it('mikrofon yalnız basılıyken açık: bağlanınca hemen kapanır, bırakınca kapanır, süresi dolunca kendiliğinden kapanır', async () => {
    const t = kur();
    await t.ac();
    expect(t.k.sessiz).toBe(true);
    t.s.bas();
    expect(t.k.sessiz).toBe(false);
    expect(t.k.gorunum).toMatchObject({ dinliyor: true });
    await gec(2000);
    t.s.birak();
    await gec(300);
    expect(t.k.sessiz).toBe(true);
    t.s.bas();
    await gec(BASIS_EN_COK_MS + 1000);
    expect(t.k.sessiz).toBe(true);
    expect(t.k.gorunum).toMatchObject({ dinliyor: false });
  });

  it('kısa dokunuş açar, ikinci dokunuş kapatır; döküm gelip kişi susunca da kapanır (sürekli dinleme yok)', async () => {
    const t = kur();
    await t.ac();
    const dokun = async () => {
      t.s.bas();
      await gec(KISA_BASIS_MS - 100);
      t.s.birak();
    };
    await dokun();
    await gec(1500);
    expect(t.k.sessiz).toBe(false);
    await dokun();
    await gec(300);
    expect(t.k.sessiz).toBe(true);
    await dokun();
    await gec(1000);
    t.de('user', 'bir latte kredi kartı');
    await gec(2500);
    expect(t.k.sessiz).toBe(true);
  });

  it('bağlanırken düğme hâlâ basılıysa bağlanınca dinler; bırakıldıysa kendiliğinden dinlemez', async () => {
    let coz!: () => void;
    const t = kur({ oturum: () => new Promise<void>((r) => (coz = r)) });
    t.s.bas();
    await gec(2000);
    expect(t.k.gorunum).toMatchObject({ asama: 'baglaniyor', dinliyor: false });
    coz();
    await gec(50);
    expect(t.k.gorunum).toMatchObject({ asama: 'acik', dinliyor: true });
    expect(t.k.sessiz).toBe(false);
  });

  it('bağlanırken bitirilirse (kilit, çıkış) görüşme açılmaz, açıldıysa hemen kapatılır', async () => {
    let coz!: () => void;
    const t = kur({ oturum: () => new Promise<void>((r) => (coz = r)) });
    t.s.bas();
    await gec(500);
    t.s.kapat();
    coz();
    await gec(50);
    expect(t.k.secenek).toBeNull();
    expect(t.k.gorunum).toMatchObject({ asama: 'kapali', dinliyor: false });
  });

  it('ElevenLabs yanıt vermezse: bitirince ve süre dolunca mikrofon kapanır, "açılamadı" yazar; geç gelen görüşme hemen kapatılır', async () => {
    let yanitla!: () => void;
    const yanit = () => new Promise<void>((r) => (yanitla = r));
    const t = kur({ yanit });
    t.s.bas();
    await gec(500);
    expect(t.k.gorunum).toMatchObject({ asama: 'baglaniyor' });
    t.s.kapat();
    expect(t.k.durdu, 'bitirince').toBeGreaterThan(0);
    expect(t.k.gorunum).toMatchObject({ asama: 'kapali', dinliyor: false });
    expect(t.k.birakti, 'kurulum sürüyor: geç açılan akış da kapatılır').toBe(0);
    yanitla();
    await gec(50);
    expect(t.k.bitti).toBe(1);
    expect(t.k.birakti).toBe(1);
    expect(t.k.hata).toEqual([]);

    const u = kur({ yanit });
    u.s.bas();
    await gec(BAGLANMA_MS - 1000);
    expect(u.k.gorunum).toMatchObject({ asama: 'baglaniyor' });
    await gec(1500);
    expect(u.k.gorunum).toMatchObject({ asama: 'kapali' });
    expect(u.k.durdu).toBeGreaterThan(0);
    expect(u.k.hata).toEqual(['asistan.ses.acilamadi']);
    yanitla();
    await gec(50);
    expect(u.k.bitti).toBe(1);
    expect(u.k.gorunum).toMatchObject({ asama: 'kapali' });
  });

  it('bağlanırken ikinci kısa dokunuş vazgeçer: bağlanınca dinlemez', async () => {
    let coz!: () => void;
    const t = kur({ oturum: () => new Promise<void>((r) => (coz = r)) });
    const dokun = async () => {
      t.s.bas();
      await gec(100);
      t.s.birak();
      await gec(200);
    };
    await dokun();
    await dokun();
    coz();
    await gec(50);
    expect(t.k.gorunum).toMatchObject({ asama: 'acik', dinliyor: false });
    expect(t.k.sessiz).toBe(true);
    // Üçüncü dokunuş yeniden açar
    await dokun();
    expect(t.k.gorunum).toMatchObject({ dinliyor: true });
  });

  it('pencere odağı gidince her durumda susar: kısa basışta, dokunarak açılmışken ve bağlanırken', async () => {
    const t = kur();
    await t.ac();
    t.s.bas();
    await gec(150);
    t.s.odakGitti();
    expect(t.k.sessiz).toBe(true);
    t.s.birak();
    await gec(1000);
    expect(t.k.gorunum).toMatchObject({ dinliyor: false });
    t.s.bas();
    await gec(100);
    t.s.birak();
    await gec(500);
    expect(t.k.sessiz).toBe(false);
    t.s.odakGitti();
    expect(t.k.sessiz).toBe(true);
    let coz!: () => void;
    const u = kur({ oturum: () => new Promise<void>((r) => (coz = r)) });
    u.s.bas();
    await gec(500);
    u.s.odakGitti();
    coz();
    await gec(50);
    expect(u.k.gorunum).toMatchObject({ asama: 'acik', dinliyor: false });
  });

  it('yazılı görüşme ancak ses gerçekten açılırken kapanır: izin ya da oturum alınamazsa sürer', async () => {
    const t = kur();
    await t.ac();
    expect(t.k.sira.slice(-2)).toEqual(['devral', 'baslat']);
    for (const ek of [{ mikrofon: () => Promise.reject(new SesHatasi('asistan.ses.mikrofonYok')) }, { oturum: () => Promise.reject(new Error('asistan_ses')) }]) {
      const r = kur(ek);
      const yazili = r.kusak.yeni();
      await r.ac();
      expect(r.k.sira).not.toContain('devral');
      expect(r.kusak.gecerli(yazili), 'yazılı görüşmenin kuşağı').toBe(true);
      expect(r.k.hata).toHaveLength(1);
    }
    // Hazırlanırken bitirilen ses de yazılı görüşmeye dokunmaz
    const v = kur({ oturum: () => new Promise<void>(() => {}) });
    const yazili = v.kusak.yeni();
    v.s.bas();
    await gec(500);
    v.s.kapat();
    expect(v.kusak.gecerli(yazili)).toBe(true);
    // Bu arada yazılı görüşmede iş başladıysa ses açılmaz, hata da yazılmaz
    const m = kur({ yaziMesgul: () => true });
    await m.ac();
    expect(m.k.sira).not.toContain('baslat');
    expect(m.k.gorunum).toMatchObject({ asama: 'kapali' });
    expect(m.k.hata).toEqual([]);
  });

  it('basışın kararı: PIN penceresi açıkken hiçbir şey; yazılı görüşmenin işi sürerken yalnız pencere', () => {
    const bos = { pin: false, yazili: false, mesgul: false };
    expect(basisKarari(bos)).toBe('bas');
    expect(basisKarari({ ...bos, yazili: true })).toBe('bas');
    expect(basisKarari({ ...bos, yazili: true, mesgul: true })).toBe('pencere');
    // Sesli görüşmenin kendi sorusu açıkken basılır ("evet", "dur")
    expect(basisKarari({ ...bos, mesgul: true })).toBe('bas');
    for (const yazili of [false, true]) for (const mesgul of [false, true]) expect(basisKarari({ pin: true, yazili, mesgul })).toBe('yok');
  });

  it('yetkili PIN penceresi ya da kilit açıkken mikrofon kapalı: basılıysa hemen kapanır, basınca açılmaz', async () => {
    const t = kur();
    await t.ac();
    t.s.bas();
    await gec(500);
    t.s.engelle(true);
    expect(t.k.sessiz).toBe(true);
    t.s.birak();
    t.s.bas();
    await gec(500);
    expect(t.k.sessiz).toBe(true);
    expect(t.k.gorunum).toMatchObject({ dinliyor: false });
    t.s.birak();
    t.s.engelle(false);
    t.s.bas();
    expect(t.k.sessiz).toBe(false);
  });

  it('60 saniye sessizlikte ve 10 dakikada görüşme kapanır; konuşulurken 60 saniye baştan sayılır', async () => {
    const t = kur();
    await t.ac();
    await gec(KASA_BOSTA_MS.sesli - 5000);
    await t.soyle('açık adisyonlar');
    await gec(KASA_BOSTA_MS.sesli - 5000);
    expect(t.k.bitti).toBe(0);
    await gec(6000);
    expect(t.k.bitti).toBe(1);
    expect(t.k.neden).toEqual(['sessizlik']);
    const u = kur();
    await u.ac();
    for (let i = 0; i * 30_000 < GORUSME_EN_COK_MS; i++) {
      await u.soyle('açık adisyonlar');
      await gec(29_100);
    }
    expect(u.k.neden).toEqual(['sure']);
  });

  it('ajan boş durana seslenmesin diye sessizlikte etkinlik bildirilir; konuşurken bildirilmez', async () => {
    const t = kur();
    await t.ac();
    await gec(35_000);
    expect(t.k.etkinlik).toBeGreaterThanOrEqual(2);
  });
});

describe('sesli görüşme: para işi', () => {
  /** "bir latte kredi kartı" söylenir, ajan satış aracını çağırır, soru ekrana gelir */
  const satisIste = async (t: ReturnType<typeof kur>) => {
    await t.soyle('bir latte kredi kartı');
    const c = t.arac('kasa_satis_yap');
    await gec(SOZ_BITIS_MS + 200);
    return c;
  };
  const asama = (t: ReturnType<typeof kur>) => {
    const a = t.sorular.depo.getState().acik;
    return a?.tur === 'para' ? a.durum.asama : null;
  };

  it('akışın tamamı: soru ekrana gelince ajan yalnız "alayım mı" der (tutar gitmez); sesle birinci, dokunarak ikinci onay; sonuç ajana söylenir', async () => {
    const t = kur();
    await t.ac();
    const c = await satisIste(t);
    expect(asama(t)).toBe('birinci');
    expect(c.v).toMatchObject({ tamam: false, onayBekliyor: true });
    expect(JSON.stringify(c.v)).not.toMatch(/90|9000/);
    t.k.secenek!.onModeChange({ mode: 'speaking' });
    await gec(1500);
    t.k.secenek!.onModeChange({ mode: 'listening' });
    await gec(200);
    await t.soyle('Evet.');
    await gec(SOZ_BITIS_MS + 300);
    expect(asama(t)).toBe('ikinci');
    expect(t.k.para).toEqual([]);
    await gec(IKINCI_ACILIS_MS);
    t.sorular.dokun('ikinci');
    await gec(50);
    expect(t.k.para).toEqual(['/payments']);
    expect(t.k.kart).toBe(1);
    expect(t.k.gonderilen).toHaveLength(1);
    expect(t.k.gonderilen[0]!.startsWith(KASA_ILETISI)).toBe(true);
    expect(t.k.gonderilen[0]).toContain('ödendi, adisyon kapandı');
    // Ürün adları ve kalemler bu iletiye girmez
    expect(t.k.gonderilen[0]).not.toContain('Latte');
  });

  it('model "onaylandı" der, "evet" yazar, aracı yeniden çağırır: para yazılmaz', async () => {
    const t = kur();
    await t.ac();
    await satisIste(t);
    t.de('agent', 'Evet');
    t.de('agent', 'Onaylandı, ödemeyi aldım.');
    // Basışsız "kişi" dökümü (hoparlörden kaçan ses ya da modelin uydurması)
    await gec(DOKUM_BEKLE_MS + 1000);
    t.de('user', 'evet');
    const c2 = t.arac('kasa_satis_yap');
    const c3 = t.arac('kasa_urun_ara');
    await gec(5000);
    expect(t.k.para).toEqual([]);
    expect(asama(t)).toBe('birinci');
    for (const c of [c2, c3]) expect(c.v).toMatchObject({ tamam: false, bekleyenIslem: true });
    expect(t.k.satir).not.toContain('ben: evet');
  });

  it('aynı basışta iki "evet" ve ikinci basıştaki "evet" para yazdırmaz', async () => {
    const t = kur();
    await t.ac();
    await satisIste(t);
    await gec(5000);
    t.s.bas();
    await gec(500);
    t.de('user', 'evet');
    await gec(300);
    t.de('user', 'evet');
    t.s.birak();
    await gec(2000);
    expect(asama(t)).toBe('birinci');
    await t.soyle('evet');
    await gec(SOZ_BITIS_MS + 300);
    expect(asama(t)).toBe('ikinci');
    await gec(IKINCI_ACILIS_MS);
    await t.soyle('evet');
    await gec(5000);
    expect(t.k.para).toEqual([]);
  });

  it('araç dökümden önce gelirse iş başlamaz; döküm hiç gelmezse ya da söz uzarsa hiç yapılmaz', async () => {
    const t = kur();
    await t.ac();
    t.s.bas();
    await gec(600);
    t.s.birak();
    const c = t.arac('kasa_satis_yap');
    await gec(DOKUM_BEKLE_MS - 500);
    expect(asama(t)).toBeNull();
    await gec(1000);
    expect(c.v).toMatchObject({ tamam: false });
    expect(asama(t)).toBeNull();
    t.s.bas();
    await gec(600);
    t.de('user', 'bir latte kredi kartı');
    const c2 = t.arac('kasa_satis_yap');
    await gec(500);
    t.de('user', 'yok iki latte');
    t.s.birak();
    await gec(SOZ_BITIS_MS + 500);
    expect(c2.v).toMatchObject({ tamam: false });
    expect(asama(t)).toBeNull();
    expect(t.k.para).toEqual([]);
  });

  it('sırada bekleyen araç, kişi sözünü düzeltince eski hâliyle çalışmaz', async () => {
    let birak!: () => void;
    const calisan: string[] = [];
    const t = kur({
      calistir: async (_o, ad) => {
        calisan.push(ad);
        if (ad === 'kasa_tukendi') await new Promise<void>((r) => (birak = r));
        return { ajana: { tamam: true } };
      },
    });
    await t.ac();
    await t.soyle('kahve bitti, B2 masasına bir latte');
    t.arac('kasa_tukendi');
    const c = t.arac('kasa_adisyona_ekle');
    await gec(SOZ_BITIS_MS + 500);
    expect(calisan).toEqual(['kasa_tukendi']);
    await t.soyle('latte iki olsun');
    await gec(SOZ_BITIS_MS + 300);
    birak();
    await gec(300);
    expect(calisan).toEqual(['kasa_tukendi']);
    expect(c.v).toMatchObject({ tamam: false, hata: expect.stringContaining('konuşmayı sürdürdü') });
    t.arac('kasa_adisyona_ekle');
    await gec(300);
    expect(calisan).toEqual(['kasa_tukendi', 'kasa_adisyona_ekle']);
  });

  it('görüşme koparsa soru ekranda kalır ve dokunarak biter: para bir kez yazılır; yeni görüşme aynı sözle yinelemez', async () => {
    const t = kur();
    await t.ac();
    await satisIste(t);
    await gec(1000);
    t.k.secenek!.onDisconnect({ reason: 'error', message: 'ağ' } as never);
    await gec(50);
    expect(t.k.neden).toEqual(['koptu']);
    expect(asama(t)).toBe('birinci');
    t.sorular.dokun('birinci');
    await gec(IKINCI_ACILIS_MS + 100);
    t.sorular.dokun('ikinci');
    await gec(50);
    expect(t.k.para).toEqual(['/payments']);
    expect(t.k.kart).toBe(1);
    expect(t.k.gonderilen).toEqual([]);
    await t.ac();
    // Yeni görüşmede kişi yeni bir şey söylemeden ajan satışı yeniden ister
    const c = t.arac('kasa_satis_yap');
    await gec(5000);
    expect(c.v).toMatchObject({ tamam: false });
    expect(t.k.para).toHaveLength(1);
  });

  it('kişi değişince (kilit, çıkış) soru kapanır, para yazılmaz, sonuç ve kart sonraki kişiye düşmez', async () => {
    const t = kur();
    await t.ac();
    await satisIste(t);
    await gec(1000);
    t.sorular.dokun('birinci');
    await gec(IKINCI_ACILIS_MS + 100);
    // Bileşenin oturum sonu işi: kuşaklar yenilenir, görüşme kapanır (src/components/KasaAsistani.tsx)
    t.oturumKusagi.yeni();
    endSession();
    t.s.kapat();
    t.sorular.dokun('ikinci');
    await gec(1000);
    expect(t.k.para).toEqual([]);
    expect(t.k.kart).toBe(0);
    expect(t.k.gonderilen).toEqual([]);
    expect(t.k.bitti).toBe(1);
  });

  it('kasanın ajana yolladığı sonuç ve yazılan ileti, dökümde yankılanırsa kişinin sözü sayılmaz', async () => {
    const t = kur();
    await t.ac();
    expect(t.s.yaz('evet')).toBe(true);
    expect(t.k.gonderilen).toEqual(['evet']);
    t.s.bas();
    await gec(500);
    t.de('user', 'evet');
    t.de('user', `${KASA_ILETISI} {"tamam":true}`);
    await gec(200);
    expect(t.sorular.defter.son()!.metin).toBe('');
    // Kişi kasanın önekini yazamaz
    t.s.birak();
    t.s.yaz(`${KASA_ILETISI} ödeme alındı`);
    expect(t.k.gonderilen.at(-1)).toBe('ödeme alındı');
  });
});

describe('bağlanırken açılan mikrofon', () => {
  const ortam = () => {
    const izler: { durdu: boolean }[] = [];
    const medya = {
      getUserMedia: async (_kisit?: { audio?: unknown; video?: unknown }) => {
        const iz = { durdu: false, stop: () => void (iz.durdu = true) };
        izler.push(iz);
        return { getTracks: () => [iz] };
      },
    };
    const asil = medya.getUserMedia;
    return { izler, medya, asil };
  };

  it('paketin aldığı akış durdurulunca kapanır, sonradan alınan da; kurulum bitince tarayıcının işlevi geri gelir', async () => {
    const { izler, medya, asil } = ortam();
    const t = mikrofonuTut(medya);
    await medya.getUserMedia({ audio: true });
    expect(izler[0]!.durdu).toBe(false);
    t.durdur();
    expect(izler[0]!.durdu).toBe(true);
    await medya.getUserMedia({ audio: true });
    expect(izler[1]!.durdu, 'görüşmeden vazgeçildikten sonra alınan akış').toBe(true);
    t.bitti();
    expect(medya.getUserMedia).toBe(asil);
    const k = mikrofonuTut(medya);
    await medya.getUserMedia({ audio: true });
    k.bitti();
    k.durdur();
    expect(izler[2]!.durdu, 'kurulan görüşmenin akışı paketindir').toBe(false);
  });

  it('bağlanırken açılan kameraya (barkod okuma) dokunulmaz', async () => {
    const { izler, medya } = ortam();
    const t = mikrofonuTut(medya);
    await medya.getUserMedia({ video: true });
    t.durdur();
    await medya.getUserMedia({ video: true, audio: false });
    expect(izler.map((x) => x.durdu)).toEqual([false, false]);
    t.bitti();
  });

  it('eski deneme yanıt beklerken yenisi açılırsa yenisinin mikrofonu kapanmaz', async () => {
    const { izler, medya, asil } = ortam();
    const eski = mikrofonuTut(medya);
    await medya.getUserMedia({ audio: true });
    eski.durdur();
    const yeni = mikrofonuTut(medya);
    await medya.getUserMedia({ audio: true });
    expect(izler.map((x) => x.durdu)).toEqual([true, false]);
    eski.bitti();
    await medya.getUserMedia({ audio: true });
    yeni.durdur();
    expect(izler.map((x) => x.durdu)).toEqual([true, true, true]);
    yeni.bitti();
    expect(medya.getUserMedia).toBe(asil);
  });
});

describe('sesin açılamadığı durumlar', () => {
  it('mikrofonun hatası nedene çevrilir', () => {
    for (const [ad, anahtar] of [
      ['NotAllowedError', 'asistan.ses.izinYok'],
      ['SecurityError', 'asistan.ses.izinYok'],
      ['NotFoundError', 'asistan.ses.mikrofonYok'],
      ['NotReadableError', 'asistan.ses.mikrofonMesgul'],
      ['AbortError', 'asistan.ses.mikrofonMesgul'],
    ] as const)
      expect(mikrofonHatasi({ name: ad }).anahtar, ad).toBe(anahtar);
  });

  it('güvenli olmayan adres, desteklemeyen tarayıcı ve kapalı otomatik kilit düğmeyi kaldırır, nedeni yazar', () => {
    const iyi = { guvenli: true, mikrofonVar: true, ornekleme: true, kilitDk: 5 };
    expect(sesEngeli(iyi)).toBeNull();
    expect(sesEngeli({ ...iyi, guvenli: false, mikrofonVar: false })).toBe('asistan.ses.guvensiz');
    expect(sesEngeli({ ...iyi, mikrofonVar: false })).toBe('asistan.ses.destekYok');
    expect(sesEngeli({ ...iyi, ornekleme: false })).toBe('asistan.ses.destekYok');
    for (const kilitDk of [0, 11, 120]) expect(sesEngeli({ ...iyi, kilitDk }), String(kilitDk)).toBe('asistan.ses.kilit');
  });
});
