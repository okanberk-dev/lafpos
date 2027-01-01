/**
 * ElevenLabs'in ajan ve araç uçlarının bellekteki karşılığı (kasa asistanının kurulumu: tests/kasa-asistan-kurulum*.test.ts).
 * Gerçek hesaba hiçbir test gitmez. `istekler` her çağrıyı sırasıyla tutar; `araya` bir isteği bozar ya da yanıtı değiştirir
 */
type Json = Record<string, unknown>;
export interface SahteIstek {
  yontem: string;
  yol: string;
  govde: Json | null;
}

const nesneMi = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const birles = (a: Json, b: Json): Json => {
  const out: Json = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = nesneMi(v) && nesneMi(out[k]) ? birles(out[k] as Json, v) : v;
  return out;
};
const kopya = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function sahteElevenLabs(anahtar: string) {
  const ajanlar = new Map<string, Json>();
  const araclar = new Map<string, Json>();
  const istekler: SahteIstek[] = [];
  const kanca: { araya: ((i: SahteIstek) => Response | Error | null) | null; sonra: ((i: SahteIstek) => Error | null) | null; yazmaIzni: boolean; sonraki: string | null } = { araya: null, sonra: null, yazmaIzni: true, sonraki: null };
  let n = 0;
  const yanit = (govde: unknown, status = 200) => new Response(JSON.stringify(govde), { status, headers: { 'content-type': 'application/json' } });
  const hata = (status: number, durum: string) => yanit({ detail: { status: durum, message: `gizli ${anahtar}` } }, status);

  const f = (async (girdi: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(girdi instanceof Request ? girdi.url : girdi));
    if (u.origin !== 'https://api.elevenlabs.io') throw new Error(`beklenmeyen adres ${u.origin}`);
    const i: SahteIstek = { yontem: (init?.method ?? 'GET').toUpperCase(), yol: u.pathname, govde: init?.body ? (JSON.parse(String(init.body)) as Json) : null };
    istekler.push(i);
    if (new Headers(init?.headers).get('xi-api-key') !== anahtar) return hata(401, 'invalid_api_key');
    const bozuk = kanca.araya?.(i);
    if (bozuk instanceof Error) throw bozuk;
    if (bozuk) return bozuk;
    if (i.yontem !== 'GET' && !kanca.yazmaIzni) return hata(401, 'missing_permissions');
    const r = isle(i, u);
    const kopan = kanca.sonra?.(i);
    if (kopan) throw kopan;
    return r;
  }) as typeof fetch;

  function isle(i: SahteIstek, u: URL): Response {
    if (i.yontem === 'POST' && i.yol === '/v1/convai/agents/create') {
      const id = kanca.sonraki ?? `agent_sahte${String(++n).padStart(6, '0')}`;
      kanca.sonraki = null;
      ajanlar.set(id, birles({ agent_id: id, tags: [], conversation_config: { realtime_model: null }, platform_settings: {} }, kopya(i.govde ?? {})));
      return yanit({ agent_id: id });
    }
    if (i.yontem === 'GET' && i.yol === '/v1/convai/agents') {
      const etiket = u.searchParams.getAll('tags');
      const hepsi = [...ajanlar.values()].filter((a) => !etiket.length || (a.tags as string[]).some((t) => etiket.includes(t)));
      const bas = Number(u.searchParams.get('cursor') ?? 0);
      return yanit({ agents: hepsi.slice(bas, bas + 2).map((a) => ({ agent_id: a.agent_id, name: a.name, tags: a.tags })), has_more: bas + 2 < hepsi.length, next_cursor: String(bas + 2) });
    }
    if (i.yontem === 'POST' && i.yol === '/v1/convai/tools') {
      const id = `tool_sahte${String(++n).padStart(6, '0')}`;
      araclar.set(id, kopya(i.govde!.tool_config as Json));
      return yanit({ id, tool_config: araclar.get(id) });
    }
    const ajan = /^\/v1\/convai\/agents\/([^/]+)$/.exec(i.yol)?.[1];
    if (ajan) {
      const a = ajanlar.get(ajan);
      if (!a) return hata(404, 'agent_not_found');
      if (i.yontem === 'PATCH') ajanlar.set(ajan, birles(a, kopya(i.govde ?? {})));
      return yanit(ajanlar.get(ajan));
    }
    const arac = /^\/v1\/convai\/tools\/([^/]+)$/.exec(i.yol)?.[1];
    if (arac) {
      if (!araclar.has(arac)) return hata(404, 'tool_not_found');
      if (i.yontem === 'PATCH') araclar.set(arac, kopya(i.govde!.tool_config as Json));
      return yanit({ id: arac, tool_config: araclar.get(arac) });
    }
    if (i.yontem === 'GET' && i.yol === '/v1/convai/conversation/get-signed-url') return yanit({ signed_url: `wss://api.elevenlabs.io/v1/convai/conversation?agent_id=${u.searchParams.get('agent_id')}&conversation_signature=imza` });
    return hata(404, 'not_found');
  }

  return {
    fetch: f,
    ajanlar,
    araclar,
    istekler,
    kanca,
    /** GET dışındaki istekler; izin yoklaması (var olmayan ajana boş PATCH) ayrı */
    yazmalar: () => istekler.filter((i) => i.yontem !== 'GET' && !i.yol.endsWith('_yoklama')),
  };
}
