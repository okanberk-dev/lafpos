import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KASA_BILGISAYARI_ETIKET, KASA_BILGISAYARI_OGELERI, type KasaBilgisayariOgesi, KULLANICI_OGELERI, ogeVarsayilani, VARSAYILAN_KAPALI_OGELER } from '@shared/kasa-bilgisayari';
import { type Harness, startApp } from './harness';

/**
 * Kasa bilgisayarı modu: "Uyarı sesleri yalnız bu bilgisayarın hoparlöründen" (`hoparlor`, 30 Kasım 2026; görev W1). Yeni
 * sipariş ve zil sesleri bazen bilgisayara bağlı başka bir ses çıkışından (müşteri ekranı, kulaklık) çıkıyordu. Öğe açıkken
 * kasa bekçisi (kasa-yazici.ps1, oturumdaki kullanıcı) Windows'un varsayılan ses çıkışını dakikada bir denetletir
 * (kasa-bilgisayari.ps1 -Denetle, ayrı süreçte) ve bilgisayarın kendi hoparlörüne aldırır. Burada:
 * - varsayılan KAPALI (paylaşılan tanım, boş ayar, öğesi olmayan eski kayıtlı ayar, yeni kurulumun açtığı mod);
 * - açıkken kasa bekçisinin isteğinde var, kapalıyken ve mod kapalıyken yok; öteki öğeler ve görünüm değişmez; denetim kaydı;
 * - bekçinin bildirdiği "uygulanamadı" ve nedeni kartta görünür, hata isteği ve öteki öğeleri etkilemez (sunucu yalnız gösterir);
 * - betik ve bekçinin metin denetimleri (ses kodu yalnız bu öğede, seçim saf işlev, -Denetle, C# 5, bekçi sürümü 10).
 * Gerçek Windows'ta ci-kurulum.mjs G4 (seçim örnekleri, -Uygula, -Denetle, -GeriAl) ve F7b (Yönetim'den açma, kasa bekçisi) dener
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const root = new URL('../', import.meta.url);
const K = 'scripts/kasa/windows/kurulum/';
const read = (p: string) => readFileSync(new URL(p, root), 'utf8').replace(/\r\n/g, '\n');
const raw = (p: string) => readFileSync(new URL(p, root), 'latin1');
const load = (f: string) => import(/* @vite-ignore */ new URL(`${K}${f}`, root).href) as Promise<Record<string, any>>;
const between = (s: string, a: string, b: string) => {
  const i = s.indexOf(a);
  expect(i, a).toBeGreaterThanOrEqual(0);
  const j = s.indexOf(b, i + a.length);
  expect(j, b).toBeGreaterThan(i);
  return s.slice(i, j);
};
const AD = KASA_BILGISAYARI_ETIKET.hoparlor.ad;

type View = { acik: boolean; degisti: number | null; ogeler: { id: string; durum: string; istenen: boolean; neden: string | null; bolum: string }[] };
type Istek = { destek: boolean; acik: boolean; ogeler: string[]; istek: number | null; sube: string };

let h: Harness;
beforeAll(async () => {
  h = await startApp();
  process.env.ASILPOS_STDIN_CONTROL = '1';
});
afterAll(() => {
  delete process.env.ASILPOS_STDIN_CONTROL;
  h.cleanup();
});

async function fromAddr(path: string, init: RequestInit = {}) {
  const { createApp } = await import('../server/app');
  return createApp().request(`/api${path}`, init, { incoming: { socket: { remoteAddress: '127.0.0.1' } } });
}
const soru = async () => (await (await fromAddr('/kasa/bilgisayar-modu')).json()) as Istek;
const bildir = (govde: unknown) => fromAddr('/kasa/bilgisayar-durumu', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde) });
const oge = (v: View, id = 'hoparlor') => v.ogeler.find((o) => o.id === id);
/** Öteki öğelerin kartta görünen hâli (hoparlör dışında) */
const digerleri = (v: View) => v.ogeler.filter((o) => o.id !== 'hoparlor').map(({ id, istenen, durum, neden }) => ({ id, istenen, durum, neden }));
const sonDenetim = async () => (await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=5')).find((a) => a.action === 'ayar.kasa_bilgisayari')?.message ?? '';

describe('varsayılan kapalı', () => {
  it('paylaşılan tanım: yalnız hoparlor varsayılan kapalı, kullanıcı bölümünün sonunda; ayarın varsayılanı da kapalı', async () => {
    expect(VARSAYILAN_KAPALI_OGELER).toEqual(['hoparlor']);
    expect(KULLANICI_OGELERI.at(-1)).toBe('hoparlor');
    expect(KASA_BILGISAYARI_OGELERI.filter((o) => !ogeVarsayilani(o))).toEqual(['hoparlor']);
    expect(AD).toBe('Uyarı sesleri yalnız bu bilgisayarın hoparlöründen');
    expect(KASA_BILGISAYARI_ETIKET.hoparlor.aciklama).toMatch(/dakikada bir/);
    const { PRIVATE_DEFAULTS } = await import('../server/lib/settings');
    expect(Object.entries(PRIVATE_DEFAULTS.kasaBilgisayari.ogeler).filter(([, v]) => !v).map(([k]) => k)).toEqual(['hoparlor']);
  });

  it('boş ayar ve öğesi olmayan eski kayıtlı ayar (28 Kasım): hoparlor kapalı, öteki öğeler kayıttaki gibi', async () => {
    const { kasaBilgisayariAyari, kasaBekcisiIstegi } = await import('../server/lib/kasa-bilgisayari');
    expect(kasaBilgisayariAyari(null).ogeler.hoparlor).toBe(false);
    expect(kasaBilgisayariAyari({ acik: true }).ogeler).toMatchObject({ hoparlor: false, duvarKagidi: true });
    const eski = { acik: true, ogeler: Object.fromEntries(KASA_BILGISAYARI_OGELERI.filter((o) => o !== 'hoparlor').map((o) => [o, o !== 'bildirimler'])) };
    expect(kasaBilgisayariAyari(eski)).toEqual({ acik: true, ogeler: { ...eski.ogeler, hoparlor: false } });
    // Canlı kasadaki kayıt (modu açık, öğe yok): güncellemeden sonra kasa bekçisine hoparlor gitmez
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ kasaBilgisayari: eski as never });
    expect(kasaBekcisiIstegi()).toMatchObject({ acik: true, ogeler: ['duvarKagidi', 'ekranKoruyucu', 'baslangicGecikmesi', 'dokunmatikKlavye'] });
    const v = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    expect(oge(v)).toMatchObject({ istenen: false, durum: 'kapali', bolum: 'kullanici', neden: null });
  });
});

describe('Yönetim: açma, kapatma, kasa bekçisinin isteği', () => {
  it('açıkken istekte var (son sırada), kapalıyken yok; öteki öğeler ve görünüm aynı; makine isteği değişmez; denetim kaydı', async () => {
    const once = await h.ok<View>('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { hoparlor: false } });
    const soruOnce = await soru();
    expect(soruOnce.ogeler).not.toContain('hoparlor');
    const makineOnce = JSON.parse(readFileSync(`${process.env.ASILPOS_DATA_DIR}/bilgisayar-modu/istek.json`, 'utf8'));

    const acik = await h.ok<View>('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { hoparlor: true } });
    expect(oge(acik)).toMatchObject({ istenen: true, durum: 'bekliyor' });
    expect(digerleri(acik)).toEqual(digerleri(once));
    const s = await soru();
    expect(s.ogeler).toEqual([...soruOnce.ogeler, 'hoparlor']);
    expect(s.istek).toBe(acik.degisti);
    expect(await sonDenetim()).toContain(`açılan: ${AD}`);
    // Makine bölümünün isteği yalnız numarasıyla değişir (öğe kullanıcı bölümünde)
    const makine = JSON.parse(readFileSync(`${process.env.ASILPOS_DATA_DIR}/bilgisayar-modu/istek.json`, 'utf8'));
    expect({ ...makine, at: 0 }).toEqual({ ...makineOnce, at: 0 });

    const kapali = await h.ok<View>('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { hoparlor: false } });
    expect(oge(kapali)).toMatchObject({ istenen: false, durum: 'kapali' });
    expect(digerleri(kapali)).toEqual(digerleri(once));
    expect((await soru()).ogeler).toEqual(soruOnce.ogeler);
    expect(await sonDenetim()).toContain(`kapatılan: ${AD}`);
  });

  it('mod kapalıyken öğe açık olsa da istekte yok (bekçi geri alır, denetlemez); yetki ayar.yonet', async () => {
    await h.ok('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: false, ogeler: { hoparlor: true } });
    expect(await soru()).toMatchObject({ acik: false, ogeler: [] });
    const v = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    expect(oge(v)).toMatchObject({ istenen: true, durum: 'kapali' });
    for (const who of ['garson', 'kasa']) expect((await h.call(who, 'PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { hoparlor: false } })).status).toBe(403);
    // Sabit liste dışı ad yine reddedilir
    expect((await h.call('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { hoparlor: 'evet' } })).status).toBe(422);
  });
});

describe('bekçinin bildirimi: sunucu yalnız gösterir', () => {
  it('uygulanamadı ve nedeni kartta; uygulandı da; hata isteği ve öteki öğeleri değiştirmez', async () => {
    const v0 = await h.ok<View>('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { hoparlor: true } });
    const istekOnce = await soru();
    const neden = 'Bu bilgisayarda kendi hoparlörü bulunamadı; görülen ses çıkışları: PHL 243V7 (NVIDIA High Definition Audio)';
    const govde = (at: string, hoparlor: object) => ({
      kullanici: { v: 1, bolum: 'kullanici', islem: 'uygula', at, istek: v0.degisti, derleme: '1795100000', ogeler: { duvarKagidi: { durum: 'uygulandi' }, ekranKoruyucu: { durum: 'uygulandi' }, hoparlor } },
    });
    expect(await (await bildir(govde('2026-11-30T09:00:00+03:00', { durum: 'uygulanamadi', at: 'x', neden }))).json()).toMatchObject({ ok: true, kullanici: true });
    let v = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    expect(oge(v)).toMatchObject({ durum: 'uygulanamadi', neden });
    expect(oge(v, 'duvarKagidi')?.durum).toBe('uygulandi');
    expect(oge(v, 'guc')?.durum).toBe('bekliyor');
    // Uygulanamama isteği değiştirmez: bekçi dakikada bir denetlemeyi sürdürür (hoparlör takılınca kendiliğinden düzelir)
    expect(await soru()).toEqual(istekOnce);
    // -Denetle durumu değiştirdi (aynı istek numarası): kartta uygulandı, neden yok
    await bildir(govde('2026-11-30T09:01:00+03:00', { durum: 'uygulandi', at: 'y', neden: null }));
    v = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    expect(oge(v)).toMatchObject({ durum: 'uygulandi', neden: null });
    expect(await soru()).toEqual(istekOnce);
  });
});

/** Windows PowerShell 5.1'de olmayan sözdizimi (tests/kasa-bilgisayari.test.ts'teki denetimin aynısı) */
function ps51Problems(src: string): string[] {
  const code = src
    .split('\n')
    .map((l) => l.replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""').replace(/#.*$/, ''))
    .join('\n');
  const bad: string[] = [];
  if (src.includes("@'") || src.includes('@"')) bad.push('burada-dize');
  for (const [re, name] of [
    [/\?\?/, '??'],
    [/\?\./, '?.'],
    [/\?\[/, '?['],
    [/&&/, '&&'],
    [/\|\|/, '||'],
    [/\s\?\s/, '? :'],
  ] as const) {
    if (re.test(code)) bad.push(name);
  }
  for (const [open, close] of ['()', '{}', '[]']) {
    let depth = 0;
    for (const ch of code) {
      if (ch === open) depth++;
      if (ch === close) depth--;
      if (depth < 0) break;
    }
    if (depth !== 0) bad.push(`dengesiz ${open}${close}`);
  }
  return bad;
}

describe('betik: kasa-bilgisayari.ps1 (hoparlor)', () => {
  const ps1 = read(`${K}kasa-bilgisayari.ps1`);
  /** Yorum satırları boşaltılmış kaynak (satır ve konumlar aynı): adı yorumda geçen işlev çağrı sayılmaz */
  const kod = ps1
    .split('\n')
    .map((l) => (/^\s*#/.test(l) ? '' : l))
    .join('\n');
  const liste = (ad: string) => [...(new RegExp(`^\\$${ad} = @\\(([^)]*)\\)`, 'm').exec(ps1)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]);
  /** İşlevlerin konumu: tek satırlık işlev o satırda biter, ötekiler satır başındaki kapanışta */
  const fonksiyonlar = [...kod.matchAll(/^function ([\w-]+)[^\n]*/gm)].map((m) => ({ ad: m[1]!, bas: m.index!, son: /\}\s*$/.test(m[0]) ? m.index! + m[0].length : kod.indexOf('\n}\n', m.index!) }));
  /** Adın çağrıldığı işlevler (tanımı sayılmaz); işlevler iç içe değil: çağrıdan önce başlayan son işlev */
  const cagiranlar = (ad: string) =>
    [
      ...new Set(
        [...kod.matchAll(new RegExp(`(?<!function )\\b${ad}\\b`, 'g'))].map((m) => {
          const f = fonksiyonlar.filter((x) => x.bas < m.index!).at(-1);
          return f && m.index! < f.son ? f.ad : 'ust-duzey';
        }),
      ),
    ].sort();
  const cs = between(ps1, '$SES_KAYNAGI = @(\n', ') -join "`r`n"')
    .split('\n')
    .slice(1)
    .filter(Boolean)
    .map((l) => l.replace(/^ {2}'/, '').replace(/',?$/, ''))
    .join('\n');

  it('ASCII ve CRLF; PowerShell 5.1 sözdizimi; dört liste aynı sırada; varsayılanı kapalı ve denetlenen öğe tanımlı', async () => {
    expect(/^[\x00-\x7f]*$/.test(raw(`${K}kasa-bilgisayari.ps1`))).toBe(true);
    expect(raw(`${K}kasa-bilgisayari.ps1`).includes('\r\n') && !/[^\r]\n/.test(raw(`${K}kasa-bilgisayari.ps1`))).toBe(true);
    expect(ps51Problems(ps1)).toEqual([]);
    expect(liste('KULLANICI')).toEqual([...KULLANICI_OGELERI]);
    expect((await load('bilgisayar-modu.mjs')).KULLANICI_OGELERI).toEqual([...KULLANICI_OGELERI]);
    expect(read(`${K}kasa-yazici.ps1`)).toContain(`$KullaniciOgeleri = @(${KULLANICI_OGELERI.map((o) => `'${o}'`).join(', ')})`);
    expect(liste('VARSAYILAN_KAPALI')).toEqual([...VARSAYILAN_KAPALI_OGELER]);
    expect(liste('DENETLENEN')).toEqual(['hoparlor']);
    // -Ogeler verilmezse (Windows CI, elle) varsayılanı kapalı öğe uygulanmaz
    const ogeler = between(ps1, '$Istenen = $null', '$kipler = ');
    expect(ogeler).toContain('if ($null -eq $Istenen) { $Istenen = @(($MAKINE + $KULLANICI) | Where-Object { $VARSAYILAN_KAPALI -cnotcontains $_ }) }');
    expect(ps1).toContain("$kipler = @(@($Uygula.IsPresent, $GeriAl.IsPresent, $Durum.IsPresent, $Denetle.IsPresent, [bool]$SesSec) | Where-Object { $_ })");
    expect(between(ps1, 'param(', '\n)\n')).toContain("[ValidatePattern('^[A-Za-z0-9+/=]{0,8000}$')][string]$SesSec = ''");
  });

  it('ses kodu yalnız hoparlor öğesi uygulanırken, geri alınırken ya da denetlenirken yüklenir; tek ve sabit kaynaklı derleme', () => {
    expect(cagiranlar('Get-SesTipi')).toEqual(['Get-SesCikislari', 'Get-SesVarsayilani', 'Set-SesVarsayilani']);
    expect(cagiranlar('Get-SesCikislari')).toEqual(['Restore-Hoparlor', 'Set-Hoparlor']);
    expect(cagiranlar('Get-SesVarsayilani')).toEqual(['Get-OncekiDeger', 'Restore-Hoparlor', 'Set-Hoparlor']);
    expect(cagiranlar('Set-SesVarsayilani')).toEqual(['Restore-Hoparlor', 'Set-Hoparlor']);
    expect(cagiranlar('Set-Hoparlor')).toEqual(['Set-Oge']);
    expect(cagiranlar('Restore-Hoparlor')).toEqual(['Restore-Oge']);
    expect(between(kod, 'function Get-OncekiDeger', '\n}\n')).toContain("'hoparlor' { return [ordered]@{ konsol = (Get-SesVarsayilani 0); multimedya = (Get-SesVarsayilani 1) } }");
    expect(between(kod, 'function Set-Oge', '\n}\n')).toContain("'hoparlor' { Set-Hoparlor; return }");
    expect(between(kod, 'function Restore-Oge', '\n}\n')).toContain("'hoparlor' { Restore-Hoparlor $deger; return }");
    const tip = between(kod, 'function Get-SesTipi', '\n}\n');
    expect(tip).toContain("$t = 'AsilPosSes.Ses' -as [type]");
    expect(tip).toContain('Add-Type -TypeDefinition $SES_KAYNAGI -Language CSharp -IgnoreWarnings');
    // Derleme hatası kartta anlaşılır önekle
    expect(tip).toContain("throw ((Tr 'Windows ses ayar{i}na ula{s}{i}lamad{i}: ses bile{s}eni derlenemedi: ') + (Get-HataMetni $_))");
    // Öteki Add-Type'lar yalnız .NET derlemesi yükler (System.Drawing, System.Windows.Forms); derleme tek
    expect(kod.match(/Add-Type (?!-AssemblyName )/g)).toHaveLength(1);
    expect(kod.match(/\$SES_KAYNAGI/g)).toHaveLength(2);
  });

  it('seçim saf işlevdir; aday kuralları; roller Konsol ve Multimedya; -SesSec kimlik denetiminden önce döner', () => {
    const sec = between(kod, 'function Select-Hoparlor', '\n}\n');
    expect(sec).not.toMatch(/Get-Ses|Set-Ses|::|Add-Type|HKLM|HKCU|Start-Process/);
    expect(liste('SES_DIS_ARAYUZ')).toEqual(expect.arrayContaining(['USB', 'BTHENUM', 'BTHHFENUM', 'SWD', 'ROOT']));
    expect(liste('SES_DIS_ARAYUZ')).not.toContain('HDAUDIO');
    expect(sec).toContain('if (-not $id -or [int]$c.tur -ne 1 -or -not $arayuz) { continue }');
    expect(sec).toContain("if (($SES_DIS_ARAYUZ -contains $arayuz) -and -not ($arayuz -eq 'USB' -and $dahili)) { continue }");
    // Kendi kabındakiler önce; en iyi sınıfta şu anki varsayılan kalır; yoksa ada ve kimliğe göre ilki
    expect(sec.indexOf('foreach ($a in $iyi) { if ($a.id -eq $varsayilan)')).toBeLessThan(sec.indexOf('Sort-Object -Property ad, id'));
    expect(sec).toContain("(Tr 'Bu bilgisayarda kendi hoparl{o}r{u} bulunamad{i}; g{o}r{u}len ses {c}{i}k{i}{s}lar{i}: ') + $liste");
    expect(ps1).toContain("$SES_KENDI_KABI = '00000000-0000-0000-ffff-ffffffffffff'");
    const set = between(kod, 'function Set-Hoparlor', '\n}\n');
    expect(set).toContain('foreach ($rol in @(0, 1)) {');
    expect(set).toContain('if (-not $s.id) { throw $s.neden }');
    const ses = kod.indexOf('if ($SesSec) {');
    expect(ses).toBeGreaterThan(kod.indexOf('function Select-Hoparlor'));
    expect(ses).toBeLessThan(kod.indexOf('$kimlik = [Security.Principal.WindowsIdentity]::GetCurrent()'));
    const blok = between(kod, 'if ($SesSec) {', '\n}\n');
    expect(blok).toContain('Select-Hoparlor @($j.cihazlar) ([string]$j.varsayilan)');
    expect(blok).not.toMatch(/Get-Ses|Set-Ses|Invoke-/);
    expect(blok).toContain('exit 0');
  });

  it('C# kaynağı C# 5 (Windows PowerShell 5.1 derleyicisi): GUID\'ler, yöntem sırası, PreserveSig, PROPVARIANT', () => {
    for (const t of ['$"', '?.', '??', 'nameof', '=>', 'out var', 'is var', '#', "'"]) expect(cs, t).not.toContain(t);
    for (const [a, b] of ['{}', '()', '[]']) expect(cs.split(a).length, a).toBe(cs.split(b).length);
    for (const g of [
      'BCDE0395-E52F-467C-8E3D-C4579291692E',
      'A95664D2-9614-4F35-A746-DE8DB63617E6',
      '0BD7A1BE-7A1A-44DB-8397-CC5392387B5E',
      'D666063F-1587-4E43-81F1-B948E807363F',
      '886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99',
      'F8679F50-850A-41CF-9C72-430F290290C8',
      '870AF99C-171D-4F9E-AF0D-E63DF40C2BC9',
      'A45C254E-DF1C-4EFD-8020-67D146A850E0',
      '1DA5D803-D492-4EDD-8C23-E0C0FFEE7F0E',
      '8C7ED206-3F8A-4827-B3AB-AE9E1FAEFC6C',
    ])
      expect(cs, g).toContain(`Guid("${g}")`);
    // Bütün arayüz yöntemleri PreserveSig (HRESULT döner, istisna atmaz); sıra Windows'unkiyle aynı (vtable)
    const yontemler = (arayuz: string) => {
      const satirlar = between(cs, `internal interface ${arayuz} {`, '\n  }').split('\n').slice(1);
      for (const l of satirlar) expect(l, `${arayuz}: ${l}`).toMatch(/^ {4}\[PreserveSig\] int \w+\(.*\);$/);
      return satirlar.map((l) => /int (\w+)\(/.exec(l)?.[1]);
    };
    expect(yontemler('IMMDeviceEnumerator')).toEqual(['EnumAudioEndpoints', 'GetDefaultAudioEndpoint', 'GetDevice']);
    expect(yontemler('IMMDeviceCollection')).toEqual(['GetCount', 'Item']);
    expect(yontemler('IMMDevice')).toEqual(['Activate', 'OpenPropertyStore', 'GetId', 'GetState']);
    expect(yontemler('IPropertyStore')).toEqual(['GetCount', 'GetAt', 'GetValue', 'SetValue', 'Commit']);
    expect(yontemler('IPolicyConfig')).toEqual([
      'GetMixFormat',
      'GetDeviceFormat',
      'ResetDeviceFormat',
      'SetDeviceFormat',
      'GetProcessingPeriod',
      'SetProcessingPeriod',
      'GetShareMode',
      'SetShareMode',
      'GetPropertyValue',
      'SetPropertyValue',
      'SetDefaultEndpoint',
      'SetEndpointVisibility',
    ]);
    expect(cs).toContain('GetDefaultAudioEndpoint(0, rol, out d)');
    expect(cs).toContain('EnumAudioEndpoints(0, 1, out c)');
    expect(cs).toContain('const int E_NOTFOUND = unchecked((int)0x80070490);');
    expect(cs).toContain('if (hr == E_NOTFOUND) return r;');
    expect(cs).toContain('IntPtr pv = Marshal.AllocCoTaskMem(24);');
    expect(cs).toContain('PropVariantClear(pv);');
    expect(cs).toContain('Marshal.FreeCoTaskMem(pv);');
    for (const t of ['vt == 31', 'vt == 19', 'vt == 72', 'Deger(ps, FmtAygit, 14)', 'Deger(ps, FmtUc, 0)', 'Deger(ps, FmtAygit, 24)', 'Deger(ps, FmtKap, 2)']) expect(cs, t).toContain(t);
  });

  it('-Denetle yalnız uygulanmış öğeyi yeniden uygular; durum dosyasını yalnız değişince yazar, istek ve derlemeyi korur', () => {
    const d = between(kod, 'function Invoke-Denetim', '\n}\n');
    expect(d).toContain("if (-not $durum -or [string]$durum.islem -ne 'uygula' -or $null -eq $durum.ogeler) {");
    const atla = d.indexOf('if (($liste -cnotcontains $oge) -or -not $onceki.ContainsKey($oge)) { continue }');
    const durumAtla = d.indexOf("if ($eskiDurum -ne 'uygulandi' -and $eskiDurum -ne 'uygulanamadi') { continue }");
    const uygula = d.indexOf('Set-Oge $oge $onceki[$oge].deger');
    expect(atla).toBeGreaterThan(0);
    expect(durumAtla).toBeGreaterThan(atla);
    expect(uygula).toBeGreaterThan(durumAtla);
    // Hata öğeyi "uygulanamadi" yapar, betiği durdurmaz
    expect(d).toMatch(/try \{\n\s+Set-Oge \$oge \$onceki\[\$oge\]\.deger\n\s+\} catch \{\n\s+\$sonuc\.durum = 'uygulanamadi'/);
    expect(d).toContain('if ($eskiDurum -ceq $sonuc.durum -and [string]$eski.Value.neden -ceq [string]$sonuc.neden) {');
    expect(d.match(/Write-Json /g)).toHaveLength(1);
    expect(d).toMatch(/if \(\$degisen -gt 0\) \{\n[^\n]*\$durum\.at = Get-An[^\n]*\n\s+Write-Json \$durumYolu \$durum\n/);
    expect(d).not.toMatch(/\$durum\.(istek|derleme)\s*=/);
    expect(d).not.toContain('Save-Onceki');
    expect(between(kod, '$DENETLENEN = @(', '\n')).toBe("$DENETLENEN = @('hoparlor')");
    // Kip: yalnız kullanıcı bölümü, aynı kullanıcı kilidi; uygulama ve geri almadan önce çıkar
    const k = between(kod, 'if ($Denetle) {', '\n}\n');
    expect(k).toContain("Invoke-Kilitli 'Local\\AsilPOS-BilgisayarModu-Kullanici' { Invoke-Denetim 'kullanici' $KULLANICI $KullaniciOnceki $KullaniciDurumu }");
    expect(k).toContain('exit $kod');
    expect(kod.indexOf('if ($Denetle) {')).toBeLessThan(kod.indexOf("$islem = 'geri-al'"));
  });
});

describe('kasa bekçisi: kasa-yazici.ps1 (sürüm 10)', () => {
  const ky = read(`${K}kasa-yazici.ps1`);
  const f = between(ky, 'function Sync-BilgisayarModu', '\n}\n');
  const den = between(ky, 'function Invoke-HoparlorDenetimi', '\n}\n');

  it('ASCII ve CRLF; bekçi sürümü 10 (kurulum-yenile.mjs ile aynı)', async () => {
    expect(/^[\x00-\x7f]*$/.test(raw(`${K}kasa-yazici.ps1`))).toBe(true);
    expect(raw(`${K}kasa-yazici.ps1`).includes('\r\n') && !/[^\r]\n/.test(raw(`${K}kasa-yazici.ps1`))).toBe(true);
    expect(ky).toMatch(/^\$BekciSurumu = 10$/m);
    expect((await load('kurulum-yenile.mjs')).WATCHER_VERSION).toBe(10);
  });

  it("-Denetle'yi yalnız mod açık, 'hoparlor' istenirken ve betik o turda çalışmadıysa çağırır; öğe kapalıyken bugünkü gibi", () => {
    expect(f).toContain("if ($m.acik -and (@($m.ogeler) -ccontains 'hoparlor') -and -not $calisti -and [System.IO.File]::Exists($betik)) { Invoke-HoparlorDenetimi $betik }");
    expect(f.match(/Invoke-HoparlorDenetimi/g)).toHaveLength(1);
    // Betik çalıştıysa o tur denetlenmez; bildirim denetimden sonra (değişen durum aynı turda gider)
    expect(f.indexOf('$calisti = $true')).toBeGreaterThan(f.indexOf("if (($m.acik -or $uygulanmis) -and $son -ne ($istek + '/' + $derleme)"));
    expect(f.indexOf('Invoke-HoparlorDenetimi $betik')).toBeLessThan(f.indexOf("-Uri ($base + '/api/kasa/bilgisayar-durumu')"));
    // Öteki yollar değişmedi
    expect(f).toContain("$a += @('-Uygula', '-Bolum', 'Kullanici', '-Ogeler', $liste)");
    expect(f).toContain('if ($p.WaitForExit(120000)) {');
    expect(ky.match(/-Denetle/g)?.length).toBeGreaterThanOrEqual(1);
    expect(ky.split('\n').filter((l) => l.includes("'-Denetle'"))).toHaveLength(1);
  });

  it('hata satışı durdurmaz: denetim ayrı ve gizli süreçte, düşük öncelikli, 60 sn sınırlı, her şey try/catch içinde; günlüğe her dakika yazmaz', () => {
    expect(den).toMatch(/^function Invoke-HoparlorDenetimi\(\[string\]\$betik\) \{\n {2}try \{\n/);
    expect(den).toMatch(/\n {2}\} catch \{\n/);
    expect(den).toContain("'-File', ('\"' + $betik + '\"'), '-Denetle', '-Bolum', 'Kullanici')");
    expect(den).toContain('-WindowStyle Hidden -WorkingDirectory $KurulumKlasoru -PassThru');
    expect(den).toContain('if ($p.WaitForExit(60000)) {');
    expect(den).toContain('Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue');
    // Günlük: aynı hata bir kez, ilk denetim bir kez, sonra yalnız durum değişikliği
    expect(den).toContain('if ($hata -and $hata -ne $script:HoparlorHata) { Write-Log $hata }');
    expect(den).toContain("} elseif ($sonra -ne $once) {");
    expect(den.match(/Write-Log /g)).toHaveLength(4);
    expect(ky).toContain('$script:HoparlorIlk = $true');
    // Öncelik ayarlanamazsa (süreç o an bitti) denetim yine beklenir; başka nedenle aynı ileti bir kez yazılır
    expect(den).toContain('if (-not $p.HasExited) { $p.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::BelowNormal }');
    expect(den).toContain('if ($h -ne $script:HoparlorOncelik) { Write-Log $h }');
    // Bekçi döngüsünde Sync-BilgisayarModu kendi try/catch'inde (var olan düzen)
    expect(f).toMatch(/^function Sync-BilgisayarModu\(\[string\]\$base\) \{\n {2}try \{\n/);
  });
});

describe('Windows CI (ci-kurulum.mjs): G4 ve F7b', () => {
  const ci = read(`${K}ci-kurulum.mjs`);

  it('G4 geri almadan (G3) sonra, kaldırmadan önce; F7b yeniden açmadan sonra, siteden kurulumun kaldırıcısından önce', () => {
    const order = [
      "step('G3. -GeriAl:",
      "step('G4. Uyarı sesleri hoparlörde (hoparlor)",
      "modBetigi(['-Uygula', '-Bolum', 'Kullanici', '-Ogeler', 'hoparlor'])",
      "modBetigi(['-Denetle', '-Bolum', 'Kullanici'])",
      "modBetigi(['-GeriAl', '-Bolum', 'Kullanici'])",
      "step('F1. Kafedeki kaldırıcı",
      "const ac = await yonetim('PUT', '/admin/kasa-bilgisayari', { acik: true });",
      "fail('uyarı sesleri öğesi açılmadan uygulandı (varsayılan kapalı)')",
      "step('F7b. Uyarı sesleri hoparlörde",
      "await yonetim('PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { hoparlor: true } })",
      "'kasa bekçisi uyarı seslerini denetlemedi'",
      "kaldirici, '-Sessiz']",
    ];
    const at = order.map((t) => ci.indexOf(t));
    expect(at.every((i) => i > 0), JSON.stringify(order.filter((_, i) => at[i]! <= 0))).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // Var olan G1 -Ogeler vermez: betiğin varsayılanı hoparlor'u uygulamaz (bugünkü akış)
    expect(ci).toContain("modBetigi(['-Uygula']);");
  });

  it('beklenen sonuçlar: uygulandı ya da sade nedenle uygulanamadı; derleme ya da PowerShell hatası düşürür; seçim örnekleri', () => {
    expect(ci).toContain('const HOPARLOR_NEDENI = /^(Bu bilgisayarda kendi hoparlörü bulunamadı; görülen ses çıkışları: .+|Windows ses ayarına ulaşılamadı: hata 0x[0-9A-F]{8})$/;');
    const hata = /const HATA_METNI = (\/.+\/i);/.exec(ci)?.[1];
    expect(hata).toBeTruthy();
    const re = new RegExp(hata!.slice(1, -2), 'i');
    for (const t of ['Windows ses ayarına ulaşılamadı: ses bileşeni derlenemedi: c:\\x.0.cs(12) : ; expected', 'Exception calling "Cikislar" with "0" argument(s)', 'You cannot call a method on a null-valued expression.']) expect(re.test(t), t).toBe(true);
    expect(re.test('Bu bilgisayarda kendi hoparlörü bulunamadı; görülen ses çıkışları: yok')).toBe(false);
    for (const t of ["[HDMI, DAHILI, KULAKLIK], HDMI.id, DAHILI.id]", "[HDMI], HDMI.id, 'YOK']", '[ARKA, DAHILI], DAHILI.id, DAHILI.id]', "arayuz: 'BTHENUM', dahili: false }], 'bt', 'YOK']", "arayuz: 'USB', dahili: true }], HDMI.id, 'usb-dahili']"]) expect(ci, t).toContain(t);
  });
});
