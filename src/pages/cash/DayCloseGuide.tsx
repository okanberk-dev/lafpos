/**
 * Gün sonu rehberi: ekibin her akşam aynı sırayla yaptığı adımlar, gün sonu akışının sırasıyla (30 Kasım 2026: "Kasayı
 * say → Devredecek nakit → Günü kapat"). Pencerede gösterilmez: akışın kendisi adım adım yürür, hiçbir şeye bağlı
 * olmayan işaretler kaldırıldı. Basılı rehber (`~/Downloads/Gun-Sonu-Rehberi.html`) bu metinden üretilir: adımlar
 * değişirse ikisi de buradan değişir
 */
export const DAY_CLOSE_STEPS: { title: string; detail: string }[] = [
  // Pencerenin ilk adımı (29 Kasım 2026): satırdan adisyon açılır, "Hepsini kapat" onayla topluca kapatır
  {
    title: 'Açık adisyon kalmasın',
    detail:
      'Kasa ekranında “Gün sonu (Z)”ye basın. Açık adisyon varsa önce o listelenir: dokunup açın, ödemesini alın; ödenmeyecekse “Ödenmez” ya da müşterinin açık hesabına yazın. Kalanları “Hepsini kapat” ile onaylayıp kapatın (boşlar silinir, ürünlüler iptal ya da ödenmez olur).',
  },
  // Sayımdan önce (28 Kasım 2026): girilmeyen gider beklenen nakitte kalır, sayılan çekmece eksik görünür
  { title: 'Gün içindeki harcama ve teslimleri girin', detail: 'Kasadan çıkıp girilmemiş masraf ya da teslim varsa “Kasayı say” adımındaki “Harcama ekle” ve “Teslim ekle” ile girin; girilmeyen gider sayımda eksik gibi görünür.' },
  // Teslimden önce sayılır (30 Kasım 2026): bütün nakit bir kez sayılır, teslim edilecek para sonra seçilir
  { title: 'Çekmecedeki nakdi sayın', detail: '“Kasayı say” adımında çekmecedeki bütün nakdi (akşam teslim edilecek para da dahil) sayıp toplamı yazın. Şimdi sayılamıyorsa “Şimdi sayamıyorum”; sayımı yönetici sonra girer.' },
  // Pavo bağlı kasada kart slibi elle girilmez: cihaz banka gün sonunu kapanışta kendisi alır
  { title: 'Kart slibinin toplamını girin', detail: 'Beko yazarkasalı kasada banka gün sonu slibindeki kart toplamını “Kasayı say” adımında kendi satırına yazın. Pavo bağlı kasada, Pavo gün sonunu kendiliğinden alacaksa yazılmaz (ekran söyler: Pavo banka gün sonunu gün kapanınca kendisi alır); almayacaksa (ayar kapalı, cihaz eşleşmemiş vb.) cihazdan elle alıp slibi yazın.' },
  // İki yol (29 Kasım 2026): yemek kartı yazarkasa POS'tan da telefondaki üye işyeri uygulamasından da alınabilir
  // (Yönetim › Ödeme türleri › Tahsilat yolu); satır hangisi olduğunu söyler ("Slip" ya da "Telefondaki uygulamanın toplamı")
  {
    title: 'Yemek kartlarının gün toplamını alın',
    detail:
      'Telefondan alınanlarda (Multinet, Pluxee ve diğerlerinin üye işyeri uygulaması) uygulamadaki günün toplamını, POS cihazından alınanlarda gün sonu slibindeki toplamı kendi satırına girin (o gün yoksa boş bırakın).',
  },
  { title: 'Yarına kalacak nakdi seçin', detail: '“Devredecek nakit” adımında kasada kalacak tutarı ya da teslim edilen nakdi yazın; öteki kendiliğinden dolar. Teslim varsa “Kime”yi seçin: teslim gün sonuyla birlikte kaydedilir.' },
  {
    title: '“Günü kapat”a basın',
    detail:
      'Özeti okuyup “Günü kapat”a basın; fark büyükse nedenini yazın. Beko yazarkasalı kasada yazarkasadan gün sonu (Z) raporunu alın; fotoğrafını gün kapanınca ekrana gelen karttan ekleyin (ya da telefondan Asil yönetim paneli › Kasa raporu’na yükleyin). Teslim varsa “Teslim fişini yazdır” ile fişi basıp iki taraf imzalasın.',
  },
  { title: 'Bilgisayarı kapatmayın', detail: 'Kasa bilgisayarını en az 10 dakika açık ve internete bağlı bırakın: güncellemeler gün sonundan sonra kendiliğinden kurulur.' },
];
