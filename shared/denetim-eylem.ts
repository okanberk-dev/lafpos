import { cevir, type Dil, magazaAnahtari, sozlukteVar } from './dil';

/**
 * Denetim kaydının eylem kodunun adı verilen dilde (`denetim.` sözlüğü): Denetim kaydı ekranının kuralı
 * (src/pages/admin/AuditAdmin.tsx `actionLabel`; sözlüğün Türkçesi oradaki listelerin aynısı, tests/yonetim-dil-ks37.test.ts).
 * Ciro dışı geri alma (`item.uncomp`) kaydın türünden (ikram, ödenmez, zayi), sonra kodun kendi adı, yoksa önekin genel adı.
 * Ham kod gösterilmez: adı olmayan kodda boş metin. Sunucunun CSV'si (GET /admin/audit.csv) bununla yazar
 */
export function denetimEylemAdi(a: { action: string; data?: unknown }, dil: Dil, magaza = false): string {
  const kind = a.data && typeof a.data === 'object' ? (a.data as { kind?: unknown }).kind : undefined;
  const geriAlma = typeof kind === 'string' ? `denetim.geriAlma.${kind}` : '';
  const k = [a.action === 'item.uncomp' ? geriAlma : '', `denetim.eylem.${a.action}`, `denetim.onek.${a.action.split('.')[0]}`].find((x) => x && sozlukteVar(x));
  return k && sozlukteVar(k) ? cevir(dil, magazaAnahtari(k, magaza)) : '';
}
