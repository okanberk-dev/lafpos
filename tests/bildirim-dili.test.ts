import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type BildirimDeps, bildirimAdresi, broadcast, type Notice, setPushSender } from '../api/_bildirim';
import { adresBildirimi } from '../server/lib/adres-takip';
import { signedHeaders } from '../server/lib/signature';
import { closingNoticeText } from '../server/sync/bildirim';
import { bekleyenGunMetni, pushRejectNotice } from '../server/sync/lafmaliyet';
import type { Dil } from '../shared/dil';
import { REDIS_ONEKI, VERCEL_ALANI } from '../shared/eski-adlar';
import { bildirimMetni } from '../shared/sunucu-metni';
import { type UpstashCall, upstashCommand } from './fake-upstash';

/**
 * Telefon bildiriminin dili (docs/10-DIL.md §6): kasa ve Merkez Türkçe yazar, bulut başlığı ve metni her aboneye kendi
 * hesabının dilinde yollar. Dili seçili olmayan ve Türkçe seçen kişiye giden baytlar bugünkünün aynısı. Gerçek bildirim gitmez
 * (`setPushSender`); adlar ve tutarlar uydurmadır
 */
const GOVDE = { date: '2026-11-02', z: { zNo: 3 } };
const [YAKLASIYOR, GECTI] = [closingNoticeText({ kind: 'yaklasiyor', minutesLeft: 30, closeAt: 0 } as never, '21:00', 7), closingNoticeText({ kind: 'gecti', closeAt: 0 } as never, '21:00', 7)];
const RET = pushRejectNotice(409, { zNo: 5 }, GOVDE);
/** Türkçe başlık ve metin → İngilizcesi; `kafe` farklıysa kafenin sözü */
const BILDIRIMLER: { title: string; body: string; en: [string, string]; kafe?: string }[] = [
  { title: 'Büyük iptal: KES 5,260', body: 'Adisyon 12 · Amina K. Otieno', en: ['Large cancellation: KES 5,260', 'Sale 12 · Amina K. Otieno'], kafe: 'Bill 12 · Amina K. Otieno' },
  { title: 'Büyük ikram: KES 5,260', body: 'Adisyon 12', en: ['Large comp: KES 5,260', 'Sale 12'], kafe: 'Bill 12' },
  { title: 'Büyük iptal: ₺600,00', body: 'Adisyon 3 · Masa 5 · Deniz', en: ['Large cancellation: ₺600,00', 'Sale 3 · Masa 5 · Deniz'], kafe: 'Bill 3 · Masa 5 · Deniz' },
  { title: 'Kasa eksik: KES 500', body: 'Gün sonu (Z 7): beklenen KES 12,000, sayılan KES 11,500', en: ['Till short: KES 500', 'End of day (Z 7): expected KES 12,000, counted KES 11,500'] },
  { title: 'Kasa fazla: KES 500', body: 'Gün sonu: beklenen KES 12,000, sayılan KES 12,500', en: ['Till over: KES 500', 'End of day: expected KES 12,000, counted KES 12,500'] },
  { title: 'Pavo gün sonu alınamadı', body: 'Cihaz yanıt vermedi. Yönetim › Yazarkasa POS\'tan yeniden deneyin', en: ['The Pavo end of day couldn’t be taken', 'The device didn’t reply. Try again from Admin › Fiscal POS'] },
  { title: 'Pavo gün sonu belirsiz', body: 'Cihaz 90 sn içinde yanıt vermedi. Yönetim › Yazarkasa POS\'tan yeniden deneyin', en: ['The Pavo end of day isn’t clear', 'The device didn’t reply within 90 s. Try again from Admin › Fiscal POS'] },
  { title: 'Pavo %10 KDV’li satışı reddetti', body: 'Kod 224. Vergi kaydındaki faaliyet kodlarına bakın, sonra Pavo desteğini arayın; adımlar kasada Yönetim › Yazarkasa POS’ta', en: ['Pavo refused a sale with 10% VAT', 'Code 224. Check the activity codes in the tax registration, then call Pavo support; the steps are on the till, in Admin › Fiscal POS'] },
  { ...YAKLASIYOR, en: ['30 min to closing', 'Closing 21:00 · end of day not taken yet (Z 7)'] },
  { ...GECTI, en: ['Past closing time', 'Closing 21:00 · the day is still open (Z 7)'] },
  { title: 'İnternet 25 dakika yoktu', body: '14:05 ile 14:30 arası; satış sürdü, bekleyenler gönderiliyor', en: ['Internet was down for 25 minutes', 'From 14:05 to 14:30; sales carried on and what was waiting is being sent'] },
  { title: 'İnternet 1 dakika yoktu', body: '14:05 ile 14:06 arası; satış sürdü, bekleyenler gönderiliyor', en: ['Internet was down for 1 minute', 'From 14:05 to 14:06; sales carried on and what was waiting is being sent'] },
  { ...RET, en: ['The Asil admin panel refused the end of day (Z 3)', 'Mon, 2 Nov: the panel already has Z 5 for this day (HTTP 409). Once the day’s record is deleted in the panel, send it again with Till › Past days › Z › Send'] },
  { ...pushRejectNotice(409, { error: 'wrong_branch', sube: 'westlands', expected: 'merkez' }, GOVDE), en: ['The Asil admin panel refused the end of day (Z 3)', 'Mon, 2 Nov: the till is on branch “westlands”, the panel expects “merkez”. Correct the branch ID or the key in the panel (it’s tried once a day), or send it again with Till › Past days › Z › Send'] },
  { ...pushRejectNotice(422, { error: 'bad', field: 'z.vat' }, GOVDE), en: ['The Asil admin panel refused the end of day (Z 3)', 'Mon, 2 Nov: the day’s data wasn’t accepted (HTTP 422, bad: z.vat). Update AsilPOS and the panel, then send it again with Till › Past days › Z › Send'] },
  { title: 'Gün sonu Asil yönetim paneline gitmedi (Z 3)', body: '2 Kas Pzt: gün kapandı ama gövde kurulamadı (fetch failed). Kasa › Geçmiş günler › Z › Gönder ile yeniden deneyin, sürerse destekle görüşün', en: ['The end of day didn’t reach the Asil admin panel (Z 3)', 'Mon, 2 Nov: the day was closed but its data couldn’t be put together (fetch failed). Try again with Till › Past days › Z › Send, and contact support if it continues'] },
  { ...adresBildirimi({ eski: '192.0.2.10', yeni: '192.0.2.77', at: 0 }), en: ['The till computer’s network address changed', 'Tablets and phones can’t reach the till at the old address (192.0.2.10). Scan the new QR code on the till screen; the new address is 192.0.2.77'] },
  { ...bekleyenGunMetni('2026-11-02', 1, null), en: ['The end of day can’t reach the Asil admin panel', 'Mon, 2 Nov: the end of day is waiting on the till. Nothing is lost, the till keeps trying by itself. Open the panel on your phone: if it doesn’t open, contact support; if it does, send again with Till › Past days › Z › Send'] },
  { ...bekleyenGunMetni('2026-11-02', 4, 3), en: ['The end of day hasn’t reached the Asil admin panel for 3 days', 'Mon, 2 Nov: 4 ends of day are waiting on the till since this day. Nothing is lost, the till keeps trying by itself. Open the panel on your phone: if it doesn’t open, contact support; if it does, send again with Till › Past days › Z › Send'] },
  { title: 'Kasa eski sürümde', body: '3 gündür eski sürümde (0.120.0; son sürüm 0.123.0). Gün kapalıyken kurulur; olmazsa Merkez’de “Şimdi güncelle”', en: ['Till is on an old version', 'On an old version for 3 days (0.120.0; latest version 0.123.0). It installs while the day is closed; if it doesn’t, use “Update now” in Merkez'] },
  { title: 'Kasa eski sürümde', body: '1 gündür eski sürümde (bilinmiyor; son sürüm 0.123.0). Merkez’de güncelleme gönderilmedi', en: ['Till is on an old version', 'On an old version for 1 day (version unknown; latest version 0.123.0). The update hasn’t been sent from Merkez'] },
  { title: 'Güncelleme sorunu', body: 'Yeni sürüm kurulamadı; eski sürüm çalışıyor', en: ['Update problem', 'The new version couldn’t be installed; the old version is running'] },
  { title: 'Güncelleme sorunu', body: 'Güncelleme sorun çıkardı; ayrıntı Merkez’de', en: ['Update problem', 'The update ran into a problem; details are in Merkez'] },
  { title: 'AsilPOS deneme bildirimi', body: 'Kasadan gönderildi; bu bildirimi görüyorsanız telefon hazır', en: ['AsilPOS test notification', 'Sent from the till; if you can see this, the phone is ready'] },
  { title: 'AsilPOS bildirimi', body: 'Bildirimler bu telefonda açık', en: ['AsilPOS notification', 'Notifications are on for this phone'] },
];

describe('bildirimin metni (shared/sunucu-metni.ts `bildirimMetni`)', () => {
  it('kasanın ve Merkez’in yazdığı her bildirim İngilizce; adisyon mağazada satış; Türkçede aynen', () => {
    for (const n of BILDIRIMLER) {
      expect([bildirimMetni('en', n.title, true), bildirimMetni('en', n.body, true)]).toEqual(n.en);
      expect([bildirimMetni('en', n.title), bildirimMetni('en', n.body)]).toEqual([n.en[0], n.kafe ?? n.en[1]]);
      for (const magaza of [true, false]) expect([bildirimMetni('tr', n.title, magaza), bildirimMetni('tr', n.body, magaza)]).toEqual([n.title, n.body]);
    }
  });
  it('tanınmayan metin yazıldığı gibi, yarım çevrilmez', () => {
    for (const metin of ['Yeni sürümün cümlesi', 'Gün sonu: Yeni sürümün cümlesi', 'Güncelleme sorun çıkardı; ayrıntı Merkez’de. Yeni cümle', 'Bilinmeyen çok özel arıza. Yönetim › Yazarkasa POS\'tan yeniden deneyin', '']) expect(bildirimMetni('en', metin, true)).toBe(metin);
  });
});

const TR = 'sahip@ornek.test';
const EN = 'ortak@ornek.test';
const DILSIZ = 'dilsiz@ornek.test';
const store = new Map<string, string>();
const log: UpstashCall[] = [];
const giden: { uc: string; metin: string }[] = [];
const ENV = ['ASILPOS_CLOUD_SECRET', 'ASILPOS_UYE_EPOSTA', 'ASILPOS_UYE_DAVET', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'ASILPOS_UZAKTAN_DEMO', 'ASILPOS_UZAKTAN_PAROLA', 'ASILPOS_UZAKTAN_PAROLA_GEREKLI', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'];
const eskiEnv: Record<string, string | undefined> = {};
const ORIGIN = `https://${VERCEL_ALANI}`;
const SECRET = 's'.repeat(40);
const DAVET = 'BILD-7K3P-Q92X';
const uye = (e: string) => `${REDIS_ONEKI}uye:${e}`;
const abone = (ad: string, kim?: string) => ({ endpoint: `https://push.test/${ad}`, keys: { p256dh: 'p', auth: 'a' }, ...(kim ? { kim } : {}) });
const aboneler = (...l: ReturnType<typeof abone>[]) => store.set(`${REDIS_ONEKI}bildirim:aboneler`, JSON.stringify(Object.fromEntries(l.map((s) => [s.endpoint, s]))));
const call = async (method: 'GET' | 'POST', yol: string, o: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) => {
  const api = await import('../api/uzaktan');
  const res = await api[method](new Request(`${ORIGIN}/api/uzaktan?yol=${yol}`, { method, headers: { 'x-forwarded-for': '10.0.0.9', ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...o.headers }, body: o.body === undefined ? undefined : typeof o.body === 'string' ? o.body : JSON.stringify(o.body) }));
  return { status: res.status, body: (await res.json()) as any };
};
/** Kasanın imzalı bildirimi */
const kasadan = (n: object) => {
  const body = JSON.stringify(n);
  return call('POST', 'uzaktan/bildirim', { body, headers: signedHeaders(SECRET, 'POST', new URL(`${ORIGIN}/api/uzaktan/bildirim`), body) as unknown as Record<string, string> });
};
const jetonlar: Record<string, string> = {};

beforeAll(async () => {
  for (const k of ENV) eskiEnv[k] = process.env[k];
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, { ASILPOS_CLOUD_SECRET: SECRET, ASILPOS_UYE_EPOSTA: [TR, EN, DILSIZ].join(','), ASILPOS_UYE_DAVET: DAVET, KV_REST_API_URL: 'https://redis.test', KV_REST_API_TOKEN: 't', ASILPOS_UZAKTAN_DEMO: '0', VAPID_PUBLIC_KEY: 'BPub', VAPID_PRIVATE_KEY: 'priv' });
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url !== 'https://redis.test') return new Response('yok', { status: 404 });
    return new Response(JSON.stringify({ result: upstashCommand(store, JSON.parse(String(init!.body)) as string[], log) }));
  });
  setPushSender(async (sub, metin) => (giden.push({ uc: sub.endpoint.split('/').pop()!, metin }), { statusCode: 201 }));
  for (const e of [TR, EN, DILSIZ]) {
    const r = await call('POST', 'uzaktan/uye', { body: { eposta: e, parola: 'uzun-bir-parola-2026', davet: DAVET } });
    expect(r.status).toBe(200);
    jetonlar[e] = r.body.token;
  }
  for (const [e, dil] of [[TR, 'tr'], [EN, 'en']] as const) expect((await call('POST', 'uzaktan/dil', { token: jetonlar[e], body: { dil } })).status).toBe(200);
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ENV) eskiEnv[k] === undefined ? delete process.env[k] : (process.env[k] = eskiEnv[k]);
});
beforeEach(() => {
  giden.length = 0;
  store.delete(`${REDIS_ONEKI}bildirim:son`);
  aboneler(abone('tr', TR), abone('en', EN), abone('dilsiz', DILSIZ));
});

/** 0.122.0'ın gönderdiği baytlar */
const bugunku = (n: Notice) => JSON.stringify({ title: n.shop ? `${n.title} · ${n.shop}` : n.title, body: n.body, tag: n.kind, url: bildirimAdresi(n.dukkan) });
const son = () => JSON.parse(store.get(`${REDIS_ONEKI}bildirim:son`)!) as Notice[];

describe('bulut: bir bildirim, her aboneye kendi dilinde', () => {
  it('İngilizce seçene İngilizce; Türkçe seçene ve dil seçmeyene bugünkü bayt; saklanan satır Türkçe', async () => {
    const n = { kind: 'kasa-farki', title: 'Kasa eksik: KES 500', body: 'Gün sonu (Z 7): beklenen KES 12,000, sayılan KES 11,500', at: 1_790_000_000_000, shop: 'Örnek Mağaza', dukkan: 'a1b2' };
    expect((await kasadan(n)).body).toEqual({ ok: true, sent: 3 });
    const giden3 = Object.fromEntries(giden.map((g) => [g.uc, g.metin]));
    expect(giden3.tr).toBe(bugunku(n));
    expect(giden3.dilsiz).toBe(bugunku(n));
    expect(JSON.parse(giden3.en!)).toEqual({ title: 'Till short: KES 500 · Örnek Mağaza', body: 'End of day (Z 7): expected KES 12,000, counted KES 11,500', tag: 'kasa-farki', url: '/patron?sube=a1b2' });
    expect(son()).toEqual([n]);
  });

  it('kasa mağaza olduğunu söylerse "Sale", söylemezse (kafe, eski kasa) "Bill"; söylemeyenin saklanan satırında alan yok', async () => {
    const n = { kind: 'iptal', title: 'Büyük iptal: KES 5,260', body: 'Adisyon 12 · Amina', at: 5, shop: null, dukkan: 'a1b2' };
    const en = () => JSON.parse(giden.splice(0).find((g) => g.uc === 'en')!.metin).body;
    await kasadan({ ...n, magaza: true });
    expect(en()).toBe('Sale 12 · Amina');
    for (const magaza of [undefined, false, 'evet']) {
      await kasadan({ ...n, magaza });
      expect(en()).toBe('Bill 12 · Amina');
      expect(Object.hasOwn(son()[0]!, 'magaza')).toBe(false);
    }
  });

  it('Upstash bütçesi: gönderim yine üç komut (dil, son bildirimlerin okunmasıyla aynı MGET’te)', async () => {
    log.length = 0;
    await kasadan({ kind: 'internet', title: 'İnternet 25 dakika yoktu', body: '14:05 ile 14:30 arası; satış sürdü, bekleyenler gönderiliyor', at: 5 });
    expect(log.map((c) => [c.cmd, c.key])).toEqual([['MGET', `${REDIS_ONEKI}bildirim:son`], ['SET', `${REDIS_ONEKI}bildirim:son`], ['GET', `${REDIS_ONEKI}bildirim:aboneler`]]);
    expect(giden).toHaveLength(3);
  });

  it('üye kaydı yok, bozuk ya da dili tanınmıyorsa bugünkü bayt; dilini değiştiren sonraki bildirimi yeni dilinde alır', async () => {
    const n = { kind: 'kapanis', title: 'Kapanış saati geçti', body: 'Kapanış 21:00 · gün hâlâ açık (Z 7)', at: 5, shop: 'Örnek', dukkan: null } satisfies Notice;
    const kayit = store.get(uye(EN))!;
    const dener = async (ham: string | null) => {
      ham === null ? store.delete(uye(EN)) : store.set(uye(EN), ham);
      await kasadan(n);
      return giden.splice(0).find((g) => g.uc === 'en')!.metin;
    };
    try {
      for (const ham of [null, 'bozuk', JSON.stringify({ ...JSON.parse(kayit), dil: 'xx' }), JSON.stringify({ ...JSON.parse(kayit), dil: undefined })]) expect(await dener(ham)).toBe(bugunku(n));
      expect(JSON.parse(await dener(kayit)).title).toBe('Past closing time · Örnek');
    } finally {
      store.set(uye(EN), kayit);
    }
  });

  it('üyelik kapalıyken (parolalı giriş, sahip listesi yok) ve sahibi yazılı olmayan cihazda metin bugünkü gibi', async () => {
    const redis = (async (...cmd: (string | number)[]) => upstashCommand(store, cmd.map(String), log)) as BildirimDeps['redis'];
    aboneler(abone('telefon'));
    const n: Notice = { kind: 'internet', title: 'İnternet 25 dakika yoktu', body: '14:05 ile 14:30 arası; satış sürdü, bekleyenler gönderiliyor', at: 5 };
    log.length = 0;
    expect(await broadcast({ redis, admin: async () => true, signed: () => true, sahipler: [] }, n)).toBe(1);
    expect(giden.splice(0).map((g) => g.metin)).toEqual([bugunku(n)]);
    expect(log.map((c) => c.cmd)).toEqual(['GET', 'SET', 'GET']);
    // Sahibi belli olmayan cihazın dili bilinmez: "bir kez açın" haberi Türkçe
    expect((await kasadan(n)).body.sent).toBe(0);
    expect(JSON.parse(giden[0]!.metin)).toEqual({ title: 'AsilPOS bildirimleri', body: 'Bu cihazda bildirimler durdu; sürmesi için AsilPOS Uzaktan’ı bir kez açın', tag: 'abonelik', url: '/patron' });
  });

  it('deneme bildirimi ve son bildirimler okuyanın dilinde; satırların öbür alanları aynı (K2-14)', async () => {
    expect((await call('POST', 'uzaktan/bildirim/dene', { token: jetonlar[EN] })).body.sent).toBe(3);
    expect(JSON.parse(giden.find((g) => g.uc === 'en')!.metin)).toMatchObject({ title: 'AsilPOS notification', body: 'Notifications are on for this phone' });
    expect(JSON.parse(giden.find((g) => g.uc === 'tr')!.metin)).toMatchObject({ title: 'AsilPOS bildirimi', body: 'Bildirimler bu telefonda açık' });
    await kasadan({ kind: 'iptal', title: 'Büyük iptal: KES 5,260', body: 'Adisyon 12', at: 5, shop: 'Örnek', dukkan: 'a1b2', magaza: true });
    const liste = async (e: string) => (await call('GET', 'uzaktan/bildirim/son', { token: jetonlar[e] })).body as Notice[];
    for (const e of [TR, DILSIZ]) expect(await liste(e)).toEqual(son());
    expect(await liste(EN)).toEqual([
      { ...son()[0], title: 'Large cancellation: KES 5,260', body: 'Sale 12' },
      { ...son()[1], title: 'AsilPOS notification', body: 'Notifications are on for this phone' },
    ]);
  });
});

describe('Merkez’in bildirimleri de aynı yoldan', () => {
  it('kaynaktaki her başlık ve metin tablodadır', async () => {
    const { readFileSync } = await import('node:fs');
    const kaynak = readFileSync('api/_merkez.ts', 'utf8');
    for (const baslik of [...kaynak.matchAll(/title: '([^']+)', body/g)].map((m) => m[1]!)) expect(BILDIRIMLER.map((n) => n.title)).toContain(baslik);
    const dil: Dil = 'en';
    for (const metin of ['Gün kapalıyken kurulur; olmazsa Merkez’de “Şimdi güncelle”', 'Merkez’de güncelleme gönderilmedi']) {
      expect(kaynak).toContain(metin);
      expect(bildirimMetni(dil, metin)).not.toBe(metin);
    }
  });
});
