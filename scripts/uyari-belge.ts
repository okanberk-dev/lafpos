import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { cevir } from '../shared/dil';
import { UYARI_KODLARI, type UyariKod, uyariAnahtari, uyariKodu } from '../shared/uyari-kodlari';

/**
 * `docs/UYARILAR.md`yi üretir: `npm run uyari:belge`. Metinler sözlükten, düzey ve neden koddan (shared/uyari-kodlari.ts),
 * kodun geçtiği dosyalar kaynaktan okunur (satır numarası yazılmaz: belge her düzenlemede değişmesin). Elle düzenlenmez;
 * tests/uyari-kodlari.test.ts belgenin güncel olduğunu denetler
 */
const KOK = fileURLToPath(new URL('..', import.meta.url));
const KLASORLER = ['server', 'shared', 'src', 'demo', 'api'];
/** Listenin kendisi ve metinleri: kodun kullanıldığı yer sayılmaz */
const LISTE = ['shared/uyari-kodlari.ts', 'shared/dil/tr.ts', 'shared/dil/en.ts'];
export const BELGE = join(KOK, 'docs/UYARILAR.md');

function dosyalar(klasor: string): string[] {
  return readdirSync(join(KOK, klasor), { withFileTypes: true, recursive: true })
    .filter((d) => d.isFile() && /\.(ts|tsx)$/.test(d.name))
    .map((d) => relative(KOK, join(d.parentPath, d.name)).split(sep).join('/'));
}

/** Kaynakta yazan kod (`'K-301'`) → geçtiği dosyalar. Yorumdaki kod sayılmaz: yalnız metin değerleri */
export function kodunYerleri(): Map<string, string[]> {
  const yerler = new Map<string, Set<string>>();
  for (const dosya of KLASORLER.flatMap(dosyalar)) {
    if (LISTE.includes(dosya)) continue;
    const metin = readFileSync(join(KOK, dosya), 'utf8');
    if (!/[KU]-\d{3}/.test(metin)) continue;
    const gez = (n: ts.Node) => {
      if (ts.isStringLiteralLike(n)) for (const m of n.text.matchAll(/\b[KU]-\d{3}\b/g)) yerler.set(m[0], (yerler.get(m[0]) ?? new Set()).add(dosya));
      ts.forEachChild(n, gez);
    };
    gez(ts.createSourceFile(dosya, metin, ts.ScriptTarget.Latest, true, dosya.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  }
  return new Map([...yerler].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, [...v].sort()]));
}

const HATA_KAYDI = { evet: 'evet', dusebilir: 'yazılamayabilir', hayir: 'hayır' } as const;
const DUZEY = { bilgi: 'bilgi', uyari: 'uyarı', hata: 'hata', dur: 'dur' } as const;
const hucre = (m: string) => m.replace(/[\\|]/g, '\\$&');

export function uyariBelgesi(): string {
  const yerler = kodunYerleri();
  const satirlar = (Object.keys(UYARI_KODLARI) as UyariKod[]).map((kod) => {
    const u = uyariKodu(kod);
    const m = (alan: 'baslik' | 'neden' | 'yap') => hucre(cevir('tr', uyariAnahtari(kod, alan)));
    const baslik = `${m('baslik')} / ${hucre(cevir('en', uyariAnahtari(kod, 'baslik')))}`;
    return `| ${kod}${u.emekli ? ' (emekli)' : ''} | ${baslik} | ${m('neden')} | ${hucre(u.teknik)} | ${m('yap')} | ${DUZEY[u.duzey]} | ${HATA_KAYDI[u.hataKaydi]} | ${(yerler.get(kod) ?? []).map((d) => `\`${d}\``).join(', ') || '-'} |`;
  });
  return `# Uyarı kodları

Bu dosyayı \`npm run uyari:belge\` üretir; elle düzenlenmez. Kod listesi \`shared/uyari-kodlari.ts\`, metinler sözlükte
(\`uyariKod.*\`).

Bir uyarının sonundaki kod nedenini, yanındaki kayıt numarası o olayı gösterir: "(K-900, kayıt 12)". Kayıt, Yönetim › Hata
kaydı'ndaki satırdır. \`K\` kasa, \`U\` AsilPOS Uzaktan; \`P\` ile başlayan kodlar Asil yönetim panelinindir ve panelin kendi
belgesinde anlatılır. Kasada Yardım ekranındaki aramaya kod yazılınca açıklaması çıkar ("k301", "301" de olur); AsilPOS
Uzaktan'da Yardım yoktur, \`U\` kodlarının açıklaması bu belgededir.

- **Düzey:** bilgi ve uyarı kendiliğinden kalkar; hata 20 saniye durur ve Yardım › Son uyarılar'a düşer; dur, para ya da
  kaydın sonucu belirsiz demektir ve kapatılana ya da sonuç belli olana dek ekranda kalır.
- **Hata kaydı:** "yazılamayabilir": kayıt dosyasının kendisi yazılamıyorsa satır da düşmez; tek iz kopyalanan metin ve
  kasa programının günlüğüdür.
- **Verilmiş kod silinmez, başka anlama verilmez.** Kullanılmayan kod listede \`emekli\` olur, numarası boş kalır.

| Kod | Başlık (Türkçe / İngilizce) | Anlamı | Neden (teknik) | Ne yapmalı | Düzey | Hata kaydına yazılır mı | Koddaki yeri |
|---|---|---|---|---|---|---|---|
${satirlar.join('\n')}
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(BELGE, uyariBelgesi());
  console.log(`docs/UYARILAR.md yazıldı (${Object.keys(UYARI_KODLARI).length} kod)`);
}
