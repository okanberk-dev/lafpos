// Kasa içi asistanın ElevenLabs kurulumu (docs/ASISTAN-SES.md › Kasa içi asistan). Sahip ya da yetkili kişi çalıştırır:
//
//   npx tsx --env-file=<depo dışı ortam dosyası> scripts/elevenlabs-kasa-setup.ts --kuru
//   npx tsx --env-file=<depo dışı ortam dosyası> scripts/elevenlabs-kasa-setup.ts
//
// Ortam: ELEVENLABS_API_KEY, ELEVENLABS_KASA_AGENT_ID (ajan ElevenLabs'te önceden boş oluşturulur; betik ajan oluşturmaz),
// isteğe bağlı ELEVENLABS_POS_AGENT_ID (Uzaktan'daki asistanın ajanı: kasa ajanı onunla aynıysa betik durur) ve
// ELEVENLABS_KORUNAN_AJANLAR (virgülle; betiğin ASLA yazmayacağı başka ajanlar).
//
// Kasa ajanının bütün araçları İSTEMCİ aracıdır (shared/kasa-asistan.ts `KASA_ARACLARI`): kasanın tarayıcısında çalışır,
// kasanın uçlarını oturumdaki kişinin yetkisiyle çağırır. Bu yüzden gizli değer ve araç adresi yoktur. Ajan yalnız yazılı
// sohbet içindir: görüşme metin kipinde, ses kaydı kapalı.
//
// Tekrar çalıştırılabilir (scripts/elevenlabs-setup.ts ile aynı kapı): araçlar ajanın kendi araçları arasında adıyla
// aranır, fark varsa güncellenir, yoksa oluşturulur; ajanın yalnız yönetilen alanları farklıysa yazılır; ikinci çalıştırma
// fark yoksa hiçbir yazma yapmaz. --kuru: yalnız GET, yapacağı yazmaları listeler. Telefon ajanının, Uzaktan ajanının ya da
// korunan ajanların kimliği yolda ya da gövdede görülürse durur. Çıkış: 0 tamam, 1 durdu.
import { pathToFileURL } from 'node:url';
import { KASA_ARACLARI, KASA_SISTEM_ISTEMI } from '../shared/kasa-asistan.js';
import { DIL, farklar, fetchIstemcisi, type Json, KurulumDurdu, type KurulumIstemcisi, SAAT_DILIMI, TELEFON_AJANI, type YazmaCagrisi, YazmaKapisi } from './elevenlabs-setup.js';

/**
 * Görüşmenin en uzun süresi (sn): kasada pencere kapansa da görüşme açık kalır, 5 dakika boşta kalınca kasa kapatır
 * (src/components/KasaAsistani.tsx). Yarım saatten uzunu yeni görüşme
 */
export const KASA_GORUSME_EN_COK_SN = 1800;
/** Yazılı sohbetin tarayıcıda beklediği olaylar (shared/asistan-istemci.ts `gelenOlay`): ajanın metni ve istemci aracı çağrısı */
export const KASA_ISTEMCI_OLAYLARI = ['agent_response', 'client_tool_call'] as const;
/**
 * Görüşme başında kasanın geçersiz kılmasına izin verilen alanlar: kasa her görüşmede `conversation.text_only` gönderir
 * (`baslangicIletisi`); ElevenLabs izni açılmamış alanı görüşme başında reddeder. Başka izin açılmaz
 */
export const KASA_GECERSIZ_KILMA_IZINLERI = { conversation: { text_only: true } } as const;

export interface KasaKurulumSecenekleri {
  kuru: boolean;
  /** ELEVENLABS_KASA_AGENT_ID */
  agentId: string | undefined;
  /** ELEVENLABS_POS_AGENT_ID (varsa: kasa ajanı onunla aynı olamaz) */
  posAgentId?: string;
  korunan?: readonly string[];
  cikti: (satir: string) => void;
}

const nesne = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

export async function kasaKur(istemci: KurulumIstemcisi, s: KasaKurulumSecenekleri): Promise<{ kod: 0 | 1; yazmalar: YazmaCagrisi[] }> {
  const pos = s.posAgentId?.trim() ?? '';
  const korunan = [TELEFON_AJANI, ...(pos ? [pos] : []), ...(s.korunan ?? [])].filter((x) => x.trim());
  const kapi = new YazmaKapisi(s.kuru, korunan);
  const yaz = s.cikti;
  const agentId = s.agentId?.trim() ?? '';
  try {
    if (!agentId) throw new KurulumDurdu('ELEVENLABS_KASA_AGENT_ID ortamda yok: ElevenLabs’te boş bir ajan oluşturup kimliğini girin');
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(agentId)) throw new KurulumDurdu('ELEVENLABS_KASA_AGENT_ID biçimsiz');
    if (agentId === pos) throw new KurulumDurdu('Kasa ajanı Uzaktan’daki asistanın ajanıyla aynı: kasa için ayrı bir ajan oluşturun (hiçbir çağrı yapılmadı)');
    if (korunan.includes(agentId)) throw new KurulumDurdu('ELEVENLABS_KASA_AGENT_ID telefon ajanının (korunan ajanın) kimliği: hiçbir çağrı yapılmadı');

    const ajan = await istemci.ajanGetir(agentId);
    if (!ajan) throw new KurulumDurdu('ELEVENLABS_KASA_AGENT_ID ile ajan bulunamadı');
    yaz(`kasa ajanı: ${agentId} (var)`);

    // 1. Araçlar: yalnız ajanın kendi araçları arasında adıyla (başka ajanın aynı adlı aracına dokunulmaz)
    const promptu = nesne(nesne(nesne(ajan.conversation_config).agent).prompt);
    const ajanAraclari = Array.isArray(promptu.tool_ids) ? (promptu.tool_ids as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const hepsi = await istemci.araclar();
    const yonetilen = new Set(KASA_ARACLARI.map((t) => t.name));
    const kimlikler: string[] = [];
    let aracYazma = 0;
    for (const t of KASA_ARACLARI) {
      const var_ = hepsi.find((x) => ajanAraclari.includes(x.id) && x.tool_config?.name === t.name);
      if (var_) {
        kimlikler.push(var_.id);
        const f = farklar(t, var_.tool_config);
        if (f.length) {
          await kapi.yaz({ yontem: 'PATCH', yol: `/v1/convai/tools/${var_.id}`, alanlar: f.map((x) => `tool_config.${x.replace(/\[\d+\].*$/, '')}`), govde: { tool_config: t } }, () => istemci.aracGuncelle(var_.id, t as unknown as Json), undefined);
          aracYazma++;
        }
      } else {
        const r = await kapi.yaz({ yontem: 'POST', yol: '/v1/convai/tools', alanlar: ['tool_config'], govde: { tool_config: t } }, () => istemci.aracOlustur(t as unknown as Json), { id: `(kuru: ${t.name})` });
        kimlikler.push(r.id);
        aracYazma++;
      }
    }
    yaz(`araçlar: ${kimlikler.length} (${aracYazma} yazma)`);
    const yabanci = ajanAraclari.filter((id) => !yonetilen.has(String(hepsi.find((x) => x.id === id)?.tool_config?.name ?? '')));
    if (yabanci.length) yaz(`ajanın başka ${yabanci.length} aracı var: dokunulmadı (kasada bilinmeyen araç "Bu araç kasada yok" döner)`);

    // 2. Ajanın yönetilen alanları. Olay listesi varsa eksik olan eklenir (var olan çıkarılmaz), yoksa yazılmaz
    const olaylar = nesne(nesne(ajan.conversation_config).conversation).client_events;
    const istenenOlaylar = Array.isArray(olaylar) ? [...new Set([...olaylar.filter((x): x is string => typeof x === 'string'), ...KASA_ISTEMCI_OLAYLARI])] : undefined;
    const istenen: Json = {
      conversation_config: {
        agent: { language: DIL, prompt: { prompt: KASA_SISTEM_ISTEMI, tool_ids: [...kimlikler, ...yabanci], timezone: SAAT_DILIMI } },
        conversation: { text_only: true, max_duration_seconds: KASA_GORUSME_EN_COK_SN, ...(istenenOlaylar ? { client_events: istenenOlaylar } : {}) },
      },
      platform_settings: {
        auth: { enable_auth: true },
        privacy: { record_voice: false },
        overrides: { conversation_config_override: KASA_GECERSIZ_KILMA_IZINLERI },
      },
    };
    const f = farklar(istenen, ajan);
    if (f.length) {
      const govde = Object.fromEntries(Object.entries(istenen).filter(([k]) => f.some((x) => x === k || x.startsWith(`${k}.`))));
      await kapi.yaz({ yontem: 'PATCH', yol: `/v1/convai/agents/${agentId}`, alanlar: [...new Set(f.map((x) => x.replace(/\[\d+\].*$/, '')))], govde }, () => istemci.ajanGuncelle(agentId, govde), undefined);
      yaz(`kasa ajanı: ${f.length} alan güncellenecek`);
    } else yaz('kasa ajanı: fark yok, yazılmadı');
    yaz('Vercel’de ELEVENLABS_KASA_AGENT_ID bu kimlik olmalı; kasada Yönetim › Ayarlar › Kasa ve gün › Kasa asistanı açılır');
  } catch (e) {
    yaz(`DURDU: ${e instanceof KurulumDurdu ? e.message : `beklenmeyen hata (${e instanceof Error ? e.name : 'hata'})`}`);
    return bitir(1);
  }
  return bitir(0);

  function bitir(kod: 0 | 1) {
    if (s.kuru) {
      yaz(`kuru çalıştırma: ${kapi.yazmalar.length} yazma çağrısı YAPILMADI:`);
      for (const c of kapi.yazmalar) yaz(`  ${c.yontem} ${c.yol}: ${c.alanlar.join(', ')}`);
    } else yaz(`yazma çağrısı: ${kapi.yazmalar.length}`);
    return { kod, yazmalar: kapi.yazmalar };
  }
}

async function main() {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    console.log('DURDU: ELEVENLABS_API_KEY ortamda yok');
    process.exit(1);
  }
  const sonuc = await kasaKur(fetchIstemcisi(apiKey), {
    kuru: process.argv.includes('--kuru'),
    agentId: process.env.ELEVENLABS_KASA_AGENT_ID,
    posAgentId: process.env.ELEVENLABS_POS_AGENT_ID,
    korunan: (process.env.ELEVENLABS_KORUNAN_AJANLAR ?? '').split(',').map((x) => x.trim()).filter(Boolean),
    cikti: (satir) => console.log(satir),
  });
  process.exit(sonuc.kod);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
