import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REDIS_ONEKI } from '@shared/eski-adlar';
import { imzaMetni, KOMUT_TURLERI, komutDogrula, komutOzeti, type KomutKaydi, type KomutSonucu, type KomutTuru, type KomutVergisi, kontrolVergisiOku, VERGI_KODU_KASA_ESKI, VERGI_KODU_SECILMELI } from '@shared/kontrol';
import { cevir, doldur, tr as trSozluk } from '@shared/dil';
import { paraAyarla } from '@shared/money';
import { gerekenProfilSeviyesi, PROFIL_SEVIYESI, profilEngeli, profilOku, type SubeProfili } from '@shared/profil';
import type { BootstrapDTO } from '@shared/types';
import { kodsuzOranBelirsiz, vergiAyarla, vergiKoduSecenekleri } from '@shared/vergi';
import { kasaUrunleri, urunDuzenlemesi } from '../src/pages/kontrol/yardimci';
import { upstashCommand } from './fake-upstash';
import { type Harness, startApp } from './harness';

/**
 * AsilPOS Uzaktan'dan %16'lı, sıfır oranlı ve muaf ürün (KS23, KP-11/5; docs/UZAKTAN-YONETIM.md, docs/09-KENYA-PERAKENDE.md).
 * Ürün komutunun oranları ve kodları kasanın Uzaktan özetindeki vergi görüntüsünden (`KontrolDurumu.vergi`; yalnız profilinde
 * vergi bölümü olan kasa yazar). Bulut kodlu komutu görüntüsüz kasaya göndermez (409 `kasa_eski`); kasa komutu imzadan sonra
 * kendi profiliyle yeniden doğrular (görüntü eski olsa da). Kodsuz komutun verisi ve imza metni bugünkü gibi (Türkiye'nin
 * bayt aynılığı ayrıca taban dalla karşılaştırıldı: PR açıklaması)
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }] };
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] };
const keProfili = (): SubeProfili => {
  const r = profilOku(KE);
  if (r.durum !== 'gecerli') throw new Error('KE profili okunamadı');
  return r.profil;
};
/** %0'ı tek kodun taşıdığı görüntü (muafsız): kodsuz %0 o koda çözülür */
const TEK_SIFIR = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] };
/** Kenya'da kodsuz %0'ın reddi (C ile A aynı oranda) */
const SIFIR_BELIRSIZ = '%0 oranında birden çok vergi kodu var (C, A); hangi vergi kodu olduğunu seçin';
/** Uzaktan'ın eski görüntüsü: kasa profilinde artık olmayan D %8 ve oranı değişmiş C */
const ESKI_GORUNTU = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 16 }, { kod: 'D', oran: 8 }] };

const ekle = (o: Record<string, unknown> = {}) => ({ ad: 'Kikoy', kategori: 'cat-1', fiyat: 526000, kdv: 16, gruplar: [], ...o });

describe('sözleşme (saf): oranlar ve kodlar kasanın görüntüsünden', () => {
  it('görüntüyle %16 ve muaf eklenir, kod verinin sonunda; görüntüde olmayan oran ya da kod ve çelişen kod reddedilir', () => {
    expect(komutDogrula('urun.ekle', ekle({ kod: 'B' }), KE_VERGI)).toEqual({ ok: true, tur: 'urun.ekle', veri: { ad: 'Kikoy', kategori: 'cat-1', fiyat: 526000, kdv: 16, gruplar: [], kod: 'B' } });
    const muaf = komutDogrula('urun.ekle', { kod: 'A', ...ekle({ kdv: 0 }) }, KE_VERGI);
    expect(muaf.ok && Object.keys(muaf.veri)).toEqual(['ad', 'kategori', 'fiyat', 'kdv', 'gruplar', 'kod']);
    expect(muaf.ok && muaf.veri).toMatchObject({ kdv: 0, kod: 'A' });
    // Kodsuz %16 da geçer (kod kasada orandan çözülür)
    expect(komutDogrula('urun.ekle', ekle(), KE_VERGI)).toMatchObject({ ok: true, veri: { kdv: 16 } });
    expect(komutDogrula('urun.ekle', ekle({ kdv: 10 }), KE_VERGI)).toEqual({ ok: false, hata: 'KDV 16 ya da 0 olmalı' });
    expect(komutDogrula('urun.ekle', ekle({ kdv: 0, kod: 'D' }), KE_VERGI)).toEqual({ ok: false, hata: 'Vergi kodu D bu şubede yok (B, C, A)' });
    expect(komutDogrula('urun.ekle', ekle({ kdv: 16, kod: 'A' }), KE_VERGI)).toEqual({ ok: false, hata: 'Vergi kodu A %0; %16 ile birlikte yazılamaz' });
    for (const kod of ['b', 'ABCDE', 5, null, '']) expect(komutDogrula('urun.ekle', ekle({ kod }), KE_VERGI)).toEqual({ ok: false, hata: 'Vergi kodu anlaşılamadı' });
  });

  it('görüntüsüz (Türkiye ya da eski kasa): bugünkü Türkiye listesi; kodlu komut kabul edilmez', () => {
    for (const v of [null, undefined] as KomutVergisi[]) {
      expect(komutDogrula('urun.ekle', ekle({ kdv: 10 }), v)).toEqual(komutDogrula('urun.ekle', ekle({ kdv: 10 })));
      expect(komutDogrula('urun.ekle', ekle(), v)).toEqual({ ok: false, hata: 'KDV 0, 10 ya da 20 olmalı' });
      expect(komutDogrula('urun.ekle', ekle({ kdv: 0, kod: 'A' }), v)).toEqual({ ok: false, hata: VERGI_KODU_KASA_ESKI });
      expect(komutDogrula('urun.duzenle', { id: 'p1', kod: 'A' }, v)).toEqual({ ok: false, hata: VERGI_KODU_KASA_ESKI });
      expect(komutDogrula('urun.duzenle', { id: 'p1', kdv: 0, kod: 'A' }, v)).toEqual({ ok: false, hata: VERGI_KODU_KASA_ESKI });
    }
  });

  it('kodsuz komutun verisi ve imza metni görüntüyle de görüntüsüz de aynı; kasanın biçim kipi bulutun kurduğu veriyi aynen kurar', () => {
    const temel = (veri: unknown) => imzaMetni({ id: 'k_ornek000000000000000', tur: 'urun.ekle', veri: veri as never, at: 1, kim: 'a@b.c', kurulum: 'k1', rol: 'sahip' });
    const tr = komutDogrula('urun.ekle', ekle({ kdv: 0 }));
    const ke = komutDogrula('urun.ekle', ekle({ kdv: 0 }), TEK_SIFIR);
    expect(tr.ok && ke.ok && temel(ke.veri)).toBe(tr.ok && temel(tr.veri));
    expect(tr.ok && JSON.stringify(tr.veri)).toBe('{"ad":"Kikoy","kategori":"cat-1","fiyat":526000,"kdv":0,"gruplar":[]}');
    for (const veri of [ekle({ kod: 'B' }), ekle({ kdv: 0, kod: 'A', fazla: 1 }), ekle()]) {
      const bulut = komutDogrula('urun.ekle', veri, KE_VERGI);
      const kasa = komutDogrula('urun.ekle', veri, 'kasa');
      expect(bulut.ok && kasa.ok && JSON.stringify(kasa.veri)).toBe(bulut.ok && JSON.stringify(bulut.veri));
    }
    // Düzenleme: kod istasyondan sonra, en sonda; kodsuz düzenleme kodsuz
    const d = komutDogrula('urun.duzenle', { kod: 'A', istasyon: null, kdv: 0, id: 'p1', fiyat: 100 }, KE_VERGI);
    expect(d.ok && JSON.stringify(d.veri)).toBe('{"id":"p1","fiyat":100,"kdv":0,"istasyon":null,"kod":"A"}');
    expect(komutDogrula('urun.duzenle', { id: 'p1', kdv: 16 }, KE_VERGI)).toEqual({ ok: true, tur: 'urun.duzenle', veri: { id: 'p1', kdv: 16 } });
    expect(komutDogrula('urun.duzenle', { id: 'p1', kdv: 0 }, TEK_SIFIR)).toEqual({ ok: true, tur: 'urun.duzenle', veri: { id: 'p1', kdv: 0 } });
    expect(komutDogrula('urun.duzenle', { id: 'p1', kod: 'A' }, KE_VERGI)).toEqual({ ok: false, hata: 'Vergi kodu KDV oranıyla birlikte gönderilir' });
    // Kasanın biçim kipi profil denetimini imzadan sonraya bırakır: görüntüde olmayan oran ve kod biçimce geçer
    expect(komutDogrula('urun.ekle', ekle({ kdv: 8, kod: 'D' }), 'kasa')).toMatchObject({ ok: true, veri: { kdv: 8, kod: 'D' } });
    expect(komutDogrula('urun.ekle', ekle({ kdv: 101 }), 'kasa')).toEqual({ ok: false, hata: 'KDV oranı anlaşılamadı' });
  });

  it('kodsuz oranı görüntüde birden çok kod paylaşıyorsa (%0: C ve A) ret, kodla birlikte gelmeli; tek kodlu oran (%16) kodsuz geçer (inceleme düzeltmesi)', () => {
    const red = { ok: false, hata: SIFIR_BELIRSIZ, hataKodu: VERGI_KODU_SECILMELI, degerler: { oran: 0, kodlar: 'C, A' } };
    expect(komutDogrula('urun.ekle', ekle({ kdv: 0 }), KE_VERGI)).toEqual(red);
    expect(komutDogrula('urun.duzenle', { id: 'p1', kdv: 0 }, KE_VERGI)).toEqual(red);
    expect(komutDogrula('urun.duzenle', { id: 'p1', kdv: 0, fiyat: 100 }, KE_VERGI)).toEqual(red);
    expect(komutDogrula('urun.ekle', ekle(), KE_VERGI)).toMatchObject({ ok: true, veri: { kdv: 16 } });
    expect(komutDogrula('urun.ekle', ekle({ kdv: 0, kod: 'A' }), KE_VERGI)).toMatchObject({ ok: true, veri: { kdv: 0, kod: 'A' } });
    expect(komutDogrula('urun.ekle', ekle({ kdv: 0, kod: 'C' }), KE_VERGI)).toMatchObject({ ok: true, veri: { kdv: 0, kod: 'C' } });
    // Görüntüsüz (Türkiye) ve kasanın biçim kipi değişmez: kodsuz %0 bugünkü gibi geçer (kasa kendi profiliyle ayrıca denetler)
    for (const v of [null, undefined, 'kasa'] as KomutVergisi[]) expect(komutDogrula('urun.ekle', ekle({ kdv: 0 }), v)).toEqual({ ok: true, tur: 'urun.ekle', veri: { ad: 'Kikoy', kategori: 'cat-1', fiyat: 526000, kdv: 0, gruplar: [] } });
    // Profilsiz, tek kodlu ve profilde olmayan oran belirsiz değil
    expect([kodsuzOranBelirsiz(null, 0), kodsuzOranBelirsiz({ vergi: TEK_SIFIR }, 0), kodsuzOranBelirsiz({ vergi: KE_VERGI }, 16), kodsuzOranBelirsiz({ vergi: KE_VERGI }, 8)]).toEqual([null, null, null, null]);
    // Ret metni sözlükte iki dilde; Türkçesi sunucunun iletisiyle harfi harfine aynı
    expect(doldur(trSozluk['hata.vergi_kodu_secilmeli'], red.degerler)).toBe(SIFIR_BELIRSIZ);
    expect(cevir('en', 'hata.vergi_kodu_secilmeli', red.degerler)).toBe('Several tax codes use the 0% rate (C, A); choose which tax code applies');
  });

  it('özet: kodlu düzenlemede kod da yazılır; kodsuzda bugünkü metin', () => {
    const adlar = { urun: { p1: 'Unga' }, urunOnce: { p1: { fiyat: 100, fiyatL: null, kdv: 0, kategori: 'c', kod: 'C' } } };
    expect(komutOzeti('urun.duzenle', { id: 'p1', kdv: 0, kod: 'A' }, adlar)).toBe('Ürün düzenle: Unga (KDV %0 C → %0 A)');
    expect(komutOzeti('urun.duzenle', { id: 'p1', kdv: 16 }, adlar)).toBe('Ürün düzenle: Unga (KDV %0 → %16)');
  });

  it('ürün formunun seçenekleri profildeki sırayla; muaf ayrı etiketle', () => {
    expect(vergiKoduSecenekleri(KE_VERGI).map((x) => [x.kod, x.oran, x.etiket])).toEqual([
      ['B', 16, '%16 · B'],
      ['C', 0, '%0 · C'],
      ['A', 0, 'Muaf · A'],
    ]);
  });

  it('düzenleme formu: kod değişince oranla birlikte gider (%0 C → %0 A oranı değiştirmez); kod değişmezse gitmez; Türkiye\'de alan yok', () => {
    const u = { id: 'p1', ad: 'Unga', kategoriId: 'c1', fiyat: 21700, fiyatL: null, kdv: 0, vergiKodu: 'C' };
    const f = { ad: 'Unga', kategori: 'c1', fiyat: '217', fiyatL: '', kdv: 0 };
    expect(urunDuzenlemesi(u, { ...f, kod: 'A' }).veri).toEqual({ id: 'p1', kdv: 0, kod: 'A' });
    expect(urunDuzenlemesi(u, { ...f, kdv: 16, kod: 'B' }).veri).toEqual({ id: 'p1', kdv: 16, kod: 'B' });
    expect(urunDuzenlemesi(u, { ...f, kod: 'C' }).veri).toBeNull();
    // Kodsuz ürün (profilden önce açılmış %10): '' seçimi değişiklik değildir
    expect(urunDuzenlemesi({ ...u, kdv: 10, vergiKodu: undefined }, { ...f, kdv: 10, kod: '' }).veri).toBeNull();
    expect(urunDuzenlemesi({ ...u, vergiKodu: undefined }, { ...f, kdv: 10 }).veri).toEqual({ id: 'p1', kdv: 10 });
    const boot = { categories: [{ id: 'c1', name: 'Gıda', sort: 0 }], products: [{ id: 'p1', name: 'Unga', categoryId: 'c1', price: 1, priceL: null, kdvRate: 0, taxCode: 'C', active: true, isService: false, posName: null, sort: 0 }, { id: 'p2', name: 'Çay', categoryId: 'c1', price: 1, priceL: null, kdvRate: 10, active: true, isService: false, posName: null, sort: 1 }] };
    const [kodlu, kodsuz] = kasaUrunleri(boot as never);
    expect([kodlu!.vergiKodu, 'vergiKodu' in kodsuz!]).toEqual(['C', false]);
  });

  it('görüntü profilin kuralıyla okunur: bozuksa null', () => {
    expect(kontrolVergisiOku(KE_VERGI)).toEqual(KE_VERGI);
    for (const v of [undefined, null, {}, { varsayilan: 'X', kodlar: KE_VERGI.kodlar }, { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 160 }] }, { varsayilan: 'b', kodlar: [{ kod: 'b', oran: 16 }] }]) expect(kontrolVergisiOku(v)).toBeNull();
  });

  it('profil seviyesi 12: Kenya kasası bunu bilmeyen (11) derlemeye inmez; profilsiz (Türkiye) kasa hiçbir derlemede engellenmez', () => {
    expect(PROFIL_SEVIYESI).toBeGreaterThanOrEqual(12);
    expect(profilEngeli(gerekenProfilSeviyesi(keProfili()), 11)).toBe(true);
    expect(profilEngeli(gerekenProfilSeviyesi(keProfili()), PROFIL_SEVIYESI)).toBe(false);
    for (const hedef of [0, 11, 12, undefined]) expect(profilEngeli(gerekenProfilSeviyesi(null), hedef)).toBe(false);
  });
});

// ─── Bulut (api/_kontrol.ts) ──────────────────────────────────────────────────────────────────────

const BULUT_SECRET = 'q'.repeat(40);
const KURULUM_ID = 'f0e1d2c3b4a5f6e7d8c9b0a1';
const NOW = 1_797_000_000_000;

describe('bulut: kasanın görüntüsüyle doğrular, kodlu komutu görüntüsüz kasaya göndermez', () => {
  const store = new Map<string, string>();
  const redis = async (...cmd: (string | number)[]) => upstashCommand(store, cmd.map(String));
  const durumKey = `${REDIS_ONEKI}kontrol:durum:${KURULUM_ID}`;
  const TR_DURUM = { v: 1, at: NOW - 60_000, acik: true, turler: [...KOMUT_TURLERI], anahtar: 'x', personel: [], roller: [], servisModu: 'self', urunIstasyon: true };
  const deps = { redis, oturum: async () => ({ eposta: 'sahip@ornek.test', rol: 'sahip' as const }), demo: false, dukkan: async () => KURULUM_ID, secret: BULUT_SECRET, now: () => NOW };
  async function gonder(tur: KomutTuru, veri: unknown) {
    const { kontrol } = await import('../api/_kontrol');
    const req = new Request('https://ornek.test/api/uzaktan?yol=kontrol/komut', { method: 'POST', body: JSON.stringify({ tur, veri, ad: 'Kikoy' }) });
    const res = await kontrol(req, new URL(req.url), 'kontrol/komut', deps as never);
    return { status: res.status, json: (await res.json()) as { ok?: boolean; error?: string; code?: string; komut?: { id: string } } };
  }
  /** Kuyruktaki kayıt (kasaya giden gövde ve imza); sahte Redis hash'i JSON nesnesi olarak tutar */
  const kuyruktaki = (id: string): KomutKaydi => JSON.parse((JSON.parse(store.get(`${REDIS_ONEKI}kontrol:komut:${KURULUM_ID}`)!) as Record<string, string>)[id]!) as KomutKaydi;

  it('kasanın nabzındaki görüntü saklanır; bozuksa düşer (öteki alanlar kalır)', async () => {
    const { nabizKontrol } = await import('../api/_kontrol');
    const kasaDurumu = { ...TR_DURUM, vergi: KE_VERGI };
    await nabizKontrol(redis, KURULUM_ID, { ozet: 'eski', durum: kasaDurumu }, [null, null, null], NOW);
    expect(JSON.parse(store.get(durumKey)!).vergi).toEqual(KE_VERGI);
    await nabizKontrol(redis, KURULUM_ID, { ozet: 'eski', durum: { ...TR_DURUM, servisModu: 'masa', vergi: { varsayilan: 'Z', kodlar: [] } } }, [null, null, null], NOW);
    const bozuk = JSON.parse(store.get(durumKey)!);
    expect(['vergi' in bozuk, bozuk.servisModu]).toEqual([false, 'masa']);
  });

  it('Kenya kasası (görüntülü): %16 B ve muaf A kuyruğa girer, imza kodlu veriyle; görüntüde olmayan oran 400', async () => {
    store.set(durumKey, JSON.stringify({ ...TR_DURUM, vergi: KE_VERGI }));
    for (const [veri, kod] of [
      [ekle({ kod: 'B' }), 'B'],
      [ekle({ kdv: 0, kod: 'A' }), 'A'],
    ] as const) {
      const r = await gonder('urun.ekle', veri);
      expect(r.status).toBe(200);
      const k = kuyruktaki(r.json.komut!.id);
      expect((k.veri as { kod?: string }).kod).toBe(kod);
      expect(k.imza).toBe(createHmac('sha256', BULUT_SECRET).update(imzaMetni(k)).digest('base64url'));
    }
    expect(await gonder('urun.ekle', ekle({ kdv: 10 }))).toMatchObject({ status: 400, json: { error: 'KDV 16 ya da 0 olmalı' } });
    expect(await gonder('urun.ekle', ekle({ kdv: 0, kod: 'D' }))).toMatchObject({ status: 400, json: { error: 'Vergi kodu D bu şubede yok (B, C, A)' } });
  });

  it('Kenya kasası: kodsuz %0 (C mi A mı belli değil) 400 `vergi_kodu_secilmeli`, kuyruğa girmez; kodsuz %16 B\'ye çözülmek üzere kuyruğa girer', async () => {
    store.set(durumKey, JSON.stringify({ ...TR_DURUM, vergi: KE_VERGI }));
    const kuyruk = () => Object.keys(JSON.parse(store.get(`${REDIS_ONEKI}kontrol:komut:${KURULUM_ID}`) ?? '{}') as object).length;
    const once = kuyruk();
    for (const [tur, veri] of [
      ['urun.ekle', ekle({ kdv: 0 })],
      ['urun.duzenle', { id: 'p1', kdv: 0 }],
    ] as const) {
      expect(await gonder(tur, veri)).toEqual({ status: 400, json: { error: SIFIR_BELIRSIZ, code: VERGI_KODU_SECILMELI, degerler: { oran: 0, kodlar: 'C, A' } } });
    }
    expect(kuyruk()).toBe(once);
    const r = await gonder('urun.ekle', ekle());
    expect(r.status).toBe(200);
    expect(kuyruktaki(r.json.komut!.id).veri).toEqual({ ad: 'Kikoy', kategori: 'cat-1', fiyat: 526000, kdv: 16, gruplar: [] });
  });

  it('görüntüsüz kasa (eski ya da Türkiye): kodlu komut 409 `kasa_eski`, kuyruğa girmez; %16 bugünkü gibi 400', async () => {
    store.set(durumKey, JSON.stringify(TR_DURUM));
    const once = [...store.keys()].length;
    for (const [tur, veri] of [
      ['urun.ekle', ekle({ kdv: 0, kod: 'A' })],
      ['urun.duzenle', { id: 'p1', kdv: 0, kod: 'A' }],
      ['urun.duzenle', { id: 'p1', kod: 'A' }],
    ] as const) {
      expect(await gonder(tur, veri)).toEqual({ status: 409, json: expect.objectContaining({ error: VERGI_KODU_KASA_ESKI, code: 'kasa_eski' }) });
    }
    expect([...store.keys()].length).toBe(once);
    expect(await gonder('urun.ekle', ekle())).toMatchObject({ status: 400, json: { error: 'KDV 0, 10 ya da 20 olmalı' } });
  });
});

// ─── Kasa ─────────────────────────────────────────────────────────────────────────────────────────

const SECRET = 'w'.repeat(40);
const KIM = 'sahip@laffogato.test';
let h: Harness;
let kurulum = '';
let categoryId = '';

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { merkezUrl: 'https://merkez-uzaktan-vergi.test', cloudSecret: SECRET });
  kurulum = (await import('../server/sync/merkez')).identity().id;
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false, okcProvider: 'kapali' });
  categoryId = h.boot.categories[0]!.id;
}, 60_000);

afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

let seq = 0;
/** Bulutun kuyruğa koyduğu gibi: verilen görüntüyle doğrulanmış veri, imza */
function komut(tur: KomutTuru, veri: unknown, vergi: KomutVergisi): KomutKaydi {
  const d = komutDogrula(tur, veri, vergi);
  if (!d.ok) throw new Error(d.hata);
  const base = { id: `k_uzv${String(++seq).padStart(4, '0')}abcdefghijklmn`, tur: d.tur, veri: d.veri, at: Date.now(), kim: KIM, kurulum, rol: 'sahip' as const };
  return { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', SECRET).update(imzaMetni(base)).digest('base64url') };
}
async function uygula(k: KomutKaydi): Promise<KomutSonucu> {
  const { kontrolYaniti } = await import('../server/sync/kontrol');
  await kontrolYaniti({ durumIste: false, komutlar: [k] });
  const { getSyncState } = await import('../server/lib/settings');
  return (getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? []).find((s) => s.id === k.id)!;
}
async function urunSatiri(ad: string) {
  const { db, schema } = await import('../server/db/client');
  return db.select().from(schema.products).all().find((p) => p.name === ad);
}
async function redler(id: string) {
  const { db, schema } = await import('../server/db/client');
  return db.select().from(schema.auditLog).all().filter((a) => a.action === 'uzaktan.red' && a.entityId === id);
}

describe('Türkiye kasası (profilsiz): özette görüntü yok, kodlu komutu reddeder', () => {
  it('yönetim özetinde `vergi` ve `para` alanları yok', async () => {
    const { kontrolDurumu } = await import('../server/sync/kontrol');
    expect('vergi' in kontrolDurumu()).toBe(false);
    expect('para' in kontrolDurumu()).toBe(false);
  });

  it('imzalı kodlu komut (bulut göndermez; yine de gelirse) uygulanmaz, ileti nedenini söyler; ürün yazılmaz', async () => {
    const k = komut('urun.ekle', { ad: 'TR Kodlu', kategori: categoryId, fiyat: 1000, kdv: 0, gruplar: [], kod: 'A' }, KE_VERGI);
    expect(await uygula(k)).toMatchObject({ durum: 'reddedildi', mesaj: VERGI_KODU_KASA_ESKI });
    expect(await urunSatiri('TR Kodlu')).toBeUndefined();
  });
});

describe('Kenya kasası (B %16, C %0, A muaf): Uzaktan\'dan %16 ve muaf ürün', () => {
  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(KE)).toBe('uygulandi');
  });

  it('yönetim özeti profilin vergi bölümünü taşır (Uzaktan\'ın görüntüsü)', async () => {
    const { kontrolDurumu } = await import('../server/sync/kontrol');
    expect(kontrolDurumu().vergi).toEqual(KE_VERGI);
    // K2-04: bulut bekleyen işlemin tutarını bu para biçimiyle yazar
    expect(kontrolDurumu().para).toEqual({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
  });

  it('%16 (B), sıfır oranlı (C) ve muaf (A) ürün eklenir; kod ürüne yazılır, açılış verisinde görünür', async () => {
    for (const [ad, kdv, kod] of [
      ['Kikoy Throw', 16, 'B'],
      ['Unga', 0, 'C'],
      ['Maize Seed', 0, 'A'],
    ] as const) {
      const s = await uygula(komut('urun.ekle', { ad, kategori: categoryId, fiyat: 526000, kdv, gruplar: [], kod }, KE_VERGI));
      expect([ad, s.durum]).toEqual([ad, 'uygulandi']);
      expect(await urunSatiri(ad)).toMatchObject({ kdvRate: kdv, taxCode: kod });
    }
    const boot = await h.acilis<BootstrapDTO>('kasa');
    expect(boot.products.find((p) => p.name === 'Maize Seed')).toMatchObject({ kdvRate: 0, taxCode: 'A' });
  });

  it('düzenleme: sıfır oranlı ürün muafa geçer (oran aynı, kod değişir); özet ve denetim kaydı kodu yazar', async () => {
    const unga = (await urunSatiri('Unga'))!;
    const s = await uygula(komut('urun.duzenle', { id: unga.id, kdv: 0, kod: 'A' }, KE_VERGI));
    expect([s.durum, s.ozet]).toEqual(['uygulandi', 'Ürün düzenle: Unga (KDV %0 C → %0 A)']);
    expect(await urunSatiri('Unga')).toMatchObject({ kdvRate: 0, taxCode: 'A' });
    const { db, schema } = await import('../server/db/client');
    expect(db.select().from(schema.auditLog).all().some((a) => a.entityId === unga.id && a.message.includes('vergi kodu C → A'))).toBe(true);
  });

  it('Uzaktan\'ın görüntüsü eski olsa da kasa kendi profilinde olmayan kodu ve oranla çelişen kodu reddeder; ret denetim kaydına', async () => {
    const yok = komut('urun.ekle', { ad: 'Eski D', kategori: categoryId, fiyat: 1000, kdv: 8, gruplar: [], kod: 'D' }, ESKI_GORUNTU);
    expect(await uygula(yok)).toMatchObject({ durum: 'reddedildi', mesaj: 'KDV 16 ya da 0 olmalı' });
    const celisen = komut('urun.ekle', { ad: 'Eski C', kategori: categoryId, fiyat: 1000, kdv: 16, gruplar: [], kod: 'C' }, ESKI_GORUNTU);
    expect(await uygula(celisen)).toMatchObject({ durum: 'reddedildi', mesaj: 'Vergi kodu C %0; %16 ile birlikte yazılamaz' });
    const kikoy = (await urunSatiri('Kikoy Throw'))!;
    const duzenle = komut('urun.duzenle', { id: kikoy.id, kdv: 16, kod: 'C' }, ESKI_GORUNTU);
    expect(await uygula(duzenle)).toMatchObject({ durum: 'reddedildi', mesaj: 'Vergi kodu C %0; %16 ile birlikte yazılamaz' });
    const bilinmeyen = komut('urun.ekle', { ad: 'Eski E', kategori: categoryId, fiyat: 1000, kdv: 16, gruplar: [], kod: 'E' }, 'kasa');
    expect(await uygula(bilinmeyen)).toMatchObject({ durum: 'reddedildi', mesaj: 'Vergi kodu E bu şubede yok (B, C, A)' });
    for (const ad of ['Eski D', 'Eski C', 'Eski E']) expect(await urunSatiri(ad)).toBeUndefined();
    expect(await urunSatiri('Kikoy Throw')).toMatchObject({ kdvRate: 16, taxCode: 'B' });
    for (const k of [yok, celisen, duzenle, bilinmeyen]) expect((await redler(k.id)).length).toBe(1);
  });

  it('kodsuz %0 (görüntüsü eski ya da yok: bulut geçirdi) kasada reddedilir, ürün yazılmaz, ret denetim kaydına; kodsuz %16 B, kodlu %0 A ve C ayrı yazılır (inceleme düzeltmesi)', async () => {
    // Bulutun Türkiye listesiyle (görüntüsüz) ve %0'ı tek kodlu eski görüntüyle geçirdiği kodsuz %0
    const ekleSifir = komut('urun.ekle', { ad: 'Kodsuz Sifir', kategori: categoryId, fiyat: 1000, kdv: 0, gruplar: [] }, null);
    const ekleEski = komut('urun.ekle', { ad: 'Kodsuz Sifir 2', kategori: categoryId, fiyat: 1000, kdv: 0, gruplar: [] }, TEK_SIFIR);
    const kikoy = (await urunSatiri('Kikoy Throw'))!;
    const duzenleSifir = komut('urun.duzenle', { id: kikoy.id, kdv: 0 }, null);
    for (const k of [ekleSifir, ekleEski, duzenleSifir]) {
      expect(await uygula(k)).toMatchObject({ durum: 'reddedildi', mesaj: SIFIR_BELIRSIZ });
      const r = await redler(k.id);
      expect(r.length).toBe(1);
      expect(r[0]!.message).toContain(`Neden: ${SIFIR_BELIRSIZ}`);
    }
    for (const ad of ['Kodsuz Sifir', 'Kodsuz Sifir 2']) expect(await urunSatiri(ad)).toBeUndefined();
    expect(await urunSatiri('Kikoy Throw')).toMatchObject({ kdvRate: 16, taxCode: 'B' });
    // Kodsuz %16: oranı tek kod taşır, B olarak uygulanır
    expect(await uygula(komut('urun.ekle', { ad: 'Kodsuz Onalti', kategori: categoryId, fiyat: 1000, kdv: 16, gruplar: [] }, KE_VERGI))).toMatchObject({ durum: 'uygulandi' });
    expect(await urunSatiri('Kodsuz Onalti')).toMatchObject({ kdvRate: 16, taxCode: 'B' });
    // Kodlu %0: A muaf, C sıfır oranlı; ikisi ayrı yazılır
    for (const [ad, kod] of [
      ['Kodlu Muaf', 'A'],
      ['Kodlu Sifir', 'C'],
    ] as const) {
      expect(await uygula(komut('urun.ekle', { ad, kategori: categoryId, fiyat: 1000, kdv: 0, gruplar: [], kod }, KE_VERGI))).toMatchObject({ durum: 'uygulandi' });
      expect(await urunSatiri(ad)).toMatchObject({ kdvRate: 0, taxCode: kod });
    }
  });

  it('bunu bilmeyen kasa kodlu komutun imzasını tutturamaz: kodu düşürerek kurulan veri başka imza metni verir', () => {
    // 0.74.x kasanın doğrulaması bilinmeyen `kod` alanını düşürür; imza kodlu veriyle atılmıştır (bulut bu yüzden 409 verir)
    const k = komut('urun.ekle', { ad: 'X', kategori: categoryId, fiyat: 1000, kdv: 0, gruplar: [], kod: 'A' }, KE_VERGI);
    const { kod: _kod, ...kodsuz } = k.veri as { kod?: string };
    expect(imzaMetni({ ...k, veri: kodsuz as never })).not.toBe(imzaMetni(k));
  });
});
