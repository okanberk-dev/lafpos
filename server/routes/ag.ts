import { Hono } from 'hono';
import { z } from 'zod';
import type { AgAdresiDTO } from '@shared/types';
import { adresDegisimi, adresGoruldu } from '../lib/adres-takip';
import type { AppEnv } from '../lib/auth';
import { body } from '../lib/http';
import { gercekAglar, networkInfo } from '../lib/network';

/**
 * Tabletlerin bağlanacağı adres, oturumu olan herkese (lib/adres-takip.ts): adres değişince kasadaki personel yeni
 * karekodu okutabilsin diye yönetim yetkisi istemez. Adres gizli değil: soran cihaz zaten kasanın ağında. Kart adları,
 * bilgisayar adı ve Tailscale burada yok (Yönetim › Ağ ve uzaktan erişim, `ayar.yonet`)
 */
export const agRoutes = new Hono<AppEnv>();

agRoutes.get('/adres', (c) => {
  const info = networkInfo();
  return c.json({ url: info.loopbackOnly ? null : (gercekAglar(info)[0]?.url ?? null), degisim: adresDegisimi() } satisfies AgAdresiDTO);
});

agRoutes.post('/adres/goruldu', async (c) => {
  const input = await body(c, z.object({ yeni: z.string().max(60) }));
  adresGoruldu(input.yeni, c.get('user').id);
  return c.json({ ok: true });
});
