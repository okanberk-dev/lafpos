/**
 * USB etiket yazıcısının köprüsü: Windows PowerShell 5.1'de (64 bit) çalışan küçük bir program. Takılı USB yazıcıları
 * Windows'un yazıcı arayüzünden (usbprint.sys; üreticinin sürücüsü gerekmez) listeler, seçilen yazıcıya doğrudan yazar,
 * AsilPOS sunucusuyla (`etiket-kopru.ts`) standart giriş ve çıkıştan satır satır anlaşır. Ek program kurulmaz:
 * PowerShell, C# kaynağını açılışta kendisi derler (Add-Type; C# 5). Token köprüsünün (`server/okc/token-kablo-kopru.ts`)
 * düzenidir.
 *
 * Giriş (satır başına bir komut): `kimlik<TAB>komut<TAB>base64(gövde)`
 * - `yaz`: gövde `yol<LF>baytlar`. Yalnız listedeki yazıcıya yazar; bir yazıcıda aynı anda tek yazım olur
 * - `durum`: gövde `yol<LF>soru baytları` (soru boş olabilir). USB kapı durumu, sonra yazıcının soruya yanıtı. Yazım
 *   sürerken yazıcıya bayt gitmez (yarım resmin içine düşerdi), yalnız kapı durumu okunur
 * - `iptal`: gövde, süren yazımın kimliği. Yazım bırakılır; kendi yanıtı `kod: "iptal"` ile, sürücü yazımı gerçekten
 *   bırakınca döner. Bırakmazsa yanıt gelmez: sunucu köprüyü kapatır, süreç bitince Windows yazımı kendisi bırakır
 * - `kapat`: köprü biter. Giriş kapanırsa da (sunucu öldü) biter
 *
 * Çıkış (JSON satırları):
 * - `{"t":"ready"}`: köprü derlendi ve dinliyor
 * - `{"t":"cihaz","liste":[…]}`: takılı yazıcılar; açılışta bir kez (boş da olsa), sonra yalnız değişince
 * - `{"t":"bekliyor","id":"…"}`: yazım 15 saniyede bitmedi (kâğıt bitti, kapak açık). Yazım bırakılmaz: yarım resim
 *   sonraki etiketi yutardı. Kâğıt takılınca sürer ve yanıtı `res` ile gelir
 * - `{"t":"res","id":"…","ok":true}`; durumda ayrıca `kapi` (sayı ya da null) ve `yanit` (base64); hatada `kod`,
 *   `message` ve `yarim` (yazıcıya bir şey gitmiş olabilir)
 * - Windows hatasında `hata` ve `message` hata numarasıyla başlar ("32: …"). Kimliği okunamayan yazıcı üç kez denenir;
 *   kapısındaki Windows yazıcıları değişince baştan. Başka program tutuyorsa (5, 32) sonra da 30 saniyede bir, yazıcıya
 *   bayt giderken hiç
 * - `{"t":"fatal","message":"…"}`: köprü derlenemedi ya da çalışamadı; süreç biter, sunucu aralıkla yeniden dener
 */
export const ETIKET_KOPRU_PS1 = String.raw`# AsilPOS - USB etiket yazicisi koprusu (AsilPOS sunucusu yazar; elle degistirmeyin)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$kaynak = @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;

public static class AsilposEtiket {
  // USB yazici arayuzu (usbprint.sys)
  static Guid arayuz = new Guid("28d78fad-5a12-11d1-ae5b-0000f803a8c2");
  const uint KapiDurumuKodu = 0x220030; // IOCTL_USBPRINT_GET_LPT_STATUS
  const uint KimlikKodu = 0x220034; // IOCTL_USBPRINT_GET_1284_ID
  const int TaramaMs = 3000;
  const int YavasMs = 15000;
  const int Parca = 8192;
  const int KimlikDenemesi = 3;
  const int MesgulMs = 30000;

  [StructLayout(LayoutKind.Sequential)]
  public struct ArayuzBilgisi { public int Boy; public Guid Sinif; public int Bayrak; public IntPtr Ayrilmis; }
  [StructLayout(LayoutKind.Sequential)]
  public struct AygitBilgisi { public int Boy; public Guid Sinif; public uint Dugum; public IntPtr Ayrilmis; }

  [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr SetupDiGetClassDevs(ref Guid sinif, IntPtr suzgec, IntPtr pencere, uint bayrak);
  [DllImport("setupapi.dll", SetLastError = true)]
  static extern bool SetupDiEnumDeviceInterfaces(IntPtr liste, IntPtr aygit, ref Guid sinif, uint sira, ref ArayuzBilgisi bilgi);
  [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr liste, ref ArayuzBilgisi bilgi, IntPtr ayrinti, uint boy, out uint gereken, ref AygitBilgisi aygit);
  [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool SetupDiGetDeviceInstanceId(IntPtr liste, ref AygitBilgisi aygit, StringBuilder kimlik, uint boy, out uint gereken);
  [DllImport("setupapi.dll", SetLastError = true)]
  static extern IntPtr SetupDiOpenDeviceInterfaceRegKey(IntPtr liste, ref ArayuzBilgisi bilgi, uint ayrilmis, uint yetki);
  [DllImport("setupapi.dll", SetLastError = true)]
  static extern bool SetupDiDestroyDeviceInfoList(IntPtr liste);
  [DllImport("cfgmgr32.dll")]
  static extern int CM_Get_Parent(out uint ust, uint dugum, uint bayrak);
  [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
  static extern int CM_Get_Device_ID(uint dugum, StringBuilder kimlik, uint boy, uint bayrak);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern SafeFileHandle CreateFile(string yol, uint yetki, uint paylasim, IntPtr guvenlik, uint acilis, uint bayrak, IntPtr sablon);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint kod, IntPtr giren, uint girenBoy, IntPtr cikan, uint cikanBoy, IntPtr n, IntPtr ov);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool WriteFile(SafeFileHandle h, IntPtr veri, uint boy, IntPtr n, IntPtr ov);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool ReadFile(SafeFileHandle h, IntPtr veri, uint boy, IntPtr n, IntPtr ov);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool GetOverlappedResult(SafeFileHandle h, IntPtr ov, out uint n, bool bekle);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CancelIoEx(SafeFileHandle h, IntPtr ov);

  // Zaman uyumsuz tek islem: tampon ve OVERLAPPED yonetilmeyen bellekte. Bitmeyen islemin bellegi bilerek birakilmaz
  // (surucu sonradan yazabilir)
  sealed class Islem : IDisposable {
    public readonly IntPtr Veri;
    public readonly IntPtr Ov;
    public readonly ManualResetEvent Bitti = new ManualResetEvent(false);
    bool askida;

    public Islem(int boy) {
      Veri = Marshal.AllocHGlobal(boy);
      Ov = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(NativeOverlapped)));
      NativeOverlapped o = new NativeOverlapped();
      o.EventHandle = Bitti.SafeWaitHandle.DangerousGetHandle();
      Marshal.StructureToPtr(o, Ov, false);
    }

    // Cagrinin hemen ardindan: suren islem (997) hata sayilmaz
    public void Basla(bool sonuc) {
      int e = Marshal.GetLastWin32Error();
      if (!sonuc && e != 997) throw new Win32Exception(e);
      askida = true;
    }

    // Biten islemin aktardigi bayt
    public int Sonuc(SafeFileHandle h) {
      uint n;
      bool tamam = GetOverlappedResult(h, Ov, out n, false);
      int e = Marshal.GetLastWin32Error();
      askida = false;
      if (!tamam) throw new Win32Exception(e);
      return (int)n;
    }

    // Surucu islemi henuz birakmadi
    public bool Askida { get { return askida; } }

    // Birakilan islem: o ana dek aktardigi bayt (iptalle yarisip bitmis olabilir). Surucu ms icinde birakmazsa 0 doner ve
    // Askida kalir; -1: birakana dek bekler
    public int Birak(SafeFileHandle h, int ms) {
      CancelIoEx(h, Ov);
      if (!Bitti.WaitOne(ms)) return 0;
      try { return Sonuc(h); } catch (Win32Exception) { return 0; }
    }

    public void Dispose() {
      if (askida && !Bitti.WaitOne(0)) return;
      Marshal.FreeHGlobal(Veri);
      Marshal.FreeHGlobal(Ov);
      Bitti.Dispose();
    }
  }

  sealed class Cihaz {
    public string Yol;
    public string Ornek;
    public string Kapi;
    public string Id1284;
    public string Hata;
    public int HataKodu;
    public int Deneme;
    public Stopwatch SonDeneme;
    public string Kapidakiler; // kapisindaki Windows yazicilari: degisince kimlik yeniden denenir
    public readonly AutoResetEvent Bos = new AutoResetEvent(true); // yaziciya bayt gonderen tek is: yazim ya da soru
    public Yazim Suren;
  }

  sealed class Yazim {
    public string Kimlik;
    public Cihaz Cihaz;
    public byte[] Veri;
    public bool Bildirildi;
    public readonly Stopwatch Sure = Stopwatch.StartNew();
    public readonly ManualResetEvent Iptal = new ManualResetEvent(false);
  }

  static readonly object cikisKilidi = new object();
  static readonly object listeKilidi = new object();
  static TextWriter cikis;
  static Dictionary<string, Cihaz> cihazlar = new Dictionary<string, Cihaz>(StringComparer.OrdinalIgnoreCase);
  static readonly List<Yazim> surenler = new List<Yazim>(); // yazicisi listeden dusen yazim da birakilabilsin

  static string J(string s) {
    if (s == null) return "null";
    StringBuilder b = new StringBuilder("\"");
    foreach (char c in s) {
      switch (c) {
        case '"': b.Append("\\\""); break;
        case '\\': b.Append("\\\\"); break;
        case '\n': b.Append("\\n"); break;
        case '\r': b.Append("\\r"); break;
        case '\t': b.Append("\\t"); break;
        default:
          if (c < 0x20) b.Append("\\u").Append(((int)c).ToString("x4"));
          else b.Append(c);
          break;
      }
    }
    return b.Append('"').ToString();
  }

  static void Yaz(string satir) {
    lock (cikisKilidi) {
      cikis.WriteLine(satir);
      cikis.Flush();
    }
  }

  static void Tamam(string kimlik, string ek) {
    Yaz("{\"t\":\"res\",\"id\":" + J(kimlik) + ",\"ok\":true" + ek + "}");
  }

  static void Olmadi(string kimlik, string kod, string neden, bool yarim) {
    Yaz("{\"t\":\"res\",\"id\":" + J(kimlik) + ",\"ok\":false,\"kod\":" + J(kod) + ",\"message\":" + J(neden) + ",\"yarim\":" + (yarim ? "true" : "false") + "}");
  }

  // Windows hatasi numarasiyla: 5 ve 32 baska programin tuttugu yazicidir
  static string Neden(Exception e) {
    Win32Exception w = e as Win32Exception;
    return w == null ? e.Message : w.NativeErrorCode + ": " + e.Message;
  }

  static SafeFileHandle Ac(string yol) {
    // Okuma ve yazma, paylasimli, zaman uyumsuz
    SafeFileHandle h = CreateFile(yol, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
    int e = Marshal.GetLastWin32Error();
    if (h.IsInvalid) throw new Win32Exception(e);
    return h;
  }

  // Aygit sorusu; sure dolarsa ya da surucu desteklemezse istisna
  static byte[] Sorgu(SafeFileHandle h, uint kod, int boy) {
    using (Islem i = new Islem(boy)) {
      i.Basla(DeviceIoControl(h, kod, IntPtr.Zero, 0, i.Veri, (uint)boy, IntPtr.Zero, i.Ov));
      if (!i.Bitti.WaitOne(2000)) {
        i.Birak(h, 2000);
        throw new TimeoutException("Yazici yanit vermedi");
      }
      byte[] b = new byte[i.Sonuc(h)];
      Marshal.Copy(i.Veri, b, 0, b.Length);
      return b;
    }
  }

  // IEEE 1284 kimligi: ilk iki bayt uzunluktur (kendisi dahil, buyuk uclu); yanlis yazan yazicida gelen kadari alinir
  static string Kimlik1284(string yol) {
    byte[] b;
    using (SafeFileHandle h = Ac(yol)) b = Sorgu(h, KimlikKodu, 2048);
    if (b.Length <= 2) return "";
    int boy = ((b[0] << 8) | b[1]) - 2;
    if (boy <= 0 || boy > b.Length - 2) boy = b.Length - 2;
    return Encoding.GetEncoding(28591).GetString(b, 2, boy).TrimEnd('\0');
  }

  static string KapiAdi(IntPtr liste, ref ArayuzBilgisi bilgi) {
    IntPtr k = SetupDiOpenDeviceInterfaceRegKey(liste, ref bilgi, 0, 0x20019);
    if (k == new IntPtr(-1)) return null;
    using (RegistryKey anahtar = RegistryKey.FromHandle(new SafeRegistryHandle(k, true))) {
      object no = anahtar.GetValue("Port Number");
      if (!(no is int)) return null;
      string ad = anahtar.GetValue("Base Name") as string;
      return (string.IsNullOrEmpty(ad) ? "USB" : ad) + ((int)no).ToString("000");
    }
  }

  // Aygitin kimligi (USB\VID_..&PID_..\seri); birlesik aygitta (MI_) seri no ust aygittadir
  static string OrnekKimligi(IntPtr liste, ref AygitBilgisi aygit) {
    uint n;
    StringBuilder b = new StringBuilder(512);
    if (!SetupDiGetDeviceInstanceId(liste, ref aygit, b, 512, out n)) return null;
    string kimlik = b.ToString();
    if (kimlik.IndexOf("&MI_", StringComparison.OrdinalIgnoreCase) < 0) return kimlik;
    uint ust;
    StringBuilder u = new StringBuilder(512);
    if (CM_Get_Parent(out ust, aygit.Dugum, 0) != 0 || CM_Get_Device_ID(ust, u, 512, 0) != 0) return kimlik;
    return u.ToString();
  }

  // Takili USB yazicilar
  static List<Cihaz> Takililar() {
    List<Cihaz> sonuc = new List<Cihaz>();
    IntPtr liste = SetupDiGetClassDevs(ref arayuz, IntPtr.Zero, IntPtr.Zero, 0x12); // PRESENT | DEVICEINTERFACE
    int e = Marshal.GetLastWin32Error();
    if (liste == new IntPtr(-1)) throw new Win32Exception(e);
    try {
      for (uint sira = 0; ; sira++) {
        ArayuzBilgisi bilgi = new ArayuzBilgisi();
        bilgi.Boy = Marshal.SizeOf(typeof(ArayuzBilgisi));
        if (!SetupDiEnumDeviceInterfaces(liste, IntPtr.Zero, ref arayuz, sira, ref bilgi)) {
          e = Marshal.GetLastWin32Error();
          if (e != 259) throw new Win32Exception(e); // 259: liste bitti
          break;
        }
        AygitBilgisi aygit = new AygitBilgisi();
        aygit.Boy = Marshal.SizeOf(typeof(AygitBilgisi));
        uint gereken;
        SetupDiGetDeviceInterfaceDetail(liste, ref bilgi, IntPtr.Zero, 0, out gereken, ref aygit);
        if (gereken == 0) continue;
        IntPtr ayrinti = Marshal.AllocHGlobal((int)gereken);
        try {
          Marshal.WriteInt32(ayrinti, IntPtr.Size == 8 ? 8 : 6);
          if (!SetupDiGetDeviceInterfaceDetail(liste, ref bilgi, ayrinti, gereken, out gereken, ref aygit)) continue;
          Cihaz c = new Cihaz();
          c.Yol = Marshal.PtrToStringUni(new IntPtr(ayrinti.ToInt64() + 4));
          c.Ornek = OrnekKimligi(liste, ref aygit);
          c.Kapi = KapiAdi(liste, ref bilgi);
          sonuc.Add(c);
        } finally {
          Marshal.FreeHGlobal(ayrinti);
        }
      }
    } finally {
      SetupDiDestroyDeviceInfoList(liste);
    }
    sonuc.Sort(delegate (Cihaz a, Cihaz b) { return string.CompareOrdinal(a.Yol, b.Yol); });
    return sonuc;
  }

  // Windows yazicilari: ad, kapi, surucu (kayit defterinden; yazdirma hizmeti kapaliyken de okunur)
  static List<string[]> Kuyruklar() {
    List<string[]> sonuc = new List<string[]>();
    using (RegistryKey kok = Registry.LocalMachine.OpenSubKey("SYSTEM\\CurrentControlSet\\Control\\Print\\Printers")) {
      if (kok == null) return sonuc;
      string[] adlar = kok.GetSubKeyNames();
      Array.Sort(adlar, StringComparer.Ordinal);
      foreach (string ad in adlar) {
        using (RegistryKey k = kok.OpenSubKey(ad)) {
          if (k != null) sonuc.Add(new string[] { ad, Convert.ToString(k.GetValue("Port")), Convert.ToString(k.GetValue("Printer Driver")) });
        }
      }
    }
    return sonuc;
  }

  static bool KapidaMi(string kapilar, string kapi) {
    foreach (string p in kapilar.Split(',')) {
      if (string.Equals(p.Trim(), kapi, StringComparison.OrdinalIgnoreCase)) return true;
    }
    return false;
  }

  static string Tara() {
    List<Cihaz> takililar = Takililar();
    List<string[]> kuyruklar = Kuyruklar();
    Dictionary<string, Cihaz> yeni = new Dictionary<string, Cihaz>(StringComparer.OrdinalIgnoreCase);
    StringBuilder b = new StringBuilder("{\"t\":\"cihaz\",\"liste\":[");
    foreach (Cihaz t in takililar) {
      Cihaz c;
      bool suruyor;
      lock (listeKilidi) {
        if (!cihazlar.TryGetValue(t.Yol, out c)) c = t;
        suruyor = c.Suren != null;
      }
      c.Kapi = t.Kapi;
      List<string[]> kapida = new List<string[]>();
      foreach (string[] k in kuyruklar) if (c.Kapi != null && KapidaMi(k[1], c.Kapi)) kapida.Add(k);
      StringBuilder adlar = new StringBuilder();
      foreach (string[] k in kapida) adlar.Append(k[0]).Append('\n').Append(k[2]).Append('\n');
      if (c.Kapidakiler != adlar.ToString()) {
        c.Kapidakiler = adlar.ToString();
        c.Deneme = 0;
      }
      // Aygit yalniz yeni takilinca acilir; kimligi okunamazsa (yeni takilan henuz hazir degilse) birkac kez denenir. Baska
      // program tutuyorsa sonra da arada bir. Yaziciya bayt giderken hic acilmaz
      bool mesgul = c.HataKodu == 5 || c.HataKodu == 32;
      bool sirasi = c.Deneme < KimlikDenemesi || (mesgul && c.SonDeneme.ElapsedMilliseconds >= MesgulMs);
      if (c.Id1284 == null && sirasi && !suruyor && c.Bos.WaitOne(0)) {
        c.Deneme++;
        try {
          c.Id1284 = Kimlik1284(c.Yol);
          c.Hata = null;
          c.HataKodu = 0;
        } catch (Exception e) {
          Win32Exception w = e as Win32Exception;
          c.HataKodu = w == null ? 0 : w.NativeErrorCode;
          c.Hata = Neden(e);
        } finally {
          c.SonDeneme = Stopwatch.StartNew();
          c.Bos.Set();
        }
      }
      if (yeni.Count > 0) b.Append(',');
      yeni[c.Yol] = c;
      b.Append("{\"yol\":").Append(J(c.Yol)).Append(",\"ornek\":").Append(J(c.Ornek)).Append(",\"id1284\":").Append(J(c.Id1284));
      b.Append(",\"hata\":").Append(J(c.Hata)).Append(",\"kapi\":").Append(J(c.Kapi)).Append(",\"kuyruklar\":[");
      bool ilk = true;
      foreach (string[] k in kapida) {
        if (!ilk) b.Append(',');
        ilk = false;
        b.Append("{\"ad\":").Append(J(k[0])).Append(",\"surucu\":").Append(J(k[2])).Append('}');
      }
      b.Append("]}");
    }
    lock (listeKilidi) cihazlar = yeni;
    return b.Append("]}").ToString();
  }

  static void TaramaDongusu() {
    string sonListe = null;
    string sonHata = null;
    while (true) {
      try {
        string liste = Tara();
        if (liste != sonListe) Yaz(liste);
        sonListe = liste;
        sonHata = null;
      } catch (Exception e) {
        // Okunamayan tarama listeyi bosaltmaz: bir sonrakinde yeniden denenir
        if (e.Message != sonHata) Console.Error.WriteLine("Yazicilar okunamadi: " + e.Message);
        sonHata = e.Message;
      }
      Thread.Sleep(TaramaMs);
    }
  }

  // Olay olunca true, iptal gelince false. Uzun surerse bir kez bildirilir ve beklemeye devam edilir
  static bool Bekle(Yazim y, WaitHandle olay) {
    WaitHandle[] olaylar = new WaitHandle[] { olay, y.Iptal };
    int hangi = WaitHandle.WaitAny(olaylar, y.Bildirildi ? -1 : (int)Math.Max(0, YavasMs - y.Sure.ElapsedMilliseconds));
    if (hangi == WaitHandle.WaitTimeout) {
      y.Bildirildi = true;
      Yaz("{\"t\":\"bekliyor\",\"id\":" + J(y.Kimlik) + "}");
      hangi = WaitHandle.WaitAny(olaylar);
    }
    return hangi == 0;
  }

  static void YazimCalis(Yazim y) {
    int giden = 0;
    bool basladi = false;
    string kod = null;
    string neden = null;
    try {
      // Suren soru bitmeden yazilmaz. Iptalde de sorunun bitmesi beklenir: bitmezse yanit gitmez, sunucu kopruyu kapatir
      if (!Bekle(y, y.Cihaz.Bos)) y.Cihaz.Bos.WaitOne();
      try {
        using (SafeFileHandle h = Ac(y.Cihaz.Yol)) {
          while (giden < y.Veri.Length) {
            if (y.Iptal.WaitOne(0)) { kod = "iptal"; break; }
            int boy = Math.Min(Parca, y.Veri.Length - giden);
            using (Islem i = new Islem(boy)) {
              Marshal.Copy(y.Veri, giden, i.Veri, boy);
              i.Basla(WriteFile(h, i.Veri, (uint)boy, IntPtr.Zero, i.Ov));
              basladi = true;
              if (!Bekle(y, i.Bitti)) {
                // Surucu birakmadan yanit verilmez: eski etiketin baytlari sonrakinin icine dusmesin
                giden += i.Birak(h, -1);
                kod = "iptal";
                break;
              }
              int n = i.Sonuc(h);
              if (n <= 0) throw new IOException("Yazici veri almadi");
              giden += n;
            }
          }
        }
      } finally {
        y.Cihaz.Bos.Set();
      }
    } catch (Exception e) {
      kod = "yazilamadi";
      neden = Neden(e);
    }
    lock (listeKilidi) {
      y.Cihaz.Suren = null;
      surenler.Remove(y);
    }
    if (giden >= y.Veri.Length) Tamam(y.Kimlik, "");
    else Olmadi(y.Kimlik, kod, neden, basladi);
  }

  // Sure icinde gelen baytlar; hic gelmediyse bos
  static byte[] Oku(SafeFileHandle h, int ms) {
    using (Islem i = new Islem(512)) {
      i.Basla(ReadFile(h, i.Veri, 512, IntPtr.Zero, i.Ov));
      byte[] b = new byte[i.Bitti.WaitOne(ms) ? i.Sonuc(h) : i.Birak(h, 2000)];
      Marshal.Copy(i.Veri, b, 0, b.Length);
      return b;
    }
  }

  // Yazicinin soruya yaniti; okumaya yanit vermeyen yazicida bos (bilinmiyor). kalan: surucunun birakmadigi soru
  static byte[] Sor(SafeFileHandle h, byte[] soru, out Islem kalan) {
    MemoryStream yanit = new MemoryStream();
    kalan = null;
    try {
      // Onceki sorunun gec kalan yaniti bu sorununki sanilmasin
      for (int i = 0; i < 4 && Oku(h, 50).Length > 0; i++) { }
      Islem s = new Islem(soru.Length);
      try {
        Marshal.Copy(soru, 0, s.Veri, soru.Length);
        s.Basla(WriteFile(h, s.Veri, (uint)soru.Length, IntPtr.Zero, s.Ov));
        if (!s.Bitti.WaitOne(1000)) {
          s.Birak(h, 2000);
          if (s.Askida) kalan = s;
          return new byte[0];
        }
        s.Sonuc(h);
      } finally {
        if (kalan == null) s.Dispose();
      }
      Stopwatch sure = Stopwatch.StartNew();
      long son = 1500;
      while (sure.ElapsedMilliseconds < son) {
        byte[] b = Oku(h, (int)Math.Max(1, son - sure.ElapsedMilliseconds));
        if (b.Length == 0) {
          Thread.Sleep(20);
          continue;
        }
        yanit.Write(b, 0, b.Length);
        son = Math.Min(1500, sure.ElapsedMilliseconds + 200); // parca parca gelen yanitin gerisi
      }
    } catch (Win32Exception) { }
    return yanit.ToArray();
  }

  static void DurumCalis(string kimlik, Cihaz c, byte[] soru) {
    try {
      string kapi = "null";
      byte[] yanit = new byte[0];
      Islem kalan = null;
      using (SafeFileHandle h = Ac(c.Yol)) {
        try {
          byte[] b = Sorgu(h, KapiDurumuKodu, 4);
          if (b.Length > 0) kapi = b[0].ToString();
        } catch (Exception) { }
        bool bos;
        lock (listeKilidi) bos = c.Suren == null;
        if (soru.Length > 0 && bos && c.Bos.WaitOne(0)) {
          try { yanit = Sor(h, soru, out kalan); } finally { if (kalan == null) c.Bos.Set(); }
        }
        if (kalan != null) {
          // Durum bilinmiyor; surucu soruyu birakana dek yaziciya etiket gonderilmez
          Tamam(kimlik, ",\"kapi\":" + kapi + ",\"yanit\":\"\"");
          kalan.Bitti.WaitOne();
          kalan.Dispose();
          c.Bos.Set();
          return;
        }
      }
      Tamam(kimlik, ",\"kapi\":" + kapi + ",\"yanit\":" + J(Convert.ToBase64String(yanit)));
    } catch (Exception e) {
      Olmadi(kimlik, "okunamadi", Neden(e), false);
    }
  }

  static void Baslat(ThreadStart calisacak) {
    Thread t = new Thread(calisacak);
    t.IsBackground = true;
    t.Start();
  }

  static void Komut(string kimlik, string komut, byte[] govde) {
    int ayrac = Array.IndexOf(govde, (byte)10);
    string yol = Encoding.UTF8.GetString(govde, 0, ayrac < 0 ? govde.Length : ayrac);
    byte[] veri = new byte[ayrac < 0 ? 0 : govde.Length - ayrac - 1];
    Array.Copy(govde, govde.Length - veri.Length, veri, 0, veri.Length);
    if (komut == "iptal") {
      lock (listeKilidi) {
        foreach (Yazim s in surenler) if (s.Kimlik == yol) s.Iptal.Set();
      }
      Tamam(kimlik, "");
      return;
    }
    if (komut != "yaz" && komut != "durum") {
      Olmadi(kimlik, "komut", "Bilinmeyen komut: " + komut, false);
      return;
    }
    Cihaz c;
    Yazim y = null;
    lock (listeKilidi) {
      cihazlar.TryGetValue(yol, out c);
      if (c != null && komut == "yaz" && c.Suren == null) {
        y = new Yazim();
        y.Kimlik = kimlik;
        y.Cihaz = c;
        y.Veri = veri;
        c.Suren = y;
        surenler.Add(y);
      }
    }
    if (c == null) Olmadi(kimlik, "cihaz_yok", "Yazici takili degil", false);
    else if (komut == "durum") Baslat(delegate { DurumCalis(kimlik, c, veri); });
    else if (y == null) Olmadi(kimlik, "mesgul", "Yazicida suren yazim var", false);
    else Baslat(delegate { YazimCalis(y); });
  }

  public static void Calistir() {
    cikis = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    StreamReader giris = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    Yaz("{\"t\":\"ready\"}");
    Baslat(TaramaDongusu);
    string satir;
    while ((satir = giris.ReadLine()) != null) {
      string[] p = satir.Split('\t');
      if (p.Length < 2) continue;
      if (p[1] == "kapat") {
        Tamam(p[0], "");
        return;
      }
      try {
        Komut(p[0], p[1], Convert.FromBase64String(p.Length > 2 ? p[2] : ""));
      } catch (Exception e) {
        Olmadi(p[0], "komut", e.Message, false);
      }
    }
  }
}
'@
try {
  Add-Type -TypeDefinition $kaynak -IgnoreWarnings
  [AsilposEtiket]::Calistir()
} catch {
  $m = ($_.Exception.Message -replace '[\x00-\x1f"\\]', ' ')
  $b = [System.Text.Encoding]::UTF8.GetBytes('{"t":"fatal","message":"' + $m + '"}' + [char]10)
  $o = [Console]::OpenStandardOutput()
  $o.Write($b, 0, $b.Length)
  $o.Flush()
  exit 2
}
`;
