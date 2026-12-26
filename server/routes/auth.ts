import { VARSAYILAN_PROFIL } from '@shared/profil';
import { ekAcik, rolAcik } from '@shared/profil-ekranlari';
import { kasaProfili } from '../lib/profil';
import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { DILLER } from '@shared/dil';
import { db, schema, tx } from '../db/client';
import { DEMO_USERS, ORNEK_HESAP_EN } from '../db/seed';
import { type AppEnv, approverFor, clientKey, createSession, destroySession, findApprover, toAuthUser, verifyLoginPin } from '../lib/auth';
import { bus } from '../lib/events';
import { body, HttpError } from '../lib/http';
import { getSettings } from '../lib/settings';
import { meDTO } from '../services/bootstrap';
import { kurulumKoduBekliyor } from '../sync/kurulum-kodu';
import { onAyarMetinleri } from '../sync/sitesiz-kurulum';
import { PERMISSIONS, type Permission } from '@shared/permissions';

export const authRoutes = new Hono<AppEnv>();

/**
 * Deneme modunun örnek PIN listesi. Mağaza şubesinde garson ve bar ekranı örnek hesapları kapalı (KP-12): listede de yok.
 * Dili İngilizce mağazanın kurulumu örnek hesapları İngilizce adlandırır (KP-19), liste de öyle; hesabın adı sonradan
 * değişse de liste karışık dilli kalmaz. Tohumun Türkçe adıyla duran örnek hesap varsa (önceki sürümle kurulmuş mağaza)
 * ve öbür bütün şubelerde liste tohumun adlarıyla
 */
function ornekPinler(users: { name: string; role: string }[]): { name: string; pin: string }[] {
  const profil = kasaProfili();
  const acik = DEMO_USERS.filter((u) => rolAcik(u.role, profil));
  const ingilizce = onAyarMetinleri(profil) !== null && !acik.some((u) => users.some((x) => x.role === u.role && x.name === u.name));
  return acik.map((u) => ({ name: (ingilizce && ORNEK_HESAP_EN[u.role]) || u.name, pin: u.pin }));
}

/**
 * Giriş ekranı: etkin personelin adı ve rengi (PIN yok). Kurulum modunda örnek PIN'ler de döner. Mağaza kasasında `okuyucu`
 * eklenir: ekran oturumsuzdur, profili açılış verisinden bilemez; kilitliyken okutulan barkodu PIN saymasın diye buradan
 * öğrenir. Kafede alan hiç gitmez, yanıt bayt bayt eskisi (tests/giris-okutma.test.ts). Şubenin dili Türkçe değilse `dil`
 * eklenir (KS04): cihazda seçim yoksa giriş ekranı o dilde açılır (src/lib/dil.ts `subeDiliniKur`). Ülkeye bakılmaz;
 * profilsiz kasada alan yok (tests/ekran-dili.test.ts). Yeni kurulan kasada kurulum kodu panele verilene dek `kodBekliyor`
 * eklenir: şubenin dili kodun yanıtıyla gelir, giriş ekranı o gelene dek yeniden sorar
 */
authRoutes.get('/users', (c) => {
  const users = db
    .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role, color: schema.users.color })
    .from(schema.users)
    .where(eq(schema.users.active, true))
    .orderBy(asc(schema.users.name))
    .all();
  const s = getSettings();
  const profil = kasaProfili();
  return c.json({
    users,
    businessName: s.businessName,
    demoPins: s.demoMode ? ornekPinler(users) : null,
    ...(ekAcik('magazaSatis', profil) ? { okuyucu: true } : {}),
    ...(profil.dil !== VARSAYILAN_PROFIL.dil ? { dil: profil.dil } : {}),
    ...(kurulumKoduBekliyor() ? { kodBekliyor: true } : {}),
  });
});

authRoutes.post('/login', async (c) => {
  const { pin, device } = await body(c, z.object({ pin: z.string(), device: z.string().max(120).optional() }));
  const row = verifyLoginPin(pin, clientKey(c));
  const token = createSession(row.id, device ?? c.req.header('user-agent') ?? '');
  return c.json({ token, me: meDTO(toAuthUser(row)) });
});

authRoutes.post('/logout', (c) => {
  destroySession(c.get('user').sessionId);
  return c.json({ ok: true });
});

authRoutes.get('/me', (c) => c.json(meDTO(c.get('user'))));

/**
 * Kişi kendi ekran dilini seçer (Araçlar'daki TR | EN; null seçimi kaldırır): her rol, yalnız kendi hesabı. Fişin ve
 * müşteriye görünen ekranın dili değişmez. Kişinin başka cihazdaki açık ekranı dilini sonraki açılışında alır
 */
authRoutes.patch('/me/dil', async (c) => {
  const { id, sessionId } = c.get('user');
  const { dil } = await body(c, z.object({ dil: z.enum(DILLER).nullable() }).strict());
  const row = tx((t) => t.update(schema.users).set({ dil }).where(eq(schema.users.id, id)).returning().get());
  bus.publish({ topic: 'users', kind: 'user.dil', byUserId: id });
  return c.json(meDTO(toAuthUser(row, sessionId)));
});

/**
 * Yetkili PIN'ini işlemden önce denetler (arayüzde anında "Onaylandı: Müdür" göstermek için). Hatalı PIN ile yetkisi
 * olmayanın PIN'i aynı yanıtı alır ve sayaca aynı yazılır; deneme sınırı cihaz ve soran kişi başına.
 */
authRoutes.post('/approve', async (c) => {
  const { pin, permission } = await body(c, z.object({ pin: z.string(), permission: z.string() }));
  if (!(permission in PERMISSIONS)) throw new HttpError(422, 'Bilinmeyen yetki');
  const user = c.get('user');
  const addr = clientKey(c);
  const approver = findApprover(pin, addr, user);
  approverFor({ user, approver, approverAddr: addr }, permission as Permission);
  return c.json({ id: approver.id, name: approver.name });
});
