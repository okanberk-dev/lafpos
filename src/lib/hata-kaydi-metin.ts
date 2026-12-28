import { fmtDateTime } from '@shared/time';
import { uyariKoduMu, type UyariKod } from '@shared/uyari-kodlari';

/**
 * Hata kaydının desteğe giden metinleri (Yönetim › Hata kaydı): ekranın dili ne olursa olsun Türkçe (KS37). Başında kasanın
 * sürümü ve bağlantılarının durumu yazar; satır yokken de anlamlıdır. Bağlantı hatalarının kendi metni yazılmaz (adres
 * taşıyabilir), yalnız durumları. İstek atmaz: durumu sayfa açılınca zaten okunan `/sync/status` verir
 */
export interface HataSatiri {
  id: number;
  at: number;
  sonAt: number;
  sayi: number;
  kaynak: 'sunucu' | 'surec' | 'ekran';
  ileti: string;
  yer: string | null;
  ayrinti: string | null;
}

/** `/sync/status`tan okunanlar; eski kasa programı alanı göndermeyebilir */
export interface BaglantiDurumu {
  internet?: { configured?: boolean; state?: string };
  menu?: { linked?: boolean; state?: { lastSuccessAt?: number; lastError?: string | null } | null };
  online?: { state?: { lastError?: string | null } | null };
  lafmaliyet?: { configured?: boolean; pending?: number; failing?: number };
  panelMenu?: { bagli?: boolean; lastError?: string | null } | null;
  cloud?: { configured?: boolean; lastSuccessAt?: number; lastError?: string | null; durdu?: boolean };
}

const KAYNAK: Record<HataSatiri['kaynak'], string> = { sunucu: 'Sunucu', surec: 'Program', ekran: 'Ekran' };

const ne = (bagli: boolean | undefined, hata: boolean, son?: number, ek?: string): string | null =>
  bagli == null ? null : !bagli ? 'bağlı değil' : [hata ? 'hata var' : 'sorun yok', son ? `son başarılı ${fmtDateTime(son)}` : null, ek].filter(Boolean).join(', ');

/** Bağlantıların tek satırlık durumları; bilinmeyen satır yazılmaz */
export function baglantiSatirlari(d: BaglantiDurumu | null | undefined): [string, string][] {
  if (!d) return [];
  const bekleyen = d.lafmaliyet?.pending ?? 0;
  const satirlar: [string, string | null][] = [
    ['İnternet', d.internet?.state === 'yok' ? 'yok' : d.internet?.state === 'var' ? 'var' : null],
    ['Asil yönetim paneli', ne(d.lafmaliyet?.configured, (d.lafmaliyet?.failing ?? 0) > 0 || !!d.panelMenu?.lastError, undefined, bekleyen > 0 ? `${bekleyen} gün bekliyor` : undefined)],
    ['Site', ne(d.menu?.linked, !!d.menu?.state?.lastError || !!d.online?.state?.lastError, d.menu?.state?.lastSuccessAt)],
    ['AsilPOS Uzaktan', d.cloud?.durdu ? 'durdu' : ne(d.cloud?.configured, !!d.cloud?.lastError, d.cloud?.lastSuccessAt)],
  ];
  return satirlar.filter((s): s is [string, string] => s[1] != null);
}

/** "0.135.1 (derleme 1234, a1b2c3d)" */
export function surumSatiri(v: { surum?: string | null; build?: number | null; commit?: string | null }): string | null {
  if (!v.surum) return null;
  const ek = [v.build ? `derleme ${v.build}` : null, v.commit ? v.commit.slice(0, 7) : null].filter(Boolean).join(', ');
  return ek ? `${v.surum} (${ek})` : v.surum;
}

/** Sayfanın tamamı: başlık ve satırlar (an, kaynak, yer, ileti ve yığın; kayıtta gövde, PIN ve anahtar yok) */
export function hataKaydiMetni(g: { satirlar: HataSatiri[]; kasa: string | null; ekran: string | null; sube: string | null; durum: BaglantiDurumu | null | undefined; now: number }): string {
  const bas: [string, string | null][] = [['Saat', fmtDateTime(g.now)], ['Kasa programı', g.kasa], ['Ekran', g.ekran], ['Şube', g.sube], ...baglantiSatirlari(g.durum)];
  const baslik = ['AsilPOS hata kaydı', ...bas.filter(([, v]) => v).map(([ad, v]) => `${ad}: ${v}`)].join('\n');
  const govde = g.satirlar.map((s) =>
    [`${fmtDateTime(s.sonAt)}${s.sayi > 1 ? ` (${s.sayi} kez, ilki ${fmtDateTime(s.at)})` : ''} · kayıt ${s.id} · ${KAYNAK[s.kaynak]}${s.yer ? ` · ${s.yer}` : ''}`, s.ileti, s.ayrinti ?? ''].filter(Boolean).join('\n'),
  );
  return [baslik, ...(govde.length ? govde : ['Kayıtlı hata yok'])].join('\n\n');
}

/** Satırın kodu ve sürümü: ayrıntının ilk satırı ("K-101 · 0.136.0"); önceki sürümün satırında yoktur, kaynağından bulunur */
export function satirKodu(s: Pick<HataSatiri, 'kaynak' | 'ayrinti'>): { kod: UyariKod; surum: string | null } {
  const m = /^([KU]-\d{3})(?: · (\d{1,4}(?:\.\d{1,4}){1,3})(?:-[\w.]{1,16})?)?$/.exec(s.ayrinti?.split('\n')[0] ?? '');
  return m && uyariKoduMu(m[1]) ? { kod: m[1], surum: m[2] ?? null } : { kod: s.kaynak === 'ekran' ? 'K-901' : 'K-900', surum: null };
}
