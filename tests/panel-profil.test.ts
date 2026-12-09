import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Şube profili (KP-4; docs/03-ENTEGRASYON.md §4i): Asil yönetim panelinin `profil` nesnesi okunur, `sync_state`'te
 * (`panel.profil`) saklanır, gün kapalıyken uygulanır, ülke, para birimi ve iş türü gerçek kullanım başlayınca kilitlenir,
 * açılış verisine yalnız varsayılan değilse girer. Alan gelmeyen kasada hiçbir şey değişmez; bağlantı kaldırılınca düşmez.
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: 'https://ladmin.laffogato.net', lafmaliyetToken: 'l'.repeat(40) });
});
afterAll(() => h.cleanup());

const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod', 'stok'] };
/** Profili bir kez düzenlenmiş şube varsayılana dönünce panelin açıkça gönderdiği profil (kafenin özellik kümesiyle) */
const ACIK_VARSAYILAN = { v: 1, ulke: 'TR', isTuru: 'kafe', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['garson', 'masa', 'mutfak'] };
const answer = (extra: Record<string, unknown> = {}) => ({ ok: true, surum: 'abcdef0123456789', ...extra });
const reply = (status: number, json: unknown) => (async () => ({ status, json })) as never;
async function pull(json: unknown, status = 200) {
  const { pullConnections } = await import('../server/sync/baglanti-dagitim');
  return pullConnections({ fetchImpl: reply(status, json) });
}
async function kayit() {
  const { getSyncState } = await import('../server/lib/settings');
  return getSyncState<Record<string, unknown>>('panel.profil');
}
const profil = async () => (await import('../server/lib/profil')).kasaProfili();
const boot = async () => h.ok<Record<string, unknown>>('kasa', 'GET', '/bootstrap');
async function denetim(action: string) {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return db.select().from(schema.auditLog).where(eq(schema.auditLog.action, action)).all();
}

/** Gövde süresince yayılan olaylar (yayın yalnız işlem bittikten sonra, eşzamanlı) */
async function olaylar(govde: () => Promise<void>) {
  const { bus } = await import('../server/lib/events');
  const gelen: { topic: string; kind: string }[] = [];
  const dinle = (e: { topic: string; kind: string }) => gelen.push(e);
  bus.on('event', dinle);
  try {
    await govde();
  } finally {
    bus.off('event', dinle);
  }
  return gelen;
}

/** Günü açar; bugünün gün sonu alındıysa o deneme günü yeniden açık sayılır (aynı gün ikinci açılış reddedilir) */
async function gunAc() {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const kapali = db.select().from(schema.businessDays).where(eq(schema.businessDays.trainingDay, true)).all().find((d) => d.closedAt);
  if (kapali) db.update(schema.businessDays).set({ closedAt: null }).where(eq(schema.businessDays.id, kapali.id)).run();
  else await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
}

describe('okuyucu (saf)', () => {
  it('alan yok, nesne değil, tanınmayan ya da eksik değer, bozuk vergi', async () => {
    const { profilOku } = await import('@shared/profil');
    expect(profilOku(undefined)).toEqual({ durum: 'yok' });
    for (const ham of [null, 'KE', 5, [], true]) expect(profilOku(ham).durum).toBe('gecersiz');
    expect(profilOku({ ...KE, v: 0 }).durum).toBe('gecersiz');
    expect(profilOku({ ...KE, v: '1' }).durum).toBe('gecersiz');
    expect(profilOku({ ...KE, ulke: 'US' })).toEqual({ durum: 'gecersiz', neden: 'ülke tanınmıyor' });
    expect(profilOku({ ...KE, isTuru: 'restoran' })).toEqual({ durum: 'gecersiz', neden: 'iş türü tanınmıyor' });
    expect(profilOku({ ...KE, paraBirimi: 'USD' })).toEqual({ durum: 'gecersiz', neden: 'para birimi tanınmıyor' });
    expect(profilOku({ ...KE, dil: 'sw' })).toEqual({ durum: 'gecersiz', neden: 'dil tanınmıyor' });
    const { dil: _d, ...dilsiz } = KE;
    expect(profilOku(dilsiz).durum).toBe('gecersiz');
    expect(profilOku({ ...KE, vergi: { varsayilan: 'X', kodlar: KE.vergi.kodlar } }).durum).toBe('gecersiz');
    expect(profilOku({ ...KE, vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 160 }] } }).durum).toBe('gecersiz');
    expect(profilOku({ ...KE, vergi: { varsayilan: 'B', kodlar: [] } }).durum).toBe('gecersiz');
    expect(profilOku({ ...KE, vergi: 'B' }).durum).toBe('gecersiz');
  });

  it('geçerli profil; büyük sürümde bilinen alanlar; olağan yerel ve kesir; sektör yalnız perakendede', async () => {
    const { profilOku, varsayilanProfilMi, VARSAYILAN_PROFIL } = await import('@shared/profil');
    expect(profilOku(KE)).toEqual({ durum: 'gecerli', profil: KE });
    const ileri = profilOku({ ...KE, v: 7, yeniAlan: { x: 1 }, vergiBildirimi: 'etims' });
    expect(ileri).toEqual({ durum: 'gecerli', profil: KE });
    const r = profilOku({ v: 1, ulke: 'KE', isTuru: 'kafe', sektor: 'ev_yasam', paraBirimi: 'KES', dil: 'en', yerel: 'çöp', kesir: 9, ozellikler: ['barkod', 'barkod', 5, 'Kötü Ad'] });
    expect(r).toEqual({ durum: 'gecerli', profil: { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', ozellikler: ['barkod'] } });
    const tr = profilOku({ v: 1, ulke: 'TR', isTuru: 'kafe', paraBirimi: 'TRY', dil: 'tr' });
    expect(tr).toEqual({ durum: 'gecerli', profil: VARSAYILAN_PROFIL });
    expect(varsayilanProfilMi(VARSAYILAN_PROFIL)).toBe(true);
    if (tr.durum === 'gecerli') expect(varsayilanProfilMi(tr.profil)).toBe(true);
    const en = profilOku({ v: 1, ulke: 'TR', isTuru: 'kafe', paraBirimi: 'TRY', dil: 'en' });
    if (en.durum === 'gecerli') expect(varsayilanProfilMi(en.profil)).toBe(false);
    // Açık varsayılan (kafenin özellik kümesiyle) alanı hiç gelmeyen kasanın profiline indirgenir
    expect(profilOku(ACIK_VARSAYILAN)).toEqual({ durum: 'gecerli', profil: VARSAYILAN_PROFIL });
    // Varsayılanın dışındaki bir alan indirgemeyi bozar
    for (const fark of [{ kesir: 0 }, { yerel: 'en-GB' }, { vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 10 }] } }]) {
      const r2 = profilOku({ ...ACIK_VARSAYILAN, ...fark });
      expect(r2.durum === 'gecerli' && varsayilanProfilMi(r2.profil)).toBe(false);
    }
  });

  it('kurulum yanıtı profili yalnız alan varken taşır', async () => {
    const { readRedeemAnswer } = await import('../server/sync/kurulum-kodu');
    const temel = { ok: true, sube: { id: 'kenya', ad: 'Nairobi' } };
    expect(readRedeemAnswer(temel)).not.toHaveProperty('profil');
    expect(readRedeemAnswer({ ...temel, profil: KE })).toMatchObject({ profil: KE });
  });
});

describe('kasada', () => {
  it('alan yokken hiçbir şey değişmez: kayıt yok, açılış verisinde alan yok', async () => {
    await pull(answer());
    await pull(answer({ profil: { v: 1, ulke: 'TR', isTuru: 'kafe', paraBirimi: 'TRY', dil: 'tr' } }));
    await pull({ ok: false, profil: KE });
    await pull(answer({ profil: KE }), 500);
    expect(await kayit()).toBeNull();
    expect(await boot()).not.toHaveProperty('profil');
    const { VARSAYILAN_PROFIL } = await import('@shared/profil');
    expect(await profil()).toEqual(VARSAYILAN_PROFIL);
  });

  it('hiç profil uygulanmamış kasaya açık varsayılan gelince görünür değişiklik, denetim kaydı ve yayın olmaz', async () => {
    const { profilKurulumdan, profilYanittanHaber } = await import('../server/sync/panel-profil');
    const { VARSAYILAN_PROFIL } = await import('@shared/profil');
    const gelen = await olaylar(async () => {
      expect(profilYanittanHaber(answer({ profil: ACIK_VARSAYILAN }))).toBe('ayni');
      await pull(answer({ profil: ACIK_VARSAYILAN }));
      expect(profilKurulumdan({ profil: ACIK_VARSAYILAN }, false)).toBe('ayni');
      expect(profilKurulumdan({ profil: ACIK_VARSAYILAN }, true)).toBe('ayni');
    });
    expect(gelen.filter((e) => e.topic === 'settings' || e.kind.startsWith('profil.'))).toEqual([]);
    expect(await kayit()).toBeNull();
    expect(await boot()).not.toHaveProperty('profil');
    expect(await profil()).toEqual(VARSAYILAN_PROFIL);
    for (const a of ['profil.uygulandi', 'profil.kilitli', 'profil.gecersiz']) expect(await denetim(a)).toHaveLength(0);
  });

  it('gün kapalıyken hemen uygulanır ve açılış verisine girer', async () => {
    const { profilYanittanHaber } = await import('../server/sync/panel-profil');
    expect(profilYanittanHaber(answer({ profil: KE }))).toBe('uygulandi');
    expect(await profil()).toEqual(KE);
    expect((await boot()).profil).toEqual(KE);
    expect(await denetim('profil.uygulandi')).toHaveLength(1);
    // Aynı profil yeniden gelince bir şey yazılmaz
    expect(profilYanittanHaber(answer({ profil: KE }))).toBe('ayni');
    expect(await denetim('profil.uygulandi')).toHaveLength(1);
  });

  it('alan gelmeyince ve bağlantı kaldırılınca düşmez', async () => {
    await pull(answer());
    expect(await profil()).toEqual(KE);
    const { env } = await import('../server/env');
    const eski = { lafmaliyetUrl: env.lafmaliyetUrl, lafmaliyetToken: env.lafmaliyetToken };
    Object.assign(env, { lafmaliyetUrl: '', lafmaliyetToken: '' });
    try {
      expect(await profil()).toEqual(KE);
      expect((await boot()).profil).toEqual(KE);
    } finally {
      Object.assign(env, eski);
    }
  });

  it('geçersiz profil uygulanmaz, eldeki korunur, uyarı bir kez yazılır', async () => {
    await pull(answer({ profil: { ...KE, paraBirimi: 'USD' } }));
    await pull(answer({ profil: { ...KE, paraBirimi: 'USD' } }));
    expect(await profil()).toEqual(KE);
    const u = await denetim('profil.gecersiz');
    expect(u).toHaveLength(1);
    expect(u[0]).toMatchObject({ severity: 'uyari' });
  });

  it('gün açıkken bekler, gün kapanınca uygulanır; eğitim günü kilitlemez', async () => {
    const { applyPendingProfil, gercekKullanim } = await import('../server/sync/panel-profil');
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const o = await h.ok<{ id: string }>('kasa', 'POST', '/orders', { type: 'tezgah' });
    // Deneme modunda açılan adisyon gerçek kullanım sayılmaz
    expect(gercekKullanim()).toBe(false);
    const TR_EN = { v: 1, ulke: 'TR', isTuru: 'kafe', paraBirimi: 'TRY', dil: 'en' };
    await pull(answer({ profil: TR_EN }));
    expect(await profil()).toEqual(KE);
    expect((await kayit())?.bekleyen).toMatchObject(TR_EN);
    expect(applyPendingProfil()).toBe(false);
    db.delete(schema.orders).where(eq(schema.orders.id, o.id)).run();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    expect(gercekKullanim()).toBe(false);
    expect(applyPendingProfil()).toBe(true);
    expect(await profil()).toMatchObject({ ...TR_EN, yerel: 'tr-TR', kesir: 2 });
    expect((await kayit())?.bekleyen).toBeNull();
    // Gün kapalıyken KE'ye dönüş de hemen uygulanır (gerçek gün yok)
    await pull(answer({ profil: KE }));
    expect(await profil()).toEqual(KE);
  });

  it('gün açıkken istenip geri alınan profil gün kapanınca uygulanmaz (geçerli yanıtta alan yok)', async () => {
    const { applyPendingProfil } = await import('../server/sync/panel-profil');
    await gunAc();
    const KE_TR = { ...KE, dil: 'tr' };
    await pull(answer({ profil: KE_TR }));
    expect((await kayit())?.bekleyen).toMatchObject(KE_TR);
    // Geçersiz yanıt bekleyene dokunmaz
    await pull({ ok: false });
    expect((await kayit())?.bekleyen).toMatchObject(KE_TR);
    // Panel geri aldı: alan yok; bekleyen düşer, uygulanan değişmez
    await pull(answer());
    expect((await kayit())?.bekleyen).toBeNull();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    expect(applyPendingProfil()).toBe(false);
    expect(await profil()).toEqual(KE);
  });

  it('gün kapanış olayı bekleyen profili kendiliğinden uygular', async () => {
    const { bus } = await import('../server/lib/events');
    const { onJobEvent } = await import('../server/jobs');
    await gunAc();
    const KE_TR = { ...KE, dil: 'tr' };
    await pull(answer({ profil: KE_TR }));
    expect(await profil()).toEqual(KE);
    bus.on('event', onJobEvent);
    try {
      await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
      for (let i = 0; i < 400 && (await kayit())?.bekleyen; i++) await new Promise((res) => setTimeout(res, 10));
    } finally {
      bus.off('event', onJobEvent);
    }
    expect(await profil()).toEqual(KE_TR);
    expect((await kayit())?.bekleyen).toBeNull();
    await pull(answer({ profil: KE }));
    expect(await profil()).toEqual(KE);
  });

  it('kurulum başka şubeye geçirince alansız yanıt yeni şubenin varsayılan profilidir', async () => {
    const { kurulumuUygula, readRedeemAnswer } = await import('../server/sync/kurulum-kodu');
    const { VARSAYILAN_PROFIL } = await import('@shared/profil');
    const { getSettings } = await import('../server/lib/settings');
    kurulumuUygula(readRedeemAnswer({ ok: true, sube: { id: 'nairobi', ad: 'Nairobi' }, profil: KE })!, Date.now());
    expect(await profil()).toEqual(KE);
    // Aynı şubenin alansız yanıtı uygulanana dokunmaz
    kurulumuUygula(readRedeemAnswer({ ok: true, sube: { id: 'nairobi', ad: 'Nairobi' } })!, Date.now());
    expect(await profil()).toEqual(KE);
    kurulumuUygula(readRedeemAnswer({ ok: true, sube: { id: 'tuzla', ad: 'Tuzla' } })!, Date.now());
    expect(getSettings().branchId).toBe('tuzla');
    expect(await profil()).toEqual(VARSAYILAN_PROFIL);
    expect(await boot()).not.toHaveProperty('profil');
    // Gün açıkken geçiş bekler; varsayılan bekleyen bağlantı sorusundaki alansız yanıtla düşmez, gün kapanınca uygulanır
    kurulumuUygula(readRedeemAnswer({ ok: true, sube: { id: 'nairobi', ad: 'Nairobi' }, profil: KE })!, Date.now());
    await gunAc();
    kurulumuUygula(readRedeemAnswer({ ok: true, sube: { id: 'tuzla', ad: 'Tuzla' } })!, Date.now());
    expect(await profil()).toEqual(KE);
    await pull(answer());
    expect((await kayit())?.bekleyen).toMatchObject({ ulke: 'TR', paraBirimi: 'TRY' });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    const { applyPendingProfil } = await import('../server/sync/panel-profil');
    expect(applyPendingProfil()).toBe(true);
    expect(await profil()).toEqual(VARSAYILAN_PROFIL);
    await pull(answer({ profil: KE }));
    expect(await profil()).toEqual(KE);
  });

  it('varsayılana dönen şubenin açık profili gün kapalıyken hemen, açıkken gün kapanınca uygulanır', async () => {
    const { applyPendingProfil, gercekKullanim, profilYanittanHaber } = await import('../server/sync/panel-profil');
    const { VARSAYILAN_PROFIL } = await import('@shared/profil');
    expect(gercekKullanim()).toBe(false);
    const TR_EN = { v: 1, ulke: 'TR', isTuru: 'kafe', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'en', ozellikler: ['garson'] };
    expect(profilYanittanHaber(answer({ profil: TR_EN }))).toBe('uygulandi');
    expect((await boot()).profil).toEqual(TR_EN);
    // Gün kapalı: hemen; kayıt boşalır, açılış verisinde alan kalmaz, ekranlara ayar yayını gider
    const n = (await denetim('profil.uygulandi')).length;
    const gelen = await olaylar(async () => {
      expect(profilYanittanHaber(answer({ profil: ACIK_VARSAYILAN }))).toBe('uygulandi');
    });
    expect(gelen.some((e) => e.topic === 'settings' && e.kind === 'settings.updated')).toBe(true);
    expect(await profil()).toEqual(VARSAYILAN_PROFIL);
    expect((await kayit())?.uygulanan).toBeNull();
    expect(await boot()).not.toHaveProperty('profil');
    expect(await denetim('profil.uygulandi')).toHaveLength(n + 1);
    // Yeniden gelince bir şey yazılmaz
    expect(profilYanittanHaber(answer({ profil: ACIK_VARSAYILAN }))).toBe('ayni');
    expect(await denetim('profil.uygulandi')).toHaveLength(n + 1);

    // Gün açık: bekler; alansız yanıt varsayılan bekleyeni düşürmez; gün kapanınca uygulanır
    expect(profilYanittanHaber(answer({ profil: TR_EN }))).toBe('uygulandi');
    await gunAc();
    expect(profilYanittanHaber(answer({ profil: ACIK_VARSAYILAN }))).toBe('bekliyor');
    expect(await profil()).toEqual(TR_EN);
    expect((await boot()).profil).toEqual(TR_EN);
    await pull(answer());
    expect((await kayit())?.bekleyen).toEqual(VARSAYILAN_PROFIL);
    expect(applyPendingProfil()).toBe(false);
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    expect(applyPendingProfil()).toBe(true);
    expect(await profil()).toEqual(VARSAYILAN_PROFIL);
    expect(await kayit()).toMatchObject({ uygulanan: null, bekleyen: null });
    expect(await boot()).not.toHaveProperty('profil');
    // Sonraki testler için KE'ye dönülür (gerçek gün yok, kilit yok)
    await pull(answer({ profil: KE }));
    expect(await profil()).toEqual(KE);
  });

  it('gerçek kullanımda ülke, para birimi ve iş türü kilitli; dil, vergi ve özellikler değil', async () => {
    const { db, schema } = await import('../server/db/client');
    const { gercekKullanim } = await import('../server/sync/panel-profil');
    db.insert(schema.businessDays).values({ id: 'gercek-gun', date: '2020-01-01', zNo: 9001, openedAt: 1, closedAt: 2, trainingDay: false }).run();
    expect(gercekKullanim()).toBe(true);
    const TR = { ...KE, ulke: 'TR', paraBirimi: 'TRY', isTuru: 'kafe', vergi: undefined };
    await pull(answer({ profil: TR }));
    await pull(answer({ profil: TR }));
    expect(await profil()).toEqual(KE);
    const k = await denetim('profil.kilitli');
    expect(k).toHaveLength(1);
    expect(k[0]).toMatchObject({ severity: 'uyari' });
    expect(k[0]!.message).toContain('ulke: KE → TR');
    // Kilitlenmeyen alanlar geçer
    const yeni = { ...KE, dil: 'tr', ozellikler: ['barkod'], vergi: { varsayilan: 'C', kodlar: KE.vergi.kodlar } };
    await pull(answer({ profil: yeni }));
    expect(await profil()).toEqual(yeni);
  });

  it('kurulum yanıtındaki profil de okunur (şube kilitli değilken)', async () => {
    const { kurulumuUygula, readRedeemAnswer } = await import('../server/sync/kurulum-kodu');
    const a = readRedeemAnswer({ ok: true, sube: { id: 'marina', ad: 'Marina' }, profil: { ...KE, dil: 'en', ozellikler: [] } })!;
    kurulumuUygula(a, Date.now());
    expect(await profil()).toMatchObject({ dil: 'en', ozellikler: [] });
  });

  it('gerçek kullanımda başka şubeye geçen kasada varsayılana dönüş de kilitli', async () => {
    const { kurulumuUygula, readRedeemAnswer } = await import('../server/sync/kurulum-kodu');
    const once = await profil();
    expect(once.ulke).toBe('KE');
    const n = (await denetim('profil.kilitli')).length;
    kurulumuUygula(readRedeemAnswer({ ok: true, sube: { id: 'tuzla', ad: 'Tuzla' } })!, Date.now());
    expect(await profil()).toEqual(once);
    const k = await denetim('profil.kilitli');
    expect(k).toHaveLength(n + 1);
    expect(k.at(-1)!.message).toContain('ulke: KE → TR');
  });

  it('gerçek kullanımdaki KE/KES/perakende kasaya açık varsayılan gelince kilitle reddedilir, eldeki korunur', async () => {
    const { gercekKullanim, profilYanittanHaber } = await import('../server/sync/panel-profil');
    expect(gercekKullanim()).toBe(true);
    const eldeki = await profil();
    expect(eldeki).toMatchObject({ ulke: 'KE', paraBirimi: 'KES', isTuru: 'perakende' });
    // Önceki uyarı (şube geçişinin varsayılana dönüşü) düzelmiş sayılsın: eldekiyle aynı profil uyarıyı temizler
    expect(profilYanittanHaber(answer({ profil: eldeki }))).toBe('ayni');
    const n = (await denetim('profil.kilitli')).length;
    const gelen = await olaylar(async () => {
      expect(profilYanittanHaber(answer({ profil: ACIK_VARSAYILAN }))).toBe('kilitli');
      await pull(answer({ profil: ACIK_VARSAYILAN }));
    });
    expect(gelen.some((e) => e.topic === 'settings')).toBe(false);
    expect(await profil()).toEqual(eldeki);
    expect((await boot()).profil).toEqual(eldeki);
    expect((await kayit())?.bekleyen).toBeNull();
    const k = await denetim('profil.kilitli');
    expect(k).toHaveLength(n + 1);
    expect(k.at(-1)).toMatchObject({ severity: 'uyari' });
    expect(k.at(-1)!.message).toContain('ulke: KE → TR');
    expect(k.at(-1)!.message).toContain('paraBirimi: KES → TRY');
    expect(k.at(-1)!.message).toContain('isTuru: perakende → kafe');
  });
});
