import { externalMealPlan, type ExternalMealPlan, mealPosPlan, type MealPosPlan } from '@shared/yemek-karti';
import { getSettings } from '../lib/settings';
import { kablo } from './token-kablo';

/**
 * Cihaz dışında alınan yemek kartının (tahsilat yolu `harici`) bu kurulumdaki yazarkasa yolu: saf karar
 * (`shared/yemek-karti.ts` `externalMealPlan`) bugünkü bağlantı, "Ödeme türü cihazda hazır gelsin" ve Token kablolu
 * cihazın bildirdiği ödeme uygulamalarıyla. Gönderim (`service.ts`), açılış verisi (`mealMethods`) ve Yazarkasa POS
 * sayfası aynı kararı okur. Ayrıntı: docs/04-YAZARKASA.md §10.
 */
export function externalMealPlanFor(method: { channel?: string | null; name: string }): ExternalMealPlan {
  const s = getSettings();
  return externalMealPlan({
    provider: s.okcProvider,
    tokenPreset: s.okcTokenOdemeSecili,
    method,
    deviceApps: s.okcProvider === 'tokenkablo' && kablo.connected ? kablo.state.paymentApps : [],
  });
}

/**
 * POS'tan alınan yemek kartının (tahsilat yolu `cihaz`) bu kurulumdaki yazarkasa yolu: saf karar
 * (`shared/yemek-karti.ts` `mealPosPlan`) bugünkü bağlantı, eşlemeler, "Ödeme türü cihazda hazır gelsin" ve Token
 * kablolu cihazın uygulama listesiyle. Yönetim › Ödeme türleri satırı eşleme, araç ya da uygulama eksikse uyarır.
 */
export function mealPosPlanFor(method: { id: string; channel?: string | null; name: string }): MealPosPlan {
  const s = getSettings();
  return mealPosPlan({
    provider: s.okcProvider,
    pavoPreset: s.okcPavoOdemeSecili,
    tokenPreset: s.okcTokenOdemeSecili,
    method,
    pavoMap: s.okcPavoMediatorMethods,
    tokenMap: s.okcOperatorMethods,
    deviceApps: s.okcProvider === 'tokenkablo' && kablo.connected ? kablo.state.paymentApps : [],
  });
}
