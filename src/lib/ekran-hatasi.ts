import { cevir, type Dil, etkinDil, magazaAnahtari } from '@shared/dil';
import { kodEki, uyariAnahtari, type UyariKod } from '@shared/uyari-kodlari';
import { errorMessage } from './api';
import { type EkranUyarisi, yoneticiMi } from './uyari-baglami';
import { panelKodu, uyariSinifi } from './uyari-sinifi';
import { etkinMagaza } from './sunucu-metni';

/**
 * Tam ekran ve kart hatasının parçaları (28 Aralık 2026): başlık hatanın sınıfından ("Bu cihaz kasaya ulaşamıyor"), metin
 * ne yapılacağı, kod küçük satırda (components/ui/Kopyala.tsx `KodSatiri`). Bildirimde kod cümlenin sonunda kalır
 * (`errorMessage`). Kodsuz (sunucunun açıkladığı) hatada `uyari` yoktur
 */
export interface EkranHatasi {
  /** Kodun sabit başlığı; kodsuz hatada null (sayfa kendi başlığını yazar) */
  baslik: string | null;
  /** Kısa cümle, kodu olmadan */
  metin: string;
  /** Tam ekranın metni: ne yapılacağı ve kişiye göre son cümle */
  uzun: string;
  uyari: EkranUyarisi | null;
  /** Yanıt hiç gelmedi (ağ, kasa kapalı): veri bağlantı gelince kendiliğinden döner */
  ag: boolean;
}

/** Nedeni bilinmeyen hatalar: tam ekranda neden ve "yine olursa" yazılır, ötekilerde ne yapılacağı yeter */
const TANINMAYAN: readonly UyariKod[] = ['K-900', 'K-901', 'U-900'];

export function ekranHatasi(e: unknown, dil: Dil = etkinDil()): EkranHatasi {
  const s = uyariSinifi(e);
  const tam = errorMessage(e, dil);
  if (!s) return { baslik: null, metin: tam, uzun: tam, uyari: null, ag: false };
  const m = (k: Parameters<typeof magazaAnahtari>[0]) => cevir(dil, magazaAnahtari(k, etkinMagaza()));
  const ek = kodEki(dil, s.kod, s.kayit);
  // Veri okunamadı: bildirimin "kaydın yapılıp yapılmadığına bakın"ı burada yanıltır, neden ve kime gösterileceği yazılır
  const taninmayan = TANINMAYAN.includes(s.kod) ? `${m(uyariAnahtari(s.kod, 'neden'))} ${m(yoneticiMi() ? 'uyariKod.son.yonetici' : 'uyariKod.son.personel')}` : null;
  const metin = taninmayan ?? (tam.endsWith(ek) ? tam.slice(0, -ek.length).trimEnd() : tam);
  const uzun = taninmayan ?? m(uyariAnahtari(s.kod, 'yap'));
  return { baslik: m(uyariAnahtari(s.kod, 'baslik')), metin, uzun, uyari: { kod: s.kod, kayit: s.kayit, durum: s.durum, panelKodu: panelKodu(e) }, ag: s.durum == null && !taninmayan };
}

/**
 * Yapılamayan yazma işinin bildirimi. "Etiketler basılamadı" yalnız kesinse denir: sunucu geri çevirdi, nedenini söyledi ya da
 * geri aldığını yazdı. Yanıtı gelmeyen ya da sunucuda bozulan iş yapılmış olabilir: `belirsiz` nereye bakılacağını söyler,
 * sonunda hatanın kodu kalır. İki cümle de sonda noktasız verilir
 */
export function yazmaHatasi(e: unknown, olmadi: string, belirsiz: string, dil: Dil = etkinDil()): string {
  const s = uyariSinifi(e);
  const kesin = !s || s.yazilmadi || (s.durum != null && s.durum < 500);
  return kesin ? `${olmadi}. ${errorMessage(e, dil)}` : `${belirsiz}. ${kodEki(dil, s.kod, s.kayit)}`;
}
