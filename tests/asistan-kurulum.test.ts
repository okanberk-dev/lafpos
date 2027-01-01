import { describe, expect, it } from 'vitest';
import { baslangicIletisi, ISTEMCI_ARACLARI } from '../shared/asistan-istemci';
import { ARAC_ADLARI, elevenLabsAraci, ARACLAR } from '../api/_asistan-araclar';
import { KASA_ARAC_ONEKI, KASA_ARACLARI, KASA_DEGISKEN_ORNEKLERI, KASA_SISTEM_ISTEMI, kasaBaslangicIletisi, kasaTakvimi, TEK_ISLEM_ARACLARI } from '../shared/kasa-asistan';
import { ARAC_GIZLI_ADI, fetchIstemcisi, GECERSIZ_KILMA_IZINLERI, ISTEMCI_OLAYLARI, type Json, KASA_ETIKETI, KASA_IZINLERI, kur, type KurulumIstemcisi, type KurulumSecenekleri, SISTEM_ISTEMI, TELEFON_AJANI } from '../api/_asistan-kurulum';

/**
 * AsilPOS Uzaktan'ın asistanının ElevenLabs kurulumu (scripts/elevenlabs-setup.ts'in çağırdığı `kur`,
 * api/_asistan-kurulum.ts; docs/ASISTAN-SES.md › Kurulum betiği): sahte istemciyle (ağ yok) ilk çalıştırma kurar, ikinci
 * çalıştırma yazmaz, --kuru hiçbir yazma çağrısı yapmaz, telefon ajanını görünce durur, gizli değer hiçbir çıktıda yok,
 * çekirdekte işletme adı geçmez. Kasa içi asistanın araçları bu ajana EKLENMEZ: kasanın ajanı ayrı
 * (tests/kasa-asistan-kurulum.test.ts).
 */
const KOK = 'https://uzaktan.ornek.test';
const AJAN = 'agent_kasa_test_123';
const GIZLI = 'g'.repeat(40);
/** 1 Ocak 2027 Cuma öğlen (İstanbul) */
const OGLEN = Date.parse('2027-01-01T09:00:00Z');

function sahte() {
  const ajanlar = new Map<string, Json>([[AJAN, { agent_id: AJAN, name: 'Kasa Asistanı', conversation_config: { agent: { prompt: { prompt: 'eski', tool_ids: ['tool_yabanci'] } } }, platform_settings: {} }]]);
  const araclar: { id: string; tool_config: Json }[] = [{ id: 'tool_yabanci', tool_config: { name: 'baska_arac' } }];
  const gizliler: { secret_id: string; name: string }[] = [];
  const cagrilar: string[] = [];
  let n = 0;
  const birles = (a: Json, b: Json): Json => {
    const out: Json = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? birles(out[k] as Json, v as Json) : v;
    return out;
  };
  const istemci: KurulumIstemcisi = {
    ajanGetir: async (id) => ajanlar.get(id) ?? null,
    araclar: async () => araclar,
    gizliDegerler: async () => gizliler,
    gizliOlustur: async (name, value) => {
      cagrilar.push(`gizliOlustur ${name} ${value.length}`);
      const g = { secret_id: `sec_${++n}`, name };
      gizliler.push(g);
      return { secret_id: g.secret_id };
    },
    gizliGuncelle: async (id) => void cagrilar.push(`gizliGuncelle ${id}`),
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

const secenek = (over: Partial<KurulumSecenekleri> = {}) => {
  const satirlar: string[] = [];
  return { satirlar, s: { kuru: false, agentId: AJAN, kok: KOK, aracGizlisi: GIZLI, gizliYenile: false, cikti: (x: string) => satirlar.push(x), ...over } satisfies KurulumSecenekleri };
};

describe('kurulum betiği', () => {
  it('ilk çalıştırma gizli değeri, araçları ve ajanı kurar; ikinci çalıştırma hiç yazmaz', async () => {
    const f = sahte();
    const { s, satirlar } = secenek();
    const ilk = await kur(f.istemci, s);
    expect(ilk.kod).toBe(0);
    expect(f.cagrilar.filter((c) => c.startsWith('aracOlustur'))).toHaveLength(ARACLAR.length + ISTEMCI_ARACLARI.length);
    expect(f.cagrilar).toContain(`gizliOlustur ${ARAC_GIZLI_ADI} ${GIZLI.length}`);
    const ajan = f.ajanlar.get(AJAN)! as { conversation_config: { agent: { language: string; prompt: { prompt: string; tool_ids: string[] } } }; platform_settings: Json };
    expect(ajan.conversation_config.agent.language).toBe('tr');
    expect(ajan.conversation_config.agent.prompt.prompt).toBe(SISTEM_ISTEMI);
    // Ajanın bizim olmayan aracı kalır
    expect(ajan.conversation_config.agent.prompt.tool_ids).toContain('tool_yabanci');
    expect(ajan.conversation_config.agent.prompt.tool_ids).toHaveLength(ARACLAR.length + ISTEMCI_ARACLARI.length + 1);
    expect(ajan.platform_settings).toMatchObject({ auth: { enable_auth: true }, privacy: { record_voice: false } });
    // Yazılı sohbetin görüşme başında gönderdiği "yalnız metin" ve İngilizce istemin izni (ElevenLabs'te varsayılan kapalı)
    expect(ajan.platform_settings).toMatchObject({ overrides: { conversation_config_override: { agent: { prompt: { prompt: true } }, conversation: { text_only: true } } } });
    // Kasa araçları bu ajana eklenmez
    expect(f.araclar.some((x) => String(x.tool_config.name).startsWith(KASA_ARAC_ONEKI))).toBe(false);
    // Ajanın olay listesi yoksa ElevenLabs'in varsayılanı kalır: betik liste yazmaz
    expect((ajan.conversation_config as Json).conversation).toEqual({ max_duration_seconds: 600 });
    // Araç tanımı: başlıkta gizli değerin kimliği ve oturum değişkeni, değer yok
    const t = f.araclar.find((x) => x.tool_config.name === 'bugun_ciro')!.tool_config as { api_schema: { url: string; request_headers: Json } };
    expect(t.api_schema.url).toBe(`${KOK}/api/asistan-ses/arac/bugun_ciro`);
    expect(t.api_schema.request_headers).toEqual({ 'X-Agent-Secret': { secret_id: 'sec_1' }, 'X-Asistan-Oturum': { variable_name: 'secret__oturum' } });
    expect(satirlar.join('\n')).not.toContain(GIZLI);

    f.cagrilar.length = 0;
    const ikinci = await kur(f.istemci, secenek().s);
    expect(ikinci.kod).toBe(0);
    expect(ikinci.yazmalar).toEqual([]);
    expect(f.cagrilar).toEqual([]);
  });

  it('iki tarayıcının (Uzaktan ve kasa) gönderdiği her geçersiz kılma alanının izni kendi ajanında açık; kasada istem kapalı', () => {
    // İstemci yeni bir alan gönderirse (ör. dil) izni de ajana eklenmeli: yoksa ElevenLabs görüşmeyi başlatmaz
    const yapraklar = (v: unknown, yol = ''): string[] =>
      v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).flatMap(([k, x]) => yapraklar(x, yol ? `${yol}.${k}` : k)) : v === false ? [] : [yol];
    const gonderilen = (ileti: string) => yapraklar((JSON.parse(ileti) as { conversation_config_override: unknown }).conversation_config_override);
    // Uzaktan: Türkçede yalnız "yalnız metin", İngilizcede istem de; izin tam bu kadar
    expect(gonderilen(baslangicIletisi({}))).toEqual(['conversation.text_only']);
    expect(gonderilen(baslangicIletisi({}, 'en')).sort()).toEqual(yapraklar(GECERSIZ_KILMA_IZINLERI).sort());
    // Kasa: iki dilde de yalnız "yalnız metin"; istem ajanda durur ve izni kapalıdır (dil izni ses için hazır)
    const kasaIzinli = yapraklar(KASA_IZINLERI).sort();
    expect(kasaIzinli).toEqual(['agent.language', 'conversation.text_only']);
    for (const dil of ['tr', 'en'] as const) {
      expect(gonderilen(kasaBaslangicIletisi({}, dil))).toEqual(['conversation.text_only']);
      expect(kasaBaslangicIletisi({}, dil)).not.toContain('kasasının asistanısın');
    }
  });

  it('kasa isteminin her değişkeni kapalı listeden ve görüşmede verilir; serbest metin (işletme adı) girmez', () => {
    const degiskenler = [...new Set([...KASA_SISTEM_ISTEMI.matchAll(/\{\{([a-z_]+)\}\}/g)].map((m) => m[1]!))].sort();
    expect(degiskenler).toEqual(['kullanici_rolu', 'sube_turu', 'takvim', 'yanit_dili']);
    for (const d of degiskenler) expect(KASA_DEGISKEN_ORNEKLERI).toHaveProperty(d);
    const ileti = (dil: 'tr' | 'en') => (JSON.parse(kasaBaslangicIletisi({ sube_turu: 'kafe', kullanici_rolu: 'Patron', takvim: kasaTakvimi(OGLEN), kaynak: 'kasa' }, dil)) as { dynamic_variables: Record<string, string> }).dynamic_variables;
    expect(ileti('tr')).toEqual({ sube_turu: 'kafe', kullanici_rolu: 'Patron', takvim: 'bugün = Cuma 1 Ocak 2027; dün = Perşembe 31 Aralık 2026; yarın = Cumartesi 2 Ocak 2027', kaynak: 'kasa', yanit_dili: 'Türkçe' });
    expect(ileti('en').yanit_dili).toBe('İngilizce');
    expect(Object.keys(ileti('en')).sort()).toEqual(Object.keys(KASA_DEGISKEN_ORNEKLERI).sort());
  });

  it('takvim kasanın saatinden, İstanbul günüyle; ajandaki örnek tarih taşımaz (eski tarih doğru sanılmasın)', () => {
    // UTC'de 31 Aralık, İstanbul'da 1 Ocak
    expect(kasaTakvimi(Date.parse('2026-12-31T21:30:00Z'))).toBe(kasaTakvimi(OGLEN));
    expect(kasaTakvimi(Date.parse('2026-12-31T20:30:00Z'))).toMatch(/^bugün = Perşembe 31 Aralık 2026; /);
    expect(KASA_DEGISKEN_ORNEKLERI.takvim).toBe('bilinmiyor');
    expect(KASA_SISTEM_ISTEMI).toContain('"bilinmiyor"');
  });

  it('kasanın istemi: belirsiz sayı sorulur, sonuç gelmeden yapıldı denmez, İngilizceye İngilizce yanıt', () => {
    expect(KASA_SISTEM_ISTEMI).toMatch(/"on beş elli"[^\n]*(sor|hangisi)/);
    expect(KASA_SISTEM_ISTEMI).toMatch(/sonucu gelmeden "yaptım"/);
    expect(KASA_SISTEM_ISTEMI).toMatch(/English message → answer only in English/);
    for (const ad of TEK_ISLEM_ARACLARI) expect(KASA_ARACLARI.find((a) => a.name === ad)!.description, ad).toMatch(/Sonucu gelmeden yapıldı deme/);
    const satis = JSON.stringify(KASA_ARACLARI.find((a) => a.name === 'kasa_satis_yap')!.parameters);
    expect(satis).toContain('iki yüz elli');
  });

  it('kasa araçları kasa_ önekli; Uzaktan’ın araçlarında önek yok, adlar çakışmaz', () => {
    const uzaktan = [...ARAC_ADLARI, ...ISTEMCI_ARACLARI.map((a) => a.name)];
    const kasa = KASA_ARACLARI.map((a) => a.name);
    for (const ad of kasa) expect(ad.startsWith(KASA_ARAC_ONEKI)).toBe(true);
    for (const ad of uzaktan) expect(ad.startsWith(KASA_ARAC_ONEKI)).toBe(false);
    expect(new Set([...uzaktan, ...kasa]).size).toBe(uzaktan.length + kasa.length);
    // Eski kurulumun Uzaktan'ın ajanına eklediği kasa araçları orada kalmış olabilir: istemi onları kullanmamasını söyler
    expect(SISTEM_ISTEMI).toContain(`"${KASA_ARAC_ONEKI}"`);
    for (const a of KASA_ARACLARI) expect(a.type).toBe('client');
  });

  it('ajanın olay listesine metin ve istemci aracı olayları eklenir; var olan olaylar kalır, ikinci çalıştırma yazmaz', async () => {
    const f = sahte();
    const ajan = f.ajanlar.get(AJAN)! as { conversation_config: Json };
    ajan.conversation_config.conversation = { client_events: ['audio', 'interruption', 'agent_response'] };
    expect((await kur(f.istemci, secenek().s)).kod).toBe(0);
    const olaylar = ((f.ajanlar.get(AJAN)!.conversation_config as Json).conversation as { client_events: string[] }).client_events;
    expect([...olaylar].sort()).toEqual(['agent_response', 'audio', 'client_tool_call', 'interruption']);
    for (const o of ISTEMCI_OLAYLARI) expect(olaylar).toContain(o);
    f.cagrilar.length = 0;
    const ikinci = await kur(f.istemci, secenek().s);
    expect(ikinci.yazmalar).toEqual([]);
    expect(f.cagrilar).toEqual([]);
  });

  it('--kuru hiçbir yazma çağrısı yapmaz, yapacaklarını listeler', async () => {
    const f = sahte();
    const { s, satirlar } = secenek({ kuru: true });
    const r = await kur(f.istemci, s);
    expect(r.kod).toBe(0);
    expect(f.cagrilar).toEqual([]);
    expect(r.yazmalar.length).toBe(ARACLAR.length + ISTEMCI_ARACLARI.length + 2);
    expect(satirlar.join('\n')).toContain('YAPILMADI');
    expect(satirlar.join('\n')).not.toContain(GIZLI);
  });

  it('telefon ajanının kimliği hedefte ya da korunan listedeyse durur ve hiçbir yazma yapmaz', async () => {
    const f = sahte();
    const { s, satirlar } = secenek({ agentId: TELEFON_AJANI });
    expect((await kur(f.istemci, s)).kod).toBe(1);
    expect(satirlar.some((x) => x.startsWith('DURDU'))).toBe(true);
    const korunan = await kur(f.istemci, secenek({ korunan: [AJAN] }).s);
    expect(korunan.kod).toBe(1);
    expect(f.cagrilar).toEqual([]);
  });

  it('kasa asistanının ajanında durur: raporlar ve istem izni kasanın ajanına yazılmaz', async () => {
    const f = sahte();
    f.ajanlar.set(AJAN, { ...f.ajanlar.get(AJAN)!, tags: [KASA_ETIKETI] });
    const { s, satirlar } = secenek();
    expect((await kur(f.istemci, s)).kod).toBe(1);
    expect(f.cagrilar).toEqual([]);
    expect(satirlar.at(-2)).toMatch(/kasa asistanının ajanı/);
  });

  it('gövdede telefon ajanının kimliği geçerse yazma kapısı durdurur (ör. kök adresinde)', async () => {
    const f = sahte();
    const r = await kur(f.istemci, secenek({ kok: `https://x.test/${TELEFON_AJANI}` }).s);
    expect(r.kod).toBe(1);
    // Kimliği taşımayan gizli değer yazılmış olabilir; araç ve ajan yazımı yapılmaz
    expect(f.cagrilar.filter((c) => !c.startsWith('gizliOlustur'))).toEqual([]);
  });

  it('eksik ajan kimliği, kısa gizli değer, https olmayan kök ve bulunamayan ajan durdurur', async () => {
    for (const over of [{ agentId: '' }, { aracGizlisi: 'kisa' }, { kok: 'http://x.test' }, { agentId: 'agent_yok_123' }] satisfies Partial<KurulumSecenekleri>[]) {
      const f = sahte();
      expect((await kur(f.istemci, secenek(over).s)).kod).toBe(1);
      expect(f.cagrilar).toEqual([]);
    }
  });

  it('fetch istemcisi anahtarı yalnız başlıkta gönderir; HTTP hatasında gövde ve anahtar sızmaz', async () => {
    const ANAHTAR = 'sk_' + 'k'.repeat(40);
    const istekler: { url: string; key: string | null }[] = [];
    const f = (async (input: string | URL | Request, init?: RequestInit) => {
      istekler.push({ url: String(input), key: new Headers(init?.headers).get('xi-api-key') });
      if (String(input).includes('/tools')) return new Response(JSON.stringify({ detail: ANAHTAR }), { status: 500 });
      return Response.json({ agent_id: AJAN });
    }) as typeof fetch;
    const i = fetchIstemcisi(ANAHTAR, f);
    expect(await i.ajanGetir(AJAN)).toMatchObject({ agent_id: AJAN });
    const hata = await i.araclar().catch((e: Error) => e);
    expect(String(hata)).not.toContain(ANAHTAR);
    expect(istekler.every((x) => !x.url.includes(ANAHTAR) && x.key === ANAHTAR)).toBe(true);
  });

  it('araç listesi sayfa sayfa okunur: hesapta başka araçlar çoksa kendi aracımız gözden kaçıp yinelenmez', async () => {
    const adresler: string[] = [];
    const f = (async (input: string | URL | Request) => {
      const u = new URL(String(input));
      adresler.push(u.search);
      const ikinci = u.searchParams.get('cursor') === 's2';
      return Response.json(ikinci ? { tools: [{ id: 'tool_b', tool_config: { name: 'b' } }], has_more: false, next_cursor: null } : { tools: [{ id: 'tool_a', tool_config: { name: 'a' } }], has_more: true, next_cursor: 's2' });
    }) as typeof fetch;
    expect((await fetchIstemcisi('k'.repeat(30), f).araclar()).map((x) => x.id)).toEqual(['tool_a', 'tool_b']);
    expect(adresler).toEqual(['?page_size=100', '?page_size=100&cursor=s2']);
  });

  it('araç tanımları: her araç https kökle, POST ve gövde şemasıyla; çekirdekte işletme adı yok', () => {
    for (const a of ARACLAR) {
      const t = elevenLabsAraci(a, KOK, 'sec_x');
      expect(t.api_schema.method).toBe('POST');
      expect(t.api_schema.request_body_schema.type).toBe('object');
    }
    expect(new Set(ARAC_ADLARI).size).toBe(ARAC_ADLARI.length);
    expect(() => elevenLabsAraci(ARACLAR[0]!, 'http://x.test', 'sec_x')).toThrow();
    expect(SISTEM_ISTEMI).not.toMatch(/affogato/i);
    expect(SISTEM_ISTEMI).toContain('{{isletme}}');
  });
});
