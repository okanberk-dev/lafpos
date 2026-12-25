import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARALIK_UST_MS, EN_AZ_UZUNLUK, GEC_SONEK_MS, KOPMA_MS, type Karar, OkuyucuAlgilayici, type OkuyucuAyari, PIN_AYARI, SESSIZ_EN_AZ } from '../src/lib/okuyucu/algilayici';

/**
 * Okuyucu katmanının saf algılayıcısı (KP-15a; src/lib/okuyucu/algilayici.ts): zamanlama eşiği, son ek, en kısa uzunluk,
 * insan yazımının kaybolmaması ve sırası. Tarayıcı yanı (yakalama evresi, kutuya geri yazma, işlem kodu alanı) mağaza
 * taramasında (e2e/perakende.mjs) denenir.
 */

type Olay = { key: string; dt: number; shift?: boolean; ctrl?: boolean; repeat?: boolean; keyCode?: number };

/** Tuş dizisini sırayla verir; her tuşun verisi kendi sırası. Bırakılanlar ve okutmalar toplanır */
function oynat(olaylar: Olay[], { sessizlik = true, ayar }: { sessizlik?: boolean; ayar?: Partial<OkuyucuAyari> } = {}) {
  const alg = new OkuyucuAlgilayici<string>(ayar);
  let t = 1000;
  const yutulan: string[] = [];
  const gecen: string[] = [];
  const birakilan: string[] = [];
  const okutmalar: string[] = [];
  const al = (k: Karar<string>) => {
    if (k.birak) birakilan.push(...k.birak);
    if (k.okutma) okutmalar.push(`${k.okutma.kod}/${k.okutma.sonek}`);
  };
  for (const o of olaylar) {
    // Aradaki sessizlik denetimi (tarayıcıdaki zamanlayıcı)
    const sonra = t + o.dt;
    if (sessizlik && alg.sessizlikZamani != null && alg.sessizlikZamani <= sonra) al(alg.sessizlik(alg.sessizlikZamani));
    t = sonra;
    const k = alg.tus({ key: o.key, zaman: t, shift: o.shift, ctrl: o.ctrl, repeat: o.repeat, keyCode: o.keyCode }, o.key);
    (k.yut ? yutulan : gecen).push(o.key);
    al(k);
  }
  if (sessizlik && alg.sessizlikZamani != null) al(alg.sessizlik(alg.sessizlikZamani));
  return { yutulan, gecen, birakilan, okutmalar, alg };
}

const yaz = (metin: string, dt: number, ilk = 0): Olay[] => [...metin].map((key, i) => ({ key, dt: i === 0 ? ilk : dt }));

describe('okuyucu algılayıcısı', () => {
  it('okuyucu hızında kod ve Enter okutmadır; hiçbir karakter ve Enter kutuya düşmez', () => {
    const r = oynat([...yaz('6001234500012', 5), { key: 'Enter', dt: 5 }]);
    expect(r.okutmalar).toEqual(['6001234500012/enter']);
    expect(r.birakilan).toEqual([]);
    expect(r.gecen).toEqual([]);
  });

  it('Tab da son ektir; Shift ile gelen büyük harf sayılır, Shift diziyi bozmaz', () => {
    const r = oynat([{ key: 'Shift', dt: 0 }, { key: 'P', dt: 3, shift: true }, ...yaz('IL-01', 4, 4), { key: 'Tab', dt: 4 }]);
    expect(r.okutmalar).toEqual(['PIL-01/tab']);
    expect(r.gecen).toEqual(['Shift']);
  });

  it('insan yazımı (120 ms) okutma değildir: her karakter bırakılır, sırası bozulmaz, Enter geçer', () => {
    const r = oynat([...yaz('yastık', 120), { key: 'Enter', dt: 120 }]);
    expect(r.okutmalar).toEqual([]);
    expect(r.birakilan.join('')).toBe('yastık');
    expect(r.gecen).toEqual(['Enter']);
  });

  it('hızlı daktilo (45 ms) okutma eşiğini geçmez; Enter gelince tutulanlar önce bırakılır', () => {
    const r = oynat([...yaz('8690', 45), { key: 'Enter', dt: 45 }], { sessizlik: false });
    expect(r.okutmalar).toEqual([]);
    expect(r.birakilan.join('')).toBe('8690');
    expect(r.gecen).toEqual(['Enter']);
  });

  it(`en kısa uzunluk ${EN_AZ_UZUNLUK}: üç karakterlik hızlı dizi ve Enter okutma değildir`, () => {
    const r = oynat([...yaz('123', 5), { key: 'Enter', dt: 5 }]);
    expect(r.okutmalar).toEqual([]);
    expect(r.birakilan.join('')).toBe('123');
    const dort = oynat([...yaz('1234', 5), { key: 'Enter', dt: 5 }]);
    expect(dort.okutmalar).toEqual(['1234/enter']);
  });

  it(`ortalama eşiği ${ARALIK_UST_MS} ms: eşikte okutma, üstünde değil`, () => {
    expect(oynat([...yaz('12345678', ARALIK_UST_MS), { key: 'Enter', dt: ARALIK_UST_MS }]).okutmalar).toEqual(['12345678/enter']);
    expect(oynat([...yaz('12345678', ARALIK_UST_MS + 5), { key: 'Enter', dt: ARALIK_UST_MS + 5 }], { sessizlik: false }).okutmalar).toEqual([]);
  });

  it(`kopma ${KOPMA_MS} ms: arada uzun duraklama diziyi böler, önceki parça insan yazımıdır`, () => {
    const r = oynat([...yaz('ab', 5), ...yaz('600123450001', 5, KOPMA_MS + 30), { key: 'Enter', dt: 5 }]);
    expect(r.birakilan.join('')).toBe('ab');
    expect(r.okutmalar).toEqual(['600123450001/enter']);
  });

  it(`son eksiz okuyucu: sessizlikle biten en az ${SESSIZ_EN_AZ} karakterlik hızlı dizi okutmadır; geç gelen Enter yutulur`, () => {
    const r = oynat([...yaz('60012345', 5), { key: 'Enter', dt: KOPMA_MS + 20 }]);
    expect(r.okutmalar).toEqual(['60012345/yok']);
    expect(r.yutulan).toContain('Enter');
    // Kısa sessiz dizi okutma değil: bırakılır
    const kisa = oynat(yaz('60012', 5));
    expect(kisa.okutmalar).toEqual([]);
    expect(kisa.birakilan.join('')).toBe('60012');
    // Geç son ek süresi dolduktan sonraki Enter geçer
    const gec = oynat([...yaz('60012345', 5), { key: 'Enter', dt: GEC_SONEK_MS + 200 }]);
    expect(gec.gecen).toEqual(['Enter']);
  });

  it('denetim tuşu, boşluk, kısayol ve tuş tekrarı diziyi okutma saymadan bitirir; tuş geçer', () => {
    for (const bitiren of [{ key: 'Backspace', dt: 5 }, { key: ' ', dt: 5 }, { key: 'a', dt: 5, ctrl: true }, { key: '5', dt: 5, repeat: true }, { key: 'Unidentified', dt: 5, keyCode: 229 }]) {
      const r = oynat([...yaz('123456', 5), bitiren, { key: 'Enter', dt: 5 }]);
      expect(r.okutmalar, bitiren.key).toEqual([]);
      expect(r.birakilan.join(''), bitiren.key).toBe('123456');
      expect(r.gecen, bitiren.key).toEqual([bitiren.key, 'Enter']);
    }
  });

  it('art arda iki okutma iki ayrı kod verir', () => {
    const r = oynat([...yaz('6001234500012', 5), { key: 'Enter', dt: 5 }, ...yaz('6001234500029', 5, 20), { key: 'Enter', dt: 5 }]);
    expect(r.okutmalar).toEqual(['6001234500012/enter', '6001234500029/enter']);
    expect(r.birakilan).toEqual([]);
  });

  it('kısa dizi beklenmeden kapatılınca tutulanlar bırakılır', () => {
    const alg = new OkuyucuAlgilayici<string>();
    alg.tus({ key: '1', zaman: 0 }, 'a');
    alg.tus({ key: '2', zaman: 5 }, 'b');
    expect(alg.tutuyor).toBe(true);
    expect(alg.sessizlik(Infinity).birak).toEqual(['a', 'b']);
    expect(alg.tutuyor).toBe(false);
  });
});

describe('PIN istenen yerin ayarı (giriş ekranı, yetkili onayı)', () => {
  const pin = (olaylar: Olay[]) => oynat(olaylar, { ayar: PIN_AYARI });

  it('4-6 haneli PIN okuyucu hızında yazılsa da okutma değildir: haneler sırayla bırakılır, Enter geçer (satış ekranının ayarı PIN\'i okutma sayardı)', () => {
    for (const kod of ['1111', '24680', '135792']) {
      for (const dt of [5, 20, 35, 50, 120]) {
        const r = pin([...yaz(kod, dt), { key: 'Enter', dt }]);
        expect([r.okutmalar, r.birakilan.join(''), r.gecen], `${kod} ${dt} ms`).toEqual([[], kod, ['Enter']]);
      }
      // Enter'sız (altıncı hanede kendiliğinden giden PIN): sessizlikte bırakılır
      expect(pin(yaz(kod, 5)).birakilan.join('')).toBe(kod);
    }
    expect(oynat([...yaz('1111', 5), { key: 'Enter', dt: 5 }]).okutmalar).toEqual(['1111/enter']);
  });

  it(`barkod (en az 8 karakter) okutmadır: son ekli, son eksiz ve ortalaması ${ARALIK_UST_MS} ms'yi aşan yavaş okuyucuda da; hiçbir hane bırakılmaz`, () => {
    for (const dt of [1, 5, ARALIK_UST_MS, 45, KOPMA_MS - 1]) {
      for (const kod of ['96385074', '6001234500012']) {
        for (const sonek of ['Enter', 'Tab']) {
          const r = pin([...yaz(kod, dt), { key: sonek, dt }]);
          expect([r.okutmalar, r.birakilan, r.gecen], `${kod} ${sonek} ${dt} ms`).toEqual([[`${kod}/${sonek.toLowerCase()}`], [], []]);
        }
        const r = pin(yaz(kod, dt));
        expect([r.okutmalar, r.birakilan], `${kod} ${dt} ms`).toEqual([[`${kod}/yok`], []]);
      }
    }
  });

  it('yedi haneli dizi okutma değildir; denetim tuşu PIN yazımını bozmaz', () => {
    expect(pin([...yaz('1234567', 5), { key: 'Enter', dt: 5 }]).okutmalar).toEqual([]);
    const r = pin([...yaz('12', 5), { key: 'Backspace', dt: 5 }, ...yaz('345', 5, 5), { key: 'Enter', dt: 5 }]);
    expect([r.okutmalar, r.birakilan.join(''), r.gecen]).toEqual([[], '12345', ['Backspace', 'Enter']]);
  });
});

describe('okuyucu katmanının yeri', () => {
  const kaynak = (yol: string) => readFileSync(new URL(`../${yol}`, import.meta.url), 'utf8');
  it('dinleyici yalnız mağazanın satış ekranında kurulur; kafenin sipariş ekranı kancayı çağırmaz', () => {
    const kullananlar = ['src/pages/order/OrderPage.tsx', 'src/pages/order/ProductPanel.tsx', 'src/pages/order/CartPanel.tsx', 'src/pages/order/PaymentModal.tsx', 'src/App.tsx', 'src/components/AppShell.tsx'];
    for (const yol of kullananlar) expect(kaynak(yol), yol).not.toMatch(/useOkuyucu\(/);
    expect(kaynak('src/pages/order/perakende/PerakendeSatis.tsx')).toMatch(/useOkuyucu\(/);
  });
  it('okuyucu dinleyen her ekran, üstünde pencere açıkken okutulanı arkada işlemez', () => {
    const ekranlar = readdirSync(new URL('../src/pages', import.meta.url), { recursive: true, encoding: 'utf8' })
      .filter((y) => y.endsWith('.tsx'))
      .map((y) => `src/pages/${y.replaceAll('\\', '/')}`)
      .filter((y) => /useOkuyucu\(/.test(kaynak(y)));
    expect(ekranlar.length).toBeGreaterThanOrEqual(5);
    for (const yol of ekranlar) expect(kaynak(yol), yol).toMatch(/pencereArkasinda\(alan\.current, |querySelector\('\[role="dialog"\]'\)\) \{/);
  });
  it('kafe kasasının ve Uzaktan\'ın sipariş ekranı paketi satış ekranını ve okuyucuyu taşımaz (ayrı parça)', () => {
    const order = kaynak('src/pages/order/OrderPage.tsx');
    expect(order).toMatch(/lazy\(\(\) => import\('\.\/perakende\/PerakendeSatis'\)\)/);
    expect(order).not.toMatch(/^import [^\n]* from '\.\/perakende\//m);
    expect(order).not.toMatch(/from '@\/lib\/okuyucu\//);
    // Kabuk yalnız etkinlik olayının adını alır (küçük dosya), algılayıcıyı değil
    expect(kaynak('src/components/AppShell.tsx')).not.toMatch(/okuyucu\/(useOkuyucu|algilayici)/);
  });
  it('PIN istenen yerler (giriş ekranı, yetkili onayı) korumayı yalnız mağazada kurar; ana paket dinleyiciyi taşımaz', () => {
    expect(kaynak('src/pages/LoginPage.tsx')).toMatch(/<PinKorumasi etkin=\{info\.data\?\.okuyucu === true\} /);
    expect(kaynak('src/lib/approval.tsx')).toMatch(/const okuyucu = useEkOnbellekten\('magazaSatis'\);[\s\S]*<PinKorumasi\s+etkin=\{okuyucu\}/);
    const koruma = kaynak('src/lib/okuyucu/PinKorumasi.tsx');
    expect(koruma).toMatch(/if \(!etkin\) return null;/);
    expect(koruma).toMatch(/lazy\(\(\) =>\s+import\('\.\/PinDinleyici'\)/);
    for (const yol of ['src/pages/LoginPage.tsx', 'src/lib/approval.tsx', 'src/lib/okuyucu/PinKorumasi.tsx']) expect(kaynak(yol), yol).not.toMatch(/^import [^\n]*\/(useOkuyucu|algilayici|PinDinleyici)'/m);
    // PIN'in dinleyicisi öncelikli: satış ekranının dinleyicisi onay açıkken tuşa dokunmaz (KS18)
    expect(kaynak('src/lib/okuyucu/PinDinleyici.tsx')).toMatch(/useOkuyucu\(true, onOkutma, PIN_AYARI, true\)/);
  });
  it('yutulan tuş etkinliktir: okuyucu etkinlik olayını yayar, otomatik kilit onu dinler', async () => {
    const { ETKINLIK_OLAYI, KILIT_ETKINLIKLERI } = await import('../src/lib/okuyucu/etkinlik');
    expect(KILIT_ETKINLIKLERI).toEqual(['pointerdown', 'keydown', 'wheel', ETKINLIK_OLAYI]);
    expect(kaynak('src/lib/okuyucu/useOkuyucu.ts')).toMatch(/window\.dispatchEvent\(new Event\(ETKINLIK_OLAYI\)\)/);
    const kabuk = kaynak('src/components/AppShell.tsx');
    expect(kabuk).toMatch(/const events = KILIT_ETKINLIKLERI;/);
  });
  it('bırakılan tuşlar tek tek ve çizimle gönderilir (tuş takımı değeri son çizimden okur; e2e: 45 ms aralıklı tutar, PIN, indirim)', () => {
    const kanca = kaynak('src/lib/okuyucu/useOkuyucu.ts');
    expect(kanca).toMatch(/flushSync\(\(\) => yer\.dispatchEvent\(olay\)\)/);
    expect(kanca).toMatch(/flushSync\(\(\) => kutuyaYaz\(hedef, metin\)\)/);
  });
  it('işlem kodu alanı okuyucunun yazdığını kabul eder (data-okuyucu-alani)', () => {
    expect(kaynak('src/components/IslemKoduAlani.tsx')).toMatch(/data-okuyucu-alani/);
  });
});
