import { ALAN_ADI } from '@shared/eski-adlar';
import { cevir, type DilAnahtari } from '@shared/dil';
import { ekAcik, kapiAcik } from '@shared/profil-ekranlari';
import type { FaqContext, FaqGroup } from './faq';

/**
 * Sık sorulan soruların İngilizcesi (K4): soru, yanıt ve grup adları; hangi sorunun kime görüneceği Türkçesiyle ortaktır
 * (src/lib/faq.ts `ENTRIES`). Yanıtın andığı düğme ve ekran adları sözlükten okunur (`ad`): sözlükte ad değişirse yanıt da
 * değişir, sözlükte olmayan ad burada yazılmaz (tests/yardim-dil.test.ts). Mağaza şubesine satış ekranı kendi düğmeleriyle (`perakende.*`) ve "bill" yerine "sale" ile
 * anlatılır. Sade Birleşik Krallık İngilizcesi; içerik Türkçesinin aynısı, fazlası yok
 */

/** Ekranın İngilizce adları, etiket olarak: `ad('nav.kasa.ad')` → `[[Till]]`; birden çok anahtar yol olur */
const ad = (...anahtarlar: DilAnahtari[]) => `[[${anahtarlar.map((k) => cevir('en', k)).join(' › ')}]]`;
const adi = (k: DilAnahtari) => cevir('en', k);

/** Kafe satışının, bar ve platform şeridinin düğmeleri ile Yazarkasa POS'taki Pavo ayarının adları */
export const KAFE_ADLARI = {
  ode: adi('siparis.ode'),
  paylas: adi('odeme.yol.paylas'),
  /** Adisyonun İşlemler menüsündeki "Böl" (ödeme penceresindeki "Paylaş" ile aynı ad) */
  bol: adi('siparis.bol'),
  ciroDisi: adi('siparis.grup.ciro'),
  bahsisEkle: adi('odeme.bahsisEkle'),
  iptalEt: adi('sepet.iptalEt'),
  kalemIndirimi: adi('sepet.indirimKalem'),
  baraGonder: adi('siparis.baraGonder'),
  basla: adi('barEkrani.basla'),
  hepsiHazir: adi('barEkrani.hepsiHazir'),
  gordum: adi('siteUyari.gordum'),
  gor: adi('platformSerit.gor'),
  hazirlik: adi('platformSerit.hazirlik'),
  reddet: adi('platformSerit.reddet'),
  pavoKapaninca: adi('yazarkasa.bankaGunSonu.oto'),
  pavoBanka: adi('yazarkasa.bankaGunSonu.baslik'),
  pavoAl: adi('yazarkasa.bankaGunSonu.al'),
  pavoKagit: adi('yazarkasa.bankaGunSonu.yenidenBas'),
} as const;
const kafe = (...k: (keyof typeof KAFE_ADLARI)[]) => `[[${k.map((x) => KAFE_ADLARI[x]).join(' › ')}]]`;

const TILL = ad('nav.kasa.ad');
const seesCash = (c: FaqContext) => c.can('kasa.rakam') || c.can('rapor.gor');
/** src/lib/faq.ts ile aynı koşul: mağaza şubesinin satış ekranı perakendedir */
const magazaMi = (c: FaqContext) => !kapiAcik('masa', c.profil);
const siteVar = (c: FaqContext) => kapiAcik('site', c.profil);

export const FAQ_GRUPLARI_EN: Record<FaqGroup, string> = {
  gun: 'Day and till',
  satis: 'Sales and payments',
  siparis: 'Bar and orders',
  cihaz: 'Devices and internet',
  ekip: 'Staff, permissions and reports',
};
/** Bar olmayan şubede (mağaza) "Bar and orders" */
export const FAQ_SIPARIS_GRUBU_EN = 'Orders';

export const FAQ_EN: Record<string, { question: string | ((c: FaqContext) => string); answer: (c: FaqContext) => string }> = {
  // ——— Gün ve kasa
  'gun-ac': {
    question: 'How do I open the day?',
    answer: (c) =>
      `On the ${TILL} screen, count the opening cash in the drawer, enter it and press ${ad('kasa.ac.dugme')}. ${
        seesCash(c)
          ? `The carry-over from the previous day (closing cash moved to the next day) shows as ${ad('kasa.ac.beklenen')}; if it matches, just press ${ad('kasa.ac.tutariYaz')}. If your count differs from it, you are asked for the ${ad('kasa.farkNedeni')}.`
          : `The amount is compared with the carry-over from the previous day; if there is a difference, you are asked for the ${ad('kasa.farkNedeni')}.`
      } If the opening cash was entered wrongly, press ${ad('kasa.duzelt')} on the ${TILL} screen and enter the right amount; if you didn’t open the day yourself or have handed over the till, manager approval is needed.`,
  },
  'gun-sonu': {
    question: 'How do I take the end of day (Z)?',
    answer: (c) =>
      `On the ${TILL} screen press ${ad('kasa.gunSonu')}; the end of day has three steps. If any ${magazaMi(c) ? 'sales' : 'bills'} are open, they are listed first: tap one to open it, or ${
        c.can('siparis.al') ? `use ${ad('acikSatis.hepsiniKapat')} to confirm and close them together (empty ones are deleted, those with items are ${magazaMi(c) ? 'cancelled' : 'voided'} or closed as no charge)` : 'ask someone with permission to close them'
      }. ${ad('gunSonu.adim.say')}: count all the cash in the drawer (including cash you will hand over tonight) and enter the total, then enter the totals of ${
        kapiAcik('yemekKarti', c.profil) ? 'the card slips and meal cards' : 'the card slips and the other payment methods'
      }${c.can('kasa.hareket') ? `; add any expense or cash drop you forgot with ${ad('kasa.hareket.ekle.harcama')} and ${ad('kasa.hareket.ekle.teslim')}` : ''}. If you can’t count now, press ${ad('gunSonu.say.sonra')}; you can enter the count later on the ${TILL} screen with ${ad('kasa.sayimYok.dugme')} (also if the day was closed from Uzaktan or by itself). ${ad('gunSonu.adim.devir')}: enter the amount that stays in the till for tomorrow, or the ${ad('gunSonu.teslim')}, and the other one fills in by itself; if there is a cash drop, choose who it goes to under ${ad('kasa.teslim.kime')}, and it is recorded with the end of day. Then read the summary and press ${ad('gunSonu.kapat')}; if the difference is large, you are asked for the reason. If there is a cash drop, ${ad('gunSonu.sonuc.teslimFisi')} prints a slip to sign. If a closing time is set, a ${ad('kapanis.gunSonu')} notice appears at the bottom right 30 minutes before closing and a short alert plays once on this device; if AsilPOS Uzaktan is set up, the owner’s phone gets a notification too. ${
        seesCash(c)
          ? `Once the day is closed, the summary and the folded detailed Z report open on the screen; print it with ${ad('gunSonu.sonuc.zFisi')}.`
          : 'Your role has blind cash on (you count without seeing the till figures): once the day is closed you see your own count and the cash drop, while the Z report and the count difference are on the manager’s screen.'
      } Leave the computer on and connected to the internet for at least 10 more minutes: updates install by themselves after the end of day.`,
  },
  'gun-yeniden': {
    question: 'A customer came after the end of day. What should I do?',
    answer: () =>
      `Sales until 05:00 belong to the same day. If the Z report has been taken, enter the reason on the ${TILL} screen and press ${ad('kasa.yenidenAc.dugme')}; it needs manager approval and the Z number doesn’t change. When the day is closed again, the Z report and the record in the Asil admin panel are updated.`,
  },
  'pavo-gun-sonu': {
    question: 'Do I need to take the Pavo bank end of day separately?',
    answer: (c) =>
      `No. If a Pavo is connected, closing the day in AsilPOS makes the device take the banks’ end of day by itself and print its slip (while ${kafe('pavoKapaninca')} is on, which is the default). Even if the device doesn’t answer, the day in AsilPOS closes. ${
        c.can('ayar.yonet')
          ? `If needed, take it by hand with ${kafe('pavoAl')} in [[${adi('nav.yonetim.ad')} › ${adi('yonetim.bolum.yazarkasa.ad')} › ${KAFE_ADLARI.pavoBanka}]]; if no paper came out, use ${kafe('pavoKagit')}.`
          : 'If needed, a manager takes the device’s end of day by hand in Admin.'
      }`,
  },
  vardiya: {
    question: 'What should I do at a shift change?',
    answer: () =>
      `On the ${TILL} screen press ${ad('kasa.devir.baslik')} (shift handover: the cash in the drawer is counted and left to the new cashier), enter all the cash in the drawer, choose the person under ${ad('kasa.devir.devralan')} and have them enter their PIN. If nobody is chosen, it becomes ${ad('kasa.devir.araSayimKaydet')}. This isn’t the end of day: the day stays open. If the day is still open from yesterday (after 05:00), take the end of day first.`,
  },
  'kasa-rakam': {
    question: (c) => (seesCash(c) ? 'How much should be in the till during the day?' : 'Why can’t I see the figures on the Till screen?'),
    answer: (c) =>
      seesCash(c)
        ? `${ad('kasa.araRapor')} on the ${TILL} screen shows the day’s sales so far, the payment methods and the expected cash. The drawer is only counted in ${ad('kasa.devir.baslik')} and at the end of day.`
        : 'Your role has blind cash on: the interim report and the till figures are hidden. You count the drawer and enter it at the end of day and when handing over the till; the manager sees the difference.',
  },
  'kasa-hareketi': {
    question: 'What should I do when cash leaves or enters the till?',
    answer: (c) =>
      `On the ${TILL} screen press ${ad('kasa.hareket.tur.harcama')} for a cost, ${ad('kasa.hareket.tur.teslim')} for cash given to the owner or the bank, and ${ad('kasa.hareket.tur.giris')} for cash you add, such as change; enter the amount and a note. For a cash drop, choose who gets the money under ${ad('kasa.teslim.kime')} (Bank or Other are possible too); the Z report lists cash drops person by person. An expense or cash drop you forgot can also be added at the end of day without closing the window, in the ${ad('gunSonu.adim.say')} step with ${ad('kasa.hareket.ekle.harcama')} and ${ad('kasa.hareket.ekle.teslim')}; the evening cash drop is recorded with the end of day in the ${ad('gunSonu.adim.devir')} step. Every movement goes into the audit log${seesCash(c) ? ', counts towards the expected cash' : ''} and is sent line by line to the Asil admin panel at the end of day.`,
  },

  // ——— Satış ve ödeme
  'hesap-bol': {
    question: 'How do I split a bill?',
    answer: (c) =>
      `Press ${kafe('ode')}: with ${ad('odeme.yol.tutar')} take any part of the bill, with ${ad('odeme.yol.kalem')} take one person’s items, and with ${kafe('paylas')} take equal shares or shares per person. You can take each part with a different method (some cash, some card); what is left shows on the screen, and for cash, once you enter ${ad('odeme.verilen')}, the ${ad('odemeSonuc.paraUstu')} appears.${c.can('masa.islem') ? ` To move items to a separate bill, use [[${adi('perakende.islemler')} › ${KAFE_ADLARI.bol}]] on the bill.` : ''}`,
  },
  bahsis: {
    question: 'How do I enter a tip?',
    answer: (c) =>
      c.tips
        ? `On the ${kafe('ode')} screen tap ${kafe('bahsisEkle')} and enter the amount. Tips don’t count as sales and are reported separately; a tip can’t be put on account.`
        : 'Tips are off on this till (the default): there is no tip field on the payment screen. When they are on, tips don’t count as sales and are reported separately.',
  },
  ikram: {
    question: 'What is the difference between complimentary, no charge and write-off?',
    answer: () =>
      `All three close without taking payment and go into the audit log. [[Complimentary]] is something you give to a customer; ${ad('rapor.comp.odenmez')} goes under a registered person’s name, such as staff meals or the owner’s account; ${ad('rapor.comp.zayi')} is a product that was spilled, made wrongly or has gone off. For one item, tap its row; for the whole bill, use ${kafe('ode', 'ciroDisi')}. If you don’t have permission, manager approval is needed.`,
  },
  iptal: {
    question: 'How do I remove an item entered by mistake?',
    answer: (c) =>
      magazaMi(c)
        ? `Lower its quantity with the minus on the line, or tap the line, press ${ad('perakende.satirSil')} and enter the reason. Both go into the audit log; if you don’t have permission, manager approval is needed.`
        : `If the item ${c.bar ? 'hasn’t been sent to the bar' : 'hasn’t been saved'}, lower its quantity or delete it on the bill. If it ${c.bar ? 'has been sent to the bar' : 'has been saved'}, tap its row, press ${kafe('iptalEt')} and enter the reason; it goes into the audit log, and if you don’t have permission, manager approval is needed.`,
  },
  iade: {
    question: (c) => `How do I refund items from a closed ${magazaMi(c) ? 'sale' : 'bill'}?`,
    answer: (c) =>
      `Open the ${magazaMi(c) ? 'sale' : 'bill'} in ${ad('nav.siparisler.ad', 'siparisler.sekme.kapanan')} and press ${ad('siparisler.iade.dugme')}, choose the item to return and enter the reason; the amount ${ad('siparisler.iade.geriVerilecek')} shows on the screen. If the ${magazaMi(c) ? 'sale' : 'bill'} needs correcting from the start, use ${ad('perakende.islemler', 'perakende.yenidenAc')}; both may need manager approval.`,
  },
  degisim: {
    question: 'How do I exchange an item?',
    answer: (c) =>
      ekAcik('magazaIade', c.profil) && c.can('iade.yap')
        ? `In a new sale press ${ad('perakende.islemler', 'degisim.baslik')}. Scan or search the receipt of the item brought back (today’s receipts work too), choose the item, quantity, reason and whether it is sellable or damaged, then press ${ad('degisim.yeniUrun')}. Scan the new item on the sale screen: the strip shows what is returned, what is new and the difference. ${ad('degisim.bitir')} takes or refunds the difference, a manager approves the return and one receipt is printed. If you leave before that, nothing is recorded. If the customer takes nothing now, ${ad('perakende.islemler', 'perakende.iade')} is enough; when they choose later, press ${ad('degisim.yeniSatis')} and take the full price.`
        : `Take the item back first: for a sale made today, open it in ${ad('nav.siparisler.ad', 'siparisler.sekme.kapanan')} and press ${ad('siparisler.iade.dugme')}. A manager approves it. The money goes back the way the customer paid. Then press ${ad('degisim.yeniSatis')}, scan the new item and take its full price.`,
  },
  etiket: {
    question: 'How do I print labels?',
    answer: () =>
      `In ${ad('perakende.islemler', 'etiket.baslik')} scan or search the item, enter how many labels you want and print. A ${ad('etiket.tur.urun')} shows the price the till charges. A ${ad('etiket.tur.indirim')} prints only for an item on discount: the old price struck through, the percentage and the sale price in large type. If the list has items on discount, you are asked once which label to print; with more than one you can also change it on each row. ${ad('etiket.ekle.indirimli')} adds every item on discount. The old price is the item’s list price and is never typed on the label: for items from the panel it is changed in the Asil panel, for items created on the till in ${ad('nav.yonetim.ad', 'yonetim.bolum.menu.ad')}. Without a list price, the old price is the higher price on the item’s last label, if the till printed it and it has been on the shelf for at least a day; that item gets a product label, and you can choose the discount label on its row. If a price has changed in the panel, press ${ad('etiket.yenile')} first. ${ad('etiket.raf.degisen')} shows the items whose shelf label has an old price and adds the ones you choose to the list. When a sale ends, the item moves to ${ad('etiket.raf.biten')}: press ${ad('etiket.raf.bas')}, or if the product label is still under the discount label, peel off the top one and press ${ad('etiket.raf.duruyor')}. With a new printer, or when the label size changes, someone with settings permission presses ${ad('etiket.yazici.hizala')} once. If none of the buttons has your label size, they choose ${ad('etiket.yazici.baskaBoy')}, type its width and height and press ${ad('etiket.yazici.boyuKaydet')}. If the screen asks how the label came out, choose what you see: this is how the program learns the printer’s resolution. Someone with settings permission also chooses in ${ad('etiket.icerik.baslik')} whether the colour and size, barcode, SKU, percentage, amount saved and shop name print on the label. If the labels run out, load a new roll and printing goes on. If stock is on at this till, someone with the stock permission can choose ${ad('etiket.sayi.raf')} for the whole list; otherwise each product gets 1 label. A product with no stock record, with a zero or negative quantity, or sold by the metre or kilo still gets 1 label, and no product gets more than 100. To label new stock, press ${ad('stok.belgeler.etiket')} next to an applied goods receipt, or a transfer into the shop, in ${ad('nav.yonetim.ad', 'stok.baslik')}. People without the stock permission do not see these numbers: when the price of such an item changes or its sale ends, they count the labels on the shelf, type the number and then print.`,
  },
  'odeme-duzelt': {
    question: 'I took a payment with the wrong method. How do I correct it?',
    answer: () =>
      `In ${ad('perakende.islemler', 'perakende.alinanOdemeler')} press ${ad('odeme.iptalEt')} next to the payment and enter the reason, then take it again with the right method. Cancelled payments go into the audit log.`,
  },
  indirim: {
    question: 'How do I give a discount?',
    answer: (c) =>
      `${
        magazaMi(c)
          ? `For the whole sale use ${ad('perakende.islemler', 'perakende.satisIndirimi')}; for one item, tap its line and use ${ad('perakende.satiraIndirim')}`
          : `For the whole bill use ${ad('perakende.indirim')}; for one item, tap its row and use ${kafe('kalemIndirimi')}`
      }. Enter a percentage or an amount and choose the reason${
        magazaMi(c)
          ? '. For the whole sale, a ready-made reason fills in its percentage only when the field is empty; it does not change what you typed'
          : '; if you choose a ready-made reason, its percentage fills in by itself'
      }. A discount above your limit needs manager approval.`,
  },
  'acik-hesap': {
    question: 'How do I put a sale on account?',
    answer: (c) =>
      `${
        magazaMi(c)
          ? `Choose the customer on the sale with ${ad('perakende.islemler', 'perakende.musteriSec')}, then in ${ad('perakende.odemeAl')}`
          : `Choose the customer on the bill with ${ad('odeme.musteriEkle')}, then in ${kafe('ode')}`
      } close it with the on-account method; the amount is added to what the customer owes. A warning appears if it goes over the customer’s limit. The balance and payments are on the ${ad('nav.musteriler.ad')} screen.`,
  },
  'yetkili-onay': {
    question: 'What happens if I don’t have permission for something?',
    answer: (c) =>
      `The ${ad('onay.baslik')} window opens: someone with permission (the manager or the owner) enters their PIN, it is done right away, and both people go into the audit log.${
        c.can('ayar.yonet') || c.can('patron.panel') ? ` To see who cancelled, gave away or discounted what: ${ad('nav.yonetim.ad', 'yonetim.bolum.denetim.ad')}.` : ''
      }`,
  },

  // ——— Bar ve siparişler
  'bara-gonder': {
    question: (c) => (c.bar ? 'How does an order get to the bar?' : 'Why doesn’t the order go to the bar?'),
    answer: (c) =>
      c.bar
        ? `Add the items and press ${kafe('baraGonder')}; a ticket appears on the bar screen. When the bar has made it, the item shows green on the bill.`
        : `The bar screen is off on this till: the bill shows ${ad('merkez.kaydet')} instead of ${kafe('baraGonder')}, and the order doesn’t go to the bar. Turning it on or off is a setting in Admin.`,
  },
  'bar-ekrani': {
    question: 'How do I finish a ticket on the bar screen?',
    answer: () =>
      `Start making it with ${kafe('basla')} on the ticket, and press ${kafe('hepsiHazir')} when it’s done; the ticket moves to the ${ad('siparisler.asama.hazir')} tab. A ticket that takes long turns yellow first, then red.`,
  },
  online: {
    question: 'Do I take payment for an online order from the website?',
    answer: () =>
      `No. An order on the website is already paid there: it says ${ad('siparisler.sitedeOdendi')}, isn’t charged at the till and doesn’t go into the Asil admin panel’s sales list. When it arrives, a bell rings and a strip appears at the top; ${kafe('gordum')} silences the bell on this device, and the order stays in ${ad('nav.siparisler.ad', 'siparisler.sekme.online')}.`,
  },
  platform: {
    question: 'What should I do when a Yemeksepeti, Getir or Trendyol Go order arrives?',
    answer: () =>
      `The strip ${ad('genel.dikkat.platformBir')} appears at the top. Press ${kafe('gor')}, choose the ${kafe('hazirlik')} time and accept it, or choose a reason and press ${kafe('reddet')}. An accepted order opens as a bill.`,
  },
  tukendi: {
    question: 'How do I mark a product as sold out?',
    answer: (c) =>
      kapiAcik('mutfak', c.profil)
        ? `On the sale screen, press and hold the product’s card for half a second and choose ${ad('urunDurum.tukendiIsaretle')}; when it is back, use ${ad('urunDurum.satisaAc')} on the same card. For an option such as oat milk, press ${ad('urunDurum.tukendi')} on the bar screen or ${ad('perakende.islemler', 'tukenen.baslik')} on the bill. It works at once on the till even without internet; the website updates when the internet is back.`
        : `In ${ad('nav.yonetim.ad', 'yonetim.bolum.menu.ad')}, choose ${ad('urunDurum.tukendiIsaretle')} from the product’s actions; the product stops selling. When it is back, use ${ad('urunDurum.satisaAc')} in the same place. It works at once on the till even without internet.`,
  },

  // ——— Cihaz ve internet
  internet: {
    question: 'Do sales stop if the internet goes down?',
    answer: (c) => {
      const list = ['sales', ...(kapiAcik('masa', c.profil) ? ['tables'] : []), 'payments', ...(kapiAcik('yazarkasa', c.profil) ? ['Pavo'] : [])];
      return `No. The till runs on its own computer: ${list.slice(0, -1).join(', ')} and ${list.at(-1)} keep working without internet. Records that have to go out (the end of day to the Asil admin panel,${siteVar(c) ? ' Sold out for the website,' : ''} the summary for Uzaktan) wait; the top of the screen says “${cevir('en', 'kabuk.internetYok', { sayi: 'N' })}”. When the internet is back they are sent by themselves and ${ad('kabuk.gonderildi')} appears. If a tablet can’t reach the till, the order waits too, and is sent once when the connection is back.`;
    },
  },
  yazarkasa: {
    question: 'What does the cash register do at payment?',
    answer: () =>
      `If a Pavo is connected, the payment goes to the cash register: you take the payment on the device, and the device prints the fiscal receipt. If the customer cancels on the device, or the device doesn’t take the payment, AsilPOS doesn’t record it; use ${ad('ui.yenidenDene')} or take the payment another way.`,
  },
  yazici: {
    question: 'How do I set up the receipt printer?',
    answer: () =>
      `Connect the printer by USB and install its driver, then close and reopen the till screen. The printer shows in ${ad('nav.yonetim.ad', 'yonetim.bolum.ayarlar.ad', 'ayarlar.yazici.baslik')}; try it with ${ad('ayarlar.yazici.deneme')}.`,
  },
  kilit: {
    question: 'What should I do when I leave the till?',
    answer: (c) =>
      `${ad('cekmece.baslik', 'cekmece.kilitle')}: you are signed out, and the next person signs in with their PIN.${c.can('ayar.yonet') ? ` To lock the till by itself when nobody touches it, enter the time under ${ad('ayarlar.kilit')} in ${ad('nav.yonetim.ad', 'yonetim.bolum.ayarlar.ad')}.` : ''}`,
  },

  // ——— Ekip, yetki ve raporlar
  pin: {
    question: 'I forgot my PIN. What should I do?',
    answer: (c) =>
      c.can('personel.yonet')
        ? `Open the person in ${ad('nav.yonetim.ad', 'yonetim.bolum.personel.ad')} and give them a new PIN; they sign in with that PIN.`
        : `Someone who can manage staff (the owner) sets a new PIN in ${ad('nav.yonetim.ad', 'yonetim.bolum.personel.ad')}; ask them for one.`,
  },
  roller: {
    question: 'Where do I set who can do what?',
    answer: (c) =>
      `${ad('nav.yonetim.ad', 'yonetim.bolum.roller.ad')} has the permissions of each role (including blind cash and marking sold out on the till), and ${ad('nav.yonetim.ad', 'yonetim.bolum.personel.ad')} has permissions and the discount limit for one person. The owner role is locked and can do everything.${c.can('rapor.maliyet') ? ' By default staff don’t see cost and profit.' : ''}`,
  },
  maliyet: {
    question: 'Where are the products’ cost and profit?',
    answer: () =>
      `In the ${ad('rapor.brutKar')} column of ${ad('nav.raporlar.ad', 'rapor.sekme.urunler')} and in the top sellers of the owner’s dashboard. Costs come from the recipes in the Asil admin panel; a product without a recipe shows no profit. Only people with the cost permission see these figures.`,
  },
  karsilastir: {
    question: 'How do I compare today with last week or last year?',
    answer: () =>
      `At the top of ${ad('nav.raporlar.ad')}, open the ${ad('rapor.karsilastir.yok')} list and choose ${ad('rapor.karsilastir.hafta')}, ${ad('rapor.karsilastir.onceki')} or ${ad('rapor.karsilastir.yil')}: the tables show your period, the comparison period and the change side by side. If today isn’t over, the comparison day also counts only up to the same time; only the complimentary, no charge, write-off and discount lists count the whole day. If the comparison period has no records, it says “No data”. You can compare periods of up to 92 days.`,
  },
  lafmaliyet: {
    question: 'What is sent to the Asil admin panel?',
    answer: (c) =>
      `At the end of day: the day’s Z summary, the product sales list, the cash movements and who worked that day.${siteVar(c) ? ' Online orders paid on the website don’t go into the sales list.' : ''} Without internet the record waits and is sent later; if the day is reopened and closed, or counted again, the same day is sent again. ${
        c.can('senkron.yonet') || c.can('ayar.yonet') ? `The status is in ${ad('nav.yonetim.ad', 'yonetim.bolum.entegrasyon.ad')}.` : `The sales list is in ${ad('nav.raporlar.ad', 'rapor.sekme.aktarim')}.`
      }`,
  },
  uzaktan: {
    question: (c) => (kapiAcik('masa', c.profil) ? 'How do I see the figures when I’m not at the café?' : 'How do I see the figures when I’m not at the shop?'),
    answer: (c) =>
      `With AsilPOS Uzaktan (${ALAN_ADI}): open it in your phone’s browser; ${kapiAcik('masa', c.profil) ? 'the owner’s dashboard, tables, bar queue and reports' : 'the owner’s dashboard and reports'} show from the summary the till sends, and nothing can be changed there.${c.can('rapor.maliyet') ? ' Cost and profit, PINs and customers’ phone numbers don’t go to the cloud.' : ' PINs and customers’ phone numbers don’t go to the cloud.'}`,
  },
};
