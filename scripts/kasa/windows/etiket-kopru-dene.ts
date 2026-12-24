// USB etiket yazıcısı köprüsünü gerçek Windows'ta dener (.github/workflows/windows.yml): kasadaki yolla açılır
// (server/lib/etiket-kopru.ts › EtiketKopru), betik Windows PowerShell 5.1'de (64 bit) derlenir, takılı yazıcıları
// hatasız listeler, komuta yanıt verir ve kendisi kapanır. Makinede USB yazıcı olmadığı için gerçek yazıcıya yazma
// sınanmaz; yazım, bekleme ve iptal, yazıcının yerine konan adlandırılmış boruda denenir.
//
//   npx tsx scripts/kasa/windows/etiket-kopru-dene.ts        (Windows)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BridgeProcess } from '../../../server/okc/token-kablo';
import { EtiketKopru, type EtiketKopruError, gercekSpawn, komutSatiri, powershell64 } from '../../../server/lib/etiket-kopru';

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
function denetle(ad: string, tamam: boolean) {
  console.log(`${tamam ? 'TAMAM' : 'HATA '} ${ad}`);
  if (!tamam) dusen++;
}
for (const [ad, tamam] of denetimler) denetle(ad, tamam);
console.log(cikti.trim());
await boruDenemesi();
rmSync(dir, { recursive: true, force: true });
process.exit(dusen ? 1 : 0);

/**
 * Bıraktığı işlemi geç bırakan ya da hiç bırakmayan yazıcı: betiğin aygıt listesi bir boruya çevrilir, `CancelIoEx`
 * etkisiz kılınır; borunun öbür ucu okumadıkça yazım sürer. Kural: işlem gerçekten bitmeden iptal yanıtı verilmez ve
 * yazıcıya yeni etiket gönderilmez
 */
async function boruDenemesi() {
  const boru = `asilpos-etiket-${process.pid}`;
  const yol = `\\\\.\\pipe\\${boru}`;
  const uclar: Socket[] = [];
  const sunucu = createServer({ pauseOnConnect: true }, (soket) => {
    soket.on('error', () => {});
    uclar.push(soket);
  });
  await new Promise<void>((tamam, red) => sunucu.once('error', red).listen(yol, tamam));

  const degisiklikler: [string, string][] = [
    ['  [DllImport("kernel32.dll", SetLastError = true)]\n  static extern bool CancelIoEx(SafeFileHandle h, IntPtr ov);', '  static bool CancelIoEx(SafeFileHandle h, IntPtr ov) { return true; }'],
    ['  static List<Cihaz> Takililar() {', `  static List<Cihaz> Takililar() {\n    Cihaz c = new Cihaz();\n    c.Yol = @"${yol}";\n    return new List<Cihaz>(new Cihaz[] { c });\n  }\n\n  static List<Cihaz> GercekTakililar() {`],
    ['const int YavasMs = 15000;', 'const int YavasMs = 1000;'],
    ['const int KimlikDenemesi = 3;', 'const int KimlikDenemesi = 0;'],
  ];
  let oldurulen = 0;
  const k = new EtiketKopru({
    dir,
    spawner: (betik, klasor) => {
      let metin = readFileSync(betik, 'utf8');
      for (const [eski, yeni] of degisiklikler) {
        if (metin.split(eski).length !== 2) throw new Error(`Betikte bulunamadı: ${eski}`);
        metin = metin.replace(eski, () => yeni);
      }
      const deneme = join(klasor, 'etiket-kopru-boru.ps1');
      writeFileSync(deneme, metin, 'utf8');
      const p = gercekSpawn(deneme, klasor);
      p.stderr?.on('data', (b) => console.log(`boru: ${String(b).trim()}`));
      return { stdin: p.stdin, stdout: p.stdout, stderr: p.stderr, on: p.on.bind(p) as BridgeProcess['on'], kill: () => (oldurulen++, p.kill()) };
    },
  });
  const bekle = (ms: number) => new Promise((r) => setTimeout(r, ms));
  /** Yazım; `sonuc` bitince 'tamam' ya da hata kodu */
  const yaz = (boy: number) => {
    const y = { bekledi: false, sonuc: null as string | null, yarim: false };
    k.yaz(yol, new Uint8Array(boy), () => (y.bekledi = true)).then(
      () => (y.sonuc = 'tamam'),
      (e: EtiketKopruError) => ((y.sonuc = e.kod), (y.yarim = e.yarim)),
    );
    return y;
  };
  const BUYUK = 200_000; // borunun tamponuna sığmaz
  try {
    k.start();
    if ((await olana(() => k.cihazlar().length > 0, 90_000)) === null) return denetle(`boru yazıcı olarak listelendi (${k.hal.asama}: ${k.hal.neden})`, false);

    const once = yaz(1_000);
    await olana(() => once.sonuc !== null && uclar.length > 0, 5_000);
    denetle(`yazım yazıcıya geçer (${once.sonuc})`, once.sonuc === 'tamam' && uclar.length === 1);

    // Bırakılmayan soru: durum bilinmiyor döner, etiket soru bitene dek gönderilmez, bitince kendiliğinden gider
    const durum = await k.durum(yol, new Uint8Array(BUYUK));
    const etiket = yaz(1_000);
    await olana(() => etiket.bekledi || etiket.sonuc !== null, 5_000);
    denetle(
      `süren soru bitmeden etiket gönderilmez (${uclar.length} bağlantı, ${etiket.sonuc})`,
      durum.kagitYok === null && durum.yanit.length === 0 && etiket.bekledi && etiket.sonuc === null && uclar.length === 2,
    );
    uclar[1]?.resume();
    await olana(() => etiket.sonuc !== null && uclar.length > 2, 5_000);
    denetle(`soru bitince etiket gider (${etiket.sonuc})`, etiket.sonuc === 'tamam' && uclar.length === 3);

    // Geç bırakılan yazım: iptal yanıtı ancak yazım bitince gelir, köprü kapatılmaz
    const gec = yaz(BUYUK);
    await olana(() => gec.bekledi, 5_000);
    const gecIptal = k.iptal(yol);
    await bekle(3_000);
    const erken = gec.sonuc;
    uclar.at(-1)?.resume();
    await gecIptal;
    await olana(() => gec.sonuc !== null, 1_000);
    denetle(`iptal yanıtı yazım bırakılınca gelir (önce ${erken}, sonra ${gec.sonuc})`, gec.bekledi && erken === null && gec.sonuc === 'iptal' && gec.yarim && oldurulen === 0);

    // Hiç bırakılmayan yazım: yanıt gelmez, sunucu köprüyü kapatır
    const asili = yaz(BUYUK);
    await olana(() => asili.bekledi, 5_000);
    await k.iptal(yol);
    await olana(() => asili.sonuc !== null, 5_000);
    denetle(`bırakılmayan yazımda köprü kapatılır (${asili.sonuc}, ${oldurulen} kez)`, asili.sonuc === 'kapali' && asili.yarim && oldurulen === 1);
  } finally {
    k.stop();
    for (const u of uclar) u.destroy();
    sunucu.close();
  }
}
