// AsilPOS Uzaktan'ın rapor asistanının ElevenLabs kurulumu (docs/ASISTAN-SES.md › Kurulum betiği). Canlıda sahip ya da yetkili
// kişi çalıştırır:
//
//   npx tsx --env-file=<depo dışı ortam dosyası> scripts/elevenlabs-setup.ts --kuru
//   npx tsx --env-file=<depo dışı ortam dosyası> scripts/elevenlabs-setup.ts --kok https://<uzaktan adresi> [--gizli-yenile] [--webhook <webhook kimliği>]
//
// Ortam: ELEVENLABS_API_KEY, ELEVENLABS_POS_AGENT_ID (ajan ElevenLabs'te önceden oluşturulur; betik ajan oluşturmaz),
// AGENT_TOOL_SECRET (araç başlığının gizli değeri; ElevenLabs'e "secret" olarak gider), isteğe bağlı ASISTAN_SES_KOKU (--kok)
// ve ELEVENLABS_KORUNAN_AJANLAR (virgülle; betiğin ASLA yazmayacağı başka ajanlar).
//
// Tekrar çalıştırılabilir: ajan kimlikten bulunur; araç gizli değeri adıyla yoksa oluşturulur (varsa yalnız --gizli-yenile ile
// güncellenir); araçlar ajanın kendi araçları arasında adıyla aranır, fark varsa güncellenir, yoksa oluşturulur; ajanın
// yalnız yönetilen alanları (dil, istem, araç listesi, kimlik doğrulama, ses kaydı kapalı, en uzun görüşme, görüşme
// başında "yalnız metin" ve istem izni, tarayıcıya giden olaylar) farklıysa yazılır. Kasa içi asistanın ajanı AYRIDIR ve
// bu betikle değil, Uzaktan › Erişim › Asistan kartının düğmesiyle kurulur; ikisinin ortak çekirdeği (`kur`, `kasaKur`,
// yazma kapısı, ağ istemcisi) api/_asistan-kurulum.ts'tedir.
// İkinci çalıştırma fark yoksa hiçbir yazma çağrısı yapmaz. --kuru: hiçbir yazma çağrısı yapmaz (yalnız GET), yapacağı
// her yazmayı (yöntem, yol, alan adları) listeler. Telefon ajanının (ve korunan ajanların) kimliği hedefte, yolda ya da
// gövdede görülürse betik durur. Gizli değerler hiçbir çıktıya yazılmaz. Düz fetch (yeni paket yok). Çıkış: 0 tamam, 1 durdu.
import { pathToFileURL } from 'node:url';
import { fetchIstemcisi, korunanlariOku, kur } from '../api/_asistan-kurulum.js';

async function main() {
  const arg = (ad: string) => {
    const i = process.argv.indexOf(ad);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    console.log('DURDU: ELEVENLABS_API_KEY ortamda yok');
    process.exit(1);
  }
  const korunan = korunanlariOku(process.env.ELEVENLABS_KORUNAN_AJANLAR);
  const sonuc = await kur(fetchIstemcisi(apiKey, fetch, korunan), {
    kuru: process.argv.includes('--kuru'),
    agentId: process.env.ELEVENLABS_POS_AGENT_ID,
    kok: arg('--kok') ?? process.env.ASISTAN_SES_KOKU ?? '',
    aracGizlisi: process.env.AGENT_TOOL_SECRET,
    gizliYenile: process.argv.includes('--gizli-yenile'),
    webhookId: arg('--webhook'),
    korunan,
    cikti: (satir) => console.log(satir),
  });
  process.exit(sonuc.kod);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
