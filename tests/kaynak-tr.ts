import { type DilAnahtari, tr } from '../shared/dil';

/**
 * Ekranın kaynağı, sözlükten gelen metinleri Türkçe yazılmış gibi: `t('x.y')` → `'Metin'`, `label={t('x.y')}` →
 * `label="Metin"`, `>{t('x.y')}<` → `>Metin<`, `t('x.y', { sayi: n })` → `` `${n} ürün` ``. Metin sözlüğe taşınınca
 * ekranın düzenini kaynağından denetleyen testler böylece aynı kalır ve Türkçenin değişmediğini de söyler.
 */
export function kaynakTr(kaynak: string): string {
  const bas = /\btt?\('([\w.]+)'/g;
  let cikti = '';
  let son = 0;
  for (let m = bas.exec(kaynak); m; m = bas.exec(kaynak)) {
    const metin = tr[m[1] as DilAnahtari];
    if (metin === undefined) continue;
    let i = bas.lastIndex;
    let govde = '';
    if (kaynak.startsWith(', {', i)) {
      const kapanis = kapat(kaynak, i + 2);
      govde = kaynak.slice(i + 3, kapanis);
      i = kapanis + 1;
    }
    if (kaynak[i] !== ')') continue;
    i++;
    if (govde) {
      const d = new Map(alanlar(govde));
      cikti += `${kaynak.slice(son, m.index)}\`${metin.replace(/\{(\w+)\}/g, (_, ad: string) => `\${${d.get(ad) ?? ad}}`)}\``;
      son = i;
    } else if (kaynak[m.index - 1] === '{' && kaynak[i] === '}') {
      const ozellik = kaynak[m.index - 2] === '=';
      cikti += `${kaynak.slice(son, m.index - 1)}${ozellik ? `"${metin}"` : metin}`;
      son = i + 1;
    } else {
      cikti += `${kaynak.slice(son, m.index)}'${metin}'`;
      son = i;
    }
    bas.lastIndex = son;
  }
  return cikti + kaynak.slice(son);
}

/** `ac` konumundaki ayracın kapandığı yer */
function kapat(s: string, ac: number): number {
  let derinlik = 0;
  for (let i = ac; i < s.length; i++) {
    if ('{(['.includes(s[i]!)) derinlik++;
    else if ('})]'.includes(s[i]!) && --derinlik === 0) return i;
  }
  return s.length;
}

/** `a: x, b: f(y, z), c` → [a, x], [b, f(y, z)], [c, c] */
function alanlar(govde: string): [string, string][] {
  const parcalar: string[] = [];
  let derinlik = 0;
  let bas = 0;
  for (let i = 0; i < govde.length; i++) {
    if ('{(['.includes(govde[i]!)) derinlik++;
    else if ('})]'.includes(govde[i]!)) derinlik--;
    else if (govde[i] === ',' && derinlik === 0) {
      parcalar.push(govde.slice(bas, i));
      bas = i + 1;
    }
  }
  parcalar.push(govde.slice(bas));
  return parcalar
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const iki = p.indexOf(':');
      return iki < 0 ? [p, p] : [p.slice(0, iki).trim(), p.slice(iki + 1).trim()];
    });
}
