import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cevir, type DilAnahtari, en, tr } from '@shared/dil';
import { KOPMA_MS, type Karar, OkuyucuAlgilayici, PIN_AYARI } from '../src/lib/okuyucu/algilayici';
import { numpadKeyOf } from '../src/lib/numpad';

/**
 * PIN istenirken okutulan barkod PIN denemesi sayılmaz (mağaza kasası): giriş ekranı ve yetkili onayı. Ekranın kendi işlevi
 * küçük bir kanca yürütücüsüyle çalıştırılır (bileşen ağacı okunur, alt bileşenler çizilmez); tuşlar gerçek algılayıcıdan
 * ekranın verdiği yere gider: koruma etkinse PinDinleyici'nin kurduğu ayarla, etkin değilse doğrudan tuş takımına. Sonra
 * dinleyicinin kendisi (useOkuyucu) sahte pencereyle. Gerçek tarayıcıda e2e/perakende.mjs `kilitliOkutma`
 */

type Efekt = { is: () => void | (() => void); bagli?: unknown[] };
const k = vi.hoisted(() => {
  const hucre: unknown[] = [];
  let sira = 0;
  const efektler: { is: () => void | (() => void); bagli?: unknown[] }[] = [];
  return {
    sifirla() {
      hucre.length = 0;
      efektler.length = 0;
    },
    ciz<T>(bilesen: () => T): T {
      sira = 0;
      efektler.length = 0;
      return bilesen();
    },
    efektler,
    kancalar: {
      useState(ilk: unknown) {
        const i = sira++;
        if (!(i in hucre)) hucre[i] = typeof ilk === 'function' ? (ilk as () => unknown)() : ilk;
        return [hucre[i], (v: unknown) => (hucre[i] = typeof v === 'function' ? (v as (x: unknown) => unknown)(hucre[i]) : v)];
      },
      useRef(ilk: unknown) {
        const i = sira++;
        if (!(i in hucre)) hucre[i] = { current: ilk };
        return hucre[i];
      },
      useEffect(is: () => void, bagli?: unknown[]) {
        efektler.push({ is, bagli });
      },
      useLayoutEffect(is: () => void, bagli?: unknown[]) {
        efektler.push({ is, bagli });
      },
    },
    sorgu: {} as Record<string, unknown>,
    istekler: [] as string[],
    giris: (_pin: string): Promise<unknown> => Promise.resolve(),
    onay: { pending: null as unknown, close: () => undefined },
    bildirim: [] as string[],
  };
});

vi.mock('react', async (asil) => {
  const r = await asil<Record<string, unknown>>();
  return { ...r, ...k.kancalar, default: { ...(r.default as object), ...k.kancalar } };
});
vi.mock('@tanstack/react-query', async (asil) => ({
  ...(await asil<object>()),
  useQuery: (o: { queryKey: string[]; enabled?: boolean }) => {
    if (o.enabled !== false) k.istekler.push(o.queryKey[0]);
    return { data: k.sorgu[o.queryKey[0]], isError: false, isFetching: false, refetch: () => undefined };
  },
}));
vi.mock('react-router', async (asil) => ({ ...(await asil<object>()), useNavigate: () => () => undefined }));
vi.mock('@/lib/auth', () => ({ useAuth: (sec: (s: unknown) => unknown) => sec({ login: (pin: string) => k.giris(pin) }) }));
vi.mock('@/lib/dil', async (asil) => ({ ...(await asil<object>()), useT: () => (a: DilAnahtari) => cevir('tr', a), useDilDegeri: () => 'tr' }));
vi.mock('../src/lib/approvalStore', () => ({ useApproval: (sec: (s: unknown) => unknown) => sec(k.onay), cancelApproval: () => undefined, withApproval: () => undefined }));
vi.mock('../src/lib/toast', () => ({ toast: { warn: (m: string) => k.bildirim.push(m) } }));

const root = join(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Oge = { type: any; props: Record<string, any> };
function ogeler(x: unknown, out: Oge[] = []): Oge[] {
  if (Array.isArray(x)) for (const y of x) ogeler(y, out);
  else if (x && typeof x === 'object' && 'props' in x) {
    out.push(x as Oge);
    ogeler((x as Oge).props.children, out);
  }
  return out;
}
/** Ağaçtaki düz metinler (alt bileşenler çizilmez) */
const metinler = (x: unknown): string[] => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(metinler) : x && typeof x === 'object' && 'props' in x ? metinler((x as Oge).props.children) : []);

/** Ekranı çizip tuş gönderen yürütücü: zaman sahte, tuşlar `dt` aralıklı */
function yurut(bilesen: () => unknown) {
  k.sifirla();
  let agac = k.ciz(bilesen);
  const ciz = () => (agac = k.ciz(bilesen));
  const tuslar = () => ogeler(agac).find((o) => o.props.keyboard && o.props.onKey)!.props;
  const koruma = () => ogeler(agac).find((o) => 'onOkutma' in o.props)!;
  const alg = new OkuyucuAlgilayici<string>(PIN_AYARI);
  let t = 1000;
  /** Tuş takımının klavye dinleyicisi (Numpad.tsx useNumpadKeys): rakam `onKey`, Enter etkin onaya */
  const takim = (key: string) => {
    const a = numpadKeyOf({ key });
    if (a?.type === 'key') tuslar().onKey(a.key);
    if (a?.type === 'enter' && !tuslar().confirm.disabled) tuslar().confirm.onPress();
    ciz();
  };
  const uygula = (karar: Karar<string>) => {
    for (const key of karar.birak ?? []) takim(key);
    if (karar.okutma) koruma().props.onOkutma(karar.okutma);
    ciz();
  };
  const bekle = (ms: number) => {
    t += ms;
    if (koruma().props.etkin && alg.sessizlikZamani != null && alg.sessizlikZamani <= t) uygula(alg.sessizlik(t));
  };
  const yaz = (metin: string[] | string, dt: number) => {
    for (const key of metin) {
      bekle(dt);
      if (!koruma().props.etkin) takim(key);
      else {
        const karar = alg.tus({ key, zaman: t }, key);
        uygula(karar);
        if (!karar.yut) takim(key);
      }
    }
  };
  return { yaz, bekle, ciz, koruma, metin: () => metinler(agac), hane: () => ogeler(agac).find((o) => 'filled' in o.props)!.props.filled as number };
}

const EAN13 = '6001234500012';
const girisBilgisi = (okuyucu?: true) => ({ users: [], businessName: 'Madame Coco', demoPins: null, ...(okuyucu ? { okuyucu } : {}) });

describe('giriş ekranı', () => {
  let LoginPage: () => unknown;
  const gonderilen: string[] = [];
  beforeEach(async () => {
    gonderilen.length = 0;
    k.giris = (pin) => {
      gonderilen.push(pin);
      return Promise.resolve();
    };
    ({ LoginPage } = await load('src/pages/LoginPage.tsx'));
  });

  it('mağazada 13 haneli okutma ve Enter hiç giriş isteği atmaz; PIN kutusu boş kalır ve uyarı çıkar', () => {
    k.sorgu['login-info'] = girisBilgisi(true);
    const e = yurut(LoginPage);
    expect(e.koruma().props.etkin).toBe(true);
    expect(e.metin()).not.toContain(tr['giris.okutma']);
    for (let i = 0; i < 6; i++) {
      e.yaz([...EAN13, 'Enter'], 5);
      e.bekle(400);
    }
    expect(gonderilen).toEqual([]);
    expect(e.hane()).toBe(0);
    expect(e.metin()).toContain(tr['giris.okutma']);
    // Uyarı sonraki tuşa dek durur; PIN baştan yazılır
    e.yaz('1111', 120);
    e.bekle(120);
    expect(e.hane()).toBe(4);
    expect(e.metin()).not.toContain(tr['giris.okutma']);
    e.yaz(['Enter'], 120);
    expect(gonderilen).toEqual(['1111']);
  });

  it("Enter'sız okuyucu, Tab son eki, yavaş (45 ms) okuyucu ve EAN-8 de PIN sayılmaz", () => {
    k.sorgu['login-info'] = girisBilgisi(true);
    for (const [tuslar, dt] of [[[...EAN13], 5], [[...EAN13, 'Tab'], 5], [[...EAN13, 'Enter'], 45], [[...EAN13], 45], [[...'96385074', 'Enter'], 8]] as const) {
      const e = yurut(LoginPage);
      e.yaz([...tuslar], dt);
      e.bekle(KOPMA_MS + 1);
      expect(gonderilen, `${tuslar.join('')} ${dt} ms`).toEqual([]);
      expect(e.hane()).toBe(0);
      expect(e.metin()).toContain(tr['giris.okutma']);
    }
  });

  it('yarım yazılmış PIN okutmayla boşalır: okutma onu tamamlayıp göndermez', () => {
    k.sorgu['login-info'] = girisBilgisi(true);
    const e = yurut(LoginPage);
    e.yaz('246', 120);
    e.bekle(120);
    expect(e.hane()).toBe(3);
    e.yaz([...EAN13, 'Enter'], 5);
    expect([gonderilen, e.hane()]).toEqual([[], 0]);
  });

  it('elle yazılan 4-6 haneli PIN, ne kadar hızlı olsa da bugünkü gibi girer (mağazada ve kafede)', () => {
    for (const okuyucu of [true, undefined] as const) {
      k.sorgu['login-info'] = girisBilgisi(okuyucu);
      for (const dt of [8, 30, 45, 60, 150]) {
        for (const pin of ['1111', '24680', '135792']) {
          gonderilen.length = 0;
          const e = yurut(LoginPage);
          e.yaz([...pin, 'Enter'], dt);
          expect(gonderilen, `${pin} ${dt} ms ${okuyucu ? 'mağaza' : 'kafe'}`).toEqual([pin]);
          expect(e.metin()).not.toContain(tr['giris.okutma']);
        }
        // Altıncı hanede kendiliğinden: Enter'sız, son haneden en çok KOPMA_MS sonra
        gonderilen.length = 0;
        const e = yurut(LoginPage);
        e.yaz('135792', dt);
        e.bekle(KOPMA_MS);
        expect(gonderilen, `Enter'sız ${dt} ms`).toEqual(['135792']);
      }
    }
  });

  it('kafede koruma etkin değil: hiçbir şey çizmez, dinleyici yüklenmez; ekran önceki gibi', async () => {
    k.sorgu['login-info'] = girisBilgisi();
    const e = yurut(LoginPage);
    const { type, props } = e.koruma();
    expect(props.etkin).toBe(false);
    expect(type(props)).toBeNull();
    // Yanıt gelmeden de (ilk kare, sunucuya ulaşılamıyor) kurulmaz
    k.sorgu['login-info'] = undefined;
    e.ciz();
    expect(e.koruma().props.etkin).toBe(false);
    // Önceki davranış (kafede okuyucu yok): tuşlar geldiği anda tuş takımına gider, altıncı hanede PIN gider
    k.sorgu['login-info'] = girisBilgisi();
    const kafe = yurut(LoginPage);
    kafe.yaz('135792', 5);
    expect(gonderilen).toEqual(['135792']);
  });

  it('uyarının iki dilde metni var', () => {
    expect(tr['giris.okutma']).toBe('Önce giriş yapın, sonra ürünü yeniden okutun');
    expect(en['giris.okutma']).toBe('Sign in first, then scan the item again');
  });
});

describe('yetkili onayı', () => {
  let ApprovalHost: () => unknown;
  const pinler: (string | null)[] = [];
  const magaza = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };
  beforeEach(async () => {
    pinler.length = 0;
    k.bildirim.length = 0;
    k.istekler.length = 0;
    k.onay.pending = { message: 'Bu işlem yetkili onayı gerektirir', permission: 'iade.yap', konu: null, error: null, attempt: 1, resolve: (p: string | null) => pinler.push(p) };
    ({ ApprovalHost } = await load('src/lib/approval.tsx'));
  });

  it('mağazada pencere açıkken okutulan barkod yetkili PIN\'i sayılmaz; satış ekranındaki uyarı çıkar', () => {
    k.sorgu.bootstrap = { integrations: {}, profil: magaza };
    const e = yurut(ApprovalHost);
    expect(e.koruma().props.etkin).toBe(true);
    e.yaz([...EAN13, 'Enter'], 5);
    e.yaz([...EAN13], 5);
    e.bekle(KOPMA_MS + 1);
    expect(pinler).toEqual([]);
    expect(e.hane()).toBe(0);
    expect(k.bildirim).toEqual([tr['perakende.pencereAcik'], tr['perakende.pencereAcik']]);
    e.yaz([...'2468', 'Enter'], 40);
    expect(pinler).toEqual(['2468']);
    // Pencere her ekranda durur: profili önbellekten okur, kendisi istek atmaz
    expect(k.istekler).toEqual([]);
  });

  it('kafede (profil yok) koruma etkin değil; PIN önceki gibi', () => {
    k.sorgu.bootstrap = { integrations: {} };
    const e = yurut(ApprovalHost);
    expect(e.koruma().props.etkin).toBe(false);
    expect(e.koruma().type(e.koruma().props)).toBeNull();
    e.yaz([...'2468', 'Enter'], 40);
    expect(pinler).toEqual(['2468']);
    expect(k.istekler).toEqual([]);
  });
});

describe('dinleyici (useOkuyucu) birden çok yerde', () => {
  const { aralikUstMs: _a, ...uzunluk } = PIN_AYARI;
  let dinleyiciler: ((e: unknown) => void)[] = [];
  const belge = { dataset: {} as Record<string, string> };
  let useOkuyucu: (etkin: boolean, on: (o: { kod: string }) => void, ayar?: object, oncelik?: boolean) => void;

  beforeEach(async () => {
    dinleyiciler = [];
    for (const a of Object.keys(belge.dataset)) delete belge.dataset[a];
    vi.stubGlobal('window', {
      addEventListener: (_: string, fn: (e: unknown) => void) => dinleyiciler.push(fn),
      removeEventListener: (_: string, fn: (e: unknown) => void) => (dinleyiciler = dinleyiciler.filter((d) => d !== fn)),
      dispatchEvent: () => true,
    });
    class Bos {}
    for (const ad of ['Element', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'Node']) vi.stubGlobal(ad, Bos);
    vi.stubGlobal('document', { documentElement: belge, activeElement: null, body: { dispatchEvent: (e: { key: string }) => birakilan.push(e.key) } });
    vi.stubGlobal('KeyboardEvent', class { key: string; constructor(_: string, o: { key: string }) { this.key = o.key; } });
    birakilan.length = 0;
    ({ useOkuyucu } = await load('src/lib/okuyucu/useOkuyucu.ts'));
  });

  const birakilan: string[] = [];
  /** Kancayı takar; dönen işlev söker. Onayın dinleyicisi (PinDinleyici) `PIN_AYARI` ve öncelikle takılır */
  const tak = (on: (kod: string) => void, ayar?: object, oncelik?: boolean) => {
    k.sifirla();
    k.ciz(() => useOkuyucu(true, (o) => on(o.kod), ayar, oncelik));
    const sokucu = (k.efektler as Efekt[]).map((e) => e.is());
    return () => sokucu.forEach((s) => s?.());
  };
  const bas = (key: string, zaman: number) => {
    const e = { key, code: '', timeStamp: zaman, target: null, preventDefault() {}, stopImmediatePropagation() { this.durdu = true; }, durdu: false };
    for (const d of [...dinleyiciler]) {
      if (e.durdu) break;
      d(e);
    }
    return e.durdu;
  };

  it('iki dinleyici (satış ekranında açılan yetkili onayı): sonra kurulsa da okutmayı onay alır; kapanınca satış ekranı; işaret kalır', async () => {
    const satis: string[] = [];
    const onay: string[] = [];
    const satisSok = tak((kod) => satis.push(kod));
    const onaySok = tak((kod) => onay.push(kod), PIN_AYARI, true);
    expect(dinleyiciler).toHaveLength(2);
    [...EAN13].forEach((c, i) => bas(c, i * 5));
    expect(bas('Enter', 70)).toBe(true);
    expect([satis, onay]).toEqual([[], [EAN13]]);
    onaySok();
    expect(belge.dataset.okuyucu).toBe('acik');
    // Onay kapanınca tuş yeniden satış ekranının
    [...EAN13].forEach((c, i) => bas(c, 1000 + i * 5));
    expect(bas('Enter', 1070)).toBe(true);
    expect([satis, onay]).toEqual([[EAN13], [EAN13]]);
    satisSok();
    expect(belge.dataset.okuyucu).toBeUndefined();
    expect(dinleyiciler).toHaveLength(0);
  });

  it('onayda okutmayı her yerde uzunluk ayırır: satış ekranı dinlerken de dinlemezken de', async () => {
    /** `kod` ve Enter `dt` aralıkla; satış ekranı dinliyorsa önce o kurulur (onay sonra, öncelikle açılır) */
    const dene = async (kod: string, dt: number, satisDinliyor: boolean) => {
      const satis: string[] = [];
      const onay: string[] = [];
      birakilan.length = 0;
      const satisSok = satisDinliyor ? tak((k) => satis.push(k)) : () => undefined;
      const onaySok = tak((k) => onay.push(k), PIN_AYARI, true);
      [...kod].forEach((c, i) => bas(c, 5000 + i * dt));
      const yutuldu = bas('Enter', 5000 + kod.length * dt);
      onaySok();
      satisSok();
      await new Promise((r) => setTimeout(r, 5));
      return { satis, onay, tuslar: birakilan.join(''), yutuldu };
    };
    // Satış ekranı dinlerken (önce o kurulmuştur): tuşa dokunmaz, onayın kuralı geçerli. Çok hızlı yazılan PIN ve Enter
    // onaya gider (eskiden satış ekranı okutma sayıp "önce açık pencereyi kapatın" diyordu)
    for (const dt of [0, 5, 20, 30, 35, 40]) expect(await dene('2468', dt, true), `${dt} ms`).toEqual({ satis: [], onay: [], tuslar: '2468', yutuldu: false });
    // 35-50 ms aralıklı okuyucunun kodu okutmadır, PIN kutusuna düşmez (eskiden ilk altı hanesi düşüp Enter'la gidiyordu)
    expect(await dene(EAN13, 40, true)).toEqual({ satis: [], onay: [EAN13], tuslar: '', yutuldu: true });
    expect(await dene(EAN13, 5, true)).toEqual({ satis: [], onay: [EAN13], tuslar: '', yutuldu: true });
    // Satış ekranı dinlemezken (kapanmış satış, başka ekran): uzunluk ayırır; PIN ne kadar hızlı yazılsa da girer, 40 ms
    // aralıklı okuyucu da okutmadır
    for (const dt of [0, 20, 30, 40]) expect(await dene('2468', dt, false), `${dt} ms`).toEqual({ satis: [], onay: [], tuslar: '2468', yutuldu: false });
    expect(await dene(EAN13, 40, false)).toEqual({ satis: [], onay: [EAN13], tuslar: '', yutuldu: true });
  });

  it('onay açılırken satış ekranının yarıda tuttuğu okutma başladığı kuralla biter, ikiye bölünmez; sonrası onayın', async () => {
    const satis: string[] = [];
    const onay: string[] = [];
    const satisSok = tak((kod) => satis.push(kod));
    [...EAN13.slice(0, 5)].forEach((c, i) => bas(c, i * 5));
    const onaySok = tak((kod) => onay.push(kod), PIN_AYARI, true);
    [...EAN13.slice(5)].forEach((c, i) => bas(c, 25 + i * 5));
    expect(bas('Enter', 70)).toBe(true);
    expect([satis, onay, birakilan]).toEqual([[EAN13], [], []]);
    // Okutma bitti: sonraki PIN onayın kuralıyla tuş takımına
    [...'2468'].forEach((c, i) => bas(c, 1000 + i * 5));
    expect(bas('Enter', 1020)).toBe(false);
    await new Promise((r) => setTimeout(r, KOPMA_MS + 5));
    expect([satis, onay, birakilan.join('')]).toEqual([[EAN13], [], '2468']);
    onaySok();
    satisSok();
  });

  it('ayarı aynı olan yeni dinleyici yarım okutmayı sürdürür; ayarı farklı olan (satıştan giriş ekranına) devralmaz', async () => {
    const yeni: string[] = [];
    const sok = tak(() => undefined);
    [...EAN13.slice(0, 5)].forEach((c, i) => bas(c, i * 5));
    sok();
    const sok2 = tak((kod) => yeni.push(kod));
    [...EAN13.slice(5)].forEach((c, i) => bas(c, 25 + i * 5));
    bas('Enter', 70);
    expect(yeni).toEqual([EAN13]);
    [...'12345'].forEach((c, i) => bas(c, 1000 + i * 5));
    sok2();
    const pin: string[] = [];
    const sok3 = tak((kod) => pin.push(kod), uzunluk);
    // Önceki ekranda yarım kalan beş hane yeni ekrana düşmez (birakilan boş) ve yeni diziye eklenmez
    await new Promise((r) => setTimeout(r, 5));
    expect(birakilan).toEqual([]);
    [...'99'].forEach((c, i) => bas(c, 1025 + i * 5));
    expect(bas('Enter', 1035)).toBe(false);
    expect(pin).toEqual([]);
    expect(birakilan).toEqual(['9', '9']);
    sok3();
  });
});
