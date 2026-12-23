import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { type DilAnahtari, en } from '@shared/dil';
import { sunucuCevirisi } from '../src/lib/sunucu-metni';
import { kaynakOku, metinler, sabitleriOku, tsDosyalari } from './ileti-metinleri';

/**
 * Sunucunun ve bulutun hata kodlarının İngilizcesi (`hata.<kod>`, `hata.<kod>.<durum>` ya da `hata.<kod>.<kural>`;
 * src/lib/api.ts `hataCevirisi`): ekranını İngilizce gören kişi iletiyi de İngilizce görür. Kodlar kaynaktan toplanır
 * (server/ ve api/: `HttpError`, `fail`, `bad`, `conflict` ve elle yazılan `{ error, code }`), her çağrı kendi durumu ve
 * çeşidiyle denetlenir: yalnız çeşidi çevrilmiş kodun çeşitsiz çağrısı çevrilmiş sayılmaz. `KALAN` henüz çevrilmeyenlerdir
 * (`kod`; bir kısmı çevrilmişse `kod.durum`): çevrilen listeden çıkar, yeni kod İngilizcesiyle gelir; liste yalnız kısalır
 */
const KALAN = `
  asistan_ag asistan_bulut asistan_deneme asistan_elevenlabs asistan_kapali asistan_kurulmadi asistan_ortam asistan_sinir asistan_sube
  asistan_uzaktan bad_body bad_branch bad_id bad_origin bad_query bad_remote_id bad_restaurant bad_value booking_not_found
  booking_not_linkable booking_running branch_key_required changed copy_taken day_closed.409 day_not_deletable day_open.409
  donus_engeli due.409 duplicate_phone.409 expired forbidden.403 foto_gecersiz future handover_not_allowed has_payments.409 hold_not_counter
  inbox_full install_exists invalid item_paid.409 karma_degil license_active license_inactive method method_not_allowed
  no_chain_code no_plan no_snapshot not_cancel_pending not_configured.409 not_configured.503 not_open not_pending nothing nothing_held
  nothing_to_comp numarator_invalid okc_pending okc_unresolved online_order option_invalid option_required option_sold_out order_closed.409
  order_not_found other_branch oto_bekliyor overpay.409 panel_eski panel_hata panel_key_invalid person_inactive person_not_allowed
  person_required pin_changed plan_changed platform_order portions profil_kapali.403 range_too_long rate_limited.429 reason_required.400
  redis_missing remote_id_not_yours replay room_linked room_reservation room_running site_call site_not_found site_stage
  size_invalid split_active split_amounts_count split_changed split_done split_items split_off split_people stage_from_bar stale stamps_off
  table_busy tip_disabled tip_on_account too_large too_many_pending untrusted_callback validation.422 wrong_branch
`
  .trim()
  .split(/\s+/);

/** Kodu olmayan ve iletisi henüz çevrilmeyen çağrılar (iletinin kaynaktaki parçası): kafe satışının dilimi (K2) */
const KODSUZ_KALAN = [
  'Bu sipariş sitede ödendi',
  'Bu sepet artık iptal edilemez',
  'Bu sepet simülatöre ait değil',
  'Sepet artık beklemiyor',
  'Müşteri adı yazılmalı',
  'damga; hediye için yetmez',
  'Adres yazılmalı',
  'Masa seçilmeli',
  'İptal edilmiş kalem ikram ya da zayi yazılamaz',
  'Kalem ikram ya da zayi değil',
  'Kalem zaten ikram, ödenmez ya da zayi',
  'Masa no / numaratör yalnız tezgâh ve gel-al siparişinde girilir',
  'Aynı adisyon birleştirilemez',
  'Taşınacak kalem seçilmedi',
  'Kaynak ve hedef aynı',
  'Yalnız paket ve gel-al siparişlerinde',
  'Oda sayacı yalnız oda/masa adisyonunda çalışır',
  'Bu masa saatlik oda değil',
  'Saatlik oda ürünü tanımlı değil',
  // Sitenin kendi iletisi (değişken)
  'e instanceof Error ? e.message : String(e)',
];

/** Hata kuran çağrılar: durum (sabitse sayı, değilse kaçıncı değer), ileti, kod ve ek bilginin yeri */
const CAGRILAR: Record<string, { durum: number | { yer: number }; ileti: number; kod: number; ek: number }> = {
  HttpError: { durum: { yer: 0 }, ileti: 1, kod: 2, ek: 3 },
  fail: { durum: { yer: 0 }, ileti: 1, kod: 2, ek: 3 },
  bad: { durum: 400, ileti: 0, kod: 1, ek: 2 },
  conflict: { durum: 409, ileti: 0, kod: 1, ek: 2 },
};

/** Kodun tek kullanımı: ekran iletiyi kod, durum ve çeşitten kurar, yer tutucuları yanıtın alanlarından doldurur */
interface Kullanim {
  kod: string;
  durum: number | null;
  cesit: string | null;
  /** Yanıtın çeviriye giren alanları (src/lib/api.ts `hataDegerleri`) */
  alanlar: string[];
  /** Sunucunun iletisi, koşullu parçalar açılmış ve değişken parçalara örnek değer konmuş; kaynaktan okunamıyorsa boş */
  iletiler: string[];
  yer: string;
}

/** Sabit metin ya da sayının değerleri; koşulluysa iki kolu da, okunamayan kol null */
function degerler(x: ts.Expression | undefined): (string | null)[] {
  if (!x) return [];
  if (ts.isStringLiteralLike(x) || ts.isNumericLiteral(x)) return [x.text];
  if (ts.isConditionalExpression(x)) return [...degerler(x.whenTrue), ...degerler(x.whenFalse)];
  if (ts.isParenthesizedExpression(x) || ts.isAsExpression(x)) return degerler(x.expression);
  return [null];
}

/** Nesnenin alanları, koşullu yayılanlar (`...(x ? { kural } : {})`) dahil */
function alanlari(x: ts.Node | undefined): Map<string, ts.Expression> {
  const out = new Map<string, ts.Expression>();
  const gez = (n: ts.Node): void => {
    if (ts.isObjectLiteralExpression(n))
      for (const p of n.properties) {
        if (ts.isPropertyAssignment(p)) out.set(p.name.getText(), p.initializer);
        else if (ts.isShorthandPropertyAssignment(p)) out.set(p.name.text, p.name);
        else if (ts.isSpreadAssignment(p)) gez(p.expression);
        // `degerler` ekranda olduğu gibi yer tutuculara girer
        if (p.name?.getText() === 'degerler' && ts.isPropertyAssignment(p)) gez(p.initializer);
      }
    else if (ts.isConditionalExpression(n)) (gez(n.whenTrue), gez(n.whenFalse));
    else if (ts.isParenthesizedExpression(n)) gez(n.expression);
  };
  if (x) gez(x);
  return out;
}

/** İleti sözlükten geliyor mu: `ileti('hata.…')` verilmiş ya da hataya `.sozlu('hata.…')` bağlanmış */
function sozlukten(cagri: ts.CallExpression | ts.NewExpression, ileti: ts.Expression | undefined): boolean {
  const ust = cagri.parent;
  if (ts.isPropertyAccessExpression(ust) && ust.name.text === 'sozlu') return true;
  let var_ = false;
  const gez = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && n.expression.getText() === 'ileti') var_ = true;
    ts.forEachChild(n, gez);
  };
  if (ileti) gez(ileti);
  return var_;
}

function kullanimlar(): { hepsi: Map<string, string>; koddan: Kullanim[]; kodsuz: { yer: string; ileti: string; iletiler: string[] }[] } {
  const hepsi = new Map<string, string>();
  const kodsuz: { yer: string; ileti: string; iletiler: string[] }[] = [];
  const koddan: Kullanim[] = [];
  const kaynaklar = ['server', 'api', 'shared'].flatMap(tsDosyalari).map(kaynakOku);
  sabitleriOku(kaynaklar);
  for (const kaynak of kaynaklar) {
    const dosya = kaynak.fileName;
    if (dosya.startsWith('shared')) continue;
    const ekle = (n: ts.Node, kod: ts.Expression | undefined, durumlar: (string | null)[], ekler: Map<string, ts.Expression>, cesitler: (string | null)[], soz: boolean, ileti?: ts.Expression): void => {
      const okunan = metinler(ileti);
      const iletiler = okunan.every((m) => m != null) ? (okunan as string[]) : [];
      for (const k of degerler(kod)) {
        if (!k) continue;
        hepsi.set(k, hepsi.get(k) ?? dosya);
        if (soz) continue;
        const yer = `${dosya}:${kaynak.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
        for (const d of durumlar.length ? durumlar : [null]) for (const cesit of cesitler.length ? cesitler : [null]) koddan.push({ kod: k, durum: d == null ? null : Number(d), cesit, alanlar: [...ekler.keys()], iletiler, yer });
      }
    };
    const gez = (n: ts.Node): void => {
      if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && ts.isIdentifier(n.expression) && Object.hasOwn(CAGRILAR, n.expression.text)) {
        const c = CAGRILAR[n.expression.text]!;
        const a = n.arguments ?? [];
        const ekler = alanlari(a[c.ek]);
        if (!a[c.kod] && a[c.ileti] && !sozlukten(n, a[c.ileti])) {
          const okunan = metinler(a[c.ileti]);
          kodsuz.push({ yer: `${dosya}:${kaynak.getLineAndCharacterOfPosition(n.getStart()).line + 1}`, ileti: a[c.ileti]!.getText(), iletiler: okunan.every((m) => m != null) ? (okunan as string[]) : [] });
        }
        // Bulutta dördüncü değer çeşidin kendisi, kasada `{ kural }` ya da `{ ek }` taşıyan nesne
        const cesitler = a[c.ek] && ts.isStringLiteralLike(a[c.ek]!) ? degerler(a[c.ek]) : ekler.has('kural') ? degerler(ekler.get('kural')) : [];
        ekle(n, a[c.kod], typeof c.durum === 'number' ? [String(c.durum)] : degerler(a[c.durum.yer]), ekler, cesitler, sozlukten(n, a[c.ileti]), a[c.ileti]);
      } else if (ts.isObjectLiteralExpression(n)) {
        // Yanıtı elle yazılan hata: `{ error, code }` (durumu nesnede ya da `json(…, 429)`ün ikinci değerinde)
        const alan = alanlari(n);
        const ust = n.parent;
        if (alan.has('error') && alan.has('code')) ekle(n, alan.get('code'), degerler(alan.get('status') ?? (ts.isCallExpression(ust) ? ust.arguments[1] : undefined)), alan, degerler(alan.get('kural')), false, alan.get('error'));
      }
      ts.forEachChild(n, gez);
    };
    gez(kaynak);
  }
  return { hepsi, koddan, kodsuz };
}

/** Yanıtın alanından dolan yer tutucular (src/lib/api.ts `hataDegerleri`) */
const DOLAN: Record<string, string[]> = { beklemeSn: ['sure'], deger: ['deger'], urun: ['urun', 'yer'], listPrice: ['liste'], price: ['satis'] };

/** İletisi değişkenden gelen kodlar: iletileri bu önekle sözlükte (kaynakla karşılaştırması tests/yonetim-dil-ks37.test.ts) */
const ILETISI_SOZLUKTE: Record<string, string> = { lafmaliyet_modpos: 'sunucu.oncekiGunler.' };

/** Ekranın bulacağı çeviri (`hataCevirisi` ile aynı sıra) var ve yer tutucuları doluyor mu */
function ceviriliMi(u: Kullanim): boolean {
  if (u.iletiler.length && u.iletiler.every((m) => sunucuCevirisi('en', m) != null)) return true;
  const onek = ILETISI_SOZLUKTE[u.kod];
  if (onek) return Object.keys(en).some((a) => a.startsWith(onek));
  const durumlu = u.durum != null ? `hata.${u.kod}.${u.durum}` : Object.keys(en).find((a) => new RegExp(`^hata\\.${u.kod}\\.\\d{3}$`).test(a));
  const cevap = [u.cesit && `hata.${u.kod}.${u.cesit}`, durumlu, `hata.${u.kod}`].find((a): a is DilAnahtari => !!a && Object.hasOwn(en, a));
  if (!cevap) return false;
  const dolu = u.alanlar.flatMap((a) => DOLAN[a] ?? (u.alanlar.includes('degerler') ? [a] : []));
  return [...en[cevap]!.matchAll(/\{(\w+)\}/g)].every(([, ad]) => dolu.includes(ad!));
}

/** Kullanımın listedeki adı: çeşitlerinin bir kısmı çevrilmiş kodda çevrilmeyen çağrılar `kod.durum` */
const adi = (u: Kullanim) => (Object.keys(en).some((a) => a === `hata.${u.kod}` || a.startsWith(`hata.${u.kod}.`)) ? `${u.kod}.${u.cesit ?? u.durum ?? ''}` : u.kod);

describe('hata kodlarının İngilizcesi', () => {
  const { hepsi, koddan, kodsuz } = kullanimlar();
  const eksik = koddan.filter((u) => !ceviriliMi(u));

  it('listede olmayan her kullanımın İngilizcesi var', () => {
    expect(hepsi.size).toBeGreaterThan(300);
    expect([...new Set(eksik.filter((u) => !KALAN.includes(adi(u))).map((u) => `${adi(u)} (${u.yer})`))]).toEqual([]);
  });

  it('çevrilen ya da kalkan kod listede durmaz', () => {
    const kalan = new Set(eksik.map(adi));
    expect(KALAN.filter((ad) => !kalan.has(ad))).toEqual([]);
    expect(new Set(KALAN).size).toBe(KALAN.length);
  });

  it('kodu olmayan hatanın iletisi `sunucu.` anahtarıyla çevrilir; çevrilmeyenler listede, liste yalnız kısalır', () => {
    const kalan = kodsuz.filter((u) => !u.iletiler.length || u.iletiler.some((m) => sunucuCevirisi('en', m) == null));
    expect(kodsuz.length).toBeGreaterThan(5);
    expect(kalan.filter((u) => !KODSUZ_KALAN.some((x) => u.ileti.includes(x))).map((u) => `${u.yer}: ${u.ileti}`)).toEqual([]);
    expect(KODSUZ_KALAN.filter((x) => !kalan.some((u) => u.ileti.includes(x)))).toEqual([]);
  });

  it('kodun yalnız çeşidinin çevrili olması çeşitsiz kullanımı çevrilmiş saymaz', () => {
    const u = (kod: string, ek: Partial<Kullanim> = {}): Kullanim => ({ kod, durum: 409, cesit: null, alanlar: [], iletiler: [], yer: '', ...ek });
    expect(ceviriliMi(u('day_open'))).toBe(false);
    expect(ceviriliMi(u('day_open', { cesit: 'var' }))).toBe(true);
    // Yer tutucu yanıttan dolmazsa ekran sunucunun Türkçesine düşer
    expect(ceviriliMi(u('rate_limited', { durum: 429 }))).toBe(false);
    expect(ceviriliMi(u('rate_limited', { durum: 429, alanlar: ['beklemeSn'] }))).toBe(true);
  });

  it('hesap ekranlarının ve Uzaktan girişinin bütün iletileri çevrili', () => {
    const kodlari = ['unauthorized', 'bad_password', 'bad_totp', 'not_allowed', 'not_found', 'member_exists', 'member_mode_off', 'owner_fixed', 'too_many', 'weak_password', 'kendisi', 'uye_gerekli', 'iki_adim_acik', 'iki_adim_kapali', 'sifirlama_acik', 'bekleyen_yok', 'totp_unreadable', 'delivered', 'queue_full', 'kontrol_kapali', 'kasa_cevrimdisi', 'kasa_eski', 'sube_secilmeli', 'sube_sorulur', 'uye_yok', 'cakisti', 'redis'];
    for (const kod of kodlari) expect(hepsi.has(kod), kod).toBe(true);
    expect(eksik.filter((u) => kodlari.includes(u.kod))).toEqual([]);
    // Kurulum eksiği ve saatlik sınır öteki işlerde listede kalabilir; girişin ve iki adımın 15 dakikalık sınırının
    // iletisini ekran kurar (src/lib/uyeHatasi.ts)
    for (const [kod, cesit] of [['not_configured', 'davet'], ['not_configured', 'kurulum'], ['not_configured', 'parola'], ['rate_limited', 'saat'], ['rate_limited', 'fiyat']]) {
      const u = koddan.filter((x) => x.kod === kod && x.cesit === cesit);
      expect(u.length, `${kod}.${cesit}`).toBeGreaterThan(0);
      expect(u.every(ceviriliMi), `${kod}.${cesit}`).toBe(true);
    }
  });
});
