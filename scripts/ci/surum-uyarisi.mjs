// "Sürüm uyarısı" (CI, yalnız PR'da): kullanıcıya dönük kod (src/, server/, shared/, api/) değişti ama package.json
// sürümü ana daldakinden büyük değilse GitHub'da UYARI yazar (AGENTS.md › Sürüm). İş düşmez: çıkış kodu her zaman 0;
// yalnız not düşer. Saf karar `surumKarari`, git okuması aşağıda (tests/surum.test.ts denetler).
// Kullanım: BASE_REF=main HEAD_SHA=<baş> node scripts/ci/surum-uyarisi.mjs   (depo tam geçmişle indirilmiş olmalı)
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Sürümü artırmayı gerektiren dizinler: kullanıcının gördüğü ya da kasanın davrandığı kod */
export const KULLANICIYA_DONUK = /^(src|server|shared|api)\//;

/** "0.4.0" → [0, 4, 0]; anlaşılmazsa null */
export function surumAyir(v) {
  const m = /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(String(v ?? '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** a > b mi (sayısal; anlaşılmayan sürüm büyük sayılmaz) */
export function surumBuyuk(a, b) {
  const x = surumAyir(a);
  const y = surumAyir(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/**
 * Karar (saf): `dosyalar` PR'ın değiştirdiği yollar, `ana` ve `dal` iki taraftaki package.json sürümü, `changelog`
 * CHANGELOG.md'nin değişip değişmediği. Uyarı metinlerinin listesi; boşsa her şey yolunda
 */
export function surumKarari({ dosyalar, ana, dal, changelog = true }) {
  const kod = dosyalar.filter((f) => KULLANICIYA_DONUK.test(f));
  if (!kod.length) return [];
  const uyarilar = [];
  if (!surumAyir(dal)) uyarilar.push(`package.json sürümü okunamadı ("${dal}"); "x.y.z" biçiminde olmalı.`);
  else if (!surumBuyuk(dal, ana)) {
    uyarilar.push(
      `Kullanıcıya dönük kod değişti (${kod.slice(0, 3).join(', ')}${kod.length > 3 ? ` ve ${kod.length - 3} dosya daha` : ''}) ama package.json sürümü (${dal}) ana daldakinden (${ana}) büyük değil. Özellikse ikinci haneyi, düzeltmeyse üçüncüyü artırın (AGENTS.md › Sürüm).`,
    );
  }
  if (!changelog) uyarilar.push('CHANGELOG.md\'ye bu değişiklik için bir satır eklenmedi (AGENTS.md › Sürüm).');
  return uyarilar;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const surumOku = (ref) => JSON.parse(git('show', `${ref}:package.json`)).version;

function main() {
  const baseRef = process.env.BASE_REF || 'main';
  const head = process.env.HEAD_SHA || 'HEAD';
  const taban = `origin/${baseRef}`;
  const dosyalar = git('diff', '--name-only', `${taban}...${head}`).split('\n').filter(Boolean);
  const uyarilar = surumKarari({ dosyalar, ana: surumOku(taban), dal: surumOku(head), changelog: dosyalar.includes('CHANGELOG.md') });
  if (!uyarilar.length) {
    console.log('Sürüm uyarısı yok.');
    return;
  }
  for (const u of uyarilar) console.log(`::warning title=Sürüm uyarısı::${u}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Sürüm uyarısı\n\n${uyarilar.map((u) => `- ${u}`).join('\n')}\n\nBu bir uyarıdır, iş düşmez.\n`);
}

// Yalnız doğrudan çalıştırılınca (testler içe aktarır)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    // Denetim yardımcıdır: okunamazsa da PR'ı düşürmez
    console.log(`::warning title=Sürüm uyarısı::Sürüm denetimi yapılamadı: ${String(e?.message ?? e).split('\n')[0]}`);
  }
}
