// USB etiket yazıcısı köprüsünü gerçek Windows'ta dener (.github/workflows/windows.yml): kasadaki yolla açılır
// (server/lib/etiket-kopru.ts › EtiketKopru), betik Windows PowerShell 5.1'de (64 bit) derlenir, takılı yazıcıları
// hatasız listeler, komuta yanıt verir ve kendisi kapanır. Makinede USB yazıcı olmadığı için yazma sınanmaz.
//
//   npx tsx scripts/kasa/windows/etiket-kopru-dene.ts        (Windows)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BridgeProcess } from '../../../server/okc/token-kablo';
import { EtiketKopru, gercekSpawn, komutSatiri, powershell64 } from '../../../server/lib/etiket-kopru';

if (process.platform !== 'win32') {
  console.error('Bu deneme yalnız Windows’ta koşar');
  process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), 'asilpos-etiket-'));
const surum = execFileSync(powershell64(), ['-NoProfile', '-NonInteractive', '-Command', '"$($PSVersionTable.PSVersion) $([Environment]::Is64BitProcess)"'], { encoding: 'utf8' }).trim();

let cikti = '';
let hatalar = '';
let kod: number | null | undefined;
let zorla = false;
let surec: BridgeProcess | null = null;
const kopru = new EtiketKopru({
  dir,
  spawner: (betik, klasor) => {
    const p = gercekSpawn(betik, klasor);
    p.stdout?.on('data', (b) => (cikti += String(b)));
    p.stderr?.on('data', (b) => (hatalar += String(b)));
    p.on('exit', (k) => (kod = k));
    surec = p;
    return { stdin: p.stdin, stdout: p.stdout, stderr: p.stderr, on: p.on.bind(p) as BridgeProcess['on'], kill: () => ((zorla = true), p.kill()) };
  },
});

async function olana(fn: () => boolean, ms: number): Promise<number | null> {
  const bas = Date.now();
  while (!fn()) {
    if (Date.now() - bas > ms) return null;
    await new Promise((r) => setTimeout(r, 50));
  }
  return Date.now() - bas;
}

kopru.start();
const hazir = await olana(() => kopru.hal.asama === 'hazir' || kopru.hal.asama === 'hata', 90_000);
const asama = { ...kopru.hal };
const liste = await olana(() => cikti.includes('"t":"cihaz"'), 15_000);
surec!.stdin?.write(komutSatiri('dene', 'durum', 'yok', new Uint8Array([1])));
const yanit = await olana(() => cikti.includes('"id":"dene"'), 5_000);
kopru.stop();
const kapanis = await olana(() => kod !== undefined, 15_000);

const denetimler: [string, boolean][] = [
  [`Windows PowerShell 5.1, 64 bit (${surum})`, /^5\.1\..* True$/.test(surum)],
  [`betik derlendi ve hazır (${hazir} ms, ${asama.asama}${asama.neden ? `: ${asama.neden}` : ''})`, asama.asama === 'hazir'],
  [`takılı yazıcılar listelendi (${liste} ms)`, liste !== null],
  ['takılı olmayan yazıcı komutu reddedildi', yanit !== null && cikti.includes('"kod":"cihaz_yok"')],
  [`kendisi kapandı (${kapanis} ms, kod ${kod}, zorla ${zorla})`, kod === 0 && !zorla],
  [`hata çıktısı yok (${hatalar.trim().slice(0, 500)})`, !hatalar.trim()],
];
let dusen = 0;
for (const [ad, tamam] of denetimler) {
  console.log(`${tamam ? 'TAMAM' : 'HATA '} ${ad}`);
  if (!tamam) dusen++;
}
console.log(cikti.trim());
rmSync(dir, { recursive: true, force: true });
process.exit(dusen ? 1 : 0);
