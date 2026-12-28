import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { bulutYedegiDurdu } from '../sync/yedek';
import { type NotifySettings, notify, notifySettings, pendingNotices, setNotifySettings } from '../sync/bildirim';
import { tl } from '@shared/money';
import { resendReports } from '../sync/cloud-reports';
import { cloudEnabled } from '../sync/cloud';
import { Effects } from '../lib/effects';
import { licenseNow, merkezLast, merkezSyncState } from '../sync/merkez';
import { z } from 'zod';
import { db, schema } from '../db/client';
import { actorFrom, type AppEnv, type AuthUser, can, patronOnayi, requirePermission, seesCashNumbers } from '../lib/auth';
import { body, HttpError, isoDate, patchOf, query } from '../lib/http';
import { getSyncState, updateSettings } from '../lib/settings';
import { kasadaAcik, profilKapaliHatasi } from '../lib/profil-kapisi';
import { ayarKapisi } from '@shared/profil-ekranlari';
import { okcStatus } from '../okc/service';
import { answerFor, backfillDays, buildDayPayload, lafmaliyetStatus, pullCosts, pushDayNow, salesCsv } from '../sync/lafmaliyet';
import { modposStatus, pullModposNow } from '../sync/modpos';
import { FOTO_GOVDE_MAX, fotoDurumu, fotoGonder } from '../sync/gun-fotografi';
import { bekleyenleriSimdiDene, malzemeListesi, retleriGor, saklananUyari, sonGirisler, stokGirisiYap, stokGirisSemasi, stokGorulduSemasi } from '../sync/stok-girisi';
import { FOTO_METIN } from '@shared/gun-fotografi';
import { OTO_SATIR_EN_COK } from '@shared/menu-ikiz';
import { IKIZ_OTO_YALNIZ_SAHIP } from '@shared/kontrol';
import type { SiteAlertsDTO } from '@shared/site-alerts';
import { requireSiteLinked, siteLinked, siteSigned } from '../sync/laffogato-link';
import { reportRange } from './reports';
import { refreshSiteKaraoke, siteKaraokeOn, siteKaraokeStatus, siteKaraokeView } from '../sync/laffogato-karaoke';
import { onlineAlertsView, onlineStatus, refreshOnlineOrders, setAvailability, setOnlineStage } from '../sync/laffogato-orders';
import { runMenuSync } from '../sync/menu-sync';
import { menuyuYenile } from '../sync/menu-yenile';
import { menuyuSitedenAl, panelGecisiDene, paneleGec, panelMenuDurumu } from '../sync/panel-menu';
import { ikizDene, ikizGeriAl, ikizOtoIptal, ikizOtoOnayla, ikizUygula } from '../sync/menu-ikiz';
import { internetStatus } from '../sync/catch-up';
import { menuStaleError } from '../sync/laffogato-menu';
import { getOpenDay } from '../services/orders';
import { ackTableCall, tableCallsView } from '../sync/table-calls';
import { getSettings } from '../lib/settings';
import { cloudState } from '../sync/cloud';
import { eq } from 'drizzle-orm';
import { PLATFORMS } from '@shared/platforms';
import { liveAdapter } from '../delivery/live';

export const syncRoutes = new Hono<AppEnv>();

/** Dışarıdan sipariş gelen bağlantı var mı: site (imzalı, online sipariş çekimi açık) ya da canlı bir paket platformu */
export function onlineChannelsLinked(): boolean {
  if (siteSigned() && getSettings().onlineOrdersSync) return true;
  return PLATFORMS.some((p) => liveAdapter(p) !== null);
}

/** lafmaliyet'in personel yanıtını (kimlikler, adlar) görür mü: bağlantı ya da personel yöneticisi (§4.8) */
const seesStaffRefs = (user: AuthUser) => can(user, 'senkron.yonet') || can(user, 'personel.yonet');

function panelMenuOrYok() {
  try {
    return panelMenuDurumu();
  } catch (e) {
    console.error('[panel menü] durum okunamadı:', e instanceof Error ? e.message : e);
    return undefined;
  }
}

/**
 * Bağlantı durumu: Entegrasyon, Genel bakış ve menü sayacı okur (giriş yapan herkes). Maliyetin tarihi ve hatası yalnız
 * `rapor.maliyet`'e: personel maliyetin varlığını da görmez
 */
syncRoutes.get('/status', (c) => {
  const s = getSettings();
  const state = getSyncState<{ lastSuccessAt?: number; lastError?: string | null }>('laffogato.menu');
  const day = getOpenDay(db);
  // Gün açıkken menü sessizce bayatladıysa (yoklama çalışmadı, hata da yazılmadı) hata gibi gösterilir: kasa eski fiyattan
  // satmasın diye Entegrasyon "Hata" der, yönetim çubuğu sayar
  const stale = menuStaleError({ linked: siteLinked(), auto: s.menuAutoSync, dayOpenedAt: day ? Math.max(day.openedAt, day.reopenedAt ?? 0) : null, state, now: Date.now() });
  return c.json({
    menu: { linked: siteLinked(), auto: s.menuAutoSync, state: stale ? { ...state, lastError: stale } : state },
    online: onlineStatus(),
    karaoke: siteKaraokeStatus(),
    lafmaliyet: lafmaliyetStatus(can(c.get('user'), 'rapor.maliyet'), seesCashNumbers(c.get('user')), seesStaffRefs(c.get('user'))),
    // ModPOS dönemi (lafmaliyet'ten): kaç gün, hangi aralık, son çekim; tutar yok
    modpos: modposStatus(),
    okc: okcStatus(),
    internet: internetStatus(),
    // `durdu`: Uzaktan kuruluydu ama kullanılabilir anahtarı kalmadı (özet, rapor ve bulut yedeği gitmiyor); yalnız o zaman
    cloud: (({ lastSize: _size, ...cloud }) => ({ ...cloud, ...(bulutYedegiDurdu() ? { durdu: true } : {}) }))(cloudState()),
    // Menünün Asil yönetim panelinden alınması (§4e): kip, panelden gelen ürün sayısı, son eşitleme ve hata. Okunamazsa
    // alan gitmez (kart çizilmez); öteki bağlantıların durumu bundan etkilenmez
    panelMenu: panelMenuOrYok(),
  });
});

/**
 * Merkez lisansı (giriş yapan herkes): kasa şeridi ve Yönetim; Merkez kapalıysa `enabled: false`. Şube kodu ve lisansın
 * son günü Uzaktan › Merkez'den gelir (nabzın yanıtı)
 */
syncRoutes.get('/lisans', (c) => {
  const lic = licenseNow();
  const last = merkezLast();
  return c.json({
    enabled: !!lic,
    ...(lic ?? {}),
    ad: last?.ad ?? null,
    kod: last?.kod ?? null,
    bitis: last?.lisans.durum === 'aktif' ? (last.lisans.bitis ?? null) : null,
    sonGorusme: last?.at ?? null,
    ...(can(c.get('user'), 'senkron.yonet') ? { kurulum: merkezSyncState() } : {}),
  });
});

/** Telefon bildirimleri: ayar (eşikler) ve deneme bildirimi */
syncRoutes.get('/bildirim', (c) => {
  requirePermission(c.get('user'), 'senkron.yonet');
  return c.json({ ready: cloudEnabled(), settings: notifySettings(), pending: pendingNotices() });
});

syncRoutes.put('/bildirim', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  const tlMax = z.number().int().min(0).max(100_000_000);
  const input = await body(c, patchOf(z.object({ enabled: z.boolean(), voidMin: tlMax, compMin: tlMax, cashDiffMin: tlMax, internetMin: z.number().int().min(1).max(24 * 60), pavo: z.boolean(), kapanis: z.boolean() })));
  const patch = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) as Partial<NotifySettings>;
  const old = notifySettings();
  const next = { ...old, ...patch };
  // Bildirim tam da büyük iptali ve kasa farkını patrona haber vermek için: kapatmak ya da eşiği yükseltmek yalnız
  // patronun işi. Müdür eşiği düşürebilir (daha çok bildirim)
  if (weakens(old, next) && user.role !== 'patron') throw new HttpError(403, 'Bildirimi kapatmayı ya da eşiği yükseltmeyi yalnız patron yapar', 'forbidden');
  setNotifySettings(patch);
  const fx = new Effects();
  fx.audit(db, { userId: user.id, action: 'ayar', severity: user.role === 'patron' ? 'info' : 'uyari', message: `Telefon bildirimi ayarları değişti: ${notifyDiff(old, next)}` });
  fx.flush();
  return c.json({ ok: true, settings: notifySettings() });
});

/** Ayar bildirimi azaltıyor mu: kapanıyor, bir eşik yükseliyor, Pavo ya da kapanış saati bildirimi kapanıyor */
function weakens(a: NotifySettings, b: NotifySettings) {
  return (
    (a.enabled && !b.enabled) ||
    b.voidMin > a.voidMin ||
    b.compMin > a.compMin ||
    b.cashDiffMin > a.cashDiffMin ||
    b.internetMin > a.internetMin ||
    (a.pavo && !b.pavo) ||
    (a.kapanis && !b.kapanis)
  );
}

/** Denetim kaydı için değişenler, eskisi → yenisi */
function notifyDiff(a: NotifySettings, b: NotifySettings) {
  const onOff = (v: boolean) => (v ? 'açık' : 'kapalı');
  const parts = [
    a.enabled !== b.enabled && `bildirim ${onOff(a.enabled)} → ${onOff(b.enabled)}`,
    a.voidMin !== b.voidMin && `iptal eşiği ${tl(a.voidMin)} → ${tl(b.voidMin)}`,
    a.compMin !== b.compMin && `ikram eşiği ${tl(a.compMin)} → ${tl(b.compMin)}`,
    a.cashDiffMin !== b.cashDiffMin && `kasa farkı eşiği ${tl(a.cashDiffMin)} → ${tl(b.cashDiffMin)}`,
    a.internetMin !== b.internetMin && `internet ${a.internetMin} → ${b.internetMin} dk`,
    a.pavo !== b.pavo && `Pavo ${onOff(a.pavo)} → ${onOff(b.pavo)}`,
    a.kapanis !== b.kapanis && `kapanış saati ${onOff(a.kapanis)} → ${onOff(b.kapanis)}`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'değişiklik yok';
}

syncRoutes.post('/bildirim/dene', async (c) => {
  requirePermission(c.get('user'), 'senkron.yonet');
  if (!cloudEnabled()) throw new HttpError(409, 'AsilPOS Uzaktan kurulu değil', 'not_configured');
  await notify({ kind: 'deneme', title: 'AsilPOS deneme bildirimi', body: 'Kasadan gönderildi; bu bildirimi görüyorsanız telefon hazır' });
  return c.json({ ok: true, pending: pendingNotices() });
});

/** Uzaktan raporları yeniden gönder: gönderim geçmişi sıfırlanır (denetim kaydına yazılır) */
syncRoutes.post('/cloud-reports/resend', (c) => {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  if (!cloudEnabled()) throw new HttpError(409, 'AsilPOS Uzaktan kurulu değil', 'not_configured');
  resendReports();
  const fx = new Effects();
  fx.audit(db, { userId: user.id, action: 'senkron', message: 'Uzaktan raporlar yeniden gönderiliyor' });
  fx.flush();
  return c.json({ ok: true });
});

/**
 * Durum alanının internet satırı (giriş yapan herkes): "İnternet yok · N kayıt bekliyor", "Bekleyenler gönderildi".
 * `online`: dışarıdan sipariş gelen bağlantı kurulu (site imzalı ve online sipariş çekimi açık ya da bir paket platformu
 * canlı); internet yokken kasada "İnternet yok: online ve paket siparişleri gelmiyor" şeridi bununla çıkar. Eski
 * arayüz alanı tanımaz, yok sayar
 */
syncRoutes.get('/internet', (c) => {
  const s = internetStatus();
  return c.json({ configured: s.configured, state: s.state, pending: s.pending.total, sent: s.sent, online: onlineChannelsLinked() });
});

syncRoutes.put('/settings', async (c) => {
  requirePermission(c.get('user'), 'senkron.yonet');
  const input = await body(c, z.object({ menuAutoSync: z.boolean().optional(), onlineOrdersSync: z.boolean().optional() }));
  // Şube profilinin kapısı (KP-12): mağaza ve yurt dışı kasada site eşitlemesi kapalı. PUT /admin/settings ile aynı kural:
  // etkin değerden farklı değer 403 `profil_kapali`, aynısı yazılmaz (kayıtlı değer yerinde kalır)
  const etkin = getSettings();
  for (const k of ['menuAutoSync', 'onlineOrdersSync'] as const) {
    const kapi = ayarKapisi(k);
    if (input[k] === undefined || !kapi || kasadaAcik(kapi)) continue;
    if (input[k] !== etkin[k]) throw profilKapaliHatasi(kapi);
    delete input[k];
  }
  updateSettings(input);
  return c.json({ ok: true });
});

syncRoutes.post('/menu/preview', async (c) => {
  const user = c.get('user');
  if (!can(user, 'senkron.yonet')) requirePermission(user, 'menu.yonet');
  requireSiteLinked();
  try {
    // Elle: ETag'siz ve zamana bağlı adresle (`&m=`): CDN'in eski kopyası atlanır, sitede az önce açılan ürün de gelir
    return c.json(await runMenuSync({ apply: false, force: true, fresh: String(Date.now()) }));
  } catch (e) {
    throw new HttpError(502, `Site menüsü alınamadı: ${e instanceof Error ? e.message : e}`, 'site_menu');
  }
});

syncRoutes.post('/menu/apply', async (c) => {
  const user = c.get('user');
  if (!can(user, 'senkron.yonet')) requirePermission(user, 'menu.yonet');
  requireSiteLinked();
  try {
    return c.json(await runMenuSync({ apply: true, force: true, fresh: String(Date.now()), userId: user.id, userName: user.name }));
  } catch (e) {
    throw new HttpError(502, `Site menüsü uygulanamadı: ${e instanceof Error ? e.message : e}`, 'site_menu');
  }
});

/**
 * Menünün Asil yönetim paneline geçişi (docs/03-ENTEGRASYON.md §4f): yalnız `senkron.yonet` (patron ve yönetici). Aynı
 * koşullarla kasa gün kapalıyken kendisi de geçer (GEÇ-OTO, `otomatikTur`); bu uçlar elle ve Uzaktan yoludur. "Menüyü
 * panelden almayı dene" (bu uç, PIN istemez) hiçbir ürünü yazmaz, raporu döner; "Menüyü tamamen panelden al" gün kapalıyken, panel
 * istiyorken ve engelleyen satır yokken yedekten sonra tek işlemde geçer (engelleyen varsa 409 `gecis_engelli`, rapor
 * yanıtta); "Menüyü yine siteden al" kasayı hemen geçiş dönemine döndürür (ters etiketleme). Bu ikisi patronun PIN'iyle
 * (`patronOnayi`, sahibin kararı 14 Aralık 2026): PIN denetimi kipin denetiminden önce; denetim kaydında yapan ve onaylayan
 */
syncRoutes.post('/panel-menu/gecis/dene', async (c) => {
  requirePermission(c.get('user'), 'senkron.yonet');
  return c.json(await panelGecisiDene());
});

/** Menünün kaynağını değiştiren isteğin patron onayı; denetim kaydındaki ad: yapan, başkası onayladıysa onaylayan da */
async function menuKaynagiOnayi(c: Context<AppEnv>): Promise<string> {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  const input = await body(c, z.object({ approverPin: z.string().max(12).nullish() }));
  const patron = patronOnayi(actorFrom(c, input.approverPin), 'Menünün kaynağını değiştirmek');
  return patron.id === user.id ? user.name : `${user.name}, onay: ${patron.name}`;
}

syncRoutes.post('/panel-menu/gecis', async (c) => {
  const kim = await menuKaynagiOnayi(c);
  return c.json(await paneleGec({ kim }));
});

syncRoutes.post('/panel-menu/geri', async (c) => {
  const kim = await menuKaynagiOnayi(c);
  return c.json(await menuyuSitedenAl({ kim }));
});

/**
 * Yerel ikizler (MARINA-İKİZ, server/sync/menu-ikiz.ts): kuru çalıştırma hiçbir şey yazmaz; uygulama yalnız gün
 * kapalıyken ve adlı yedekten sonra; geri alma yedekten sonra. AsilPOS Uzaktan'ın `menu.ikiz` komutu bu uçları kullanır
 */
syncRoutes.post('/menu-ikiz/dene', (c) => {
  requirePermission(c.get('user'), 'senkron.yonet');
  return c.json(ikizDene());
});

syncRoutes.post('/menu-ikiz/uygula', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  // `iz`: isteyenin gördüğü listenin parmak izi (Uzaktan); verildiyse son kuru çalıştırmayla aynı olmalı. `secilen`
  // (0.33.1, yalnız ekleme): onay penceresinde görülen notsuz kesin satırlar; yalnız onların o an hâlâ uygun olanları yazılır
  const input = await body(
    c,
    z.object({
      iz: z.string().regex(/^[0-9a-f]{1,20}$/).optional(),
      secilen: z.array(z.string().regex(/^[A-Za-z0-9_:.-]{1,64}$/)).min(1).max(OTO_SATIR_EN_COK).optional(),
    }),
  );
  return c.json(await ikizUygula({ kim: user.name, ...(input.iz ? { iz: input.iz } : {}), ...(input.secilen ? { secilen: input.secilen } : {}) }));
});

syncRoutes.post('/menu-ikiz/geri', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  return c.json(await ikizGeriAl({ kim: user.name }));
});

/**
 * Gün kapalıyken kendiliğinden uygulama onayı (İKİZ-OTO): AsilPOS Uzaktan'da sahip verir (`menu.ikiz` › `oto`; rol kapısı
 * bulutta ve server/sync/kontrol.ts'te). `iz` görülen liste, `secilen` kendiliğinden uygulanacak satırların yerel ürün
 * kimlikleri, `haric` sahibin hariç tuttuğu adlar
 */
syncRoutes.post('/menu-ikiz/oto', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  // Sahibin onayı: kasada patron, Uzaktan'dan sahip (remoteActor: sahip → patron); müdür onay bırakamaz
  if (user.role !== 'patron') throw new HttpError(403, IKIZ_OTO_YALNIZ_SAHIP, 'not_allowed');
  const input = await body(
    c,
    z.object({
      iz: z.string().regex(/^[0-9a-f]{1,20}$/),
      secilen: z.array(z.string().regex(/^[A-Za-z0-9_:.-]{1,64}$/)).min(1).max(OTO_SATIR_EN_COK),
      haric: z.array(z.string().max(80)).max(40).optional(),
    }),
  );
  return c.json(ikizOtoOnayla({ kim: user.name, iz: input.iz, secilen: input.secilen, ...(input.haric ? { haric: input.haric } : {}) }));
});

syncRoutes.post('/menu-ikiz/oto-iptal', (c) => {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  return c.json(ikizOtoIptal({ kim: user.name }));
});

/**
 * "Menüyü yenile" (K8; server/sync/menu-yenile.ts): oturumdaki her kullanıcı (yalnız okur). Önizlemesiz, ETag'siz ve
 * zamana bağlı adresle; geçiş dönemindeyse Asil yönetim panelinden de. Sunucuda en sık 30 sn'de bir (429), gün kapalıyken
 * de çalışır, denetim kaydına yazılır
 */
syncRoutes.post('/menu/refresh', async (c) => {
  const user = c.get('user');
  return c.json(await menuyuYenile({ id: user.id, name: user.name }));
});

/**
 * Sitedeki bugünkü karaoke rezervasyonları (oda kutusu, "Sayacı başlat"): `fresh=1` liste geride kaldıysa önce bir
 * çekim yapar (oda kutusu açılınca), hata eldeki listeyle döner. Bağlantı yoksa `kapali`, istek gitmez
 */
syncRoutes.get('/karaoke', async (c) => {
  const user = c.get('user');
  if (!can(user, 'siparis.al')) requirePermission(user, 'rezervasyon.yonet');
  const fresh = c.req.query('fresh') === '1';
  return c.json(fresh && siteKaraokeOn() ? await refreshSiteKaraoke() : siteKaraokeView());
});

/** Oda kutusundaki "Yenile": en sık 30 sn'de bir gerçek çekim; site ulaşılamazsa 502 */
syncRoutes.post('/karaoke/refresh', async (c) => {
  const user = c.get('user');
  if (!can(user, 'siparis.al')) requirePermission(user, 'rezervasyon.yonet');
  return c.json(await refreshSiteKaraoke({ force: true }));
});

/**
 * Cihazın sesli uyarıları (src/components/SiteInbox.tsx): "yeni" aşamasında bekleyen online siparişler (son 4 saat;
 * planlı sipariş saatine göre) ve açık masa çağrıları (15 dk). Yalnız yerel veritabanı; siteye istek atmaz (listeler var
 * olan sipariş çekiminden gelir, §2.5). Siparişi alan ya da bar ekranı yetkisi. Site bağlantısı yoksa `configured:
 * false` ve boş listeler
 */
syncRoutes.get('/alerts', (c) => {
  const user = c.get('user');
  if (!can(user, 'siparis.al')) requirePermission(user, 'mutfak.ekran');
  return c.json({ configured: siteSigned(), online: onlineAlertsView(), calls: tableCallsView() } satisfies SiteAlertsDTO);
});

/**
 * Masa çağrısına "Gördüm": çağrı sitede yanıtlanır (imzalı `POST /api/panel/calls/ack`, kullanıcı eylemi), denetim
 * kaydına yazılır, bütün cihazlardan düşer. Uyarıyı gören yetki: siparişi alan (garson, kasiyer) ya da bar ekranı. Siteye
 * ulaşılamazsa 502, çağrı açık kalır
 */
syncRoutes.post('/calls/:id/ack', async (c) => {
  const user = c.get('user');
  if (!can(user, 'siparis.al')) requirePermission(user, 'mutfak.ekran');
  return c.json(await ackTableCall(c.req.param('id'), { id: user.id, name: user.name }));
});

syncRoutes.post('/online/refresh', async (c) => {
  requirePermission(c.get('user'), 'siparis.al');
  return c.json(await refreshOnlineOrders());
});

syncRoutes.post('/online/:orderId/stage', async (c) => {
  const user = c.get('user');
  if (!can(user, 'siparis.al')) requirePermission(user, 'mutfak.ekran');
  const input = await body(c, z.object({ action: z.enum(['preparing', 'ready', 'delivered']) }));
  // `kuyrukta`: internet yok, aşama kasada uygulandı, site internet gelince alır (eski arayüz alanı yok sayar)
  const r = await setOnlineStage(c.req.param('orderId'), input.action, user.name);
  return c.json({ ok: true, ...r });
});

/**
 * Tükendi / Satışa aç: kasiyer de yapabilir (müşteri beklerken menü yöneticisi aranmasın). Sitenin kapattığını
 * yalnız menü yetkisi olan açar (Tükendi kilidi, `products.soldOutBy`). İnternet yokken de çalışır: yerelde hemen
 * geçerli, siteye giden kutusundan gider (`site: 'kuyrukta'`, `neden: 'internet' | 'site'`); sitenin açık reddi (4xx)
 * 502, hiçbir şey değişmez
 */
syncRoutes.post('/products/:id/availability', async (c) => {
  const user = c.get('user');
  const manager = can(user, 'menu.yonet');
  if (!manager) requirePermission(user, 'urun.tukendi');
  const input = await body(c, z.object({ active: z.boolean() }));
  return c.json(await setAvailability(c.req.param('id'), input.active, { name: user.name, manager }));
});

/** Raporlar › Aktarım: dönem raporlarla aynı denetlenir (gerçek tarih, en çok 400 gün, varsayılan açık iş günü) */
syncRoutes.get('/lafmaliyet/satislar.csv', (c) => {
  requirePermission(c.get('user'), 'rapor.gor');
  const q = reportRange(c);
  c.header('content-type', 'text/csv; charset=utf-8');
  c.header('content-disposition', `attachment; filename="asilpos-satislar-${q.from}_${q.to}.csv"`);
  return c.body(salesCsv(q.from, q.to));
});

syncRoutes.get('/lafmaliyet/gun/:dayId', (c) => {
  requirePermission(c.get('user'), 'rapor.gor');
  return c.json(buildDayPayload(c.req.param('dayId')));
});

syncRoutes.post('/lafmaliyet/gun/:dayId/push', async (c) => {
  const user = c.get('user');
  if (!can(user, 'kasa.gun')) requirePermission(user, 'senkron.yonet');
  const day = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, c.req.param('dayId'))).get();
  if (!day?.closedAt) throw new HttpError(409, 'Yalnız gün sonu alınmış gün gönderilir', 'day_open');
  const r = await pushDayNow(day.id);
  // Yanıttaki devir (ertesi günün beklenen açılışı) kör kasiyere gitmez
  return c.json({ ...r, answer: answerFor(r.answer, seesCashNumbers(user), seesStaffRefs(user)) });
});

/**
 * Gün sonundan sonra yazarkasa fişinin fotoğrafı (GF1; server/sync/gun-fotografi.ts, docs/03-ENTEGRASYON.md §4.12): kart
 * günün durumunu sorar, kasiyerin seçtiği fotoğraf kasa sunucusundan imzalı olarak Asil yönetim paneline gider. Yetki gün
 * sonunu alanınki (`kasa.gun`; yoksa `senkron.yonet`, "Gönder" gibi). Gövde sınırı yalnız bu yolda 3 MB
 */
const fotoYetkisi = (user: AuthUser) => {
  if (!can(user, 'kasa.gun')) requirePermission(user, 'senkron.yonet');
};

syncRoutes.get('/lafmaliyet/gun/:dayId/fotograf', async (c) => {
  fotoYetkisi(c.get('user'));
  return c.json(await fotoDurumu(c.req.param('dayId')));
});

syncRoutes.post(
  '/lafmaliyet/gun/:dayId/fotograf',
  bodyLimit({ maxSize: FOTO_GOVDE_MAX, onError: (c) => c.json({ error: FOTO_METIN.buyuk, code: 'too_large' }, 413) }),
  async (c) => {
    const user = c.get('user');
    fotoYetkisi(user);
    const input = await body(c, z.object({ gorsel: z.string().min(1) }));
    return c.json(await fotoGonder(c.req.param('dayId'), input, { name: user.name }));
  },
);

/**
 * Yönetim › Entegrasyon › "Geçmiş günleri gönder": aralıktaki gönderilmemiş kapanmış günler kuyruğa (bağlantı
 * sonradan kurulduysa ya da günler gidemediyse). Kurulum modunda 409 `training_mode`
 */
syncRoutes.post('/lafmaliyet/backfill', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  const input = await body(c, z.object({ from: isoDate, to: isoDate }));
  return c.json(backfillDays(input, { id: user.id, name: user.name }));
});

/**
 * Yönetim › Entegrasyon › "ModPOS dönemini çek" (server/sync/modpos.ts): AsilPOS öncesi günler lafmaliyet'ten; kendiliğinden
 * de çekilir (iş günü başına bir, panelin işareti değişince, başarısız denemeden 30 dk sonra). Yalnız `senkron.yonet`
 * (arayüz yetkisizken düğmeyi kapalı gösterir ve nedenini yazar). Son denemeden 5 dakika geçmediyse 429
 */
syncRoutes.post('/lafmaliyet/modpos/pull', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'senkron.yonet');
  return c.json(await pullModposNow({ id: user.id }));
});

/**
 * Yönetim › Mal girişi (ST1-4k; server/sync/stok-girisi.ts, docs/03-ENTEGRASYON.md §4.14): panelin malzeme listesi,
 * girişin kendisi ve son girişler. Yalnız `stok.yonet`; tutar yok. Panel bağlantısı yoksa 409 `not_configured`
 */
syncRoutes.get('/lafmaliyet/stok/malzemeler', async (c) => {
  requirePermission(c.get('user'), 'stok.yonet');
  const q = query(c, z.object({ yenile: z.enum(['1']).optional() }));
  return c.json(await malzemeListesi({ yenile: q.yenile === '1' }));
});

/** Açık duran ekranın fatura kalemi uyarısını girişin yeni gününe geçirir: yalnız kasada saklanan listeden, panele istek yok */
syncRoutes.get('/lafmaliyet/stok/fatura-uyarisi', (c) => {
  requirePermission(c.get('user'), 'stok.yonet');
  return c.json(saklananUyari());
});

syncRoutes.get('/lafmaliyet/stok/girisler', (c) => {
  requirePermission(c.get('user'), 'stok.yonet');
  return c.json({ girisler: sonGirisler() });
});

/** Panelin reddettiği girişler görüldü: Genel bakış'taki uyarıları kapanır */
syncRoutes.post('/lafmaliyet/stok/girisler/goruldu', async (c) => {
  requirePermission(c.get('user'), 'stok.yonet');
  const { anahtarlar } = await body(c, stokGorulduSemasi);
  return c.json({ girisler: retleriGor(anahtarlar) });
});

syncRoutes.post('/lafmaliyet/stok/giris', async (c) => {
  const user = c.get('user');
  requirePermission(user, 'stok.yonet');
  const input = await body(c, stokGirisSemasi);
  return c.json(await stokGirisiYap(input, { id: user.id, name: user.name }));
});

syncRoutes.post('/lafmaliyet/stok/simdi-dene', async (c) => {
  requirePermission(c.get('user'), 'stok.yonet');
  return c.json({ girisler: await bekleyenleriSimdiDene() });
});

/** "Maliyetleri çek": bağlantı yönetimi ve maliyet yetkisi (yanıt kaç ürünün maliyeti geldiğini söyler) */
syncRoutes.post('/lafmaliyet/costs/pull', async (c) => {
  requirePermission(c.get('user'), 'senkron.yonet');
  requirePermission(c.get('user'), 'rapor.maliyet');
  return c.json(await pullCosts());
});
