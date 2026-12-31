import { Hono } from 'hono';
import { z } from 'zod';
import { db, tx } from '../db/client';
import { type AppEnv, actorFrom, blindOrder, requirePermission } from '../lib/auth';
import { Effects } from '../lib/effects';
import { body, conflict, HttpError, ileti } from '../lib/http';
import { getSettings, updateSettings } from '../lib/settings';
import {
  bekleyenHesaplar,
  cancelDeviceBasket,
  findPavoDevices,
  handleTokenxWebhook,
  okcStatus,
  pairDevice,
  receiptsForOrder,
  refreshReceipt,
  runDeviceEod,
  reprintEodSlip,
  takeEodSlip,
  sendOrderToDevice,
  setPavoDevice,
  simulatorBaskets,
  simulatorCancel,
  simulatorComplete,
  simulatorLock,
  simulatorRecent,
  readPavoTaxGroups,
  testProvider,
  tokenx,
  verifyDeviceEod,
  webhookUrl,
} from '../okc/service';
import { kabloWanted, rereadSections, runPavoSetup, startTokenKabloSetup, syncTokenKablo } from '../okc/token-kablo-servis';
import { kablo } from '../okc/token-kablo';
import { claimStoreCopy, pendingStoreCopies, releaseStoreCopy, storeCopyPrinted } from '../okc/store-copy';
import { paraUyarilari, uyariyiKapat } from '../okc/para-uyarisi';
import { getOrderDTO } from '../services/orders';

export const okcRoutes = new Hono<AppEnv>();

okcRoutes.get('/status', (c) => c.json(okcStatus(c.get('user'))));

/**
 * Kapatılmamış para uyarıları (K-301, K-302): bütün ekranlar gösterir (src/components/ParaUyarisi.tsx). Sorguyla
 * yoklanmaz: ekran açılınca, yazarkasa olayı gelince ve canlı bağlantı yeniden kurulunca okunur
 */
okcRoutes.get('/para-uyarilari', (c) => c.json(paraUyarilari()));

okcRoutes.post('/para-uyarilari/:id/onay', async (c) => {
  const gorulen = z.object({ tutar: z.number().int().nullable(), islenecek: z.number().int().nullable(), kapali: z.boolean() });
  const input = await body(c, z.object({ approverPin: z.string().nullish(), gorulen: gorulen.nullish(), geri: z.boolean().nullish() }));
  uyariyiKapat(actorFrom(c, input.approverPin), c.req.param('id'), input);
  return c.json(paraUyarilari());
});

okcRoutes.put('/settings', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const input = await body(
    c,
    z.object({
      provider: z.enum(['kapali', 'tokenx', 'tokenkablo', 'pavo', 'simulator']).optional(),
      mode: z.enum(['anlik', 'liste']).optional(),
      sectionMap: z.record(z.string().regex(/^\d{1,2}$/), z.number().int().min(1).max(99)).optional(),
      operatorMethods: z.record(z.string().regex(/^\d{1,6}$/), z.string()).optional(),
      /** Pavo: cihazın ödeme aracı no'su → yemek kartı ödeme türü */
      pavoMediatorMethods: z.record(z.string().regex(/^\d{1,6}$/), z.string()).optional(),
      /** Token kablolu: ödeme türü sepetle gider */
      tokenOdemeSecili: z.boolean().optional(),
      /** Token kablolu: kablo takılınca kendiliğinden kurulum ve geçiş */
      tokenKabloOto: z.boolean().optional(),
      /** Pavo: gün kapanınca cihazda banka gün sonu */
      pavoAutoEod: z.boolean().optional(),
      /** Pavo: ödeme türü cihazda önceden seçili */
      pavoOdemeSecili: z.boolean().optional(),
      pavoEodFis: z.boolean().optional(),
      /** Ödemeyi alınca cihaza gönder (kasada ödeme); null: varsayılan (gerçek cihazda açık, eğitim cihazında kapalı) */
      auto: z.boolean().nullable().optional(),
    }),
  );
  const user = c.get('user');
  const prev = getSettings();
  // Pavo ve Token kablolu yalnız kasada ödeme bilir (cihaz açık hesap listesi tutmaz)
  const kasaOnly = (p: string) => p === 'pavo' || p === 'tokenkablo';
  const mode = input.provider && kasaOnly(input.provider) ? 'anlik' : input.mode;
  if (input.mode === 'liste' && kasaOnly(input.provider ?? prev.okcProvider)) throw conflict(ileti('hata.yazarkasa.yalnizKasada'), 'okc_mode');
  const providerChanged = !!input.provider && input.provider !== prev.okcProvider;
  const modeChanged = !!mode && mode !== prev.okcMode;
  // Sağlayıcı ve mod mali sonucu değiştirir (fiş kesilir mi, gün eğitim günü mü): yalnız patron, eski → yeni kayıtla
  if ((providerChanged || modeChanged) && user.role !== 'patron') throw new HttpError(403, ileti('hata.yazarkasa.saglayiciPatron'), 'patron_only');
  // Gerçek kullanım başladıktan sonra eğitim cihazına geçilmez: o gün eğitim günü sayılır, fişsiz kapanır
  if (providerChanged && input.provider === 'simulator' && prev.liveSince != null) throw new HttpError(422, ileti('hata.yazarkasa.gercekKullanim'), 'live');
  const fx = new Effects();
  tx((t) => {
    updateSettings(
      {
        ...(input.provider ? { okcProvider: input.provider } : {}),
        ...(mode ? { okcMode: mode } : {}),
        ...(input.sectionMap ? { okcSectionMap: input.sectionMap } : {}),
        ...(input.operatorMethods ? { okcOperatorMethods: input.operatorMethods } : {}),
        ...(input.pavoMediatorMethods ? { okcPavoMediatorMethods: input.pavoMediatorMethods } : {}),
        ...(input.tokenOdemeSecili !== undefined ? { okcTokenOdemeSecili: input.tokenOdemeSecili } : {}),
        ...(input.tokenKabloOto !== undefined ? { okcTokenKabloOto: input.tokenKabloOto } : {}),
        ...(input.pavoAutoEod !== undefined ? { okcPavoAutoEod: input.pavoAutoEod } : {}),
        ...(input.pavoOdemeSecili !== undefined ? { okcPavoOdemeSecili: input.pavoOdemeSecili } : {}),
        ...(input.pavoEodFis !== undefined ? { okcPavoEodFis: input.pavoEodFis } : {}),
        ...(input.auto !== undefined ? { okcAuto: input.auto } : {}),
      },
      t,
    );
    if (providerChanged || modeChanged) {
      const parts = [providerChanged ? `sağlayıcı ${prev.okcProvider} → ${input.provider}` : null, modeChanged ? `mod ${prev.okcMode} → ${mode}` : null].filter(Boolean);
      fx.audit(t, {
        userId: user.id,
        action: 'okc.settings',
        severity: 'uyari',
        entity: 'settings',
        entityId: 'okc',
        message: `${user.name} yazarkasa ayarını değiştirdi: ${parts.join(', ')}`,
        data: { from: { provider: prev.okcProvider, mode: prev.okcMode }, to: { provider: input.provider ?? prev.okcProvider, mode: mode ?? prev.okcMode } },
      });
    }
  });
  fx.emit({ topic: 'settings', kind: 'settings.updated', byUserId: user.id });
  fx.flush();
  // Token kablolu köprüsü bağlantıya göre açılır ya da kapanır
  syncTokenKablo();
  return c.json(okcStatus(user));
});

/**
 * Token kablolu: tek düğmeyle kurulum (Visual C++, Token kütüphanesi, köprü, gerekirse sürücü, kısımlar, yemek
 * kartları, bağlantı). Arka planda sürer; adımlar durumda (`tokenKablo.setup`)
 */
okcRoutes.post('/token-kablo/kur', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  startTokenKabloSetup(actorFrom(c));
  return c.json(okcStatus(c.get('user')));
});

/**
 * Token: cihazın KDV kısımlarını şimdi okur ve eşlemeyi kurar (Yönetim › Yazarkasa POS › "KDV oranı → cihazdaki kısım"
 * kartı); servis kısım tanımladıktan sonra beklemeden eşlemek için
 */
okcRoutes.post('/kisimlar/oku', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const out = await rereadSections(actorFrom(c));
  return c.json({ ...out, status: okcStatus(c.get('user')) });
});

/** Token kablolu köprüsünü yeniden başlatır (cihaz takılı ama görünmüyorsa) */
okcRoutes.post('/token-kablo/yeniden', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  if (!kabloWanted()) throw conflict(ileti('hata.yazarkasa.kabloCalismiyor'), 'okc_off');
  kablo.restart();
  return c.json(okcStatus(c.get('user')));
});

/**
 * Pavo: tek düğmeyle kurulum (cihazı ağda bul, kaydet, Pavo'ya geç, eşleştir, dene, yemek kartı araçlarını eşle).
 * Eşleştirme cihazdaki onayı bekler (en çok 2 dk)
 */
okcRoutes.post('/pavo/kur', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const input = await body(c, z.object({ serial: z.string().min(3).max(60), address: z.string().max(200).nullish() }));
  const run = await runPavoSetup(actorFrom(c), input);
  return c.json({ run, status: okcStatus(c.get('user')) });
});

/**
 * Pavo cihazında banka gün sonu (elle ya da başarısız denemenin yenisi): gün sonu yetkisi (`kasa.gun`). Cihazın
 * hatası 502; tutarlar kör kasada gitmez (`kasa.rakam`)
 */
okcRoutes.post('/eod', async (c) => {
  requirePermission(c.get('user'), 'kasa.gun');
  const input = await body(c, z.object({ print: z.boolean().optional(), force: z.boolean().optional() }));
  return c.json(await runDeviceEod(actorFrom(c), input));
});

/**
 * Cihazda alınan son banka gün sonunun kâğıdı (fiş yazıcısı): batch başına bir kez, yalnız ilk soran kasa ekranına
 * verilir; basılacak bir şey yoksa `slip: null`. Kapanan günün Z'si kasa uçlarının kuralıyla (kör kasada `z: null`)
 */
okcRoutes.post('/eod/slip', async (c) => {
  const input = await body(c, z.object({ again: z.boolean().optional() }));
  // Yeniden basma elle istenir (Yönetim › Yazarkasa POS): gün işlemleri yetkisiyle, ayardan ve "basıldı"dan bağımsız
  if (input.again) {
    requirePermission(c.get('user'), 'kasa.gun');
    return c.json({ slip: reprintEodSlip(c.get('user')) });
  }
  requirePermission(c.get('user'), 'odeme.al');
  return c.json({ slip: takeEodSlip(c.get('user')) });
});

/** Cihazın son gün sonunu sorar (slip basılmaz); belirsiz ya da alınamayan deneme cihazdakine göre düzelir */
okcRoutes.post('/eod/verify', async (c) => {
  requirePermission(c.get('user'), 'kasa.gun');
  return c.json(await verifyDeviceEod(actorFrom(c)));
});

okcRoutes.post('/test', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(await testProvider());
});

/** Pavo: cihazın KDV gruplarını sorar (yalnız liste isteği); uç yoksa cihazın yanıtı aynen döner */
okcRoutes.post('/pavo/kdv-gruplari', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(await readPavoTaxGroups());
});

/** Pavo eşleştirmesi: cihazda onay ekranı açılır (kasiyer onaylayana dek, en çok 2 dk) */
okcRoutes.post('/pair', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(await pairDevice(actorFrom(c)));
});

/**
 * Cihazda sonucu beklenen hesaplar (Yönetim › Yazarkasa POS): adisyonu kapanmış olanlar da. Kör kasada tutar yok; sepetin
 * iptali ödeme penceresiyle aynı uçtan (`/receipts/:id/cancel`, `odeme.al`)
 */
okcRoutes.get('/bekleyenler', (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  return c.json(bekleyenHesaplar(c.get('user')));
});

/**
 * Pavo cihazının adresi ve seri numarası: yönetimden girilir (ayarlar dosyasına gerek yok). Aynı seri no'lu cihazın yalnız
 * adresi değişirse eşleştirme kalır; başka cihazda sıfırlanır ve sonucu beklenen sepet varken 409. Cihaz meşgulken hep 409
 */
okcRoutes.put('/pavo', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const input = await body(c, z.object({ address: z.string().max(200), serial: z.string().max(60) }));
  setPavoDevice(actorFrom(c), input);
  return c.json(okcStatus(c.get('user')));
});

/** Yerel ağda Pavo arar: REST portu açık ve `/Ping`'e yanıt veren adresler (birkaç saniye sürer) */
okcRoutes.post('/pavo/find', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const input = await body(c, z.object({ serial: z.string().max(60).nullish() }));
  return c.json(await findPavoDevices(input.serial));
});

/** Webhook adresini Token'a kaydeder (ASILPOS_PUBLIC_URL ve TOKENX_WEBHOOK_SECRET gerekir) */
okcRoutes.post('/webhook/register', async (c) => {
  requirePermission(c.get('user'), 'ayar.yonet');
  const url = webhookUrl();
  const secret = process.env.TOKENX_WEBHOOK_SECRET ?? '';
  const client = tokenx();
  if (!client) throw conflict('TokenX bilgileri eksik');
  if (!url || secret.length < 16) throw conflict('ASILPOS_PUBLIC_URL ve en az 16 karakterlik TOKENX_WEBHOOK_SECRET tanımlanmalı');
  await client.setClientSettings(url, `Bearer ${secret}`);
  return c.json({ ok: true, url });
});

okcRoutes.post('/orders/:id/send', async (c) => {
  const input = await body(
    c,
    z.object({
      items: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1) })).nullish(),
      /** Gönderen ekran ödemeden sonra nüsha (müşteri, işyeri; ayarı açık olanlar) basan kasa ekranı: cihaz ödeyince nüsha sunucuda bekler */
      storeCopy: z.boolean().optional(),
      /** Kasada seçilen ödeme türü: Pavo'da cihazda önceden seçili gelir, Token kabloluda sepetle gider */
      odeme: z.enum(['nakit', 'kart', 'yemek']).optional(),
      /** Seçilen ödeme türü (yemek kartında hangi kart: Token operatörü, Pavo ödeme aracı ondan) */
      methodId: z.string().max(64).optional(),
      /** Gönderimin kimliği: yanıtı kaybolan istek aynı kimlikle yinelenir, ikinci sepet yazılmaz (eski ekran göndermez) */
      requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).nullish(),
    }),
  );
  const actor = actorFrom(c);
  const receipt = await sendOrderToDevice(actor, c.req.param('id'), input.items?.length ? input.items : null, { storeCopy: input.storeCopy, odeme: input.odeme, methodId: input.methodId, requestId: input.requestId ?? undefined });
  return c.json({ receipt, order: blindOrder(c.get('user'), getOrderDTO(db, c.req.param('id'))) });
});

// ─── İşyeri nüshası (cihaz ödemesi; okc/store-copy.ts) ─────────────────────────

/** Basılmayı bekleyen nüshalar: kasa ekranı açılınca ve canlı bağlantı yeniden kurulunca sorar */
okcRoutes.get('/store-copies', (c) => {
  requirePermission(c.get('user'), 'odeme.al');
  return c.json(pendingStoreCopies());
});

/** Nüshayı bu ekran alır (atomik); başka ekran aldıysa 409 copy_taken */
okcRoutes.post('/store-copies/:id/claim', (c) => c.json(claimStoreCopy(actorFrom(c), c.req.param('id'))));

/** Nüsha basıldı (alışın anahtarıyla) */
okcRoutes.post('/store-copies/:id/printed', async (c) => {
  const input = await body(c, z.object({ claim: z.string().min(1).max(64) }));
  return c.json(storeCopyPrinted(actorFrom(c), c.req.param('id'), input.claim));
});

/** Ekran nüshayı basamadı (yazıcı kapalı): nüsha yeniden bekler (alışın anahtarıyla) */
okcRoutes.post('/store-copies/:id/birak', async (c) => {
  const input = await body(c, z.object({ claim: z.string().min(1).max(64), yarim: z.boolean().optional() }));
  return c.json(releaseStoreCopy(actorFrom(c), c.req.param('id'), input.claim, !!input.yarim));
});

okcRoutes.get('/orders/:id/receipts', (c) => c.json(receiptsForOrder(c.req.param('id'))));

okcRoutes.post('/receipts/:id/cancel', async (c) => {
  const input = await body(c, z.object({ force: z.boolean().optional(), approverPin: z.string().nullish() }));
  const actor = actorFrom(c, input.approverPin);
  return c.json(await cancelDeviceBasket(actor, c.req.param('id'), input.force));
});

okcRoutes.post('/receipts/:id/refresh', async (c) => c.json(await refreshReceipt(c.req.param('id'))));

// ─── Simülatör (eğitim cihazı) ──────────────────────────────────────────────

okcRoutes.get('/simulator/baskets', (c) => c.json(simulatorBaskets()));
okcRoutes.get('/simulator/recent', (c) => c.json(simulatorRecent()));

okcRoutes.post('/simulator/baskets/:id/pay', async (c) => {
  const input = await body(
    c,
    z.object({ payments: z.array(z.object({ type: z.number().int(), amount: z.number().int().min(1), operatorId: z.number().int().optional() })).min(1).max(10) }),
  );
  return c.json(simulatorComplete(actorFrom(c), c.req.param('id'), input.payments));
});

okcRoutes.post('/simulator/baskets/:id/cancel', async (c) => {
  const input = await body(c, z.object({ voidReceipt: z.boolean().optional(), approverPin: z.string().nullish() }));
  return c.json(simulatorCancel(actorFrom(c, input.approverPin), c.req.param('id'), input.voidReceipt));
});

okcRoutes.post('/simulator/baskets/:id/lock', async (c) => {
  const input = await body(c, z.object({ locked: z.boolean() }));
  simulatorLock(actorFrom(c), c.req.param('id'), input.locked);
  return c.json({ ok: true });
});

/** Token'ın webhook'u: oturumsuz, `Authorization: Bearer <TOKENX_WEBHOOK_SECRET>` ile */
export const okcPublicRoutes = new Hono<AppEnv>();
okcPublicRoutes.post('/tokenx/webhook', async (c) => {
  let payload: unknown = null;
  try {
    payload = await c.req.json();
  } catch {
    payload = null;
  }
  return c.json(handleTokenxWebhook(c.req.header('authorization'), payload));
});
