import { describe, expect, it } from 'vitest';
import { baslangicIletisi } from '../shared/asistan-istemci';
import { KASA_ARACLARI, KASA_SISTEM_ISTEMI } from '../shared/kasa-asistan';
import { type Json, type KurulumIstemcisi, TELEFON_AJANI } from '../scripts/elevenlabs-setup';
import { KASA_GECERSIZ_KILMA_IZINLERI, KASA_ISTEMCI_OLAYLARI, kasaKur, type KasaKurulumSecenekleri } from '../scripts/elevenlabs-kasa-setup';

/**
 * Kasa ajanının kurulum betiği (scripts/elevenlabs-kasa-setup.ts): sahte istemciyle (ağ yok) ilk çalıştırma araçları ve
 * ajanı kurar, ikinci çalıştırma yazmaz, --kuru yazmaz, telefon ajanına ve Uzaktan'ın ajanına yazmaz; kasanın görüşme
 * başında gönderdiği her geçersiz kılmanın izni açılır.
 */
const KASA = 'agent_kasa_kurulum_1';
const POS = 'agent_pos_kurulum_2';

function sahte(olaylar?: string[]) {
  const ajanlar = new Map<string, Json>([
    [KASA, { agent_id: KASA, conversation_config: { agent: { prompt: { prompt: '', tool_ids: ['tool_yabanci'] } }, ...(olaylar ? { conversation: { client_events: olaylar } } : {}) }, platform_settings: {} }],
  ]);
  const araclar: { id: string; tool_config: Json }[] = [{ id: 'tool_yabanci', tool_config: { name: 'baska_arac' } }];
  const cagrilar: string[] = [];
  let n = 0;
  const birles = (a: Json, b: Json): Json => {
    const out: Json = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? birles(out[k] as Json, v as Json) : v;
    return out;
  };
  const yasak = async () => {
    throw new Error('kasa ajanında gizli değer yok');
  };
  const istemci: KurulumIstemcisi = {
    ajanGetir: async (id) => ajanlar.get(id) ?? null,
    araclar: async () => araclar,
    gizliDegerler: async () => [],
    gizliOlustur: yasak,
    gizliGuncelle: yasak,
    aracOlustur: async (tool_config) => {
      cagrilar.push(`aracOlustur ${tool_config.name}`);
      const id = `tool_${++n}`;
      araclar.push({ id, tool_config: JSON.parse(JSON.stringify(tool_config)) });
      return { id };
    },
    aracGuncelle: async (id, tool_config) => {
      cagrilar.push(`aracGuncelle ${id}`);
      araclar.find((x) => x.id === id)!.tool_config = JSON.parse(JSON.stringify(tool_config));
    },
    ajanGuncelle: async (id, govde) => {
      cagrilar.push(`ajanGuncelle ${id}`);
      ajanlar.set(id, birles(ajanlar.get(id)!, JSON.parse(JSON.stringify(govde))));
    },
  };
  return { istemci, ajanlar, araclar, cagrilar };
}

const secenek = (over: Partial<KasaKurulumSecenekleri> = {}) => {
  const satirlar: string[] = [];
  return { satirlar, s: { kuru: false, agentId: KASA, posAgentId: POS, cikti: (x: string) => satirlar.push(x), ...over } satisfies KasaKurulumSecenekleri };
};

describe('kasa ajanının kurulum betiği', () => {
  it('ilk çalıştırma araçları ve ajanı kurar (metin kipi, ses kaydı kapalı, yalnız metin izni); ikinci çalıştırma yazmaz', async () => {
    const f = sahte();
    const ilk = await kasaKur(f.istemci, secenek().s);
    expect(ilk.kod).toBe(0);
    expect(f.cagrilar.filter((c) => c.startsWith('aracOlustur'))).toHaveLength(KASA_ARACLARI.length);
    const ajan = f.ajanlar.get(KASA)! as { conversation_config: { agent: { language: string; prompt: { prompt: string; tool_ids: string[] } }; conversation: Json }; platform_settings: Json };
    expect(ajan.conversation_config.agent.language).toBe('tr');
    expect(ajan.conversation_config.agent.prompt.prompt).toBe(KASA_SISTEM_ISTEMI);
    expect(ajan.conversation_config.agent.prompt.tool_ids).toHaveLength(KASA_ARACLARI.length + 1);
    expect(ajan.conversation_config.conversation).toMatchObject({ text_only: true });
    // Olay listesi yoksa yazılmaz (ElevenLabs'in varsayılanı kalır)
    expect(ajan.conversation_config.conversation.client_events).toBeUndefined();
    expect(ajan.platform_settings).toMatchObject({ auth: { enable_auth: true }, privacy: { record_voice: false }, overrides: { conversation_config_override: { conversation: { text_only: true } } } });
    // Araçların hepsi istemci aracı: adres ve gizli değer yok
    for (const a of f.araclar.slice(1)) expect(a.tool_config).toMatchObject({ type: 'client', expects_response: true });
    expect(JSON.stringify(f.araclar)).not.toMatch(/api_schema|secret/);

    const once = f.cagrilar.length;
    const ikinci = await kasaKur(f.istemci, secenek().s);
    expect(ikinci).toEqual({ kod: 0, yazmalar: [] });
    expect(f.cagrilar.length).toBe(once);
  });

  it('olay listesi varsa eksik olaylar eklenir, var olanlar kalır', async () => {
    const f = sahte(['audio', 'agent_response']);
    await kasaKur(f.istemci, secenek().s);
    const olaylar = (f.ajanlar.get(KASA)!.conversation_config as { conversation: { client_events: string[] } }).conversation.client_events;
    expect(olaylar).toEqual(expect.arrayContaining(['audio', ...KASA_ISTEMCI_OLAYLARI]));
    expect(olaylar).toHaveLength(3);
  });

  it('kasanın görüşme başında gönderdiği her geçersiz kılmanın izni açık', () => {
    const gonderilen = (JSON.parse(baslangicIletisi({})) as { conversation_config_override: Json }).conversation_config_override;
    expect(gonderilen).toEqual(KASA_GECERSIZ_KILMA_IZINLERI);
  });

  it('--kuru hiçbir yazma yapmaz, yapacaklarını listeler', async () => {
    const f = sahte();
    const { s, satirlar } = secenek({ kuru: true });
    const r = await kasaKur(f.istemci, s);
    expect(r.kod).toBe(0);
    expect(f.cagrilar).toEqual([]);
    expect(r.yazmalar.length).toBe(KASA_ARACLARI.length + 1);
    expect(satirlar.join('\n')).toContain('YAPILMADI');
  });

  it('telefon ajanı, Uzaktan’ın ajanı, korunan ajan ya da kimliksiz: durur, hiçbir çağrı yapılmaz', async () => {
    for (const over of [{ agentId: TELEFON_AJANI }, { agentId: POS }, { agentId: 'agent_korunan_9', korunan: ['agent_korunan_9'] }, { agentId: undefined }, { agentId: 'kisa' }, { agentId: 'agent_yok_000' }]) {
      const f = sahte();
      const { s, satirlar } = secenek(over);
      const r = await kasaKur(f.istemci, s);
      expect(r.kod).toBe(1);
      expect(f.cagrilar).toEqual([]);
      expect(satirlar.some((x) => x.startsWith('DURDU'))).toBe(true);
    }
  });
});
