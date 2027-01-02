/**
 * Kasa asistanının ajanının model ve ses ayarları (docs/ASISTAN-SES.md "Kasa asistanının ajanı"): TEK yer. Bir değer burada
 * değişince yeni sürümden sonra kasada asistanı ilk açan onu ajana yazdırır (api/_asistan.ts `kendindenKur`), geri okunur
 * (api/_asistan-kurulum.ts); AsilPOS Uzaktan › Erişim › Asistan kartının "Güncelle"si yedektir. Kasaya ve tarayıcıya bu değerlerden hiçbiri gitmez.
 *
 * Saf veri: başka modülü içe aktarmaz.
 */

/** ElevenLabs'in tek parça ses modeli (dinleme, düşünme ve ses birlikte); yazılırsa `llm`, `ses` ve `dinleme` yazılmaz */
export type RealtimeModeli = 'eleven_realtime_v1_mini' | 'eleven_realtime_v1_max';

export interface KasaAjanAyari {
  realtime: RealtimeModeli | null;
  llm: string;
  /** Yanıttan önce düşünme. Denemede `low` ara sıra anlamsız metin söyledi, `medium` aynı hızda ve hatasızdı */
  dusunme: 'low' | 'medium' | 'high';
  sicaklik: number;
  /** Model yanıt vermezse sırayla denenecekler; boşsa yedek kapalı (ElevenLabs'in kendi sırası zayıf modellere düşer) */
  yedekler: readonly string[];
  /** Yedeğe geçmeden önce beklenen süre (sn; ElevenLabs 2-15). Denemede en yavaş yanıt 9 sn sürdü: erken geçmesin */
  yedekSuresiSn: number;
  sesModeli: string;
  /**
   * Konuşan sesin kimliği (Türkçe ve İngilizce aynı); null: ajanın sesi değiştirilmez. Sahip ElevenLabs'te başka ses seçtiyse
   * güncelleme onunkini korur
   */
  sesKimligi: string | null;
  /** Sesin adı (kurulumun önizlemesinde görünür) */
  sesAdi: string;
  dinleme: string;
  siraModeli: string;
  /** Kişi susunca ajanın yeniden seslenmeden beklediği süre (sn; ElevenLabs 1-30): kasada boş durana seslenmez */
  seslenmeSn: number;
  /**
   * Sesi gelmeyen görüşmeyi ElevenLabs'in kapattığı süre (sn): kasanın kapatmasının (`KASA_BOSTA_MS`) arkasındaki yedek. Yazılı
   * görüşme de aynı ajanda: yazılının boşta süresinden uzun olmalı
   */
  sessizlikSn: number;
  /** Söz bitti saymadan önceki sabır */
  sabir: 'patient' | 'normal' | 'eager';
  /** Kişi sözünü bitirmeden yanıt hazırlama */
  erkenYanit: boolean;
  /** Arkadaki konuşmaları ayıklama (tezgâhtaki müşteri) */
  arkaPlanSesi: boolean;
  /** Bir görüşmenin en uzun süresi (sn) */
  enUzunSn: number;
  /** ElevenLabs'in görüşme dökümünü sakladığı gün */
  saklamaGun: number;
  /** Bütün kasaların toplam günlük görüşmesi (ElevenLabs'in kendi sınırı; şube ve kişi sınırlarının arkasındaki son kapı) */
  gunlukGorusme: number;
  /** Aynı anda açık en çok görüşme */
  esZamanli: number;
}

export const KASA_AJAN_AYARI: KasaAjanAyari = {
  realtime: null,
  llm: 'claude-opus-5-5',
  dusunme: 'medium',
  sicaklik: 0,
  yedekler: ['gpt-6.2-sol'],
  yedekSuresiSn: 15,
  sesModeli: 'eleven_v4',
  sesKimligi: 'IgiCa6883ksPGir0tfNK',
  sesAdi: 'Nergis',
  dinleme: 'scribe_v3_live',
  siraModeli: 'turn_v3',
  seslenmeSn: 30,
  sessizlikSn: 360,
  sabir: 'patient',
  erkenYanit: false,
  arkaPlanSesi: true,
  enUzunSn: 600,
  saklamaGun: 7,
  gunlukGorusme: 600,
  esZamanli: 10,
};
