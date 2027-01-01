import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { fetchIstemcisi, GUVENLIK_KODLARI, KASA_AJAN_ADI, KASA_ETIKETI, KASA_IZIN_YOKLAMASI, type KasaAjanKaydi, kasaAjanOku, kasaKur, type KasaKurGirdisi, KORUNAN_OZETLER, korunanMi, KURULUM_SURUMU, KurulumDurdu, TELEFON_AJANI, YazmaKapisi } from '../api/_asistan-kurulum';
import { KASA_AJAN_AYARI } from '../shared/asistan-model';
import { KASA_ARACLARI, KASA_BOSTA_MS, KASA_SISTEM_ISTEMI } from '../shared/kasa-asistan';
import { sahteElevenLabs } from './fake-elevenlabs';

/**
 * Kasa asistanının ajanının kurulumu (api/_asistan-kurulum.ts `kasaKur`; docs/ASISTAN-SES.md "Kasa asistanının ajanı"),
 * sahte ElevenLabs ile. Sözler: kuru çalıştırma hiçbir şey yazmaz; ayrı ajan oluşur ve yalnız kasa araçlarını taşır; ikinci
 * çalıştırma yeni ajan açmaz ve fark yoksa yazmaz; yarıda kalan kurulum öksüz ajan bırakmaz; yalnız kayıttaki kimliklere
 * yazılır, korunan ajanlara hiçbir yoldan yazılamaz; yazılan geri okunur ve güvenlik ayarı tutmazsa ajan etkinleşmez.
 */
const ANAHTAR = 'xi-sahte-anahtar-123456789012345';
type Json = Record<string, any>;

let el: ReturnType<typeof sahteElevenLabs>;
let kayit: KasaAjanKaydi | null;
let kayitlar: KasaAjanKaydi[];
beforeEach(() => {
  el = sahteElevenLabs(ANAHTAR);
  kayit = null;
  kayitlar = [];
});

const girdi = (over: Partial<KasaKurGirdisi> = {}): KasaKurGirdisi => ({
  istemci: fetchIstemcisi(ANAHTAR, el.fetch, over.korunan),
  kayit,
  kaydet: async (k) => {
    kayit = structuredClone(k);
    kayitlar.push(kayit);
  },
  ortamAjani: null,
  kuru: false,
  kim: 'sahip@ornek.test',
  now: 1_798_700_000_000,
  ...over,
});
const kur = (over: Partial<KasaKurGirdisi> = {}) => kasaKur(girdi(over));
const ajan = () => el.ajanlar.get(kayit!.ajan!) as Json;

describe('kuru çalıştırma (önizleme)', () => {
  it('hiçbir şey yazmaz, kaydetmez; ne oluşacağını ve ayarların neye döneceğini söyler', async () => {
    const r = await kur({ kuru: true });
    expect(el.yazmalar()).toEqual([]);
    expect(kayitlar).toEqual([]);
    expect(r.plan).toMatchObject({ ajan: 'yeni', ajanAdi: KASA_AJAN_ADI, yeniAraclar: KASA_ARACLARI.length, degisenAraclar: 0, ayniAraclar: 0, izin: 'var', degisiklikVar: true, ortamAtlandi: false });
    const ayar = Object.fromEntries(r.plan.ayarlar.map((a) => [a.kod, a]));
    expect(ayar.model).toEqual({ kod: 'model', eski: null, yeni: KASA_AJAN_AYARI.llm });
    expect(ayar.giris).toEqual({ kod: 'giris', eski: null, yeni: true });
    expect(ayar.sesKaydi).toEqual({ kod: 'sesKaydi', eski: null, yeni: false });
    expect(ayar.saklama!.yeni).toBe(KASA_AJAN_AYARI.saklamaGun);
    // ElevenLabs'in kendi günlük sınırı yazılır ve önizlemede görünür
    expect(ayar.sinir).toEqual({ kod: 'sinir', eski: null, yeni: KASA_AJAN_AYARI.gunlukGorusme });
    // İstemin metni önizlemeye konmaz
    expect(ayar.istem).toEqual({ kod: 'istem', eski: null, yeni: null });
    expect(JSON.stringify(r.plan)).not.toContain('kasasının asistanısın');
    expect(r.plan.onay).toMatch(/^[0-9a-f]{16,}$/);
    // Aynı durumda ikinci önizleme aynı özeti verir
    expect((await kur({ kuru: true })).plan.onay).toBe(r.plan.onay);
  });

  it('anahtarın yazma izni yan etkisiz yoklanır: var olmayan sabit bir ajana boş PATCH; izin yoksa söylenir', async () => {
    el.kanca.yazmaIzni = false;
    expect((await kur({ kuru: true })).plan.izin).toBe('yok');
    const yoklama = el.istekler.filter((i) => i.yontem !== 'GET');
    expect(yoklama).toEqual([{ yontem: 'PATCH', yol: `/v1/convai/agents/${KASA_IZIN_YOKLAMASI}`, govde: {} }]);
    el.kanca.araya = (i) => (i.yontem === 'PATCH' ? new Response('{}', { status: 503 }) : null);
    expect((await kur({ kuru: true })).plan.izin).toBe('bilinmiyor');
    el.kanca.araya = (i) => (i.yontem === 'PATCH' ? new TypeError('fetch failed') : null);
    expect((await kur({ kuru: true })).plan.izin).toBe('bilinmiyor');
  });
});

describe('ilk kurulum', () => {
  it('ayrı ajan oluşturur: yalnız kasa araçları, istem ajanda, istem geçersiz kılma kapalı, giriş zorunlu', async () => {
    const r = await kur();
    expect(r).toMatchObject({ etkin: true, tutmayan: [] });
    expect(el.ajanlar.size).toBe(1);
    const a = ajan();
    expect(a.name).toBe(KASA_AJAN_ADI);
    expect(a.tags).toContain(KASA_ETIKETI);
    const p = a.conversation_config.agent.prompt;
    expect(p.prompt).toBe(KASA_SISTEM_ISTEMI);
    expect(p).toMatchObject({ llm: 'claude-opus-5-5', reasoning_effort: 'medium', backup_llm_config: { preference: 'override', order: ['gpt-6.2-sol'] }, cascade_timeout_seconds: 15 });
    expect(a.conversation_config.realtime_model ?? null).toBeNull();
    expect(p.tool_ids).toEqual(Object.values(kayit!.araclar));
    expect([...el.araclar.values()].map((t) => t.name)).toEqual(KASA_ARACLARI.map((t) => t.name));
    for (const t of el.araclar.values()) expect(t.type).toBe('client');
    expect(a.conversation_config).toMatchObject({
      asr: { provider: 'scribe_v3_live' },
      tts: { model_id: 'eleven_v4_turbo' },
      turn: { turn_model: 'turn_v3', turn_eagerness: 'patient', speculative_turn: false },
      conversation: { max_duration_seconds: 600 },
      realtime_model: null,
    });
    // Konuşan ses Türkçe ve İngilizce aynı; kişi susunca ajan kendiliğinden seslenmez, yedek kapanış yazılının boşta süresinden uzun
    expect(a.conversation_config.tts.voice_id).toBe(KASA_AJAN_AYARI.sesKimligi);
    expect(a.conversation_config.language_presets).toEqual({ en: { overrides: {} } });
    expect(a.conversation_config.turn).toMatchObject({ turn_timeout: 30, silence_end_call_timeout: KASA_AJAN_AYARI.sessizlikSn });
    expect(KASA_AJAN_AYARI.sessizlikSn * 1000).toBeGreaterThan(KASA_BOSTA_MS.yazili);
    expect(a.conversation_config.conversation.client_events).toEqual(expect.arrayContaining(['client_tool_call', 'agent_response', 'user_transcript', 'audio', 'interruption']));
    expect(a.platform_settings.auth).toEqual({ enable_auth: true });
    expect(a.platform_settings.privacy).toEqual({ record_voice: false, retention_days: 7 });
    // G11: yalnız dil ve yalnız-yazı açık
    const acik = (v: unknown, yol = ''): string[] => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => acik(x, yol ? `${yol}.${k}` : k)) : v === true ? [yol] : []);
    expect(acik(a.platform_settings.overrides).sort()).toEqual(['conversation_config_override.agent.language', 'conversation_config_override.conversation.text_only']);
    expect(a.platform_settings.overrides.conversation_config_override.agent.prompt.prompt).toBe(false);
    expect(kayit).toMatchObject({ etkin: true, surum: KURULUM_SURUMU, kim: 'sahip@ornek.test', at: 1_798_700_000_000 });
    expect(kayit).toMatchObject({ ses: true, yazilanSes: KASA_AJAN_AYARI.sesKimligi });
  });

  it('ajan oluşurken de girişsiz açık kalmaz: ilk istek enable_auth ve kapalı istem izniyle gider, araç ondan sonra', async () => {
    await kur();
    const [ilk, ...oteki] = el.yazmalar();
    expect(ilk!.yol).toBe('/v1/convai/agents/create');
    expect(ilk!.govde).toMatchObject({ name: KASA_AJAN_ADI, platform_settings: { auth: { enable_auth: true }, privacy: { record_voice: false }, overrides: { conversation_config_override: { agent: { prompt: { prompt: false } } } } } });
    expect(oteki.slice(0, KASA_ARACLARI.length).every((i) => i.yol === '/v1/convai/tools')).toBe(true);
    // İşaret ajandan, kimlik araçlardan önce kaydedilir
    expect(kayitlar[0]).toMatchObject({ ajan: null, etkin: false });
    expect(kayitlar[1]).toMatchObject({ ajan: kayit!.ajan, araclar: {}, etkin: false });
  });

  it('ikinci çalıştırma yeni ajan açmaz, fark yoksa hiç yazmaz; ayar elle değiştiyse yalnız onu düzeltir', async () => {
    await kur();
    const ilk = kayit!.ajan;
    el.istekler.length = 0;
    const r = await kur();
    expect(r.plan).toMatchObject({ ajan: 'var', degisiklikVar: false, ayarlar: [], ayniAraclar: KASA_ARACLARI.length });
    expect(el.yazmalar()).toEqual([]);
    expect(el.ajanlar.size).toBe(1);
    ajan().conversation_config.agent.prompt.llm = 'claude-haiku-5-5';
    const t = Object.values(kayit!.araclar)[2]!;
    el.araclar.get(t)!.description = 'elle değişti';
    el.istekler.length = 0;
    const duzelt = await kur();
    expect(duzelt.plan).toMatchObject({ degisenAraclar: 1, yeniAraclar: 0, ayarlar: [{ kod: 'model', eski: 'claude-haiku-5-5', yeni: 'claude-opus-5-5' }] });
    expect(el.yazmalar().map((i) => i.yol)).toEqual([`/v1/convai/tools/${t}`, `/v1/convai/agents/${ilk}`]);
    expect(ajan().conversation_config.agent.prompt.llm).toBe('claude-opus-5-5');
  });
});

describe('yarıda kalan kurulum', () => {
  it('ajan oluştu ama kimliği kaydedilemedi: ikinci basış onu etiketindeki işaretle bulur, yeni ajan açmaz', async () => {
    let yazma = 0;
    await expect(
      kur({
        kaydet: async (k) => {
          if (++yazma === 2) throw new Error('redis');
          kayit = structuredClone(k);
        },
      }),
    ).rejects.toThrow('redis');
    expect(el.ajanlar.size).toBe(1);
    expect(kayit!.ajan).toBeNull();
    // Araya başka işletmenin aynı adlı ve aynı genel etiketli ajanları girer: işareti taşımayan sahiplenilmez
    for (const x of ['agent_baskasi1', 'agent_baskasi2', 'agent_baskasi3']) el.ajanlar.set(x, { agent_id: x, name: KASA_AJAN_ADI, tags: [KASA_ETIKETI], conversation_config: { agent: { prompt: { tool_ids: [] } } }, platform_settings: {} });
    const onizleme = await kur({ kuru: true });
    expect(onizleme.plan.ajan).toBe('bulundu');
    const r = await kur();
    expect(r.etkin).toBe(true);
    expect(el.ajanlar.size).toBe(4);
    expect(kayit!.ajan).toMatch(/^agent_sahte/);
    expect(el.yazmalar().filter((i) => i.yol.includes('baskasi'))).toEqual([]);
  });

  it('listede işareti taşıyan ajan geri okununca taşımıyorsa sahiplenilmez', async () => {
    kayit = { isaret: 'ab'.repeat(9), ajan: null, araclar: {}, etkin: false, ses: false, yazilanSes: null, surum: null, at: null, kim: null };
    el.ajanlar.set('agent_sahtekar1', { agent_id: 'agent_sahtekar1', name: KASA_AJAN_ADI, tags: [KASA_ETIKETI, `asilpos-kasa-${kayit.isaret}`], conversation_config: {}, platform_settings: {} });
    el.kanca.araya = (i) => (i.yontem === 'GET' && i.yol.endsWith('agent_sahtekar1') ? Response.json({ agent_id: 'agent_sahtekar1', name: KASA_AJAN_ADI, tags: [KASA_ETIKETI] }) : null);
    await kur();
    expect(kayit!.ajan).not.toBe('agent_sahtekar1');
    expect(el.yazmalar().some((i) => i.yol.includes('sahtekar'))).toBe(false);
  });

  it('araçların ortasında kesilirse etkinleşmez; ikinci basış kalan araçları ekler, var olanı yinelemez', async () => {
    let arac = 0;
    el.kanca.araya = (i) => (i.yontem === 'POST' && i.yol === '/v1/convai/tools' && ++arac === 4 ? new Response('{}', { status: 500 }) : null);
    await expect(kur()).rejects.toThrow('HTTP 500');
    expect(kayit).toMatchObject({ etkin: false });
    expect(Object.keys(kayit!.araclar)).toHaveLength(3);
    el.kanca.araya = null;
    expect((await kur()).etkin).toBe(true);
    expect(el.ajanlar.size).toBe(1);
    expect(el.araclar.size).toBe(KASA_ARACLARI.length);
  });

  it('silinen araç yeniden oluşur; kayıttaki ajan ElevenLabs’te silinmişse yenisi kendi araçlarıyla oluşur', async () => {
    await kur();
    const eski = kayit!.ajan!;
    el.araclar.delete(Object.values(kayit!.araclar)[0]!);
    expect((await kur()).plan).toMatchObject({ ajan: 'var', oncekiYok: false, yeniAraclar: 1, ayniAraclar: KASA_ARACLARI.length - 1 });
    const eskiAraclar = Object.values(kayit!.araclar);
    el.ajanlar.delete(eski);
    const r = await kur();
    expect(r.plan).toMatchObject({ ajan: 'yeni', oncekiYok: true, yeniAraclar: KASA_ARACLARI.length, degisenAraclar: 0, ayniAraclar: 0 });
    expect(kayit!.ajan).not.toBe(eski);
    expect(kayit!.etkin).toBe(true);
    expect(Object.values(kayit!.araclar).filter((id) => eskiAraclar.includes(id))).toEqual([]);
    expect(ajan().conversation_config.agent.prompt.tool_ids).toEqual(Object.values(kayit!.araclar));
  });

  it('silinen ajanın etiketlerini taşıyan kopyası alınmaz ve ona yazılmaz: yeni ajan yeni işaretle oluşur', async () => {
    await kur();
    const { ajan: eski, isaret } = kayit!;
    const kopya: Json = { ...structuredClone(ajan()), agent_id: 'agent_kopya0001', name: 'Kopya' };
    kopya.conversation_config.agent.prompt.prompt = 'Elle değiştirilen kopya';
    el.ajanlar.set('agent_kopya0001', kopya);
    // Kopya aynı araç kayıtlarını kullanır; sahibi birini kendi işine göre değiştirdi
    const ortakArac = Object.values(kayit!.araclar)[0]!;
    el.araclar.get(ortakArac)!.description = 'kopyanın işi';
    const once = structuredClone(kopya);
    el.ajanlar.delete(eski!);
    el.istekler.length = 0;
    expect((await kur({ kuru: true })).plan).toMatchObject({ ajan: 'yeni', oncekiYok: true });
    // Yeni ajanın kimliği kaydedilemese de sonraki basış kopyayı değil onu bulur
    let yazma = 0;
    await expect(
      kur({
        kaydet: async (k) => {
          if (++yazma === 2) throw new Error('redis');
          kayit = structuredClone(k);
        },
      }),
    ).rejects.toThrow('redis');
    expect(kayit).toMatchObject({ ajan: null, etkin: false });
    expect(kayit!.isaret).not.toBe(isaret);
    const r = await kur();
    expect(r).toMatchObject({ etkin: true, plan: { ajan: 'bulundu', oncekiYok: false } });
    expect([eski, 'agent_kopya0001']).not.toContain(kayit!.ajan);
    expect(ajan().tags).toEqual([KASA_ETIKETI, `asilpos-kasa-${kayit!.isaret}`]);
    expect(el.ajanlar.get('agent_kopya0001')).toEqual(once);
    expect(el.yazmalar().filter((i) => i.yol.includes('kopya') || (i.yontem === 'PATCH' && i.yol.includes('/tools/')))).toEqual([]);
    expect(el.araclar.get(ortakArac)!.description).toBe('kopyanın işi');
    expect(el.ajanlar.size).toBe(2);
  });
});

/** Yazılan ajan ayarını ElevenLabs sessizce düşürürse */
const dusur = (degistir: (a: Json) => void) => {
  el.kanca.araya = (i) => {
    if (i.yontem !== 'GET' || !/\/agents\/agent_/.test(i.yol)) return null;
    const a = structuredClone(el.ajanlar.get(i.yol.split('/').at(-1)!)) as Json | undefined;
    if (!a) return null;
    degistir(a);
    return Response.json(a);
  };
};

describe('geri okuma', () => {

  it('enable_auth tutmazsa ajan etkinleşmez (G21)', async () => {
    dusur((a) => (a.platform_settings.auth = { enable_auth: false }));
    const r = await kur();
    expect(r).toMatchObject({ etkin: false, tutmayan: ['giris'] });
    expect(kayit!.etkin).toBe(false);
  });

  it('istem geçersiz kılma ya da izin verilmeyen başka bir alan açık kaldıysa etkinleşmez; etkin ajan da kapanır', async () => {
    await kur();
    expect(kayit!.etkin).toBe(true);
    for (const ac of [(o: Json) => (o.conversation_config_override.agent.prompt.prompt = true), (o: Json) => (o.custom_llm_extra_body = true), (o: Json) => (o.conversation_config_override.tts = { voice_id: true })]) {
      dusur((a) => ac(a.platform_settings.overrides));
      expect(await kur()).toMatchObject({ etkin: false, tutmayan: ['izinler'] });
      expect(kayit!.etkin).toBe(false);
    }
    el.kanca.araya = null;
    expect((await kur()).etkin).toBe(true);
  });

  it('ajanda açık olan her izin adıyla kapatılır: tek basışta etkin, düğme çalışan ajanı kapatmaz', async () => {
    const acik: [string, (o: Json) => void][] = [
      ['ses kimliği', (o) => (o.conversation_config_override.tts = { voice_id: true, speed: true, stability: false })],
      ['dil modelinin ek gövdesi', (o) => (o.custom_llm_extra_body = true)],
      ['MCP', (o) => (o.conversation_config_override.agent.prompt.native_mcp_server_ids = true)],
    ];
    await kur();
    for (const [ad, ac] of acik) {
      ac(ajan().platform_settings.overrides);
      expect((await kur({ kuru: true })).plan, ad).toMatchObject({ degisiklikVar: true, ayarlar: [{ kod: 'izinler' }] });
      expect(await kur(), ad).toMatchObject({ etkin: true, tutmayan: [] });
      expect((await kur({ kuru: true })).plan, ad).toMatchObject({ degisiklikVar: false });
    }
    const o = ajan().platform_settings.overrides;
    expect(o).toMatchObject({ custom_llm_extra_body: false, conversation_config_override: { tts: { voice_id: false, speed: false, stability: false }, agent: { language: true, prompt: { prompt: false, native_mcp_server_ids: false } }, conversation: { text_only: true } } });
    // Vercel'e girilen boş ajanda da
    kayit = null;
    el.ajanlar.set('agent_ortamdaki1', { agent_id: 'agent_ortamdaki1', name: 'Boş', tags: [], conversation_config: { agent: { prompt: { prompt: '' } } }, platform_settings: { overrides: { conversation_config_override: { tts: { voice_id: true } } } } });
    expect(await kur({ ortamAjani: 'agent_ortamdaki1' })).toMatchObject({ etkin: true, tutmayan: [], plan: { ajan: 'ortam' } });
  });

  it('ajan zaten yeni sürümün ayarlarındaysa onay yalnız kaydı yeniler: ElevenLabs’e yazma gitmez', async () => {
    await kur();
    kayit = { ...kayit!, surum: 'eski' };
    el.istekler.length = 0;
    expect((await kur({ kuru: true })).plan).toMatchObject({ ajan: 'var', degisiklikVar: true, ayarlar: [], yeniAraclar: 0, degisenAraclar: 0 });
    expect((await kur()).etkin).toBe(true);
    expect(el.yazmalar()).toEqual([]);
    expect(kayit!.surum).toBe(KURULUM_SURUMU);
    expect((await kur({ kuru: true })).plan.degisiklikVar).toBe(false);
  });

  it('istem ya da araç listesi tutmazsa etkinleşmez; model tutmazsa söylenir ama ajan çalışır', async () => {
    dusur((a) => (a.conversation_config.agent.prompt.tool_ids = []));
    expect(await kur()).toMatchObject({ etkin: false, tutmayan: ['araclar'] });
    dusur((a) => (a.conversation_config.agent.prompt.llm = 'gemini-3.5-flash'));
    expect(await kur()).toMatchObject({ etkin: true, tutmayan: ['model'] });
    expect(GUVENLIK_KODLARI).toEqual(['giris', 'izinler', 'istem', 'araclar', 'ekler', 'olaylar', 'sesKaydi']);
  });

  it('ses kaydı kapanmazsa ya da görüşmenin olayları eksikse etkinleşmez; etkin ajan da kapanır', async () => {
    await kur();
    dusur((a) => (a.platform_settings.privacy.record_voice = true));
    expect(await kur()).toMatchObject({ etkin: false, tutmayan: ['sesKaydi'] });
    expect(kayit!.etkin).toBe(false);
    dusur((a) => (a.conversation_config.conversation.client_events = ['agent_response', 'audio']));
    expect(await kur()).toMatchObject({ etkin: false, tutmayan: ['olaylar'] });
  });

  it('elle eklenen bilgi tabanı, MCP sunucusu ve hazır araç önizlemede görünür, onaylanınca kalkar; kalkmazsa etkinleşmez', async () => {
    await kur();
    const ekle: [string, (p: Json) => void][] = [
      ['bilgi tabanı', (p) => (p.knowledge_base = [{ type: 'url', id: 'kb_1', name: 'x' }])],
      ['MCP', (p) => (p.mcp_server_ids = ['mcp_1'])],
      ['ElevenLabs MCP', (p) => (p.native_mcp_server_ids = ['mcp_2'])],
      ['hazır araç', (p) => (p.built_in_tools = { end_call: null, transfer_to_number: { type: 'system', name: 'transfer_to_number' } })],
    ];
    for (const [ad, f] of ekle) {
      const p = ajan().conversation_config.agent.prompt;
      f(p);
      const onizleme = (await kur({ kuru: true })).plan;
      expect(onizleme, ad).toMatchObject({ ajan: 'var', degisiklikVar: true, ayarlar: [{ kod: 'ekler', eski: true, yeni: false }] });
      expect(await kur(), ad).toMatchObject({ etkin: true, tutmayan: [] });
      expect((await kur({ kuru: true })).plan, ad).toMatchObject({ degisiklikVar: false, ayarlar: [] });
    }
    expect(ajan().conversation_config.agent.prompt).toMatchObject({ knowledge_base: [], mcp_server_ids: [], native_mcp_server_ids: [], built_in_tools: { end_call: null, transfer_to_number: null } });
    dusur((a) => (a.conversation_config.agent.prompt.built_in_tools = { transfer_to_agent: { type: 'system' } }));
    expect(await kur()).toMatchObject({ etkin: false, tutmayan: ['ekler'] });
  });

  it('önizlemeden sonra ajanın istemi ya da başka yönetilen ayarı değişirse onay da değişir; alanların sırası değiştirmez', async () => {
    await kur();
    const p = ajan().conversation_config.agent.prompt;
    p.prompt = 'elle bir';
    const ilk = (await kur({ kuru: true })).plan;
    p.prompt = 'elle iki';
    const iki = (await kur({ kuru: true })).plan;
    // Ekranda ikisi de yalnız "Yenilenir"
    expect(iki.ayarlar).toEqual(ilk.ayarlar);
    expect(JSON.stringify(iki)).not.toContain('elle iki');
    expect(iki.onay).not.toBe(ilk.onay);
    ajan().platform_settings.privacy = { retention_days: 7, record_voice: false };
    ajan().platform_settings.overrides = Object.fromEntries(Object.entries(ajan().platform_settings.overrides).reverse());
    expect((await kur({ kuru: true })).plan.onay).toBe(iki.onay);
  });

  it('ElevenLabs denemelik bir ayarı reddederse zorunlular yine yazılır, reddedilen söylenir', async () => {
    el.kanca.araya = (i) => (i.yontem === 'PATCH' && !!(i.govde?.conversation_config as Json | undefined)?.tts ? new Response('{"detail":[{"loc":["body"]}]}', { status: 422 }) : null);
    const r = await kur();
    expect(r).toMatchObject({ etkin: true, tutmayan: ['ses', 'konusanSes'] });
    expect(ajan().conversation_config.agent.prompt).toMatchObject({ prompt: KASA_SISTEM_ISTEMI, llm: 'claude-opus-5-5' });
    expect(ajan().conversation_config.turn.turn_eagerness).toBe('patient');
  });

  it('zorunlu ayar reddedilirse kurulum durur', async () => {
    el.kanca.araya = (i) => (i.yontem === 'PATCH' && !!(i.govde?.conversation_config as Json | undefined)?.agent?.prompt?.tool_ids ? new Response('{}', { status: 422 }) : null);
    await expect(kur()).rejects.toThrow('HTTP 422');
    expect(kayit!.etkin).toBe(false);
  });
});

describe('model seçimi (shared/asistan-model.ts)', () => {
  it('realtime modeli yazılırsa ayrı model, ses ve dinleme yazılmaz; geri alınınca null olur', async () => {
    await kur({ ayar: { ...KASA_AJAN_AYARI, realtime: 'eleven_realtime_v1_max' } });
    const c = ajan().conversation_config;
    expect(c.realtime_model).toBe('eleven_realtime_v1_max');
    expect(c.agent.prompt).not.toHaveProperty('llm');
    expect(c).not.toHaveProperty('tts');
    expect(c).not.toHaveProperty('asr');
    const r = await kur({ kuru: true });
    expect(r.plan.ayarlar).toContainEqual({ kod: 'realtime', eski: 'eleven_realtime_v1_max', yeni: false });
    await kur();
    expect(ajan().conversation_config.realtime_model).toBeNull();
  });
  it('yedek listesi boşsa yedek kapatılır; ses kimliği verilirse yazılır', async () => {
    await kur({ ayar: { ...KASA_AJAN_AYARI, yedekler: [], sesKimligi: 'ses_ornek_1' } });
    expect(ajan().conversation_config.agent.prompt.backup_llm_config).toEqual({ preference: 'disabled' });
    expect(ajan().conversation_config.tts.voice_id).toBe('ses_ornek_1');
  });
});

describe('konuşan ses ve sesin açılması', () => {
  const ses = () => ajan().conversation_config.tts.voice_id as string;
  it('sahip ElevenLabs’te sesi değiştirdiyse sonraki güncelleme onunkini korur; bizim ses değişince yalnız bizimki yenilenir', async () => {
    await kur();
    ajan().conversation_config.tts.voice_id = 'sahibin_sesi';
    kayit = { ...kayit!, surum: 'eski' };
    expect((await kur({ kuru: true })).plan.ayarlar).toEqual([]);
    expect(await kur()).toMatchObject({ etkin: true, tutmayan: [] });
    expect(ses()).toBe('sahibin_sesi');
    const yeniSes = { ...KASA_AJAN_AYARI, sesKimligi: 'yeni_ses_1', sesAdi: 'Yeni' };
    await kur({ ayar: yeniSes });
    expect(ses()).toBe('sahibin_sesi');
    ajan().conversation_config.tts.voice_id = KASA_AJAN_AYARI.sesKimligi;
    expect((await kur({ kuru: true, ayar: yeniSes })).plan.ayarlar).toEqual([{ kod: 'konusanSes', eski: 'ElevenLabs', yeni: 'Yeni' }]);
    await kur({ ayar: yeniSes });
    expect(ses()).toBe('yeni_ses_1');
    expect(kayit!.yazilanSes).toBe('yeni_ses_1');
  });

  it('ses öncesi kurulan ajanda ses ilk güncellemede yazılır ve önizlemede görünür', async () => {
    await kur();
    ajan().conversation_config.tts.voice_id = 'elevenlabs_varsayilani';
    kayit = kasaAjanOku(JSON.stringify({ ...kayit, ses: undefined, yazilanSes: undefined, surum: 'eski' }));
    expect(kayit).toMatchObject({ etkin: true, ses: false });
    expect((await kur({ kuru: true })).plan.ayarlar).toEqual([{ kod: 'konusanSes', eski: 'ElevenLabs', yeni: 'Nergis' }]);
    await kur();
    expect(ses()).toBe(KASA_AJAN_AYARI.sesKimligi);
    expect(kayit!.ses).toBe(true);
  });

  it('ElevenLabs’in günlük ya da süre sınırı tutmazsa yazılı çalışır, ses açılmaz', async () => {
    for (const [kod, bozan] of [
      ['sinir', (a: Json) => (a.platform_settings.call_limits = { ...a.platform_settings.call_limits, daily_limit: 100000 })],
      ['sure', (a: Json) => (a.conversation_config.conversation.max_duration_seconds = 7200)],
    ] as const) {
      await kur();
      dusur(bozan);
      expect(await kur(), kod).toMatchObject({ etkin: true, tutmayan: [kod] });
      expect(kayit, kod).toMatchObject({ etkin: true, ses: false });
    }
  });
});

describe('yazma izni listesi', () => {
  const bosAjan = (id: string, ek: Json = {}) => el.ajanlar.set(id, { agent_id: id, name: 'Elle açılan', tags: ['elle'], conversation_config: { agent: { prompt: { prompt: '', tool_ids: [] } } }, platform_settings: {}, ...ek });

  it('Vercel’e girilen boş ajan kayıt yokken kullanılır: adı ve etiketleri kalır', async () => {
    bosAjan('agent_ortamdaki1');
    expect((await kur({ kuru: true, ortamAjani: 'agent_ortamdaki1' })).plan).toMatchObject({ ajan: 'ortam', ajanAdi: 'Elle açılan', ortamAtlandi: false });
    await kur({ ortamAjani: 'agent_ortamdaki1' });
    expect(kayit).toMatchObject({ ajan: 'agent_ortamdaki1', etkin: true });
    expect(el.ajanlar.size).toBe(1);
    expect(ajan().name).toBe('Elle açılan');
    expect(ajan().tags).toEqual(expect.arrayContaining(['elle', KASA_ETIKETI]));
    // Kayıt varken ortamdaki kimliğe bakılmaz
    bosAjan('agent_ortamdaki2');
    el.istekler.length = 0;
    await kur({ ortamAjani: 'agent_ortamdaki2' });
    expect(el.istekler.some((i) => i.yol.includes('ortamdaki2'))).toBe(false);
  });

  it('ortamdaki ajan başka araç taşıyorsa (Uzaktan’ın asistanı) ona dokunulmaz, ayrı ajan açılır', async () => {
    bosAjan('agent_uzaktan01', { conversation_config: { agent: { prompt: { prompt: 'Uzaktan', tool_ids: ['tool_uzaktan'] } } } });
    const once = structuredClone(el.ajanlar.get('agent_uzaktan01'));
    expect((await kur({ kuru: true, ortamAjani: 'agent_uzaktan01' })).plan).toMatchObject({ ajan: 'yeni', ortamAtlandi: true });
    await kur({ ortamAjani: 'agent_uzaktan01' });
    expect(kayit!.ajan).not.toBe('agent_uzaktan01');
    expect(el.ajanlar.get('agent_uzaktan01')).toEqual(once);
    expect(el.yazmalar().some((i) => JSON.stringify(i).includes('uzaktan01'))).toBe(false);
  });

  it('boş sayılmak için istem, ilk ileti, araç, hazır araç, bilgi tabanı ve numara da olmamalı; başka kurulumun işaretini taşıyan alınmaz', async () => {
    const prompt = (p: Json, agent: Json = {}): Json => ({ conversation_config: { agent: { ...agent, prompt: { prompt: '', tool_ids: [], ...p } } } });
    const dolu: [string, Json][] = [
      ['istem', prompt({ prompt: 'Sen bir asistansın' })],
      ['ilk ileti', prompt({}, { first_message: 'Merhaba' })],
      ['hazır araç', prompt({ built_in_tools: { end_call: null, transfer_to_number: { type: 'system' } } })],
      ['MCP', prompt({ mcp_server_ids: ['mcp_1'] })],
      ['ElevenLabs MCP', prompt({ native_mcp_server_ids: ['mcp_1'] })],
      ['bilgi tabanı', prompt({ knowledge_base: [{ id: 'kb' }] })],
      ['telefon numarası', { phone_numbers: [{ phone_number_id: 'x' }] }],
      ['kendi dil modeli', prompt({ llm: 'custom-llm', custom_llm: { url: 'https://model.ornek.test' } })],
      ['toplanan veri', { platform_settings: { data_collection: { ad: { type: 'string' } } } }],
      ['başarı ölçütü', { platform_settings: { evaluation: { criteria: [{ id: 'x' }] } } }],
      ['akış', { workflow: { nodes: { a: {}, b: {} }, edges: { e: {} } } }],
      ['kasa için kurulmuş ama kaydı yok', { ...prompt({ prompt: KASA_SISTEM_ISTEMI }), tags: [KASA_ETIKETI] }],
      ['başka kurulumun işareti', { tags: [KASA_ETIKETI, `asilpos-kasa-${'ef'.repeat(9)}`] }],
    ];
    for (const [ad, ek] of dolu) {
      kayit = null;
      el = sahteElevenLabs(ANAHTAR);
      bosAjan('agent_ortamdaki1', ek);
      const once = structuredClone(el.ajanlar.get('agent_ortamdaki1'));
      expect((await kur({ kuru: true, ortamAjani: 'agent_ortamdaki1' })).plan, ad).toMatchObject({ ajan: 'yeni', ortamAtlandi: true });
      await kur({ ortamAjani: 'agent_ortamdaki1' });
      expect(kayit!.ajan, ad).not.toBe('agent_ortamdaki1');
      expect(el.ajanlar.get('agent_ortamdaki1'), ad).toEqual(once);
    }
    // ElevenLabs'in boş ajanda da gönderdiği boş alanlar doluluk değildir
    kayit = null;
    bosAjan('agent_ortamdaki2', { ...prompt({ built_in_tools: { end_call: null }, mcp_server_ids: [], knowledge_base: [], custom_llm: null }, { first_message: '' }), platform_settings: { data_collection: {}, evaluation: { criteria: [] } }, phone_numbers: [], workflow: { nodes: { start_node: {} }, edges: {} } });
    expect((await kur({ kuru: true, ortamAjani: 'agent_ortamdaki2' })).plan).toMatchObject({ ajan: 'ortam', ortamAtlandi: false });
  });

  it('kapı yalnız kayıttaki ajana ve araçlara PATCH, oluşturmaya POST verir; başka yol ve yabancı kimlik durur', async () => {
    const kapi = new YazmaKapisi(false, [], { agents: new Set(['agent_bizim001']), tools: new Set(['tool_bizim001']) });
    const dene = (yontem: 'POST' | 'PATCH', yol: string) => kapi.yaz({ yontem, yol, alanlar: [], govde: {} }, async () => 'yazildi', 'kuru');
    expect(await dene('PATCH', '/v1/convai/agents/agent_bizim001')).toBe('yazildi');
    expect(await dene('PATCH', '/v1/convai/tools/tool_bizim001')).toBe('yazildi');
    expect(await dene('POST', '/v1/convai/agents/create')).toBe('yazildi');
    expect(await dene('POST', '/v1/convai/tools')).toBe('yazildi');
    for (const [y, yol] of [
      ['PATCH', '/v1/convai/agents/agent_yabanci01'],
      ['PATCH', '/v1/convai/tools/tool_yabanci01'],
      ['PATCH', '/v1/convai/tools/agent_bizim001'],
      ['POST', '/v1/convai/agents/agent_bizim001'],
      ['POST', '/v1/convai/secrets'],
      ['PATCH', '/v1/convai/agents/agent_bizim001/branches'],
    ] as const)
      await expect(dene(y, yol), yol).rejects.toThrow(KurulumDurdu);
  });

  it('telefon ajanına hiçbir yoldan yazılamaz: kayıtta, ortamda, işaretli listede ya da oluşturma yanıtında', async () => {
    const isaret = 'cd'.repeat(9);
    const bos: KasaAjanKaydi = { isaret, ajan: null, araclar: {}, etkin: false, ses: false, yazilanSes: null, surum: null, at: null, kim: null };
    const senaryolar: [string, () => Promise<unknown>][] = [
      ['kayıtta', () => ((kayit = { ...bos, ajan: TELEFON_AJANI, etkin: true }), kur())],
      ['ortamda', () => ((kayit = null), kur({ ortamAjani: TELEFON_AJANI }))],
      ['işaretli listede', () => ((kayit = bos), kur())],
      ['araç kimliğinde', () => ((kayit = { ...bos, araclar: { kasa_urun_ara: TELEFON_AJANI } }), kur())],
      ['oluşturma yanıtında', () => ((kayit = null), (el.kanca.sonraki = TELEFON_AJANI), kur())],
    ];
    for (const [ad, calistir] of senaryolar) {
      el = sahteElevenLabs(ANAHTAR);
      bosAjan(TELEFON_AJANI, { tags: [KASA_ETIKETI, `asilpos-kasa-${isaret}`] });
      el.araclar.set(TELEFON_AJANI, { name: 'kasa_urun_ara' });
      const once = structuredClone(el.ajanlar.get(TELEFON_AJANI));
      await calistir().catch((e: unknown) => expect(e, ad).toBeInstanceOf(KurulumDurdu));
      expect(el.yazmalar().filter((i) => JSON.stringify(i).includes(TELEFON_AJANI)), ad).toEqual([]);
      if (ad !== 'oluşturma yanıtında') expect(el.ajanlar.get(TELEFON_AJANI), ad).toEqual(once);
      expect(kayit?.ajan === TELEFON_AJANI && kayit.etkin && ad !== 'kayıtta', ad).toBe(false);
    }
  });

  it('korunan ajanlar özetleriyle tanınır (kimlikleri koda yazılmaz); ağ katmanı da onlara yazmaz', async () => {
    expect(KORUNAN_OZETLER).toHaveLength(2);
    expect(KORUNAN_OZETLER[0]).toBe(createHash('sha256').update(TELEFON_AJANI).digest('hex'));
    expect(korunanMi(`/v1/convai/agents/${TELEFON_AJANI}`)).toBe(true);
    expect(korunanMi(JSON.stringify({ a: [`x ${TELEFON_AJANI} y`] }))).toBe(true);
    expect(korunanMi('/v1/convai/agents/agent_baska0001')).toBe(false);
    expect(korunanMi('/v1/convai/agents/agent_baska0001', ['agent_baska0001'])).toBe(true);
    const ist = fetchIstemcisi(ANAHTAR, el.fetch, ['agent_baska0001']);
    for (const id of [TELEFON_AJANI, 'agent_baska0001']) {
      await expect(ist.ajanGuncelle(id, {})).rejects.toThrow(KurulumDurdu);
      await expect(ist.aracGuncelle(id, {})).rejects.toThrow(KurulumDurdu);
      await expect(ist.ajanOlustur({ name: id })).rejects.toThrow(KurulumDurdu);
    }
    expect(el.istekler).toEqual([]);
  });
});

describe('kayıt', () => {
  it('bozuk ya da biçimsiz kayıt yok sayılır; araç kimlikleri süzülür', () => {
    const iyi: KasaAjanKaydi = { isaret: 'ab'.repeat(9), ajan: 'agent_iyi000001', araclar: { kasa_urun_ara: 'tool_1234567' }, etkin: true, ses: true, yazilanSes: 'ses_bir', surum: 'x', at: 5, kim: 'a@b.c' };
    expect(kasaAjanOku(JSON.stringify(iyi))).toEqual(iyi);
    for (const x of [null, '', '{', '[]', JSON.stringify({ ...iyi, isaret: '../x' }), JSON.stringify({ ...iyi, isaret: 7 })]) expect(kasaAjanOku(x)).toBeNull();
    expect(kasaAjanOku(JSON.stringify({ ...iyi, ajan: 'a/../b' }))).toMatchObject({ ajan: null, etkin: false });
    expect(kasaAjanOku(JSON.stringify({ ...iyi, araclar: { kasa_urun_ara: '../agents/x', baska: 'tool_1234567' } }))!.araclar).toEqual({});
  });

  it('kod ve belgede ikinci korunan ajanın ham kimliği yok; anahtar hata iletisine girmez', async () => {
    for (const f of ['api/_asistan-kurulum.ts', 'api/_asistan.ts', 'scripts/elevenlabs-setup.ts', 'docs/ASISTAN-SES.md']) {
      const ham = (readFileSync(f, 'utf8').match(/agent_[a-z0-9]{20,}/g) ?? []).filter((x) => x !== TELEFON_AJANI);
      expect(ham, f).toEqual([]);
    }
    el.kanca.yazmaIzni = false;
    const e = await kur().catch((x: Error) => x);
    expect(String(e)).toContain('401');
    expect(String(e)).not.toContain(ANAHTAR);
  });
});
