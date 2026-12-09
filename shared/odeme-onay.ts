import { tl } from './money';
import { OTHER_POS_CODE_MAX } from './odeme-fisi';

/**
 * Ödeme penceresinin "Öde"den önceki onayı (saf, testli). Tek yerde karar verilir: hangi ödemede onay sorulur, hangi
 * metinle; aynı ödemede iki onay üst üste çıkmaz. Ayrıntı: docs/04-YAZARKASA.md §10.
 *
 * - Telefondan alınan yemek kartı (tahsilat yolu `harici`; sahip, 30 Kas 2026): "Ödemeyi aldığınıza emin misiniz?".
 *   Para telefondaki üye işyeri uygulamasından alınır, kasa bunu göremez: barista onaylayınca ödeme alınmış sayılır;
 *   vazgeçerse ödeme isteği de cihaza sepet de gitmez. Ek PIN istenmez (yetki kuralı bugünkü gibi).
 * - Para yazarkasada alınmadı: POS'tan alınan kart ya da yemek kartı cihaza gitmiyorsa ya da cihaz reddettikten sonra
 *   "Başka yoldan aldım" (bugünkü onay, değişmedi). Telefondan alınan yemek kartında bunun yerine yukarıdaki tek onay.
 *   "Başka POS'tan çekildi" (cihaza gidecek kart) aynı başlıkla sorar; gövdede isteğe bağlı onay kodu alanı var.
 */

export interface PayConfirm {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  tone: 'primary' | 'danger';
  /** Odak Vazgeç'te: Enter'a basılı tutmak ödemeyi kendiliğinden onaylamasın */
  focus: 'cancel';
  /**
   * Onaylanan telefon yemek kartı cihaza gidip düşerse (ekranda cihaz hatası) "Yeniden dene" aynı metni yeniden sormaz.
   * "Başka yoldan aldım" metni değiştiği için ("fişi yazarkasadan ayrıca kesin") yeniden sorar: ayrı bir basıştır, üst
   * üste iki pencere değildir. Bugünkü "Para yazarkasada alınmadı" onayı her basışta sorar (değişmedi)
   */
  once: boolean;
  /** Onayın gövdesinde isteğe bağlı kısa alan (başka POS'un onay kodu): pencere metin sorar, boş geçilebilir */
  field?: { label: string; maxLength: number };
}

export const PHONE_MEAL_TITLE = 'Ödemeyi aldığınıza emin misiniz?';

/** Telefondan alınan yemek kartı: Yönetim › Ödeme türleri › Tahsilat yolu "Telefondan" (açılış verisi boşu `harici` yapar) */
export const isPhoneMeal = (m: { kind: string; collectVia?: string | null } | null | undefined): boolean => !!m && m.kind === 'yemek' && m.collectVia === 'harici';

export function payConfirmFor(i: {
  method: { kind: string; name: string; collectVia?: string | null } | null;
  amount: number;
  tip: number;
  /** Cihaz reddettikten ya da ulaşılamadıktan sonra "Başka yoldan aldım" */
  withoutDevice: boolean;
  /** `offDeviceLabel(...).confirm`: POS'tan alınan kart ya da yemek kartı bu kez cihaza gitmiyor */
  offDeviceConfirm: boolean;
  /** Bu ödeme yazarkasaya gidiyor (`deviceRoute(...).send`) */
  toDevice: boolean;
  /** "Başka POS'tan çekildi": cihaza gidecek kart başka bir POS'tan çekildi (`otherPosButton`) */
  otherPos?: boolean;
}): PayConfirm | null {
  const m = i.method;
  if (!m) return null;
  const total = i.amount + i.tip;
  const money = `${tl(total)} · ${m.name}${i.tip > 0 ? ` (${tl(i.tip)} bahşiş dahil)` : ''}`;
  if (isPhoneMeal(m)) {
    // Mali fiş bugünkü kuralla (`externalMealPlan`): cihaza gidiyorsa yazarkasa yemek kartı bilgi fişini kart işlemi
    // başlatmadan keser (Token kablolu, eğitim cihazı); gitmiyorsa ödeme AsilPOS'a yazılır, fiş cihazdan ayrıca kesilir
    const fis = i.toDevice && !i.withoutDevice ? 'Mali fiş: yazarkasa yemek kartı bilgi fişini keser, cihazda kart işlemi başlamaz' : 'Mali fiş: ödeme AsilPOS’a yazılır, fişi yazarkasadan ayrıca kesin';
    return {
      title: PHONE_MEAL_TITLE,
      body: `${money}. Telefondaki uygulamadan alındıysa onaylayın; onaylayınca ödeme alınmış sayılır. ${fis}`,
      confirmLabel: 'Evet, aldım',
      cancelLabel: 'Vazgeç',
      tone: 'primary',
      focus: 'cancel',
      once: true,
    };
  }
  if (i.otherPos) {
    return {
      title: 'Para yazarkasada alınmadı',
      body: `${money}. Kart yazarkasa dışında çekildiyse kaydedin; mali fişi yazarkasadan ayrıca kesin`,
      confirmLabel: 'Başka POS’tan alındı, kaydet',
      cancelLabel: 'Vazgeç',
      tone: 'danger',
      focus: 'cancel',
      once: false,
      field: { label: 'Onay kodu (isteğe bağlı)', maxLength: OTHER_POS_CODE_MAX },
    };
  }
  if (i.withoutDevice || i.offDeviceConfirm) {
    return {
      title: 'Para yazarkasada alınmadı',
      body: `${tl(total)} · ${m.name}. Yalnız nakit ya da başka POS’tan aldıysanız kaydedin; mali fişi ayrıca kesin`,
      confirmLabel: 'Başka yoldan alındı, kaydet',
      cancelLabel: 'Vazgeç',
      tone: 'danger',
      focus: 'cancel',
      once: false,
    };
  }
  return null;
}

export type ConfirmedRun<T> = { ran: true; value: T } | { ran: false; why: 'vazgecildi' | 'acik' };

/**
 * Onayı soran ve onaylanınca ödemeyi yapan kapı. Onay açıkken ikinci basış (çift dokunuş, Enter) yeni pencere açmaz
 * ve ödemeyi yapmaz; vazgeçilirse `go` hiç çağrılmaz (ödeme isteği gitmez, cihaza sepet gitmez). `once` onayı yalnız
 * cihaz hatası görünürken (`retry`: "Yeniden dene") ve aynı deneme (`key`) ile aynı metin (`body`) için atlanır. Cihaz
 * denemesi hatasız bittiyse (AsilPOS'tan "Sepeti iptal et", ödeme kaydı yazılamadı, yetkili PIN'inden vazgeçildi) sonraki
 * basış yeniden sorar; "Başka yoldan aldım" fişin ayrıca kesileceğini söyleyen metinle yeniden sorar
 */
export function payConfirmGate(confirm: (ask: PayConfirm) => Promise<boolean>) {
  let asking = false;
  let confirmed: { key: string; body: string } | null = null;
  return {
    async run<T>(ask: PayConfirm | null, key: string, go: () => Promise<T>, opts: { retry?: boolean } = {}): Promise<ConfirmedRun<T>> {
      if (asking) return { ran: false, why: 'acik' };
      const skip = !!ask && ask.once && !!opts.retry && confirmed?.key === key && confirmed.body === ask.body;
      if (ask && !skip) {
        asking = true;
        let ok = false;
        try {
          ok = await confirm(ask);
        } finally {
          asking = false;
        }
        if (!ok) return { ran: false, why: 'vazgecildi' };
        confirmed = ask.once ? { key, body: ask.body } : null;
      }
      return { ran: true, value: await go() };
    },
    /** Pencere yeniden açılınca: önceki onay sonraki ödemeye taşınmaz */
    reset() {
      confirmed = null;
    },
  };
}

/**
 * Müşteriler › açık hesap tahsilatı telefondan alınan yemek kartıyla: aynı soru ("Ödemeyi aldığınıza emin misiniz?").
 * Tahsilat yazarkasaya gitmez ve fiş kesmez (bugünkü gibi); gövdede mali fiş satırı yok. Öteki türlerde onay yok
 */
export function collectConfirmFor(i: { method: { kind: string; name: string; collectVia?: string | null } | null | undefined; amount: number }): PayConfirm | null {
  if (!isPhoneMeal(i.method)) return null;
  return {
    title: PHONE_MEAL_TITLE,
    body: `${tl(i.amount)} · ${i.method!.name}. Telefondaki uygulamadan alındıysa onaylayın; onaylayınca tahsilat alınmış sayılır`,
    confirmLabel: 'Evet, aldım',
    cancelLabel: 'Vazgeç',
    tone: 'primary',
    focus: 'cancel',
    once: false,
  };
}
