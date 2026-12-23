import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { type DilAnahtari, en } from '@shared/dil';

/**
 * Sunucunun ve bulutun hata kodlarının İngilizcesi (`hata.<kod>`, `hata.<kod>.<durum>` ya da `hata.<kod>.<kural>`;
 * src/lib/api.ts `hataCevirisi`): ekranını İngilizce gören kişi iletiyi de İngilizce görür. Kodlar kaynaktan toplanır
 * (server/ ve api/: `HttpError`, `fail`, `bad`, `conflict` ve elle yazılan `{ error, code }`), her çağrı kendi durumu ve
 * çeşidiyle denetlenir: yalnız çeşidi çevrilmiş kodun çeşitsiz çağrısı çevrilmiş sayılmaz. `KALAN` henüz çevrilmeyenlerdir
 * (`kod`; bir kısmı çevrilmişse `kod.durum`): çevrilen listeden çıkar, yeni kod İngilizcesiyle gelir; liste yalnız kısalır
 */
const KALAN = `
  adres_gecersiz adres_yanlis auto_accept_user auto_accepting backup_failed bad_id bad_remote_id bad_restaurant bad_signature bilinmeyen_kip
  booking_not_found booking_not_linkable booking_running branch_key_invalid branch_key_required branch_locked branch_managed busy cash_pair changed
  cloud collect_via_kind confirm_mismatch copy_taken day_closed.409 day_not_deletable day_open.409 display_code display_image_invalid
  display_image_large display_image_limit display_image_missing display_image_type display_limit donus_bekliyor donus_engeli donus_yedek due.409
  duplicate.409 duplicate_phone.409 eod ertele_olmaz escalation expired forbidden.403 foto_gecersiz gecis_engelli gecis_suruyor gun_acik
  handover_not_allowed has_payments.409 hold_not_counter inbox_full internet invalid.400 invalid_reference.422 invalid_value item_paid.409
  kip_degisti kitchen_alarm ladmin_asil_degil ladmin_cok_deneme ladmin_gerekli ladmin_hatali ladmin_iki_adim_kurulmali ladmin_kilitli
  ladmin_kod_hatali ladmin_oturum_doldu ladmin_sube_secilemez ladmin_sunucu ladmin_ulasilamadi ladmin_unavailable ladmin_yanit ladmin_zaten_kurulu
  lafmaliyet_costs lafmaliyet_modpos lafmaliyet_push last_patron license_inactive list_missing live menu_bagli_degil menu_yenile menu_yenile_sik
  merkez method mobil_alan mobil_profil mw_unreachable new_pin_required no_branch no_chain_code no_plan no_printer_address no_update
  not_cancel_pending not_configured.409 not_configured.503 not_installed not_listed not_local not_open not_pending not_setup_mode not_supported
  not_synced not_table not_test_mode not_test_order nothing nothing_held nothing_to_comp numarator_invalid okc_amount okc_basket okc_busy okc_delete
  okc_eod_unknown okc_kisim okc_kisim_read okc_meal_external okc_meal_method okc_mode okc_no_eod okc_no_pair okc_no_slip okc_no_test
  okc_not_configured okc_not_paired okc_off okc_paid okc_partial okc_pending okc_send okc_unknown okc_unresolved okc_windows online_order
  option_invalid option_required option_sold_out order_closed.409 order_not_found other_branch overpay.409 panel_anahtar panel_bagli_degil
  panel_degil panel_hiz panel_istemiyor panel_key_invalid.503 panel_sube panel_uc_yok panel_ulasilamadi.502 panel_yanit.502 patron_gerekir patron_only pavo_address
  pavo_cert pavo_device pavo_eod pavo_eod_nocopy pavo_eod_unknown pavo_pairing pavo_send pavo_serial person_inactive person_not_allowed
  person_required pin_changed pin_invalid.400 pin_invalid.403 pin_invalid.422 pin_sample pin_taken platform_off platform_order platform_unreachable
  portions pos_name_reserved pos_name_taken pre_accepted printer_unreachable profil_kapali.403 purge_not_allowed qr_code range rate_limited.429
  reason_required.400 remote_id_not_yours remote_id_taken removed.409 replay role_locked room_linked room_reservation room_running sabit
  sabit_engeli self_edit site_branch site_call site_closed site_group site_karaoke site_menu site_not_found site_orders site_stage size_invalid
  split_active split_amounts_count split_changed split_done split_items split_off split_people staff_ref_inactive staff_ref_taken staff_ref_unknown
  stage_from_bar stale.409 stamps_off stok_ayni_anahtar stok_birim stok_malzeme sube_secilemez synced_field.409 table_busy test_order tip_disabled
  tip_on_account tokenkablo_send too_many_groups too_soon training_day training_mode unknown_key untrusted_callback validation.422 write_failed
  wrong_branch yedek_yok z_start_low zaten_panel
`
  .trim()
  .split(/\s+/);

/** Hata kuran çağrılar: durum (sabitse sayı, değilse kaçıncı değer), ileti, kod, ek bilginin yeri ve verilmezse çeşidi */
const CAGRILAR: Record<string, { durum: number | { yer: number }; ileti: number; kod: number; ek: number; cesit?: string }> = {
  HttpError: { durum: { yer: 0 }, ileti: 1, kod: 2, ek: 3 },
  fail: { durum: { yer: 0 }, ileti: 1, kod: 2, ek: 3 },
  bad: { durum: 400, ileti: 0, kod: 1, ek: 2 },
  conflict: { durum: 409, ileti: 0, kod: 1, ek: 2 },
  // Panel yolunun kapanması (api/_panel-fiyat.ts, api/_kontrol.ts): neden ekranda `menu.neden` ya da kaydetme hatası olur
  kapali: { durum: { yer: 2 }, ileti: 0, kod: 1, ek: 3, cesit: 'fiyat' },
};
const root = join(__dirname, '..');

/** Kodun tek kullanımı: ekran iletiyi kod, durum ve çeşitten kurar, yer tutucuları yanıtın alanlarından doldurur */
interface Kullanim {
  kod: string;
  durum: number | null;
  cesit: string | null;
  /** Yanıtın çeviriye giren alanları (src/lib/api.ts `hataDegerleri`) */
  alanlar: string[];
  yer: string;
}

function dosyalar(dizin: string): string[] {
  return readdirSync(join(root, dizin)).flatMap((ad) => {
    const yol = join(dizin, ad);
    return statSync(join(root, yol)).isDirectory() ? dosyalar(yol) : /\.ts$/.test(ad) ? [yol] : [];
  });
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

function kullanimlar(): { hepsi: Map<string, string>; koddan: Kullanim[] } {
  const hepsi = new Map<string, string>();
  const koddan: Kullanim[] = [];
  for (const dosya of [...dosyalar('server'), ...dosyalar('api')]) {
    const kaynak = ts.createSourceFile(dosya, readFileSync(join(root, dosya), 'utf8'), ts.ScriptTarget.Latest, true);
    const ekle = (n: ts.Node, kod: ts.Expression | undefined, durumlar: (string | null)[], ekler: Map<string, ts.Expression>, cesitler: (string | null)[], soz: boolean): void => {
      for (const k of degerler(kod)) {
        if (!k) continue;
        hepsi.set(k, hepsi.get(k) ?? dosya);
        if (soz) continue;
        const yer = `${dosya}:${kaynak.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
        for (const d of durumlar.length ? durumlar : [null]) for (const cesit of cesitler.length ? cesitler : [null]) koddan.push({ kod: k, durum: d == null ? null : Number(d), cesit, alanlar: [...ekler.keys()], yer });
      }
    };
    const gez = (n: ts.Node): void => {
      if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && ts.isIdentifier(n.expression) && Object.hasOwn(CAGRILAR, n.expression.text)) {
        const c = CAGRILAR[n.expression.text]!;
        const a = n.arguments ?? [];
        const ekler = alanlari(a[c.ek]);
        // Bulutta dördüncü değer çeşidin kendisi, kasada `{ kural }` ya da `{ ek }` taşıyan nesne
        const cesitler = a[c.ek] && ts.isStringLiteralLike(a[c.ek]!) ? degerler(a[c.ek]) : ekler.has('kural') ? degerler(ekler.get('kural')) : c.cesit ? [c.cesit] : [];
        ekle(n, a[c.kod], typeof c.durum === 'number' ? [String(c.durum)] : degerler(a[c.durum.yer]), ekler, cesitler, sozlukten(n, a[c.ileti]));
      } else if (ts.isObjectLiteralExpression(n)) {
        // Yanıtı elle yazılan hata: `{ error, code }` (durumu nesnede ya da `json(…, 429)`ün ikinci değerinde)
        const alan = alanlari(n);
        const ust = n.parent;
        // Okumanın 200 ile dönen kapalı yanıtı: `{ ok: false, neden, kod, kural }`
        if (alan.has('neden') && alan.has('kod') && alan.has('ok')) ekle(n, alan.get('kod'), degerler(alan.get('durum')), alan, degerler(alan.get('kural')), false);
        if (alan.has('error') && alan.has('code')) ekle(n, alan.get('code'), degerler(alan.get('status') ?? (ts.isCallExpression(ust) ? ust.arguments[1] : undefined)), alan, degerler(alan.get('kural')), false);
      }
      ts.forEachChild(n, gez);
    };
    gez(kaynak);
  }
  return { hepsi, koddan };
}

/** Yanıtın alanından dolan yer tutucular (src/lib/api.ts `hataDegerleri`) */
const DOLAN: Record<string, string[]> = { beklemeSn: ['sure'], deger: ['deger'], urun: ['urun', 'yer'], listPrice: ['liste'], price: ['satis'] };

/** Ekranın bulacağı çeviri (`hataCevirisi` ile aynı sıra) var ve yer tutucuları doluyor mu */
function ceviriliMi(u: Kullanim): boolean {
  const durumlu = u.durum != null ? `hata.${u.kod}.${u.durum}` : Object.keys(en).find((a) => new RegExp(`^hata\\.${u.kod}\\.\\d{3}$`).test(a));
  const cevap = [u.cesit && `hata.${u.kod}.${u.cesit}`, durumlu, `hata.${u.kod}`].find((a): a is DilAnahtari => !!a && Object.hasOwn(en, a));
  if (!cevap) return false;
  const dolu = u.alanlar.flatMap((a) => DOLAN[a] ?? (u.alanlar.includes('degerler') ? [a] : []));
  return [...en[cevap]!.matchAll(/\{(\w+)\}/g)].every(([, ad]) => dolu.includes(ad!));
}

/** Kullanımın listedeki adı: çeşitlerinin bir kısmı çevrilmiş kodda çevrilmeyen çağrılar `kod.durum` */
const adi = (u: Kullanim) => (Object.keys(en).some((a) => a === `hata.${u.kod}` || a.startsWith(`hata.${u.kod}.`)) ? `${u.kod}.${u.cesit ?? u.durum ?? ''}` : u.kod);

describe('hata kodlarının İngilizcesi', () => {
  const { hepsi, koddan } = kullanimlar();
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

  it('kodun yalnız çeşidinin çevrili olması çeşitsiz kullanımı çevrilmiş saymaz', () => {
    const u = (kod: string, ek: Partial<Kullanim> = {}): Kullanim => ({ kod, durum: 409, cesit: null, alanlar: [], yer: '', ...ek });
    expect(ceviriliMi(u('day_open'))).toBe(false);
    expect(ceviriliMi(u('day_open', { cesit: 'var' }))).toBe(true);
    // Yer tutucu yanıttan dolmazsa ekran sunucunun Türkçesine düşer
    expect(ceviriliMi(u('rate_limited', { durum: 429 }))).toBe(false);
    expect(ceviriliMi(u('rate_limited', { durum: 429, alanlar: ['beklemeSn'] }))).toBe(true);
  });

  it('Uzaktan ekranlarının çağırdığı uçlarda çevrilmemiş hata yok; bulutta kalanlar uygulamalar arası uçlarda', () => {
    // Kasanın, panelin, sitenin ve platformların çağırdığı uçlar (kişinin ekranına çıkmaz), girişin 15 dakikalık sınırı
    // (iletisini src/lib/uyeHatasi.ts kurar) ve gerekçesini kasanın sürüm denetiminin kurduğu iki kod (docs/KALANLAR.md)
    const MAKINE = /^(bad_signature|bad_id|bad_remote_id|bad_restaurant|branch_key_\w+|other_branch|inbox_full|remote_id_\w+|merkez|order_not_found|untrusted_callback|mw_unreachable|no_chain_code|replay|license_inactive|pin_changed|method|forbidden\.403|invalid\.400|panel_key_invalid\.503|not_configured\.503|rate_limited\.429)$/;
    const bulut = eksik.filter((u) => u.yer.startsWith('api/')).filter((u) => !MAKINE.test(adi(u)));
    expect([...new Set(bulut.map((u) => adi(u)))].sort()).toEqual(['donus_engeli', 'sabit_engeli']);
    // Kod ortak, ucu değil: kişinin uçlarında çeşitsiz hız sınırı ve kurulum hatası kalmaz
    const kisinin = eksik.filter((u) => /^api\/_(kontrol|asistan|bildirim|paket-anahtar|panel-fiyat)\.ts/.test(u.yer)).map((u) => `${adi(u)} (${u.yer.split(':')[0]})`);
    expect([...new Set(kisinin)].sort()).toEqual(['bad_signature (api/_bildirim.ts)', 'donus_engeli (api/_kontrol.ts)', 'sabit_engeli (api/_kontrol.ts)']);
  });

  it('fiyat ucunun kodları ve panelden gelenler çevrili', () => {
    for (const kod of ['not_configured', 'panel_key_invalid', 'panel_ulasilamadi', 'panel_eski', 'panel_yanit', 'panel_baglanti', 'eposta_yok', 'sube_uyusmuyor', 'sube_yok', 'remote_readonly', 'demo']) {
      const u = koddan.filter((x) => x.kod === kod && x.cesit?.startsWith('fiyat'));
      expect(u.length, kod).toBeGreaterThan(0);
      expect(u.every(ceviriliMi), kod).toBe(true);
    }
    // Panelin fiyat ucunun kendi kodları kaynakta yazmaz, bulut olduğu gibi geçirir (api/_kontrol.ts kontrolMenu)
    for (const kod of ['stale', 'site', 'rule', 'item_not_found', 'not_admin', 'home_timed', 'taban_etkiler', 'not_owner', 'sabitlenemedi', 'duplicate', 'in_progress', 'invalid', 'server_error', 'panel_hata', 'rate_limited']) expect(Object.hasOwn(en, `hata.${kod}.fiyat`), kod).toBe(true);
    // Şubesi sınırlı üyenin çeşitleri (öteki şube söylenmez)
    for (const kod of ['taban_etkiler', 'not_owner', 'sabitlenemedi']) for (const cesit of ['fiyatSubesiz', 'iptalSubesiz']) expect(Object.hasOwn(en, `hata.${kod}.${cesit}`), `${kod}.${cesit}`).toBe(true);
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
