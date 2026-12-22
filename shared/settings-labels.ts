/**
 * Ayarların Türkçe adları (Yönetim › Ayarlar'daki alanların adı): sunucu "ayarları değiştirdi" denetim kaydını bu
 * adlarla yazar, Denetim kaydı ekranı kod adıyla yazılmış eski kayıtları da bununla okur. Yeni ayar eklenince adı
 * buraya da yazılır; adı olmayan ayar kod adıyla görünür.
 */
export const SETTING_LABEL: Record<string, string> = {
  businessName: 'İşletme adı',
  businessAddress: 'Adres',
  businessPhone: 'Telefon',
  receiptHeader: 'Fiş üstü',
  receiptFooter: 'Fiş altı',
  receiptCustomerName: 'Fişte müşteri adı',
  receiptStoreCopy: 'Ödeme sonrası işyeri nüshası',
  receiptInfoSlip: 'Ödeme sonrası müşteri nüshası',
  receiptDirect: 'Fişi doğrudan yazıcıya gönder',
  receiptVat: 'Fişte KDV dökümü',
  receiptRightMargin: 'Fişin sağ boşluğu (mm)',
  serviceRate: 'Servis ücreti',
  autoLockMinutes: 'Otomatik kilit',
  keepAwake: 'Ekran kararmasın',
  asistan: 'Kasa asistanı',
  productImages: 'Ürün görselleri',
  askOptions: 'Seçenekleri sor',
  voidReasons: 'İptal nedenleri',
  compReasons: 'İkram nedenleri',
  odenmezReasons: 'Ödenmez nedenleri',
  zayiReasons: 'Zayi nedenleri',
  discountReasons: 'İndirim nedenleri',
  discountPresetPct: 'Hazır indirim yüzdesi',
  quickCash: 'Hızlı nakit',
  sizeLabels: 'Boy adları',
  requireDayOpen: 'Gün açık olmalı',
  banknoteCount: 'Banknot banknot sayım',
  closingTime: 'Kapanış saati',
  kitchenWarnMinutes: 'Bar fişi uyarısı',
  kitchenAlarmMinutes: 'Bar fişi alarmı',
  roomBillingStepMinutes: 'Oda ücret adımı',
  roomMinimumMinutes: 'Oda en az süre',
  stampGoal: 'Damga hedefi',
  stampCategoryKeys: 'Damga kategorileri',
  demoMode: 'Kurulum modu',
  menuAutoSync: 'Otomatik menü eşitleme',
  onlineOrdersSync: 'Online sipariş çekme',
  posSizeSuffix: 'Asil paneli boy ekleri',
  alertDiscountPct: 'İndirim uyarısı',
  alertCashDiffKurus: 'Kasa farkı alarmı',
  backupKeep: 'Yedek süresi',
  autoDayEnd: 'Otomatik gün sonu',
  branchId: 'Şube kimliği',
  autoDayEndHour: 'Gün sonu saati',
  serviceMode: 'Servis modu',
  tipsEnabled: 'Bahşiş',
  barEnabled: 'Bar ekranı ve Bara gönder',
  zNoStart: 'İlk Z numarası',
  customerDisplay: 'Müşteri ekranı',
  remoteControl: 'Uzaktan yönetim',
  kasaBilgisayari: 'Kasa bilgisayarı modu',
};

/** Ayarın Türkçe adı; adı yazılmamış ayar kod adıyla (yalnız haritanın kendi anahtarları: "toString" ad sayılmaz) */
export const settingLabel = (k: string): string => (Object.hasOwn(SETTING_LABEL, k) ? SETTING_LABEL[k] : k);

/** Ayar kaydının iletisinde kişinin adıyla ad listesinin arası: "Patron ayarları değiştirdi: <adlar>" */
const AYAR_ILETISI_ARASI = ' ayarları değiştirdi: ';

/**
 * Ayar kaydının (`settings.update`) iletisi Türkçe alan adlarıyla: baş ("Patron ayarları değiştirdi") ve adlar. Yeni kayıtlar
 * Türkçe adla gelir ve olduğu gibi kalır; kod adıyla yazılmış eski kayıtlar ("businessName, receiptFooter") Türkçe adına
 * çevrilir, listede olmayan ad olduğu gibi kalır. Denetim kaydı ekranı ve CSV'si (server/routes/admin.ts) aynı kuralla okur.
 * İleti bu biçimde değilse null
 */
export function ayarIletisi(message: string): { bas: string; adlar: string[] } | null {
  const at = message.indexOf(AYAR_ILETISI_ARASI);
  if (at < 0) return null;
  return {
    bas: message.slice(0, at + AYAR_ILETISI_ARASI.length - 2),
    adlar: message
      .slice(at + AYAR_ILETISI_ARASI.length)
      .split(', ')
      .filter(Boolean)
      .map(settingLabel),
  };
}

/** Ayar kaydının iletisinin tamamı Türkçe adlarla ("Patron ayarları değiştirdi: Fiş alt notu, …"); ayar iletisi değilse null */
export function ayarIletisiTam(message: string): string | null {
  const p = ayarIletisi(message);
  if (!p) return null;
  return p.adlar.length ? `${p.bas}: ${p.adlar.join(', ')}` : p.bas;
}
