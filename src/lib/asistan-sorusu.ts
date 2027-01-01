/**
 * Asistanın ekrandaki sorusu (K3): araç sorar (`AsistanOrtami.sor`, `geriSayim`, `teyit`), kişi dokunarak ya da sesle
 * yanıtlar, araç tek bir evet/hayır alır. Kurallar src/lib/sesli-onay.ts'te; burası yalnız olayları sırayla oraya verir
 * ve çizilecek durumu tutar (src/components/AsistanSorusu.tsx). Aynı anda bir soru açıktır.
 *
 * Kişinin sözü buraya yalnız `dokum` (basışa bağlı döküm) ve yazdığı ileti olarak gelir; ajanın iletileri hiç gelmez.
 * Oturum kapanınca (kilit, çıkış) soru vazgeçilmiş sayılır ve önceki kişinin sözü silinir.
 */
import { create } from 'zustand';
import type { IsSorusu, ParaSorusu } from './kasa-asistan';
import { onSessionEnd } from './sessionEnd';
import {
  asistanKorumasi,
  BIRINCI_ACILIS_MS,
  DOKUM_BEKLE_MS,
  type GeriSayim,
  type GeriSayimOlayi,
  geriSayimBaslat,
  geriSayimIlerle,
  type OnayAsamasi,
  type OnayDurumu,
  type OnayOlayi,
  onayBaslat,
  onayIlerle,
  retMi,
  SORU_EN_COK_MS,
  type Soz,
  type SozDefteri,
  sozDefteri,
} from './sesli-onay';

export type AcikSoru =
  | { tur: 'para'; soru: ParaSorusu; durum: OnayDurumu; /** Görüşme sesli: "evet" denebileceği yazılır */ sesli: boolean }
  | { tur: 'sayim'; is: IsSorusu; sayim: GeriSayim }
  | { tur: 'teyit'; is: IsSorusu; acildi: number };

const TIK_MS = 200;

export function asistanSorulari(defter: SozDefteri) {
  const koruma = asistanKorumasi(defter);
  /** `an`: ekranın saati (geri sayım, açılan düğme); yalnız soru açıkken ilerler */
  const depo = create<{ acik: AcikSoru | null; an: number }>(() => ({ acik: null, an: 0 }));
  let coz: ((ok: boolean) => void) | null = null;
  let saat: ReturnType<typeof setInterval> | null = null;
  /** Sorunun açıldığı an */
  let acildi = 0;
  /** Soruya en son verilen söz: her söz bir kez, uzayınca ve bitince birer kez daha verilir */
  let verilen = '';
  const izi = (s: Soz | null) => (s ? `${s.id}|${defter.bitti(s)}|${s.metin}` : '');

  const kapat = (ok: boolean) => {
    const c = coz;
    coz = null;
    if (saat) clearInterval(saat);
    saat = null;
    koruma.soruKapandi(acildi);
    depo.setState({ acik: null });
    c?.(ok);
  };
  const ac = (acik: AcikSoru) => {
    if (coz) return Promise.resolve(false);
    return new Promise<boolean>((r) => {
      coz = r;
      acildi = Date.now();
      // Soruyu açtıran söz yanıt değildir ("hayır, iki latte kart" soruyu kapatmaz)
      verilen = izi(defter.son());
      depo.setState({ acik, an: Date.now() });
      saat = setInterval(tik, TIK_MS);
    });
  };

  const paraya = (o: OnayOlayi) => {
    const a = depo.getState().acik;
    if (a?.tur !== 'para') return;
    const durum = onayIlerle(a.durum, o, Date.now());
    if (durum.sonuc) kapat(durum.sonuc === 'onay');
    else if (durum !== a.durum) depo.setState({ acik: { ...a, durum }, an: Date.now() });
  };
  const sayima = (o: GeriSayimOlayi) => {
    const a = depo.getState().acik;
    if (a?.tur !== 'sayim') return;
    const sayim = geriSayimIlerle(a.sayim, o, Date.now());
    if (sayim.sonuc) kapat(sayim.sonuc === 'yap');
    else if (sayim !== a.sayim) depo.setState({ acik: { ...a, sayim }, an: Date.now() });
  };
  const soz = (s: Soz, bitti: boolean) => {
    paraya({ tur: 'soz', soz: s, bitti });
    sayima({ tur: 'soz', metin: s.metin, bitti });
    if (depo.getState().acik?.tur === 'teyit' && retMi(s.metin)) kapat(false);
  };
  const sozeBak = () => {
    const s = defter.son();
    if (!s?.metin || izi(s) === verilen) return;
    verilen = izi(s);
    soz(s, defter.bitti(s));
  };
  function tik() {
    depo.setState({ an: Date.now() });
    sozeBak();
    const a = depo.getState().acik;
    if (a?.tur === 'teyit' && Date.now() - a.acildi > SORU_EN_COK_MS) kapat(false);
    // Basışın dökümü hiç gelmedi (kişi konuşmadı): geri sayım sürer
    const s = defter.son();
    if (s && !s.metin && s.birakildi != null && Date.now() - s.birakildi >= DOKUM_BEKLE_MS) sayima({ tur: 'soz', metin: '', bitti: true });
    paraya({ tur: 'tik' });
    sayima({ tur: 'tik' });
  }
  const temizle = () => {
    if (coz) kapat(false);
    defter.sil();
  };
  onSessionEnd(temizle);

  return {
    depo,
    defter,
    koruma,
    acikMi: () => coz != null,
    para: (soru: ParaSorusu, sesli: boolean) => ac({ tur: 'para', soru, sesli, durum: onayBaslat({ yineleme: !!soru.tekrar, simdi: Date.now() }) }),
    geriSayim(is: IsSorusu) {
      const yanit = ac({ tur: 'sayim', is, sayim: geriSayimBaslat(Date.now()) });
      // Düğme zaten basılı: kişi konuşuyor ("dur" diyecek olabilir), sayım sözü bitene dek bekler
      if (defter.son()?.birakildi === null) sayima({ tur: 'basti' });
      return yanit;
    },
    teyit: (is: IsSorusu) => ac({ tur: 'teyit', is, acildi: Date.now() }),
    /** Ekrandaki düğme */
    dokun(asama: OnayAsamasi) {
      const a = depo.getState().acik;
      if (a?.tur === 'teyit') {
        if (Date.now() - a.acildi >= BIRINCI_ACILIS_MS) kapat(true);
      } else paraya({ tur: 'dokun', asama });
    },
    /** "Vazgeç", "Dur", pencerenin kapanması */
    vazgec() {
      if (coz) kapat(false);
    },
    /** Mikrofon düğmesine basıldı (defter basışı zaten yazdı) */
    basti: () => sayima({ tur: 'basti' }),
    /** Ajanın sesi başladı / bitti: soru okunduktan sonraki basış onay verebilir */
    okuma: () => paraya({ tur: 'okuma' }),
    okundu() {
      const a = depo.getState().acik;
      if (a?.tur === 'para' && a.durum.okunuyor) paraya({ tur: 'okundu' });
    },
    /** Kişinin sesinin dökümü; basışa bağlı değilse söz sayılmaz, null */
    dokum(metin: string): Soz | null {
      const s = defter.dokum(metin);
      if (!s) return null;
      if (s === defter.son()) sozeBak();
      else soz(s, false);
      return s;
    },
    /** Kişinin yazdığı ileti: yeni söz (ret sayılabilir, onay sayılmaz) */
    yazdi(metin: string) {
      defter.yazdi(metin);
      sozeBak();
    },
  };
}
export type AsistanSorulari = ReturnType<typeof asistanSorulari>;

/** Kasanın tek deposu: yineleme kaydı görüşmeler arasında sürer */
export const asistanSorusu = asistanSorulari(sozDefteri());
