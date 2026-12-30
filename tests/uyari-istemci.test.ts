import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { etkinDiliKur } from '@shared/dil';
import type { MeDTO } from '@shared/types';
import { ApiError, api, errorMessage, get, taninmayanBildirimiKur } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { ekranHatasi } from '../src/lib/ekran-hatasi';
import { odemeSonucu } from '../src/lib/requestId';
import { SON_UYARI_SURE_MS, sonUyariEkle, sonUyarilariOku, useSonUyarilar } from '../src/lib/son-uyarilar';
import { UYARI_KODLARI, type UyariKod, uyariKodu } from '@shared/uyari-kodlari';
import { gorunenBildirimler, useToasts } from '../src/lib/toastStore';
import { uyariBaglaminiKur } from '../src/lib/uyari-baglami';
import { KullaniciHatasi, kopuklukKur, uyariSinifi } from '../src/lib/uyari-sinifi';

/**
 * Ekranın uyarıları (28 Aralık 2026): hatanın sınıfı ve cümlesi (src/lib/uyari-sinifi.ts), kodlu bildirim, Son uyarılar ve
 * açılışta oturum. Hata nesneleri gerçek: istek gerçek `fetch` yanıtından geçer
 */
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const TELEFON = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
let depo: Map<string, string>;
let cevap: (url: string, init: RequestInit) => Promise<Response>;
const yanit = (govde: unknown, durum = 200) => new Response(typeof govde === 'string' ? govde : JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
const yer = (hostname: string, pathname = '/masalar', userAgent = TELEFON) => {
  vi.stubGlobal('location', { hostname, pathname });
  vi.stubGlobal('navigator', { userAgent });
};
const hata = async (govde: unknown, durum: number): Promise<unknown> => {
  cevap = async () => yanit(govde, durum);
  return get('/deneme').then(() => null, (e: unknown) => e);
};

beforeEach(() => {
  depo = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => depo.get(k) ?? null, setItem: (k: string, v: string) => void depo.set(k, v), removeItem: (k: string) => void depo.delete(k) });
  vi.stubGlobal('document', { documentElement: { lang: 'tr' } });
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => cevap(url, init));
  yer('10.0.0.5');
  useToasts.setState({ list: [] });
  useSonUyarilar.setState({ liste: [] });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  etkinDiliKur('tr');
  kopuklukKur(() => false);
  taninmayanBildirimiKur(() => undefined);
  uyariBaglaminiKur(() => ({ rol: null, sube: null }));
  useAuth.setState({ me: null, ready: false, acilisHatasi: null });
});

describe('hatanın sınıfı', () => {
  it('yanıt gelmeyince: başka cihazda ağ (K-201), kasa bilgisayarının kendisinde kasa programı (K-104)', async () => {
    cevap = async () => {
      throw new TypeError('Failed to fetch');
    };
    const e = await get('/deneme').catch((x: unknown) => x);
    expect(errorMessage(e)).toMatch(/\(K-201\)$/);
    expect(errorMessage(e, 'en')).toMatch(/\(K-201\)$/);
    yer('127.0.0.1', '/masalar', WINDOWS);
    expect(errorMessage(e)).toMatch(/\(K-104\)$/);
    // Kasa bilgisayarında ama Windows değil (geliştirme) ya da ağdan açılan Windows: başka cihaz gibi
    yer('127.0.0.1');
    expect(uyariSinifi(e)?.kod).toBe('K-201');
    yer('10.0.0.5', '/masalar', WINDOWS);
    expect(uyariSinifi(e)?.kod).toBe('K-201');
  });

  /** Yazma isteği kasaya ulaşmış, yalnız yanıtı düşmüş olabilir: cümle "yapılmış olabilir, önce bakın" der (P8) */
  it('yanıtı gelmeyen yazmada işin yapılmış olabileceği söylenir; okumada, girişte, aramada ve önizlemede söylenmez', async () => {
    cevap = async () => {
      throw new TypeError('Failed to fetch');
    };
    const hatasi = (yontem: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', yol: string) => api(yontem, yol, yontem === 'GET' ? undefined : {}).catch((x: unknown) => x);
    const OLABILIR = /yapılmış olabilir.*(kontrol edin|bakın)/;
    const MAY = /may have been done.*check/i;
    for (const [konum, tarayici, kod] of [['10.0.0.5', undefined, 'K-201'], ['127.0.0.1', WINDOWS, 'K-104']] as const) {
      yer(konum, '/masalar', ...(tarayici ? [tarayici] : []));
      for (const [yontem, yol] of [['POST', '/cash/movements'], ['PATCH', '/admin/products/1'], ['PUT', '/admin/settings'], ['DELETE', '/customers/1'], ['POST', '/orders/1/items']] as const) {
        const e = await hatasi(yontem, yol);
        expect(uyariSinifi(e), yol).toMatchObject({ kod });
        for (const [dil, soz] of [['tr', OLABILIR], ['en', MAY]] as const) {
          const m = errorMessage(e, dil);
          expect(m, yol).toMatch(soz);
          expect(m, yol).not.toMatch(/kaydedilmedi|not saved/i);
          expect(m.endsWith(`(${kod})`), m).toBe(true);
          expect(m.length - kod.length - 3, m).toBeLessThanOrEqual(160);
        }
      }
      for (const [yontem, yol] of [['GET', '/orders/1'], ['POST', '/auth/login'], ['POST', '/iade/ara'], ['POST', '/exchanges/preview'], ['POST', '/etiket/onizleme']] as const) {
        const e = await hatasi(yontem, yol);
        expect(errorMessage(e), yol).not.toMatch(/olabilir/);
        expect(errorMessage(e, 'en'), yol).not.toMatch(/may have/);
      }
    }
  });

  it('süresi dolan istek K-202; yanıtın gövdesi yarıda kalırsa da sonuç bilinmiyor (ağ hatası)', async () => {
    cevap = async () => {
      throw Object.assign(new Error('This operation was aborted'), { name: 'AbortError' });
    };
    const sureli = await api('GET', '/deneme', undefined, { sureMs: 10 }).catch((x: unknown) => x);
    expect(uyariSinifi(sureli)).toMatchObject({ kod: 'K-202', durum: null });
    cevap = async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => Promise.reject(new TypeError('Load failed')) }) as unknown as Response;
    const yarim = await get('/deneme').catch((x: unknown) => x);
    expect(yarim).toMatchObject({ status: 0, code: 'network' });
    expect(uyariSinifi(yarim)?.kod).toBe('K-201');
  });

  it('sunucunun kodu, kayıt numarası ve durumu alınır; "Kaydedilmedi" yalnız sunucu geri aldığını söylerse', async () => {
    const dolu = await hata({ error: 'Beklenmeyen bir hata oluştu', code: 'internal', kod: 'K-101', kayit: 7, yazilmadi: true }, 500);
    expect(uyariSinifi(dolu)).toEqual({ kod: 'K-101', kayit: 7, durum: 500, yazilmadi: true });
    expect(errorMessage(dolu)).toMatch(/Kaydedilmedi.*\(K-101, kayıt 7\)$/);
    const belirsiz = errorMessage(await hata({ error: 'Beklenmeyen bir hata oluştu', code: 'internal', kod: 'K-101', kayit: 7 }, 500));
    expect(belirsiz).not.toMatch(/Kaydedilmedi/);
    expect(belirsiz).toMatch(/\(K-101, kayıt 7\)$/);
    // Tanınmayan sunucu hatası kayıt için kesin konuşmaz
    const bilinmeyen = errorMessage(await hata({ error: 'Beklenmeyen bir hata oluştu', code: 'internal', kod: 'K-900', kayit: 12 }, 500));
    expect(bilinmeyen).toMatch(/\(K-900, kayıt 12\)$/);
    expect(bilinmeyen).not.toMatch(/Beklenmeyen|kaydedilmedi/i);
  });

  it('kod göndermeyen eski sunucu: durum ve `code`dan; bozuk kod ve kayıt yok sayılır', async () => {
    expect(uyariSinifi(await hata({ error: 'x', code: 'internal' }, 500))).toMatchObject({ kod: 'K-900', kayit: null });
    expect(uyariSinifi(await hata('<html>502 Bad Gateway</html>', 502))?.kod).toBe('K-900');
    expect(uyariSinifi(await hata({ error: 'Böyle bir uç yok', code: 'not_found' }, 404))?.kod).toBe('K-105');
    expect(uyariSinifi(await hata({ error: 'Ürün bulunamadı', code: 'not_found' }, 404))).toBeNull();
    expect(uyariSinifi(await hata({ error: 'Bu işlemi yalnız patron yapar', code: 'forbidden' }, 403))?.kod).toBe('K-204');
    expect(uyariSinifi(await hata({ error: 'x', code: 'internal', kod: 'K-999', kayit: '3; drop' }, 500))).toMatchObject({ kod: 'K-900', kayit: null });
  });

  it('sunucunun açıkladığı hata olduğu gibi kalır, kod almaz', async () => {
    for (const [govde, durum] of [
      [{ error: 'Adisyon kapalı', code: 'closed' }, 409],
      [{ error: 'Platform yanıt vermedi', code: 'platform_hatasi' }, 502],
      [{ error: 'PIN hatalı', code: 'bad_pin' }, 401],
    ] as const) {
      const e = await hata(govde, durum);
      expect(uyariSinifi(e)).toBeNull();
      expect(errorMessage(e)).toBe(govde.error);
    }
    // Yetki reddinin nedenini sunucu söyler; kod yalnız sayfada
    const yetki = await hata({ error: 'Bu işlemi yalnız patron yapar', code: 'forbidden' }, 403);
    expect(errorMessage(yetki)).toBe('Bu işlemi yalnız patron yapar');
    expect(ekranHatasi(yetki).uyari).toMatchObject({ kod: 'K-204', durum: 403 });
  });

  it('panelin kodu biçimi tutuyorsa cümlenin sonunda; tutmuyorsa hiç yazılmaz', async () => {
    expect(errorMessage(await hata({ error: 'Panel yanıt vermedi', code: 'panel_yanit', kod: 'P-777' }, 502))).toBe('Panel yanıt vermedi (P-777)');
    expect(errorMessage(await hata({ error: 'Panel yanıt vermedi (P-777)', code: 'panel_yanit', kod: 'P-777' }, 502))).toBe('Panel yanıt vermedi (P-777)');
    expect(errorMessage(await hata({ error: 'Panel yanıt vermedi', code: 'panel_yanit', kod: 'P-<b>1</b>' }, 502))).toBe('Panel yanıt vermedi');
  });

  it('tanınmayan hatanın ham iletisi hiç ekrana çıkmaz; hata kaydına aynı nesneyle bildirilir', () => {
    const gelen: unknown[] = [];
    taninmayanBildirimiKur((e) => void gelen.push(e));
    const gizli = new TypeError("Cannot read properties of undefined (reading 'Ayşe 0532')");
    for (const e of [gizli, 'düz metin', null, { a: 1 }, new Error('SQLITE_BUSY C:\\veri\\kasa.db')]) {
      for (const metin of [errorMessage(e), ekranHatasi(e).metin, ekranHatasi(e).uzun]) expect(metin).not.toMatch(/Cannot|Ayşe|düz metin|SQLITE|kasa\.db/);
      expect(errorMessage(e)).toMatch(/\(K-901\)$/);
    }
    expect(gelen).toContain(gizli);
    // Kişiye yazılmış cümle olduğu gibi
    expect(errorMessage(new KullaniciHatasi('Fotoğraf 5 MB’tan büyük'))).toBe('Fotoğraf 5 MB’tan büyük');
  });

  it('inmeyen parça dosyası sürüm farkıdır (K-105); bağlantı kopukken kasaya ulaşılamıyordur', () => {
    const e = new TypeError('Failed to fetch dynamically imported module: http://10.0.0.5:4100/assets/Rapor-a1.js');
    expect(uyariSinifi(e)?.kod).toBe('K-105');
    expect(errorMessage(e)).not.toMatch(/http|assets/);
    kopuklukKur(() => true);
    expect(uyariSinifi(e)?.kod).toBe('K-201');
  });

  it('tam ekran metni: başlık kodun başlığı, son cümle kişiye göre', async () => {
    const e = await hata({ error: 'x', code: 'internal', kod: 'K-900', kayit: 3 }, 500);
    const personel = ekranHatasi(e);
    expect(personel).toMatchObject({ baslik: 'Kasa programında bir sorun oldu', ag: false, uyari: { kod: 'K-900', kayit: 3, durum: 500 } });
    expect(personel.uzun).not.toContain('K-900');
    uyariBaglaminiKur(() => ({ rol: 'patron', sube: null }));
    expect(ekranHatasi(e).uzun).not.toBe(personel.uzun);
  });
});

describe('ödemenin sonucu', () => {
  it('yanıt gelmediyse belirsiz; kesin ret "yazılmadı"; oturum, yetki, sınır ve 5xx bilinmiyor', () => {
    expect(odemeSonucu({ status: 0, code: 'network' })).toBe('belirsiz');
    for (const s of [400, 404, 409, 422]) expect(odemeSonucu({ status: s, code: null })).toBe('yazilmadi');
    for (const s of [401, 403, 429, 500, 502, 503]) expect(odemeSonucu({ status: s, code: null })).toBe('bilinmiyor');
  });
});

describe('kodlu bildirim', () => {
  const tek = () => useToasts.getState().list.at(-1)!;
  it('kodlu hata 20 sn, kodsuz hata 10 sn, kodlu uyarı 6 sn; kod metnin sonundan okunur', () => {
    const { push } = useToasts.getState();
    push({ tone: 'err', text: 'Kasada sorun (K-900, kayıt 4)' });
    expect(tek()).toMatchObject({ duration: 20_000, kod: 'K-900', kayit: 4 });
    push({ tone: 'err', text: 'Adisyon kapalı' });
    expect(tek()).toMatchObject({ duration: 10_000 });
    expect(tek().kod).toBeUndefined();
    push({ tone: 'warn', text: 'Oturum kapandı (K-203)' });
    expect(tek()).toMatchObject({ duration: 6000, kod: 'K-203' });
    // Başarı bildirimi kod taşımaz (metinde geçse de)
    push({ tone: 'ok', text: 'Kopyalandı (K-203)' });
    expect(tek().kod).toBeUndefined();
  });

  it('süreyi kodun düzeyi belirler: hata ve "dur" hangi tonda çıkarsa çıksın 20 sn, uyarı tonunun süresi', () => {
    const { push } = useToasts.getState();
    for (const kod of Object.keys(UYARI_KODLARI) as UyariKod[])
      for (const [tone, sade] of [['err', 10_000], ['warn', 6000]] as const) {
        push({ tone, text: `${tone} (${kod})` });
        const agir = ['hata', 'dur'].includes(uyariKodu(kod).duzey);
        expect(tek(), `${kod} ${tone}`).toMatchObject({ kod, duration: agir ? 20_000 : sade });
      }
    // Kapatılana dek duran kırmızı kutunun kodları "dur"dur, başkası değil
    expect((Object.keys(UYARI_KODLARI) as UyariKod[]).filter((k) => uyariKodu(k).duzey === 'dur')).toEqual(['K-301', 'K-302', 'K-303', 'K-306']);
  });

  it('aynı kodlu uyarı üst üste dizilmez, yenisi yerine geçer; başka kayıt numarası ayrı durur', () => {
    const { push } = useToasts.getState();
    push({ tone: 'err', text: 'Ulaşılamıyor (K-201)' });
    push({ tone: 'err', text: 'Ulaşılamıyor (K-201)' });
    push({ tone: 'err', text: 'Sorun (K-900, kayıt 4)' });
    push({ tone: 'err', text: 'Sorun (K-900, kayıt 5)' });
    expect(useToasts.getState().list.map((x) => x.text)).toEqual(['Ulaşılamıyor (K-201)', 'Sorun (K-900, kayıt 4)', 'Sorun (K-900, kayıt 5)']);
  });

  /** Okuyucu üç kez okuttu: iki aynı kart ve "1 uyarı daha" çıkardı */
  it('kodu olmayan aynı uyarı da tek kart; başarı ve bilgi ayrı ayrı görünür', () => {
    const { push } = useToasts.getState();
    const ilk = push({ tone: 'warn', text: 'Önce açık pencereyi kapatın' });
    for (let i = 0; i < 2; i++) expect(push({ tone: 'warn', text: 'Önce açık pencereyi kapatın' })).toBe(ilk);
    push({ tone: 'err', text: 'Önce açık pencereyi kapatın' });
    for (let i = 0; i < 2; i++) push({ tone: 'ok', text: 'Latte eklendi' });
    expect(useToasts.getState().list.map((x) => x.tone)).toEqual(['warn', 'err', 'ok', 'ok']);
    expect(useToasts.getState().list[0]).toMatchObject({ yineleme: 2 });
  });

  /** Yeni kimlik kartı yeniden kurar: açık kopya kutusu kapanır, odak sayfaya düşerdi */
  it('yinelenen kodlu uyarı kimliğini ve yerini korur; saati ve sayacı yenilenir', () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const { push } = useToasts.getState();
    const ilk = push({ tone: 'err', text: 'Ulaşılamıyor (K-201)' });
    push({ tone: 'err', text: 'Sorun (K-900, kayıt 4)' });
    useToasts.getState().tut(ilk);
    vi.setSystemTime(1_800_000_005_000);
    expect(push({ tone: 'err', text: 'Ulaşılamıyor (K-201)' })).toBe(ilk);
    expect(useToasts.getState().list).toMatchObject([{ id: ilk, at: 1_800_000_005_000, yineleme: 1, tutulan: true }, { kod: 'K-900' }]);
    // Kapanmakta olanın yerine geçilmez: yenisi yeni kart
    useToasts.getState().leave(ilk);
    expect(push({ tone: 'err', text: 'Ulaşılamıyor (K-201)' })).not.toBe(ilk);
  });

  it('ekranda en çok `sınır` kadar uyarı: en yenisi, ama okunan (dokunulan) yerinde kalır; kalanı sayılır', () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const { push, tut, leave } = useToasts.getState();
    const id = [1, 2, 3, 4].map((n) => {
      vi.setSystemTime(1_800_000_000_000 + n);
      return push({ tone: 'err', text: `Sorun (K-900, kayıt ${n})` });
    });
    const gor = (sinir: number) => {
      const { gorunen, kalan } = gorunenBildirimler(useToasts.getState().list, sinir);
      return [[...gorunen].map((x) => id.indexOf(x) + 1).sort(), kalan];
    };
    expect(gor(2)).toEqual([[3, 4], 2]);
    expect(gor(1)).toEqual([[4], 3]);
    tut(id[0]!);
    expect(gor(2)).toEqual([[1, 4], 2]);
    expect(gor(1)).toEqual([[1], 3]);
    // Kapanan yerini hemen bırakır, sıradaki görünür
    leave(id[0]!);
    expect(gor(1)).toEqual([[1, 4], 2]);
    leave(id[3]!);
    expect(gor(1)).toEqual([[1, 3, 4], 1]);
    vi.runAllTimers();
    expect(gor(1)).toEqual([[3], 1]);
    // Dizilen çok olsa da okunan düşmez
    tut(id[1]!);
    for (let n = 5; n < 20; n++) push({ tone: 'err', text: `Sorun (K-900, kayıt ${n})` });
    expect(useToasts.getState().list.some((x) => x.id === id[1])).toBe(true);
    expect(useToasts.getState().list.length).toBeLessThanOrEqual(8);
  });
});

describe('Son uyarılar', () => {
  it('yalnız kod, saat, ekran, sürüm ve kayıt no saklanır; adresteki kimlik ve arama yazılmaz', () => {
    yer('10.0.0.5', '/adisyon/01MAXKIMLIK');
    useToasts.getState().push({ tone: 'err', text: 'Ayşe Hanım’ın 250 ₺ hesabı (K-900, kayıt 4)' });
    const [satir] = useSonUyarilar.getState().liste;
    expect(satir).toMatchObject({ kod: 'K-900', kayit: 4, yol: '/adisyon/…' });
    expect(Object.keys(satir!).sort()).toEqual(['at', 'kayit', 'kod', 'surum', 'yol']);
    expect([...depo.values()].join()).not.toMatch(/Ayşe|250|MAXKIMLIK/);
  });

  it('son 20 uyarı, 24 saat; aynısı bir dakikada bir satır; müşteri ekranınınki girmez', () => {
    const t0 = 1_800_000_000_000;
    sonUyariEkle({ kod: 'K-201' }, t0);
    sonUyariEkle({ kod: 'K-201' }, t0 + 30_000);
    expect(useSonUyarilar.getState().liste).toHaveLength(1);
    expect(useSonUyarilar.getState().liste[0]!.at).toBe(t0 + 30_000);
    sonUyariEkle({ kod: 'K-201' }, t0 + 120_000);
    expect(useSonUyarilar.getState().liste).toHaveLength(2);
    for (let i = 1; i <= 25; i++) sonUyariEkle({ kod: 'K-900', kayit: i }, t0 + 200_000 + i);
    expect(useSonUyarilar.getState().liste).toHaveLength(20);
    expect(useSonUyarilar.getState().liste[0]!.kayit).toBe(25);
    sonUyariEkle({ kod: 'K-202' }, t0 + SON_UYARI_SURE_MS + 300_000);
    expect(useSonUyarilar.getState().liste.map((x) => x.kod)).toEqual(['K-202']);
    yer('10.0.0.5', '/musteri-ekrani');
    sonUyariEkle({ kod: 'K-901' }, t0 + SON_UYARI_SURE_MS + 300_001);
    expect(useSonUyarilar.getState().liste.map((x) => x.kod)).toEqual(['K-202']);
  });

  it('bozuk ya da yabancı saklanan veri okunmaz', () => {
    const now = 1_800_000_000_000;
    expect(sonUyarilariOku('{', now)).toEqual([]);
    expect(sonUyarilariOku('{"a":1}', now)).toEqual([]);
    const v = [
      { kod: 'K-900', at: now - 1000, yol: '/adisyon/01MAX?q=Ayşe', kayit: 'x', surum: 'http://a.b', metin: 'gizli' },
      { kod: 'K-999', at: now },
      { kod: 'K-900', at: now - SON_UYARI_SURE_MS },
      { kod: 'K-900', at: now + 3_600_000 },
      null,
    ];
    expect(sonUyarilariOku(JSON.stringify(v), now)).toEqual([{ kod: 'K-900', at: now - 1000, yol: '/adisyon/…', kayit: null, surum: null }]);
  });
});

describe('oturum', () => {
  const kisi: MeDTO = { id: 'A', name: 'A', role: 'kasiyer', color: '#245c43', permissions: [], maxDiscountPct: 10 };
  it('açılışta kasaya ulaşılamazsa ya da kasa hata verirse oturum düşmez; hata açılış ekranına gider', async () => {
    for (const c of [async () => Promise.reject(new TypeError('Failed to fetch')), async () => yanit({ error: 'x', code: 'internal', kod: 'K-900' }, 500)]) {
      depo.clear();
      cevap = async () => yanit({ token: 'j-1', me: kisi });
      await useAuth.getState().login('1111');
      useAuth.setState({ me: null, ready: false });
      const once = JSON.stringify([...depo]);
      cevap = c;
      await useAuth.getState().init();
      expect(useAuth.getState()).toMatchObject({ me: null, ready: true });
      expect(useAuth.getState().acilisHatasi).toBeInstanceOf(ApiError);
      expect(JSON.stringify([...depo])).toBe(once);
      expect(useToasts.getState().list).toEqual([]);
      cevap = async () => yanit(kisi);
      await useAuth.getState().init();
      expect(useAuth.getState()).toMatchObject({ me: { id: 'A' }, acilisHatasi: null });
    }
  });

  it('oturum bittiyse (401) giriş ekranına nedeniyle dönülür, bir kez; kişinin kendi çıkışı uyarı vermez', async () => {
    cevap = async () => yanit({ token: 'j-1', me: kisi });
    await useAuth.getState().login('1111');
    cevap = async () => yanit({ error: 'Oturum yok', code: 'unauthorized' }, 401);
    await Promise.allSettled([get('/a'), get('/b')]);
    expect(useAuth.getState()).toMatchObject({ me: null, acilisHatasi: null });
    expect(useToasts.getState().list.map((x) => [x.tone, x.kod])).toEqual([['warn', 'K-203']]);
    useToasts.setState({ list: [] });
    cevap = async () => yanit({ token: 'j-2', me: kisi });
    await useAuth.getState().login('1111');
    cevap = async () => yanit({ ok: true });
    await useAuth.getState().logout();
    expect(useToasts.getState().list).toEqual([]);
  });
});
