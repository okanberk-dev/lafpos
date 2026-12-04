import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BELIRTEC_OMRU_MS,
  BELIRTEC_SURUMU,
  belirtecDogrula,
  belirtecUret,
  ortamDurumu,
  ortamHazir,
  sabitSureliEsit,
  uyeKimligi,
  WEBHOOK_PENCERESI_MS,
  webhookImzasi,
  webhookImzasiTutar,
} from '../api/_asistan-belirtec';
import { ASISTAN_ORTAM } from '../shared/asistan';

/**
 * Kasa Asistanının imzaları (api/_asistan-belirtec.ts; docs/ASISTAN-SES.md): oturum belirteci Asil yönetim panelininkiyle
 * aynı biçimde (`<yük>.<HMAC>`, "asistan-ses:" önekli), webhook imzası ElevenLabs SDK'sının `constructEvent`'iyle aynı
 * algoritmada (paket eklenmedi; aynı test vektörüyle kilitli), ortam hazır mı.
 */
const ANAHTAR = 's'.repeat(40);
const BASKA = 'x'.repeat(40);
const NOW = 1_796_000_000_000;
const girdi = { uid: uyeKimligi('sahip@ornek.test', ANAHTAR), rol: 'sahip' as const, kapsam: 'hepsi' as const, kanal: 'yazili' as const };

const yeniden = (yuk: object, anahtar = ANAHTAR) => {
  const govde = Buffer.from(JSON.stringify(yuk)).toString('base64url');
  return `${govde}.${createHmac('sha256', anahtar).update(`asistan-ses:${govde}`).digest('base64url')}`;
};

describe('oturum belirteci', () => {
  it('üretilir ve doğrulanır: yük kimlik, rol, kapsam, kanal, en çok 2 saatlik bitiş ve nonce taşır', () => {
    const { belirtec, yuk } = belirtecUret(girdi, ANAHTAR, NOW);
    expect(belirtec).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    const d = belirtecDogrula(belirtec, ANAHTAR, NOW + 1000);
    expect(d).toEqual(yuk);
    expect(d).toMatchObject({ v: BELIRTEC_SURUMU, uid: girdi.uid, rol: 'sahip', kapsam: 'hepsi', kanal: 'yazili', exp: NOW + BELIRTEC_OMRU_MS });
    expect(d!.n).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    // Aynı anda verilen iki belirteç ayrı (nonce)
    expect(belirtecUret(girdi, ANAHTAR, NOW).belirtec).not.toBe(belirtec);
    // E-posta belirtece girmez (opak kimlik)
    expect(Buffer.from(belirtec.split('.')[0]!, 'base64url').toString()).not.toContain('sahip@ornek.test');
  });

  it('bozuk imza, başka anahtar, süresi geçmiş, ömründen uzun, bilinmeyen sürüm, biçimsiz ve aşırı uzun belirteç reddedilir', () => {
    const { belirtec, yuk } = belirtecUret(girdi, ANAHTAR, NOW);
    const [govde, sig] = belirtec.split('.') as [string, string];
    expect(belirtecDogrula(`${govde}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`, ANAHTAR, NOW)).toBeNull();
    expect(belirtecDogrula(belirtec, BASKA, NOW)).toBeNull();
    expect(belirtecDogrula(belirtec, ANAHTAR, yuk.exp)).toBeNull();
    expect(belirtecDogrula(belirtec, ANAHTAR, yuk.exp + 1)).toBeNull();
    expect(belirtecDogrula(yeniden({ ...yuk, exp: NOW + BELIRTEC_OMRU_MS + 60_000 }), ANAHTAR, NOW)).toBeNull();
    expect(belirtecDogrula(yeniden({ ...yuk, v: 2 }), ANAHTAR, NOW)).toBeNull();
    expect(belirtecDogrula(yeniden({ ...yuk, rol: 'patron' }), ANAHTAR, NOW)).toBeNull();
    expect(belirtecDogrula(yeniden({ ...yuk, fazla: 1 }), ANAHTAR, NOW)).toBeNull();
    expect(belirtecDogrula(yeniden(yuk), ANAHTAR, NOW)).not.toBeNull();
    for (const x of ['', 'a', `${govde}.${sig}.x`, `${govde}`, 'a'.repeat(5000), null, 42]) expect(belirtecDogrula(x, ANAHTAR, NOW)).toBeNull();
    // Kısa ya da tanımsız anahtarla hiçbir belirteç geçmez, üretilmez
    expect(belirtecDogrula(belirtec, 'kisa', NOW)).toBeNull();
    expect(belirtecDogrula(belirtec, undefined, NOW)).toBeNull();
    expect(() => belirtecUret(girdi, 'kisa', NOW)).toThrow();
  });

  it('sabit süreli eşitlik boy farkında da doğru', () => {
    expect(sabitSureliEsit('abc', 'abc')).toBe(true);
    expect(sabitSureliEsit('abc', 'abd')).toBe(false);
    expect(sabitSureliEsit('abc', 'abcd')).toBe(false);
    expect(sabitSureliEsit('', 'a')).toBe(false);
  });
});

describe('ElevenLabs webhook imzası', () => {
  const GIZLI = 'wsec_' + 'w'.repeat(30);
  const govde = JSON.stringify({ type: 'post_call_transcription', data: { conversation_id: 'c1' } });
  const t = Math.floor(NOW / 1000);

  it('SDK ile aynı algoritma: v0 = hex HMAC-SHA256(gizli, "<t>.<ham gövde>")', () => {
    const beklenen = `t=${t},v0=${createHmac('sha256', GIZLI).update(`${t}.${govde}`).digest('hex')}`;
    expect(webhookImzasi(govde, GIZLI, t)).toBe(beklenen);
    expect(webhookImzasiTutar(govde, beklenen, GIZLI, NOW)).toBe(true);
  });

  it('imzasız, bozuk, başka gizli değer, değişmiş gövde, eski ve gelecek zaman damgası reddedilir', () => {
    const iyi = webhookImzasi(govde, GIZLI, t);
    expect(webhookImzasiTutar(govde, null, GIZLI, NOW)).toBe(false);
    expect(webhookImzasiTutar(govde, '', GIZLI, NOW)).toBe(false);
    expect(webhookImzasiTutar(govde, `t=${t}`, GIZLI, NOW)).toBe(false);
    expect(webhookImzasiTutar(govde, iyi.replace(/.$/, (c) => (c === '0' ? '1' : '0')), GIZLI, NOW)).toBe(false);
    expect(webhookImzasiTutar(govde, webhookImzasi(govde, 'baska-gizli-deger-123456', t), GIZLI, NOW)).toBe(false);
    expect(webhookImzasiTutar(`${govde} `, iyi, GIZLI, NOW)).toBe(false);
    const eski = Math.floor((NOW - WEBHOOK_PENCERESI_MS - 1000) / 1000);
    expect(webhookImzasiTutar(govde, webhookImzasi(govde, GIZLI, eski), GIZLI, NOW)).toBe(false);
    const gelecek = Math.floor((NOW + 10 * 60_000) / 1000);
    expect(webhookImzasiTutar(govde, webhookImzasi(govde, GIZLI, gelecek), GIZLI, NOW)).toBe(false);
    // Pencerenin içindeki eski damga geçer
    expect(webhookImzasiTutar(govde, webhookImzasi(govde, GIZLI, t - 600), GIZLI, NOW)).toBe(true);
  });
});

describe('ortam', () => {
  const tam = {
    ELEVENLABS_API_KEY: 'sk_' + 'a'.repeat(40),
    ELEVENLABS_POS_AGENT_ID: 'agent_kasa_test_123',
    AGENT_TOOL_SECRET: 't'.repeat(40),
    AGENT_SESSION_SECRET: 's'.repeat(40),
    ELEVENLABS_WEBHOOK_SECRET: 'wsec_' + 'w'.repeat(30),
  };

  it('hepsi var ve yeterince uzunsa hazır; biri eksik, kısa, ajan kimliği biçimsiz ya da iki gizli değer aynıysa değil', () => {
    expect(ortamHazir(tam)).toBe(true);
    expect(Object.values(ortamDurumu(tam)).every(Boolean)).toBe(true);
    for (const ad of ASISTAN_ORTAM) {
      expect(ortamHazir({ ...tam, [ad]: '' })).toBe(false);
      expect(ortamHazir({ ...tam, [ad]: 'kisa' })).toBe(false);
      expect(ortamDurumu({ ...tam, [ad]: undefined })[ad]).toBe(false);
    }
    expect(ortamHazir({ ...tam, ELEVENLABS_POS_AGENT_ID: 'agent kasa!' })).toBe(false);
    expect(ortamHazir({ ...tam, AGENT_SESSION_SECRET: tam.AGENT_TOOL_SECRET })).toBe(false);
    expect(ortamHazir({})).toBe(false);
  });

  it('durum yalnız var/yok döner, değer döndürmez', () => {
    const d = ortamDurumu(tam);
    expect(JSON.stringify(d)).not.toContain(tam.ELEVENLABS_API_KEY);
    expect(Object.values(d).every((v) => typeof v === 'boolean')).toBe(true);
  });
});
