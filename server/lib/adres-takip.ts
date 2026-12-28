import { networkInterfaces } from 'node:os';
import type { AgAdresiDegisimi } from '@shared/types';
import { db } from '../db/client';
import { Effects } from './effects';
import { gercekAglar, networkInfo } from './network';
import { getSyncState, setSyncState } from './settings';

/**
 * Kasa bilgisayarının ağ adresi değişti mi (docs/05-KASA-BILGISAYARI.md §5). Modem bilgisayara yeni IP verince açık
 * tabletler eski adrese sormayı sürdürür, kapanıp açılan sayfa hiç yüklenmez; tabletlerin yapabileceği bir şey yoktur,
 * değişikliği yalnız kasa bilir.
 *
 * - **Ne zaman bakar:** kasa açılınca ve dakikada bir; yalnız işletim sisteminin kart listesini okur, ağa istek atmaz.
 * - **Değişiklik:** tabletlerin bildiği adres artık hiçbir gerçek kartta yoksa ve yerine aynı yeni adres art arda iki turda
 *   görüldüyse. Kopan kablo (adres yok) ve takılan ikinci kart (eski adres duruyor) değişiklik değildir; sanal kart ve
 *   Tailscale sayılmaz.
 * - **Sonuç:** denetim kaydı, kasa ekranında yeni karekodlu şerit (src/components/AgAdresiSeridi.tsx) ve patronun
 *   telefonuna bir bildirim (server/jobs.ts). Eski adres geri gelirse şerit kendiliğinden kalkar.
 * - Adres kendiliğinden sabitlenmez: Windows'a elle IP yazmak başka cihazla çakışabilir ya da modem değişince kasayı
 *   internetten koparır. Kalıcısı modemde yapılan sabitlemedir (şerit de bunu söyler).
 */
const ANAHTAR = 'ag.adres';
/** Kapatılmayan uyarı bu kadar sonra kendiliğinden kalkar: tabletler çoktan bağlandı, kimse "tamam"a basmadı */
const UYARI_MS = 7 * 86_400_000;

interface Kayit {
  /** Tabletlerin bildiği adres */
  bilinen: string;
  degisim?: AgAdresiDegisimi | null;
}

/** Geçen turda görülen yeni adres: kesinleşmesi için bir tur daha aynı kalmalı */
let aday: string | null = null;
export function adresTakibiSifirla() {
  aday = null;
}

const oku = () => getSyncState<Kayit>(ANAHTAR);

/** Bir tur. Değişiklik bu turda kesinleştiyse onu verir (bir kez) */
export function adresTuru(kartlar = networkInterfaces(), now = Date.now()): AgAdresiDegisimi | null {
  const info = networkInfo(kartlar);
  // Sunucu yalnız bu bilgisayarı dinliyorsa tabletler zaten bağlanamaz (Yönetim › Ağ söyler)
  const adresler = info.loopbackOnly ? [] : gercekAglar(info).map((a) => a.address);
  if (!adresler.length) {
    aday = null;
    return null;
  }
  const kayit = oku();
  if (!kayit) {
    setSyncState(ANAHTAR, { bilinen: adresler[0] } satisfies Kayit);
    return null;
  }
  const eski = kayit.degisim?.eski;
  if (eski && adresler.includes(eski)) {
    aday = null;
    kaydet({ bilinen: eski }, `Kasa bilgisayarı eski ağ adresine döndü (${eski}): tabletler yeniden bağlanır`, 'info');
    return null;
  }
  if (adresler.includes(kayit.bilinen)) {
    aday = null;
    return null;
  }
  const yeni = adresler[0]!;
  if (aday !== yeni) {
    aday = yeni;
    return null;
  }
  aday = null;
  // Kimse yeni karekodu okutmadan yeniden değiştiyse tabletler hâlâ ilk adrestedir
  const degisim: AgAdresiDegisimi = { eski: adresDegisimi(now)?.eski ?? kayit.bilinen, yeni, at: now };
  kaydet({ bilinen: yeni, degisim }, `Kasa bilgisayarının ağ adresi değişti: ${degisim.eski} → ${yeni}. Tabletler yeni karekod okutulana kadar bağlanamaz`, 'uyari');
  return degisim;
}

function kaydet(kayit: Kayit, message: string, severity: 'info' | 'uyari', userId: string | null = null) {
  const fx = new Effects();
  db.transaction((t) => {
    setSyncState(ANAHTAR, kayit);
    fx.audit(t, { userId, action: 'ag.adres', severity, message, data: { ...kayit.degisim } });
  });
  fx.emit({ topic: 'settings', kind: 'ag.adres', byUserId: userId ?? undefined });
  fx.flush();
}

/** Ekranda duran uyarı; kapatıldıysa, eski adres döndüyse ya da 7 gün geçtiyse yok */
export function adresDegisimi(now = Date.now()): AgAdresiDegisimi | null {
  const d = oku()?.degisim;
  return d && now - d.at <= UYARI_MS ? d : null;
}

/** "Tabletleri bağladım": yalnız o ekranda görünen adresin uyarısını kapatır (arada yeniden değiştiyse yenisi kalır) */
export function adresGoruldu(yeni: string, userId: string) {
  const kayit = oku();
  if (!kayit?.degisim || kayit.degisim.yeni !== yeni) return;
  kaydet({ bilinen: kayit.bilinen }, `Kasa bilgisayarının yeni ağ adresi (${yeni}) görüldü: tabletler bağlandı`, 'info', userId);
}

/** Patronun telefonuna giden haber (api/_bildirim.ts metni alıcının dilinde yazar) */
export const adresBildirimi = (d: AgAdresiDegisimi) => ({
  kind: 'ag' as const,
  title: 'Kasa bilgisayarının ağ adresi değişti',
  body: `Tablet ve telefonlar eski adresle (${d.eski}) kasaya bağlanamaz. Kasa ekranındaki yeni karekodu okutun; yeni adres ${d.yeni}`,
});
