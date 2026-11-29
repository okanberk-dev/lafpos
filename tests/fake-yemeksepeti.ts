import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { InboxItem } from '../server/delivery/yemeksepeti';
import { trustedCallback } from '../shared/yemeksepeti-mw';

/**
 * Testler için sahte AsilPOS Uzaktan gelen kutusu (`/api/yemeksepeti/inbox`, `/inbox/ack`; imza başlığı aranır) ve
 * sahte Delivery Hero middleware'i (`/v2/login`, `/v2/order/status/{token}`, `/v2/orders/{token}/preparation-completed`
 * ve siparişin `callbackUrls` adresleri `/cb/{ne}/{token}`). Çağrılar ve gövdeler kaydedilir. Gelen kutusu ortak kutu
 * gibidir (restoran süzgeci yok): kasanın başka restoranın kaydını silmediği burada denetlenir.
 *
 * Çok restoranlı yapıda kasa middleware'e doğrudan gitmez: sahte Uzaktan `POST /api/yemeksepeti/kayit` (POS kimliğinin
 * kaydı), `POST /api/yemeksepeti/mw/durum` (geri çağrı adresine iletim, entegratörün jetonuyla; 401'de bir kez yeniden
 * giriş) ve `POST /api/yemeksepeti/mw/sina` (giriş sınaması) uçlarını da taklit eder; middleware çağrıları yine `calls`'a
 * düşer ("POST /v2/login", "POST /cb/accepted/tok-1").
 */
export interface FakeYemeksepeti {
  url: string;
  close: () => Promise<void>;
  inbox: InboxItem[];
  acked: string[];
  /** Silme isteği gelince, yanıttan önce (kasanın kaydı o an yazılmış mı) */
  beforeAck?: (ids: string[]) => void;
  /** Gelen kutusu isteklerinin (çekim ve silme) imzalı `restoran` sorgusu, sırayla; sorgusuz istekte null */
  restoran: (string | null)[];
  /** "POST /v2/login", "POST /cb/accepted/tok-1" gibi */
  calls: string[];
  bodies: Record<string, unknown[]>;
  /** Sırayla kullanılacak durum kodları (uç başına) */
  statusFor: Record<string, number[]>;
  /** Geçerli jeton(lar); giriş her seferinde yeni jeton üretir */
  tokens: Set<string>;
  logins: number;
  count: (call: string) => number;
  /** Kasanın kayıt istekleri (gövdeler) */
  kayitlar: { remoteId?: string; kod?: string; onceki?: string; sube: string | null }[];
  /** Sınama yanıtı (varsayılan: entegratör bilgileriyle giriş) */
  sina?: 'ok' | 'yetki' | 'ag' | 'merkez' | 'kayit';
}

async function readBody(req: IncomingMessage): Promise<string> {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw;
}

export async function startFakeYemeksepeti(creds: { username: string; password: string }): Promise<FakeYemeksepeti> {
  const f: FakeYemeksepeti = { url: '', close: async () => undefined, inbox: [], acked: [], restoran: [], calls: [], bodies: {}, statusFor: {}, tokens: new Set(), logins: 0, count: (c) => f.calls.filter((x) => x === c).length, kayitlar: [] };
  /** Sahte middleware: giriş ve jetonlu çağrılar */
  const login = (form: URLSearchParams): { code: number; body: unknown } => {
    f.calls.push('POST /v2/login');
    if (form.get('username') !== creds.username || form.get('password') !== creds.password || form.get('grant_type') !== 'client_credentials') return { code: 401, body: { code: 'POS_ERROR', message: 'bad credentials' } };
    f.logins++;
    const token = `jeton-${f.logins}`;
    f.tokens.add(token);
    return { code: 200, body: { access_token: token, expires_in: 1800, token_type: 'bearer' } };
  };
  const mw = (method: string, path: string, bearer: string, raw: string): { code: number; body: unknown } => {
    if (!f.tokens.has(bearer)) return { code: 401, body: { code: 'AUTHORIZATION_ERROR', message: 'token' } };
    const key = path.startsWith('/cb/') ? path.split('/')[2]! : path.includes('preparation-completed') ? 'prepared' : path.startsWith('/v2/order/status/') ? 'status' : 'other';
    f.calls.push(`${method} ${path}`);
    (f.bodies[key] ??= []).push(raw ? JSON.parse(raw) : null);
    const forced = f.statusFor[key]?.shift();
    if (forced && forced !== 200) return { code: forced, body: { code: forced === 409 ? 'INVALID_REQUEST' : 'INTERNAL_ERROR', message: `forced ${forced}` } };
    return { code: 200, body: { message: 'Order status successfully changed.' } };
  };
  /** Sahte Uzaktan'ın entegratör jetonu (api/uzaktan.ts gibi: bellekte, 401'de yenilenir) */
  let relayToken: string | null = null;
  const relayLogin = () => {
    const r = login(new URLSearchParams({ username: creds.username, password: creds.password, grant_type: 'client_credentials' }));
    relayToken = r.code === 200 ? (r.body as { access_token: string }).access_token : null;
    return r.code;
  };
  const server: Server = createServer(async (req, res) => {
    const raw = await readBody(req);
    const url = new URL(req.url ?? '/', 'http://ys.test');
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const path = url.pathname;
    // Aktarıcı (kafe anahtarıyla imzalı)
    if (path === '/api/yemeksepeti/inbox' && req.method === 'GET') {
      f.calls.push('GET inbox');
      f.restoran.push(url.searchParams.get('restoran'));
      if (!req.headers['x-laf-signature']) return send(401, { error: 'imza' });
      const forced = f.statusFor.inbox?.shift();
      if (forced && forced !== 200) return send(forced, { error: 'forced' });
      return send(200, { items: f.inbox.slice(0, 50), total: f.inbox.length });
    }
    if (path === '/api/yemeksepeti/inbox/ack' && req.method === 'POST') {
      f.calls.push('POST ack');
      f.restoran.push(url.searchParams.get('restoran'));
      if (!req.headers['x-laf-signature']) return send(401, { error: 'imza' });
      const ids = (JSON.parse(raw) as { ids: string[] }).ids;
      f.beforeAck?.(ids);
      f.acked.push(...ids);
      f.inbox = f.inbox.filter((i) => !ids.includes(i.id));
      return send(200, { ok: true, removed: ids.length });
    }
    // Sahte Uzaktan: kayıt, sınama ve middleware'e iletim (kafe anahtarıyla imzalı)
    if (path === '/api/yemeksepeti/kayit' && req.method === 'POST') {
      if (!req.headers['x-laf-signature']) return send(401, { error: 'imza' });
      f.kayitlar.push({ ...(JSON.parse(raw) as { remoteId?: string }), sube: url.searchParams.get('sube') });
      return send(200, { ok: true });
    }
    if (path === '/api/yemeksepeti/mw/sina' && req.method === 'POST') {
      if (!req.headers['x-laf-signature']) return send(401, { error: 'imza' });
      if (f.sina) return send(200, { sonuc: f.sina });
      const code = relayLogin();
      return send(200, { sonuc: code === 200 ? 'ok' : code === 401 ? 'yetki' : 'ag' });
    }
    if (path === '/api/yemeksepeti/mw/durum' && req.method === 'POST') {
      if (!req.headers['x-laf-signature']) return send(401, { error: 'imza' });
      const p = JSON.parse(raw) as { url?: string; token?: string; govde?: unknown };
      const target = trustedCallback(p.url, f.url);
      if (!target || !p.token || !target.includes(p.token)) return send(400, { error: 'Geri çağrı adresi middleware alan adında değil; güvenilmedi', code: 'untrusted_callback' });
      const cbPath = new URL(target).pathname;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!relayToken && relayLogin() !== 200) return send(200, { durum: 401, yanit: { code: 'LOGIN_FAILED' } });
        const r = mw('POST', cbPath, relayToken!, JSON.stringify(p.govde ?? {}));
        if (r.code === 401 && attempt === 0) {
          relayToken = null;
          continue;
        }
        return send(200, { durum: r.code, yanit: r.body });
      }
    }
    // Middleware (doğrudan; yalnız eski testler ve giriş)
    if (path === '/v2/login' && req.method === 'POST') {
      const r = login(new URLSearchParams(raw));
      return send(r.code, r.body);
    }
    const bearer = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const r = mw(req.method ?? 'POST', path, bearer, raw);
    return send(r.code, r.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  f.close = () => new Promise((resolve) => server.close(() => resolve()));
  return f;
}
