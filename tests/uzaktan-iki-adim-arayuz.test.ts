import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en, tr } from '../shared/dil';
import { IKI_ADIM_UCLARI, KONTROL_UCLARI } from '../src/lib/kontrol';
import { ikiAdimAnahtari, kodGirdisi, sekmeEtiketi, sekmeler, sekmeSec } from '../src/pages/kontrol/yardimci';

/**
 * İki adımlı girişin arayüzü (giriş ekranının ikinci adımı, Uzaktan yönetim › Hesabım, Erişim'de sıfırlama): saf
 * yardımcılar ve kaynağın sözleşmesi. Bulutun davranışı tests/uzaktan-iki-adim.test.ts'te
 */
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const DOSYALAR = ['src/pages/RemoteLoginPage.tsx', 'src/pages/kontrol/HesapSekmesi.tsx', 'src/pages/kontrol/ErisimSekmesi.tsx', 'src/pages/kontrol/KontrolPage.tsx'];

describe('Hesabım sekmesi', () => {
  it('her rolde son sekme; parolalı girişte (e-postasız oturum) yok', () => {
    for (const rol of ['sahip', 'yonetici', 'izleyici'] as const) expect(sekmeler(rol).at(-1)).toBe('hesap');
    expect(sekmeler('sahip', false)).not.toContain('hesap');
    expect(sekmeSec('hesap', 'izleyici')).toBe('hesap');
    expect(sekmeSec('hesap', 'sahip', false)).toBe('ekip');
    expect(sekmeEtiketi('hesap', (k) => tr[k])).toBe('Hesabım');
    expect(sekmeEtiketi('erisim', (k) => tr[k])).toBe('Erişim');
  });

  it('elle girilecek anahtar dörtlü öbeklerle; kod alanı yalnız 6 rakam', () => {
    expect(ikiAdimAnahtari('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567')).toBe('ABCD EFGH IJKL MNOP QRST UVWX YZ23 4567');
    expect(ikiAdimAnahtari('ABCDE')).toBe('ABCD E');
    expect(kodGirdisi('123 456')).toBe('123456');
    expect(kodGirdisi('12a-34')).toBe('1234');
    expect(kodGirdisi('12345678')).toBe('123456');
  });

  it('uçlar bulutun yollarıyla aynı', () => {
    expect(IKI_ADIM_UCLARI).toEqual({ durum: '/uzaktan/iki-adim', baslat: '/uzaktan/iki-adim/baslat', onayla: '/uzaktan/iki-adim/onayla', kapat: '/uzaktan/iki-adim/kapat' });
    expect(KONTROL_UCLARI.uyeIkiAdim).toBe('/kontrol/uye-iki-adim');
  });
});

describe('kaynak', () => {
  it('giriş ekranı: `totp_required` ikinci adımı açar; kod alanı telefonun rakam klavyesi ve tek seferlik kod önerisiyle', () => {
    const giris = read('src/pages/RemoteLoginPage.tsx');
    expect(giris).toContain("err.code === 'totp_required'");
    expect(giris).toMatch(/id="kod"\s+inputMode="numeric"\s+autoComplete="one-time-code"/);
    // Kod e-posta ve parolayla birlikte gider; iki adımı olmayan üyenin isteği değişmez
    expect(giris).toContain('void enter({ eposta: email.trim(), parola: password, kod });');
    expect(giris).toContain("{ eposta: email.trim(), parola: password }, creating ? '/uzaktan/uye' : '/uzaktan/giris'");
  });

  it('Hesabım: karekod mevcut bileşenle (uqr), anahtar elle de girilir; kurulum sürerken pencere arka plana dokununca kapanmaz', () => {
    const hesap = read('src/pages/kontrol/HesapSekmesi.tsx');
    expect(hesap).toContain("import { QrCode } from '@/components/QrCode';");
    expect(hesap).toContain('persistent={bekle || !!kurulum}');
    expect(hesap).toContain('autoComplete="one-time-code"');
    // Sır günlüğe ve depolamaya yazılmaz
    expect(hesap).not.toMatch(/console\.|localStorage|sessionStorage/);
  });

  it('Erişim: sıfırlama yalnız iki adımı açık kişide ve kişinin kendisinde değil', () => {
    const erisim = read('src/pages/kontrol/ErisimSekmesi.tsx');
    expect(erisim).toContain('const sifirlanir = !!u.ikiAdim && !kendisi;');
    expect(erisim).toContain('uyeIkiAdimSifirla(u.eposta)');
  });

  it('yeni metin sözlükte, iki dilde ve yer tutucular aynı', () => {
    const kullanilan = new Set<string>();
    for (const f of DOSYALAR) for (const m of read(f).matchAll(/\bt\('((?:ikiAdim|hesap)\.[\w.]+)'/g)) kullanilan.add(m[1]!);
    expect(kullanilan.size).toBeGreaterThan(30);
    for (const k of kullanilan) {
      expect(Object.hasOwn(tr, k), `${k} tr.ts'te yok`).toBe(true);
      expect(en[k as keyof typeof tr], `${k} en.ts'te yok`).toBeTruthy();
    }
    // Başlıkta sonda nokta yok
    for (const k of ['ikiAdim.baslik', 'ikiAdim.ac', 'ikiAdim.kapat', 'ikiAdim.sifirla.soru', 'hesap.sekme'] as const) expect(tr[k]).not.toMatch(/\.$/);
  });

  it('e2e taraması Hesabım’ı ve pencerelerini açar', () => {
    const e2e = read('e2e/uzaktan.mjs');
    expect(e2e).toContain("'/uzaktan-yonetim?sekme=hesap'");
    for (const s of ['iki-adim-ac', 'iki-adim-kapat', 'iki-adim-sifirla']) expect(e2e).toContain(`name: '${s}'`);
  });
});
