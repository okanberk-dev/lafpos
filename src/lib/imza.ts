/**
 * Müşteriye görünen yüzeylerdeki kalıcı Asil Pos imzası (sahibin isteği, 22 Ara 2026: "değişse de sağ alt köşede asilpos
 * yazsın ve logo ile asilpos com yazsın"): müşteri ekranının her durumunda ve sitesiz kasanın girişinde sağ alt köşede
 * (`src/components/display/KoseImzasi.tsx`), çağrı ekranında saatin altında (`src/components/AsilPosImza.tsx`). Ayar
 * değildir: yönetimde seçeneği yok, kapatılamaz (tests/imza.test.ts)
 */
export const ASILPOS_AD = 'Asil Pos';
export const ASILPOS_ADRES = 'asilpos.com';
export const ASILPOS_IMZA = `${ASILPOS_AD} · ${ASILPOS_ADRES}`;

/**
 * Asil Pos'un işareti (asilpos.com'un simgesi): nokta matrisli "A", 36 birimlik karede; üçüncü değer turuncu çizginin
 * noktaları
 */
export const ASILPOS_ISARET: readonly (readonly [number, number, 1?])[] = [
  [18, 2],
  [14, 6], [18, 6], [22, 6],
  [14, 10], [18, 10], [22, 10],
  [10, 14], [14, 14], [22, 14], [26, 14],
  [10, 18], [14, 18], [22, 18], [26, 18],
  [6, 22], [10, 22], [14, 22, 1], [18, 22, 1], [22, 22, 1], [26, 22], [30, 22],
  [6, 26], [10, 26], [26, 26], [30, 26],
  [2, 30], [6, 30], [30, 30], [34, 30],
  [2, 34], [6, 34], [30, 34], [34, 34],
];

/**
 * İşaretin karodaki çizimi (asilpos.com'un uygulama simgesi; `AsilPosKaro` ile aynı): işaretin birim karesi, nokta
 * yarıçapı, gece zemini, açık noktalar ve turuncu çizgi. AsilPOS Uzaktan'ın açılış ekranı (vite.config.ts
 * `uzaktanAcilisi`, src/components/Acilis.tsx) ve simgeleri (scripts/uzaktan-simge.mjs) buradan çizilir
 */
export const ASILPOS_KARO = { kare: 36, r: 1.6, zemin: '#050607', nokta: '#eef0ec', cizgi: '#ff5a1f' } as const;
