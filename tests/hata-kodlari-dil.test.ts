import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { en } from '@shared/dil';

/**
 * Sunucunun ve bulutun hata kodlarının İngilizcesi (`hata.<kod>`, `hata.<kod>.<durum>` ya da `hata.<kod>.<kural>`;
 * src/lib/api.ts `hataCevirisi`): ekranını İngilizce gören kişi iletiyi de İngilizce görür. Kodlar kaynaktan toplanır
 * (server/ ve api/: `HttpError`, `fail`, `bad`, `conflict`). `KALAN` henüz çevrilmeyen kodlardır: çevrilen kod listeden
 * çıkar, yeni kod İngilizcesiyle gelir; liste yalnız kısalır
 */
const KALAN = `
  adetle_sayilmiyor adres_gecersiz adres_yanlis asistan_ag asistan_bulut asistan_deneme asistan_elevenlabs asistan_kapali asistan_kurulmadi
  asistan_ortam asistan_sinir asistan_sube asistan_uzaktan auto_accept_user auto_accepting backup_failed bad_body bad_branch bad_id bad_origin
  bad_query bad_remote_id bad_restaurant bad_signature bad_value bilinmeyen_kip booking_not_found booking_not_linkable booking_running
  branch_key_invalid branch_key_required branch_locked branch_managed busy cash_pair changed cloud collect_via_kind collection_voided
  confirm_mismatch copy_taken day_not_deletable display_code display_image_invalid display_image_large display_image_limit display_image_missing
  display_image_type display_limit donus_bekliyor donus_engeli donus_yedek duplicate eod ertele_olmaz escalation expired foto_gecersiz future
  gecis_engelli gecis_suruyor gun_acik handover_not_allowed hold_not_counter inbox_full install_exists internet invalid invalid_value karma_degil
  kip_degisti kitchen_alarm kod_bos ladmin_asil_degil ladmin_cok_deneme ladmin_gerekli ladmin_hatali ladmin_iki_adim_kurulmali ladmin_kilitli
  ladmin_kod_hatali ladmin_oturum_doldu ladmin_sube_secilemez ladmin_sunucu ladmin_ulasilamadi ladmin_unavailable ladmin_yanit ladmin_zaten_kurulu
  lafmaliyet_costs lafmaliyet_modpos lafmaliyet_push last_patron license_active license_inactive list_missing live menu_bagli_degil menu_yenile
  menu_yenile_sik merkez method method_not_allowed mobil_alan mobil_profil mw_unreachable new_pin_required no_branch no_chain_code no_plan
  no_printer_address no_snapshot no_update not_cancel_pending not_configured not_installed not_listed not_local not_open not_pending not_setup_mode
  not_supported not_synced not_table not_test_mode not_test_order nothing nothing_held nothing_to_comp numarator_invalid okc_amount okc_basket
  okc_busy okc_delete okc_eod_unknown okc_kisim okc_kisim_read okc_meal_external okc_meal_method okc_mode okc_no_eod okc_no_pair okc_no_slip
  okc_no_test okc_not_configured okc_not_paired okc_off okc_paid okc_partial okc_pending okc_send okc_unknown okc_unresolved okc_windows online_order
  option_invalid option_required option_sold_out order_not_found other_branch oto_bekliyor panel_anahtar panel_bagli_degil panel_degil panel_hiz
  panel_istemiyor panel_key_invalid panel_sube panel_uc_yok panel_ulasilamadi panel_yanit patron_gerekir patron_only pavo_address pavo_cert
  pavo_device pavo_eod pavo_eod_nocopy pavo_eod_unknown pavo_pairing pavo_send pavo_serial person_inactive person_not_allowed person_required
  pin_changed pin_sample pin_taken plan_changed platform_off platform_order platform_unreachable portions pos_name_reserved pos_name_taken
  pre_accepted printer_unreachable purge_not_allowed qr_code range range_too_long redis_missing remote_id_not_yours remote_id_taken replay
  role_locked room_linked room_reservation room_running sabit sabit_engeli self_edit site_branch site_call site_closed site_group site_karaoke
  site_menu site_not_found site_orders site_stage size_invalid split_active split_amounts_count split_changed split_done split_items split_off
  split_people staff_ref_inactive staff_ref_taken staff_ref_unknown stage_from_bar stale stamps_off stok_ayni_anahtar stok_birim stok_malzeme
  sube_secilemez table_busy test_order tip_disabled tip_on_account tokenkablo_send too_large too_many_groups too_many_pending too_soon training_day
  training_mode unknown_key untrusted_callback write_failed wrong_branch yedek_yok z_start_low zaten_panel
`
  .trim()
  .split(/\s+/);

/** Kodun, çağrının kaçıncı değeri olduğu */
const KOD_YERI: Record<string, number> = { HttpError: 2, fail: 2, bad: 1, conflict: 1 };
const root = join(__dirname, '..');

function dosyalar(dizin: string): string[] {
  return readdirSync(join(root, dizin)).flatMap((ad) => {
    const yol = join(dizin, ad);
    return statSync(join(root, yol)).isDirectory() ? dosyalar(yol) : /\.ts$/.test(ad) ? [yol] : [];
  });
}

function kodlar(): Map<string, string> {
  const out = new Map<string, string>();
  for (const dosya of [...dosyalar('server'), ...dosyalar('api')]) {
    const kaynak = ts.createSourceFile(dosya, readFileSync(join(root, dosya), 'utf8'), ts.ScriptTarget.Latest);
    const ekle = (x: ts.Expression | undefined): void => {
      if (!x) return;
      if (ts.isStringLiteralLike(x)) out.set(x.text, out.get(x.text) ?? dosya);
      else if (ts.isConditionalExpression(x)) (ekle(x.whenTrue), ekle(x.whenFalse));
    };
    const gez = (n: ts.Node): void => {
      if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && ts.isIdentifier(n.expression) && Object.hasOwn(KOD_YERI, n.expression.text)) ekle(n.arguments?.[KOD_YERI[n.expression.text]!]);
      ts.forEachChild(n, gez);
    };
    gez(kaynak);
  }
  return out;
}

describe('hata kodlarının İngilizcesi', () => {
  const bulunan = kodlar();
  const anahtarlar = Object.keys(en).filter((k) => k.startsWith('hata.')).map((k) => k.slice('hata.'.length));
  const cevrili = (kod: string) => anahtarlar.some((a) => a === kod || a.startsWith(`${kod}.`));

  it('listede olmayan her kodun İngilizcesi var', () => {
    expect(bulunan.size).toBeGreaterThan(300);
    const eksik = [...bulunan].filter(([kod]) => !cevrili(kod) && !KALAN.includes(kod)).map(([kod, dosya]) => `${kod} (${dosya})`);
    expect(eksik).toEqual([]);
  });

  it('çevrilen ya da kalkan kod listede durmaz', () => {
    expect(KALAN.filter((kod) => cevrili(kod) || !bulunan.has(kod))).toEqual([]);
  });

  it('hesap ekranlarının ve Uzaktan girişinin kodları çevrili', () => {
    for (const kod of ['unauthorized', 'bad_password', 'bad_totp', 'not_allowed', 'member_exists', 'member_mode_off', 'owner_fixed', 'too_many', 'weak_password', 'kendisi', 'uye_gerekli', 'iki_adim_acik', 'iki_adim_kapali', 'sifirlama_acik', 'bekleyen_yok', 'totp_unreadable', 'delivered', 'queue_full', 'kontrol_kapali', 'kasa_cevrimdisi', 'kasa_eski', 'sube_secilmeli']) {
      expect(bulunan.has(kod), kod).toBe(true);
      expect(cevrili(kod), kod).toBe(true);
    }
  });
});
