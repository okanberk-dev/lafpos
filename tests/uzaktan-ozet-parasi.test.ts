import { describe, expect, it } from 'vitest';
import { REDIS_ONEKI } from '@shared/eski-adlar';
import { KOMUT_TURLERI, komutOzeti, type KontrolGecmisi, type KontrolPaneli } from '@shared/kontrol';
import { subeOzetParasi } from '@shared/uzaktan-sube';
import { type UpstashCall, upstashCommand } from './fake-upstash';

/**
 * AsilPOS Uzaktan'ın bekleyen ve geçmiş satırındaki tutar şubenin para birimiyle (K2-04): kasa para biçimini yönetim
 * özetinde bildirir (`KontrolDurumu.para`, yalnız Türk lirası dışındaki kasada), bulut işlemin metnini onunla yazar. Alanı
 * göndermeyen kasada (Türkiye ya da eski sürüm) metin bugünkü gibi; bulutun Redis komut sayısı değişmez
 */
const KURULUM = 'a1b2c3d4e5f60718293a4b5c';
const NOW = 1_797_000_000_000;
const NB = '\u00a0';
const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] };

function kur(durumEki: Record<string, unknown>, kapsam: string[] | null = null) {
  const store = new Map<string, string>();
  const log: UpstashCall[] = [];
  const redis = async (...cmd: (string | number)[]) => upstashCommand(store, cmd.map(String), log);
  const durum = { v: 1, at: NOW - 60_000, acik: true, turler: [...KOMUT_TURLERI], anahtar: 'x', personel: [], roller: [], servisModu: 'self', urunIstasyon: true, gun: { id: 'g1', z: 4, acilis: 500_000, acan: null }, ...durumEki };
  store.set(`${REDIS_ONEKI}kontrol:durum:${KURULUM}`, JSON.stringify(durum));
  store.set(`${REDIS_ONEKI}merkez:kurulum:${KURULUM}`, JSON.stringify({ id: KURULUM, ad: 'Örnek Mağaza' }));
  store.set(`${REDIS_ONEKI}merkez:durum:${KURULUM}`, JSON.stringify({ lastSeen: NOW - 1000, surum: '0.4.0', build: 1000 }));
  const deps = { redis, oturum: async () => ({ eposta: 'sahip@ornek.test', rol: kapsam ? ('yonetici' as const) : ('sahip' as const), ...(kapsam ? { kapsam } : {}) }), demo: false, dukkan: async () => KURULUM, secret: 'q'.repeat(40), now: () => NOW };
  const cagir = async (yol: string, body?: unknown) => {
    const { kontrol } = await import('../api/_kontrol');
    const req = new Request(`https://ornek.test/api/uzaktan?yol=${yol}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
    const res = await kontrol(req, new URL(req.url), yol, deps as never);
    return { status: res.status, json: (await res.json()) as KontrolPaneli & { komut?: KontrolGecmisi; error?: string } };
  };
  return { store, log, redis, cagir };
}

const ekleme = { ad: 'Kikoy', kategori: 'c1', fiyat: 526_000, kdv: 16, gruplar: [] };
const fiyatSatiri = { id: 'k_ornek000000000000001', tur: 'fiyat.panel', ozet: 'Fiyat: Kikoy her iki şubede', kim: 'sahip@ornek.test', at: NOW, durum: 'uygulandi', mesaj: 'Öteki şube de değişti', bitti: NOW, fiyat: { sube: 'ornek', item: { id: '5' }, ad: 'Kikoy', onceki: { priceMinor: 526_000, priceMinorL: 0 }, sonraki: { priceMinor: 530_000, priceMinorL: 0 }, hemen: true } };

describe('bekleyen işlemin tutarı şubenin para birimiyle', () => {
  it('şilinle çalışan kasada eklenen, düzenlenen ürün ve açılış nakdi şilinle; lira işareti hiç yok', async () => {
    const o = kur({ para: KES, vergi: KE_VERGI });
    const satirlar = [
      await o.cagir('kontrol/komut', { tur: 'urun.ekle', veri: ekleme }),
      await o.cagir('kontrol/komut', { tur: 'urun.duzenle', veri: { id: 'p1', fiyat: 530_000 }, ad: 'Kikoy' }),
      await o.cagir('kontrol/komut', { tur: 'gun.acilis', veri: { gun: 'g1', eski: 500_000, yeni: 600_000, neden: 'Sayım' } }),
    ].map((r) => r.json.komut?.ozet ?? r.json.error);
    expect(satirlar).toEqual([`Ürün ekle: Kikoy (KES${NB}5,260)`, `Ürün düzenle: Kikoy (fiyat KES${NB}5,300)`, `Açılış nakdini düzelt: KES${NB}5,000 → 6,000 (Sayım)`]);
    expect((await o.cagir('kontrol/durum')).json.bekleyen.map((b) => b.ozet).join(' ')).not.toContain('₺');
  });

  it('para birimini bildirmeyen kasada (Türkiye ya da eski sürüm) bugünkü metin; bozuk ve tanınmayan alan', async () => {
    for (const ek of [{}, { para: null }, { para: { paraBirimi: 'TRY' } }, { para: 'KES' }]) {
      const o = kur({ ...ek, vergi: KE_VERGI });
      expect((await o.cagir('kontrol/komut', { tur: 'urun.ekle', veri: ekleme })).json.komut!.ozet).toBe('Ürün ekle: Kikoy (5.260 ₺)');
    }
    // Bu derlemenin tanımadığı para birimi lira işareti almaz: koduyla yazılır
    const o = kur({ para: { paraBirimi: 'UGX', yerel: 'en-UG', kesir: 0 }, vergi: KE_VERGI });
    const ozet = (await o.cagir('kontrol/komut', { tur: 'urun.ekle', veri: ekleme })).json.komut!.ozet;
    expect(ozet).toContain('UGX');
    expect(ozet).not.toContain('₺');
  });

  it('bulutun komut sayısı para birimiyle artmaz', async () => {
    const say = async (ek: Record<string, unknown>) => {
      const o = kur({ ...ek, vergi: KE_VERGI });
      await o.cagir('kontrol/komut', { tur: 'urun.ekle', veri: ekleme });
      await o.cagir('kontrol/durum');
      return o.log.map((c) => (c as unknown as { cmd?: string[] }).cmd?.[0] ?? JSON.stringify(c)).length;
    };
    expect(await say({ para: KES })).toBe(await say({}));
  });
});

describe('sınırlı üyenin Geçmiş satırı', () => {
  const satir = async (ek: Record<string, unknown>) => {
    const o = kur(ek, [KURULUM]);
    await o.redis('LPUSH', `${REDIS_ONEKI}kontrol:gecmis:${KURULUM}`, JSON.stringify(fiyatSatiri));
    return (await o.cagir('kontrol/durum')).json.gecmis[0]!;
  };
  it('panelde değişen fiyat şubenin para birimiyle; alan yoksa bugünkü metin', async () => {
    expect((await satir({ para: KES })).ozet).toBe(`Fiyat: Kikoy: KES${NB}5,260 → KES${NB}5,300`);
    expect((await satir({})).ozet).toBe('Fiyat: Kikoy: ₺5.260,00 → ₺5.300,00');
  });
});

describe('nabızda saklanan özet', () => {
  it('para biçimi temizlenerek saklanır; lira, bozuk ve fazla alan düşer', async () => {
    const { nabizKontrol } = await import('../api/_kontrol');
    const o = kur({});
    const sakla = async (para: unknown) => {
      const durum = { ...(JSON.parse(o.store.get(`${REDIS_ONEKI}kontrol:durum:${KURULUM}`)!) as Record<string, unknown>), para };
      await nabizKontrol(o.redis, KURULUM, { ozet: 'eski', durum: durum as never }, [null, null, null], NOW);
      return (JSON.parse(o.store.get(`${REDIS_ONEKI}kontrol:durum:${KURULUM}`)!) as { para?: unknown }).para;
    };
    expect(await sakla({ ...KES, fazla: 'x' })).toEqual(KES);
    for (const kotu of [undefined, null, 'KES', { paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2 }, { paraBirimi: 'kes' }]) expect(await sakla(kotu)).toBeUndefined();
  });
});

describe('özetin yazımı (saf)', () => {
  it('tam birim olmayan tutar yuvarlanmaz; lira ve bilinmeyen profilde bugünkü yazım', () => {
    const kes = subeOzetParasi(KES);
    expect(komutOzeti('gun.acilis', { gun: 'g', eski: 5260, yeni: 600_000, neden: '' }, {}, kes)).toBe(`Açılış nakdini düzelt: KES${NB}52.60 → 6,000`);
    expect(subeOzetParasi(null)).toBeUndefined();
    expect(subeOzetParasi({ paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2 })).toBeUndefined();
  });
});
