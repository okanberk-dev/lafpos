import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { denetimEylemAdi } from '@shared/denetim-eylem';
import { en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla } from '@shared/money';
import { vergiAyarla } from '@shared/vergi';
import { ayarIletisi, ayarIletisiTam, settingLabel } from '@shared/settings-labels';
import { type Harness, startApp } from './harness';

/**
 * Denetim kaydında gün seçimi, daha eski kayıtlar ve CSV (Yönetim › Denetim kaydı): GET /admin/audit'in `before` imleci
 * (zaman, kimlik; aynı andaki kayıtlar sayfa sınırında atlanmaz ve yinelenmez), GET /admin/audit.csv (yetki ve maskeleme
 * listeyle aynı, şubenin biçimi, formül koruması, en çok 92 gün ve 50.000 satır) ve ekran. Parametresiz liste yanıtı
 * (Tuzla ve Marina'nın bugünkü ekranı) önceki sorgunun yanıtıyla bayt bayt aynı.
 */

const kok = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(kok, f), 'utf8');

type Row = { id: number; at: number; action: string; severity: 'info' | 'uyari' | 'alarm'; message: string; userName: string | null; approverName: string | null; data: unknown };

let h: Harness;
let ids: Record<'patron' | 'mudur' | 'kasa', string>;
/** Sınanan pencere: 2 Kasım 2026 Pazartesi, İstanbul saatiyle (kurulumun kendi kayıtları bugünde, pencerenin dışında) */
const GUN = (date: string, hm = '00:00') => Date.parse(`${date}T${hm}:00+03:00`);
const T0 = GUN('2026-11-02', '09:00');

beforeAll(async () => {
  h = await startApp();
  const users = await h.ok<{ id: string; name: string }[]>('patron', 'GET', '/admin/users');
  const id = (n: string) => users.find((u) => u.name === n)!.id;
  ids = { patron: id('Patron'), mudur: id('Müdür'), kasa: id('Kasa') };
  // Patron paneli yetkili, maliyet, ayar ve bağlantı yetkisi olmayan kişi (komisyon oranı ona maskeli)
  await h.ok('patron', 'POST', '/admin/users', { name: 'Panelci', role: 'garson', permGrant: ['patron.panel'], pin: '5858' });
  await h.login('panelci', '5858');
  const { db, schema } = await import('../server/db/client');
  const k = (at: number, action: string, severity: Row['severity'], message: string, extra: Record<string, unknown> = {}) => ({ at, action, severity, message, ...extra });
  db.insert(schema.auditLog)
    .values([
      k(T0, 'order.cancel', 'alarm', 'Patron 12 numaralı adisyonu iptal etti', { userId: ids.patron, approverId: ids.mudur, amount: 12500 }),
      // Aynı milisaniyede beş kayıt: imlecin sayfa sınırı bunların arasına düşer
      ...[0, 1, 2, 3, 4].map((i) => k(T0 + 60_000, 'item.void', i % 2 ? 'uyari' : 'info', `Aynı an ${i}`, { userId: ids.kasa })),
      k(T0 + 120_000, 'item.uncomp', 'info', 'Kasa zayiyi geri aldı', { userId: ids.kasa, data: { kind: 'zayi' } }),
      k(T0 + 180_000, 'foo.bar', 'info', 'Bilinmeyen kod'),
      // Formül gibi başlayan ileti ve noktalı virgül: Excel'de çalışmaz, hücre bölünmez
      k(T0 + 240_000, 'order.discount', 'uyari', '=HYPERLINK("http://ornek","tikla")', { userId: ids.kasa }),
      k(T0 + 300_000, 'order.discount', 'uyari', '+90 555; indirim', { userId: ids.kasa }),
      k(T0 + 360_000, 'settings.update', 'info', 'Patron ayarları değiştirdi: businessName, receiptFooter', { userId: ids.patron }),
      k(T0 + 420_000, 'platform.settings', 'uyari', 'Patron Getir ayarını değiştirdi (canlı, 20 dk, %23.75 komisyon)', { userId: ids.patron, data: { commissionPct: { from: 25, to: 23.75 } } }),
      // Gün sınırı: 2 Kasım'ın son anı ve 3 Kasım'ın ilk anı
      k(GUN('2026-11-03') - 1, 'day.close', 'info', 'Gün sonu', { userId: ids.mudur }),
      k(GUN('2026-11-03'), 'day.open', 'info', 'Gün açılışı', { userId: ids.mudur }),
      k(GUN('2026-11-03', '10:00'), 'cash.harcama', 'alarm', 'Kasadan harcama', { userId: ids.kasa, approverId: ids.patron }),
    ])
    .run();
}, 60_000);
afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

/**
 * Önceki sürümün GET /admin/audit'i, harfi harfine (origin/kasa-kalanlar-belge): sıra yalnız zamanla. Parametresiz yanıt
 * (ve var olan bütün çağrılar) yeni uçta bununla bayt bayt aynı olmalı
 */
async function eskiYanit(q: { from?: number; to?: number; severity?: 'info' | 'uyari' | 'alarm' | 'tum'; limit?: number; uzaktan?: boolean }, sees: boolean) {
  const { db, schema } = await import('../server/db/client');
  const { and, desc, eq, gte, like, lte, or } = await import('drizzle-orm');
  const { auditForViewer } = await import('../server/delivery/commission');
  const { plainHistoryText } = await import('@shared/gecmis');
  const severity = q.severity ?? 'tum';
  const conds = [];
  if (q.from) conds.push(gte(schema.auditLog.at, q.from));
  if (q.to) conds.push(lte(schema.auditLog.at, q.to));
  if (severity !== 'tum') conds.push(eq(schema.auditLog.severity, severity));
  if (q.uzaktan) conds.push(or(eq(schema.auditLog.userId, 'uzaktan'), like(schema.auditLog.action, 'uzaktan.%'), like(schema.auditLog.message, 'Uzaktan (%')));
  const names = new Map(db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).all().map((u) => [u.id, u.name]));
  const rows = db
    .select()
    .from(schema.auditLog)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.auditLog.at))
    .limit(q.limit ?? 200)
    .all()
    .map((a) => ({ ...a, userName: a.userId ? (names.get(a.userId) ?? null) : null, approverName: a.approverId ? (names.get(a.approverId) ?? null) : null }));
  return rows.map((a) => auditForViewer({ ...a, message: plainHistoryText(a.message) }, sees));
}

/** Yanıtın gövdesi olduğu gibi (anahtar sırası dahil) */
async function ham(who: string, path: string) {
  const r = await h.call<unknown>(who, 'GET', path);
  expect(r.status, path).toBe(200);
  return JSON.stringify(r.json);
}

describe('liste: parametresiz yanıt bayt bayt aynı', () => {
  it('parametresiz, ekranın önceki isteği ve var olan çağrılar (önem, aralık, uzaktan) önceki sorguyla aynı; maskeli okuyucuda da', async () => {
    const { Effects } = await import('../server/lib/effects');
    const { tx } = await import('../server/db/client');
    // Kurulumun kayıtlarıyla aynı anda bir uzaktan kaydı (Ağ ekranının sorgusu)
    tx((t) => new Effects().audit(t, { userId: 'uzaktan', action: 'uzaktan.red', severity: 'uyari', message: 'Uzaktan (Patron): istek reddedildi' }));
    expect(await ham('patron', '/admin/audit')).toBe(JSON.stringify(await eskiYanit({}, true)));
    expect(await ham('panelci', '/admin/audit')).toBe(JSON.stringify(await eskiYanit({}, false)));
    expect(await ham('patron', '/admin/audit?severity=tum&limit=300')).toBe(JSON.stringify(await eskiYanit({ limit: 300 }, true)));
    expect(await ham('patron', '/admin/audit?severity=uyari&limit=500')).toBe(JSON.stringify(await eskiYanit({ severity: 'uyari', limit: 500 }, true)));
    expect(await ham('patron', `/admin/audit?from=${T0}&to=${GUN('2026-11-04')}&limit=1000`)).toBe(JSON.stringify(await eskiYanit({ from: T0, to: GUN('2026-11-04'), limit: 1000 }, true)));
    expect(await ham('patron', '/admin/audit?uzaktan=1&limit=1')).toBe(JSON.stringify(await eskiYanit({ uzaktan: true, limit: 1 }, true)));
    // Aynı andaki beş kayıt önceki sıradadır (zaman dizini kimliği yeniden eskiye taşır)
    const ayni = JSON.parse(await ham('patron', `/admin/audit?from=${T0 + 60_000}&to=${T0 + 60_000}`)) as Row[];
    expect(ayni.map((a) => a.message)).toEqual(['Aynı an 4', 'Aynı an 3', 'Aynı an 2', 'Aynı an 1', 'Aynı an 0']);
  });
});

describe('liste: daha eski kayıtlar (imleç)', () => {
  /** Sayfa sayfa: her sayfanın son kaydı bir sonrakinin imleci */
  async function sayfalar(path: string, limit: number) {
    const out: Row[][] = [];
    let before = '';
    for (let i = 0; i < 100; i++) {
      const page = await h.ok<Row[]>('patron', 'GET', `${path}&limit=${limit}${before}`);
      if (!page.length) break;
      out.push(page);
      const last = page[page.length - 1]!;
      before = `&before=${last.at}-${last.id}`;
    }
    return out;
  }

  it('sayfaların ardı bütün liste: aynı andaki kayıtlar sayfa sınırında atlanmaz ve yinelenmez', async () => {
    const hepsi = await h.ok<Row[]>('patron', 'GET', '/admin/audit?severity=tum&limit=1000');
    for (const limit of [1, 2, 3, 4, 7]) {
      const p = await sayfalar('/admin/audit?severity=tum', limit);
      expect(p.flat().map((a) => a.id), `limit ${limit}`).toEqual(hepsi.map((a) => a.id));
      expect(p.every((s) => s.length <= limit)).toBe(true);
    }
  });

  it('dönemle ve önemle birlikte: yalnız dönemin kayıtları, sayfa sınırı aynı andaki kayıtların arasında', async () => {
    const r = `/admin/audit?severity=tum&from=${GUN('2026-11-02')}&to=${GUN('2026-11-03') - 1}`;
    const hepsi = await h.ok<Row[]>('patron', 'GET', `${r}&limit=1000`);
    expect(hepsi.map((a) => a.action)).toContain('day.close');
    expect(hepsi.map((a) => a.action)).not.toContain('day.open');
    const p = await sayfalar(r, 3);
    expect(p.flat().map((a) => a.id)).toEqual(hepsi.map((a) => a.id));
    const uyari = await sayfalar(`/admin/audit?severity=uyari&from=${GUN('2026-11-02')}&to=${GUN('2026-11-03') - 1}`, 1);
    expect(uyari.flat().map((a) => a.message)).toEqual(hepsi.filter((a) => a.severity === 'uyari').map((a) => a.message));
  });

  it('bozuk imleç 422; yetki listeyle aynı (garson okuyamaz)', async () => {
    for (const b of ['abc', '12', '12-', '-5', '1.5-2', '12-3-4']) expect((await h.call('patron', 'GET', `/admin/audit?before=${b}`)).status, b).toBe(422);
    expect((await h.call('garson', 'GET', `/admin/audit?before=${T0}-1`)).status).toBe(403);
  });
});

describe('CSV', () => {
  const csv = async (who: string, q: string) => {
    const r = await h.call<string>(who, 'GET', `/admin/audit.csv?${q}`);
    return { ...r, satirlar: r.status === 200 ? r.json.replace(/^\uFEFF/, '').replace(/\r\n$/, '').split('\r\n') : [] };
  };
  const gun2 = `from=${GUN('2026-11-02')}&to=${GUN('2026-11-03') - 1}`;

  it('dönemin bütün kayıtları eskiden yeniye; Excel Türkçe biçimi (BOM, noktalı virgül, CRLF); adlar ekrandaki gibi', async () => {
    const r = await csv('patron', gun2);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="asilpos-denetim-2026-11-02_2026-11-02.csv"');
    // Yanıtın metni BOM'u yutar: baytlara bakılır
    const app = (await import('../server/app')).createApp();
    const bayt = new Uint8Array(await (await app.request(`/api/admin/audit.csv?${gun2}`, { headers: { authorization: `Bearer ${h.tokens.patron}` } })).arrayBuffer());
    expect([...bayt.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(r.json.replace(/^\uFEFF/, '').startsWith('Tarih;Önem;İşlem;Kişi;Onaylayan;İleti\r\n')).toBe(true);
    expect(r.json.endsWith('\r\n')).toBe(true);
    const [, ...satir] = r.satirlar;
    expect(satir[0]).toBe('02.11.2026 09:00;Alarm;Adisyon iptali;Patron;Müdür;Patron 12 numaralı adisyonu iptal etti');
    expect(satir.slice(1, 6)).toEqual(['Aynı an 0', 'Aynı an 1', 'Aynı an 2', 'Aynı an 3', 'Aynı an 4'].map((m, i) => `02.11.2026 09:01;${i % 2 ? 'Uyarı' : 'Bilgi'};Kalem iptali;Kasa;;${m}`));
    // Geri alma kaydın türünden; adı olmayan kod boş (ham kod yazılmaz)
    expect(satir[6]).toBe('02.11.2026 09:02;Bilgi;Zayiyi geri alma;Kasa;;Kasa zayiyi geri aldı');
    expect(satir[7]).toBe('02.11.2026 09:03;Bilgi;;;;Bilinmeyen kod');
    // Formül koruması ve tırnak
    expect(satir[8]).toBe(`02.11.2026 09:04;Uyarı;İndirim;Kasa;;"'=HYPERLINK(""http://ornek"",""tikla"")"`);
    expect(satir[9]).toBe(`02.11.2026 09:05;Uyarı;İndirim;Kasa;;"'+90 555; indirim"`);
    // Kod adıyla yazılmış eski ayar kaydı Türkçe adlarla (ekranın tam metni)
    expect(satir[10]).toBe(`02.11.2026 09:06;Bilgi;Ayar değişikliği;Patron;;Patron ayarları değiştirdi: ${settingLabel('businessName')}, ${settingLabel('receiptFooter')}`);
    expect(satir.at(-1)).toBe('02.11.2026 23:59;Bilgi;Gün sonu;Müdür;;Gün sonu');
    // Sırası ekranın tersi: eskiden yeniye, aynı anda kimlikle
    const liste = await h.ok<Row[]>('patron', 'GET', `/admin/audit?${gun2}&limit=1000`);
    expect(satir).toHaveLength(liste.length);
  });

  it('önem süzgeci; ters verilen aralık çevrilir; iki günlük dönemin dosya adı', async () => {
    const alarm = await csv('patron', `from=${GUN('2026-11-02')}&to=${GUN('2026-11-04') - 1}&severity=alarm`);
    expect(alarm.satirlar.slice(1).map((s) => s.split(';')[2])).toEqual(['Adisyon iptali', 'Kasadan harcama']);
    expect(alarm.headers.get('content-disposition')).toContain('asilpos-denetim-2026-11-02_2026-11-03.csv');
    const ters = await csv('patron', `from=${GUN('2026-11-03') - 1}&to=${GUN('2026-11-02')}`);
    expect(ters.json).toBe((await csv('patron', gun2)).json);
  });

  it('maskeleme listeyle aynı: maliyeti görmeyene komisyon oranı yok', async () => {
    const patron = await csv('patron', gun2);
    const panel = await csv('panelci', gun2);
    expect(patron.json).toContain('%23.75 komisyon');
    expect(panel.status).toBe(200);
    expect(panel.json).not.toContain('komisyon');
    expect(panel.json).not.toContain('23.75');
    expect(panel.satirlar.find((s) => s.includes('Getir'))).toBe('02.11.2026 09:07;Uyarı;Platform ayarı;Patron;;Patron Getir ayarını değiştirdi (canlı, 20 dk)');
    // Listenin maskesiyle aynı ileti
    const liste = await h.ok<Row[]>('panelci', 'GET', `/admin/audit?${gun2}&limit=1000`);
    expect(liste.find((a) => a.action === 'platform.settings')!.message).toBe('Patron Getir ayarını değiştirdi (canlı, 20 dk)');
  });

  it('yetki listeyle aynı: patron paneli ya da ayar yönetimi; garson ve kasiyer alamaz', async () => {
    expect((await csv('mudur', gun2)).status).toBe(200);
    for (const who of ['garson', 'kasa']) {
      expect((await h.call('', 'GET', `/admin/audit.csv?${gun2}`)).status).toBe(401);
      const r = await h.call<{ code: string }>(who, 'GET', `/admin/audit.csv?${gun2}`);
      expect([r.status, r.json.code], who).toEqual([403, 'forbidden']);
      expect((await h.call(who, 'GET', '/admin/audit')).status, who).toBe(403);
    }
  });

  it('dönem zorunlu ve en çok 92 gün: aşılınca açık hata (dosya kesilmez)', async () => {
    expect((await h.call('patron', 'GET', '/admin/audit.csv')).status).toBe(422);
    expect((await h.call('patron', 'GET', `/admin/audit.csv?from=${T0}`)).status).toBe(422);
    const from = GUN('2026-09-01');
    expect((await csv('patron', `from=${from}&to=${from + 92 * 86_400_000}`)).status).toBe(200);
    const uzun = await h.call<{ code: string; error: string }>('patron', 'GET', `/admin/audit.csv?from=${from}&to=${from + 92 * 86_400_000 + 1}`);
    expect(uzun.status).toBe(422);
    expect(uzun.json.code).toBe('audit_range_too_long');
    expect(uzun.json.error).toBe(tr['hata.audit_range_too_long']);
    const { DENETIM_CSV_GUN, DENETIM_CSV_SATIR } = await import('../server/routes/admin');
    // Sözlükteki sayılar uçtaki sınırlarla aynı (metin yer tutucusuz: Türkçe kasada İngilizce ekran da kodla çevirir)
    expect(DENETIM_CSV_GUN).toBe(92);
    expect(tr['hata.audit_range_too_long']).toContain(`${DENETIM_CSV_GUN} günlük`);
    expect(en['hata.audit_range_too_long']).toContain(`${DENETIM_CSV_GUN} days`);
    expect(tr['hata.audit_too_many_rows']).toContain(`${DENETIM_CSV_SATIR.toLocaleString('tr-TR')}’den`);
    expect(en['hata.audit_too_many_rows']).toContain(DENETIM_CSV_SATIR.toLocaleString('en-US'));
  });

  it('sıfır ya da boş dönem zaman koşulunu düşürmez: bütün kayıt inmez', async () => {
    const tumu = (await csv('patron', `from=${T0 - 400 * 86_400_000}&to=${T0 - 400 * 86_400_000 + 92 * 86_400_000}`)).satirlar;
    for (const q of ['from=0&to=0', 'from=&to=']) {
      const r = await csv('patron', q);
      expect(r.status, q).toBe(200);
      expect(r.satirlar, q).toEqual(tumu.slice(0, 1));
    }
  });

  it('satır sınırı aşılınca açık hata; sınırda dosya iner', async () => {
    const { DENETIM_CSV_SATIR } = await import('../server/routes/admin');
    const { db, schema } = await import('../server/db/client');
    const { and, eq, gte } = await import('drizzle-orm');
    const t = GUN('2026-08-01');
    const parti = 200;
    for (let i = 0; i <= DENETIM_CSV_SATIR; i += parti) {
      const n = Math.min(parti, DENETIM_CSV_SATIR + 1 - i);
      if (n <= 0) break;
      db.insert(schema.auditLog)
        .values(Array.from({ length: n }, (_, j) => ({ at: t + i + j, action: 'test.toplu', severity: 'info' as const, message: 'toplu' })))
        .run();
    }
    const q = `from=${t}&to=${t + 86_400_000}`;
    const fazla = await h.call<{ code: string; error: string }>('patron', 'GET', `/admin/audit.csv?${q}`);
    expect([fazla.status, fazla.json.code, fazla.json.error]).toEqual([422, 'audit_too_many_rows', tr['hata.audit_too_many_rows']]);
    // Biri silinince tam sınır: dosya iner, satır kesilmez
    db.delete(schema.auditLog).where(and(eq(schema.auditLog.action, 'test.toplu'), eq(schema.auditLog.at, t))).run();
    const tam = await csv('patron', q);
    expect(tam.status).toBe(200);
    expect(tam.satirlar).toHaveLength(DENETIM_CSV_SATIR + 1);
    db.delete(schema.auditLog).where(and(eq(schema.auditLog.action, 'test.toplu'), gte(schema.auditLog.at, t))).run();
  }, 120_000);
});

describe('adlar (saf)', () => {
  it('eylemin adı ekrandakiyle aynı kural: geri alma türden, kod, önek, yoksa boş; iki dilde', () => {
    const sayfa = read('src/pages/admin/AuditAdmin.tsx');
    const liste = (ad: string) => {
      const i = sayfa.indexOf(`const ${ad}`);
      const govde = sayfa.slice(i, sayfa.indexOf('};', i));
      return Object.fromEntries([...govde.matchAll(/^\s*'?([\w.-]+)'?: (['"])(.*?)\2,?/gm)].map((m) => [m[1], m[3]]));
    };
    const eylem = liste('ACTION_LABEL');
    expect(Object.keys(eylem).length).toBeGreaterThan(100);
    for (const [kod, ad] of Object.entries(eylem)) expect(denetimEylemAdi({ action: kod }, 'tr'), kod).toBe(kod === 'item.uncomp' ? 'İkramı geri alma' : ad);
    expect(denetimEylemAdi({ action: 'item.uncomp', data: { kind: 'odenmez' } }, 'tr')).toBe('Ödenmezi geri alma');
    expect(denetimEylemAdi({ action: 'item.uncomp', data: { kind: 'zayi' } }, 'en')).toBe('Write-off undone');
    expect(denetimEylemAdi({ action: 'item.uncomp', data: { kind: 'baska' } }, 'tr')).toBe('İkramı geri alma');
    expect(denetimEylemAdi({ action: 'order.yeni_bir_sey' }, 'tr')).toBe('Adisyon');
    expect(denetimEylemAdi({ action: 'order.cancel' }, 'en')).toBe('Sale cancelled');
    expect(denetimEylemAdi({ action: 'foo.bar' }, 'tr')).toBe('');
    expect(denetimEylemAdi({ action: 'constructor' }, 'tr')).toBe('');
    expect(denetimEylemAdi({ action: 'item.zayi', data: null }, 'tr')).toBe('Zayi');
  });

  it('ayar kaydının iletisi: eski kod adları Türkçe adına, yeni kayıt olduğu gibi; başka ileti null', () => {
    expect(ayarIletisi('Patron ayarları değiştirdi: businessName, Fiş altı')).toEqual({ bas: 'Patron ayarları değiştirdi', adlar: [settingLabel('businessName'), 'Fiş altı'] });
    expect(ayarIletisiTam('Patron ayarları değiştirdi: ')).toBe('Patron ayarları değiştirdi');
    expect(ayarIletisiTam('Patron menüyü değiştirdi')).toBeNull();
  });
});

describe('ekran', () => {
  const kayit = (i: number, over: Partial<Row> = {}): Row => ({ id: 1000 - i, at: T0 - i * 60_000, action: 'order.cancel', severity: 'info', message: `Kayıt ${i}`, userName: 'Kasa', approverName: null, data: null, ...over });

  async function ciz(pages: Row[][], key: unknown[] = ['admin', 'audit', 'liste', null, null]) {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { default: AuditAdmin } = (await import(/* @vite-ignore */ join(kok, 'src/pages/admin/AuditAdmin.tsx'))) as { default: FC };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(key, { pages, pageParams: pages.map((_, i) => (i ? `x-${i}` : null)) });
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(AuditAdmin)));
  }

  it("İngilizcede kaydın cümlesi sözlükten: ayar listesi kısalır, tamamı ipucunda; Türkçede kaydın kendisi", async () => {
    const satirlar = [
      kayit(1, { action: 'settings.update', userName: 'Amina Kaya', message: 'Amina Kaya ayarları değiştirdi: Fiş altı, Hızlı nakit, Adres, Telefon, İşletme adı' }),
      kayit(2, { action: 'item.void', userName: 'Amina Kaya', message: 'Amina Kaya #12 adisyonda 2× Mavi Havlu iptal etti (KSh 3,780, Yanlış giriş)' }),
      kayit(3, { message: 'Tanınmayan eski bir cümle' }),
    ];
    etkinDiliKur('en');
    const { useDil } = (await import(/* @vite-ignore */ join(kok, 'src/lib/dil.ts'))) as { useDil: { setState: (s: { dil: string }) => void } };
    useDil.setState({ dil: 'en' });
    const ing = await ciz([satirlar]);
    useDil.setState({ dil: 'tr' });
    etkinDiliKur('tr');
    const tur = await ciz([satirlar]);
    expect(ing).toContain('title="Amina Kaya changed the settings: Receipt footer, Quick cash, Address, Phone, Business name"');
    expect(ing).toContain('>Amina Kaya changed the settings: Receipt footer, Quick cash, Address and 2 more settings<');
    expect(ing).toContain('Amina Kaya voided 2× Mavi Havlu on #12 (KSh 3,780, Entered by mistake)');
    expect(ing).toContain('Tanınmayan eski bir cümle');
    expect(tur).toContain('Fiş altı, Hızlı nakit, Adres ve 2 ayar daha<');
    expect(tur).toContain('Yanlış giriş)');
  });

  it('dönem seçimi (son kayıtlar ilk ve seçili, Raporlar\'ın dönemleri), CSV indir; 300\'den fazlası gelince "Daha eski kayıtlar"', async () => {
    etkinDiliKur('tr');
    const tam = await ciz([Array.from({ length: 301 }, (_, i) => kayit(i))]);
    expect(tam).toContain('aria-label="Dönem"');
    for (const ad of ['Son kayıtlar', 'Bugün', 'Dün', 'Bu hafta', 'Geçen hafta', 'Bu ay', 'Geçen ay', 'Tarih seç']) expect(tam, ad).toContain(`>${ad}<`);
    expect(tam).toMatch(/role="radio" aria-checked="true"[^>]*>Son kayıtlar</);
    expect(tam).toContain('CSV indir');
    expect(tam).toContain('Daha eski kayıtlar');
    // Fazla istenen bir kayıt gösterilmez: sekmedeki sayı 300
    expect(tam).toMatch(/Tümü<\/span><span[^>]*>300</);
    expect(tam).toContain('Kayıt 299');
    expect(tam).not.toContain('Kayıt 300<');
    expect(tam).toContain('İptal, ikram, indirim, kasa hareketi, gün sonu ve ayar izi');
    expect(tam).not.toContain('son 300 kayıt');
    // Son sayfa: düğme yok
    const az = await ciz([Array.from({ length: 12 }, (_, i) => kayit(i))]);
    expect(az).not.toContain('Daha eski kayıtlar');
    expect(az).toContain('CSV indir');
  });

  it('boş liste: CSV düğmesi yok, bugünkü boş durum', async () => {
    const bos = await ciz([[]]);
    expect(bos).not.toContain('CSV indir');
    expect(bos).toContain(tr['denetim.bos']);
  });

  it('İngilizce ekran: dönemler ve düğmeler sözlükten', async () => {
    const { useDil } = await import(/* @vite-ignore */ join(kok, 'src/lib/dil.ts'));
    etkinDiliKur('en');
    (useDil as { setState: (s: { dil: string }) => void }).setState({ dil: 'en' });
    try {
      const html = await ciz([Array.from({ length: 301 }, (_, i) => kayit(i))]);
      for (const ad of [en['denetim.son'], en['denetim.csvIndir'], en['denetim.dahaEski'], en['rapor.donem.ozel']]) expect(html, ad).toContain(ad);
    } finally {
      etkinDiliKur('tr');
      (useDil as { setState: (s: { dil: string }) => void }).setState({ dil: 'tr' });
    }
  });

  it('sözlük: yeni anahtarların İngilizcesi var; boş sekme notu yüklenen kayıt sayısıyla', () => {
    for (const k of Object.keys(tr).filter((x) => x.startsWith('denetim.csv') || ['denetim.son', 'denetim.dahaEski', 'denetim.dahaEskiAlinamadi', 'denetim.csvIndir', 'denetim.donemBos', 'denetim.donemBosNot', 'denetim.bilgi', 'denetim.donemdeDusmedi'].includes(x))) {
      expect(en[k as keyof typeof en], k).toBeTruthy();
    }
    expect(tr['denetim.dusmedi']).toBe('Son {sayi} kayıtta {tur} düşmedi');
  });
});

describe('ekranın "Son kayıtlar" CSV dönemi (saf)', () => {
  it('bitiş en yeni kayıttan önce olmaz; 92 günü aşan yüklenenler son 92 güne kırpılır', async () => {
    const { denetimCsvAraligi, DENETIM_CSV_GUN } = await import('../shared/report-csv');
    const G = 86_400_000;
    expect(denetimCsvAraligi(T0, T0 - 5 * G, T0 + 60_000)).toEqual({ from: T0 - 5 * G, to: T0 + 60_000, kirpildi: false });
    // Tabletin saati kasadan geride: en yeni kayıt dosyaya girer
    expect(denetimCsvAraligi(T0, T0 - 5 * G, T0 - 3_600_000)).toEqual({ from: T0 - 5 * G, to: T0, kirpildi: false });
    const r = denetimCsvAraligi(T0, T0 - 200 * G, T0);
    expect(r).toEqual({ from: T0 - DENETIM_CSV_GUN * G, to: T0, kirpildi: true });
    // Kırpılan dönem sunucunun sınırında kalır
    expect(r.to - r.from).toBeLessThanOrEqual(DENETIM_CSV_GUN * G);
    expect(tr['denetim.csvKirpildi']).toContain('{gun}');
    expect(en['denetim.csvKirpildi']).toContain('{gun}');
  });
});

describe('Kenya profili (başka para birimli şube): CSV şubenin biçiminde ve dilinde', () => {
  it('virgül ayraç, "2026-11-02 09:00", İngilizce başlık ve adlar; tanınmayan ileti olduğu gibi', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] }, ozellikler: ['barkod'] };
    expect(profilHaber(KE)).toBe('uygulandi');
    const r = await h.call<string>('patron', 'GET', `/admin/audit.csv?from=${GUN('2026-11-02')}&to=${GUN('2026-11-03') - 1}&severity=alarm`);
    expect(r.status).toBe(200);
    const satir = r.json.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(satir[0]).toBe('Date,Severity,Action,Person,Approved by,Message');
    expect(satir[1]).toBe('2026-11-02 09:00,Alarm,Sale cancelled,Patron,Müdür,Patron 12 numaralı adisyonu iptal etti');
    // Bütün hücreler indirenin dilinde: tanınan cümle, ayar adları ve onay; Türkçe seçilirse kaydın kendisi, biçim şubenin
    const adres = `/admin/audit.csv?from=${GUN('2026-11-02')}&to=${GUN('2026-11-03') - 1}`;
    const ingilizce = (await h.call<string>('patron', 'GET', `${adres}&dil=en`)).json;
    expect(ingilizce).toContain('2026-11-02 09:06,Info,Settings change,Patron,,"Patron changed the settings: Business name, Receipt footer"');
    const turkce = (await h.call<string>('patron', 'GET', `${adres}&dil=tr`)).json;
    expect(turkce).toContain('2026-11-02 09:00,Alarm,Adisyon iptali,Patron,Müdür,Patron 12 numaralı adisyonu iptal etti');
    expect(turkce).toContain('"Patron ayarları değiştirdi: İşletme adı, Fiş altı"');
    expect(turkce.split('\r\n')).toHaveLength(ingilizce.split('\r\n').length);
    // Aralık hatası şubenin dilinde sözlük anahtarıyla gelir
    const uzun = await h.call<{ code: string; anahtar?: string }>('patron', 'GET', `/admin/audit.csv?from=0&to=${100 * 86_400_000}`);
    expect([uzun.status, uzun.json.code, uzun.json.anahtar]).toEqual([422, 'audit_range_too_long', 'hata.audit_range_too_long']);
  });
});
