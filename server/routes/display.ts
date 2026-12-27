import { Hono } from 'hono';
import { z } from 'zod';
import type { DisplayConfigDTO, DisplayStateDTO, PickupBoardDTO } from '@shared/types';
import { getPublicSettings } from '../lib/settings';
import { db } from '../db/client';
import { pickupBoard } from '../services/floor';
import { type AppEnv, requirePermission } from '../lib/auth';
import { bad, body, ileti, kurus, notFound } from '../lib/http';
import { isletmeLogosuGorseli, logoAlani } from '../lib/isletme-logosu';
import { musteriGorseli, musteriGorselleri } from '../lib/musteri-gorselleri';
import { kasaProfili } from '../lib/profil';
import { VARSAYILAN_PARA } from '@shared/money';
import { VARSAYILAN_PROFIL } from '@shared/profil';

/**
 * Müşteri ekranı: kasa adisyonu ekrana yansıtır, ekran (ikinci monitör ya da müşteriye dönük tablet) okur.
 * Durum yalnız bellekte; sunucu yeniden başlarsa ekran "hoş geldiniz"e döner. Ekran adı ile birden çok kasa.
 */
export const displayRoutes = new Hono<AppEnv>();
/** Ekranın okuması oturumsuz: müşteriye dönük tablet ya da televizyon personel PIN'iyle açık durmasın */
export const displayPublicRoutes = new Hono<AppEnv>();
const MAX_DISPLAYS = 20;

const states = new Map<string, DisplayStateDTO>();
/** Ekran adı: küçük harf, rakam, tire */
function codeOf(raw: string): string {
  if (!/^[a-z0-9-]{1,24}$/.test(raw)) throw bad(ileti('hata.display_code'), 'display_code');
  return raw;
}
const text = (max: number) => z.string().max(max);

const stateShape = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('idle') }),
  z.object({
    kind: z.literal('order'),
    label: text(60),
    lines: z.array(z.object({ name: text(120), nitelik: text(160).optional(), size: text(16).nullable(), qty: z.number().int().min(1).max(999), options: text(160), total: kurus })).max(80),
    discount: kurus,
    // Eski kasa sürümü servis göndermez
    service: kurus.default(0),
    total: kurus,
    paid: kurus,
    due: z.number().int(),
  }),
  // Self servisin çağrı kimliği ("No 34", "Masa 12"); eski kasa sürümü göndermez
  z.object({ kind: z.literal('thanks'), total: kurus, call: text(16).optional() }),
]);

/**
 * Adisyon görüntüsü bu kadar yenilenmezse ekran karşılamaya döner. Kasa açık adisyonu 10 sn'de bir yeniden gönderir
 * (src/lib/display.ts `REFRESH_MS`); kasa penceresi adisyon ekrandayken kapatılırsa "boş" gönderen olmaz. Müşteri ekranı
 * kasa penceresi kapalıyken de açık kaldığından (bekçi 11, 7 Ara 2026; bağımsız inceleme) son adisyonun kalemleri ve
 * tutarı müşteriye süresiz görünmesin
 */
export const DISPLAY_ORDER_STALE_MS = 90_000;

displayPublicRoutes.get('/display/:code', (c) => {
  const k = codeOf(c.req.param('code'));
  const s = states.get(k);
  if (!s || (s.kind === 'order' && Date.now() - s.at > DISPLAY_ORDER_STALE_MS)) return c.json({ kind: 'idle', at: s?.at ?? 0 } satisfies DisplayStateDTO);
  return c.json(s);
});

displayRoutes.put('/:code', async (c) => {
  // Müşterinin gördüğü tutarı yalnız ödeme alan değiştirir (garson tableti değil)
  const user = c.get('user');
  requirePermission(user, 'odeme.al');
  const k = codeOf(c.req.param('code'));
  if (!states.has(k) && states.size >= MAX_DISPLAYS) throw bad(ileti('hata.display_limit'), 'display_limit');
  const state = { ...(await body(c, stateShape)), at: Date.now() } as DisplayStateDTO;
  states.set(k, state);
  // Canlı olay yayılmaz (inceleme, 23 Kas 2026): ekran durumu veritabanında değil, ekran onu oturumsuz yoklayarak okur
  // (1,5 sn) ve olayı dinleyen yok. Kasa adisyon görüntüsünü 10 sn'de bir yeniden gönderdiğinden `orders` olayı her
  // cihazda adisyon ve masa sorgularını yeniletiyor, Uzaktan özetini ve rapor gönderimini boşuna kuruyordu
  return c.json({ ok: true });
});

/**
 * Müşteri ekranının görünümü (oturumsuz): tema, karşılama ve teşekkür metni, duyurular, karekod. Ekran yarım dakikada bir
 * okur; ayar değişince bir sonraki okumada yeni görünüm gelir
 */
displayPublicRoutes.get('/display-config', (c) => {
  const s = getPublicSettings();
  // Para biçimi (KP-5a): ekran açılış verisini almaz, şube profilinin para alanları burada iner. Yalnız Türk lirasından
  // farklıysa (bugünkü her kasanın yanıtı bayt bayt aynı); para birimi ve sayı biçimi hassas değil
  const { paraBirimi, yerel, kesir, dil } = kasaProfili();
  const para = paraBirimi === VARSAYILAN_PARA.paraBirimi && yerel === VARSAYILAN_PARA.yerel && kesir === VARSAYILAN_PARA.kesir ? undefined : { paraBirimi, yerel, kesir };
  // Şubenin dili (KS17): ekran cihazın seçimine değil şubenin diline bakar. Para gibi yalnız varsayılandan (Türkçe) farklıysa
  return c.json({
    ...s.customerDisplay,
    businessName: s.businessName,
    images: musteriGorselleri(),
    ...logoAlani(),
    ...(para ? { para } : {}),
    ...(dil !== VARSAYILAN_PROFIL.dil ? { dil } : {}),
  } satisfies DisplayConfigDTO);
});

/**
 * Müşteri ekranının görseli (oturumsuz; shared/musteri-gorselleri.ts): kimlik görselin baytlarının özeti, aynı adres hep
 * aynı görsel; tarayıcı bir kez indirir, kalıcı saklar. İşletmenin yüklediği logo da buradan okunur (shared/isletme-logosu.ts):
 * yalnız ekranda olan görsellerin ve logonun kimliği açılır, başka hiçbir kayıt
 */
displayPublicRoutes.get('/display-image/:id', (c) => {
  const id = c.req.param('id');
  const g = musteriGorseli(id) ?? isletmeLogosuGorseli(id);
  if (!g) throw notFound('Görsel bulunamadı');
  return c.body(g.bytes as Uint8Array<ArrayBuffer>, 200, {
    'Content-Type': g.tur,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
});

/** Çağrı ekranı (oturumsuz): numara ve yalnız ad; televizyonda zaten herkes görür */
displayPublicRoutes.get('/board', (c) => {
  const { dil } = kasaProfili();
  return c.json({ ...pickupBoard(db), ...(dil !== VARSAYILAN_PROFIL.dil ? { dil } : {}), ...logoAlani() } satisfies PickupBoardDTO);
});
