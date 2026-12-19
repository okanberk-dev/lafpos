# AsilPOS kasa bilgisayari modu (28 Kas 2026, sahibin istegi: "PC'yi dogrudan AsilPOS surumune gecir; ana masaustu
# ekranini AsilPOS icin duzenle, sistemi guzellestir, estetiklestir, hizlandir"). Kurulan Windows bilgisayari tek anahtarla
# (Yonetim > Ayarlar ve yedek > Kasa bilgisayari modu) bir kasa bilgisayari gibi gorunur ve davranir. Ayrinti:
# docs/05-KASA-BILGISAYARI.md. Yalniz ASCII ve CRLF (Windows PowerShell 5.1 BOM'suz dosyayi ANSI okur): ekranda gorunen
# Turkce harfler Tr ile yer tutucudan ({c}, {i} gibi) yazilir.
#
# Kipler (biri):
#   -Uygula   -Ogeler'deki ogeleri uygular (verilmezse bolumun varsayilan ogeleri: varsayilani kapali oge, bugun yalniz
#             hoparlor, yalniz adiyla istenince; 'yok' hicbiri); bolumde olup listede olmayan ve daha once uygulanmis oge
#             geri alinir. Her ogenin ONCEKI degeri ilk uygulamada bir kez saklanir: ikinci uygulama saklananin ustune
#             yazmaz. Uygulanamayan oge otekileri durdurmaz; durumu "uygulanamadi: neden".
#   -GeriAl   Uygulanmis her ogeyi saklanan onceki degerine dondurur, saklanani siler. Hic uygulanmamissa bir sey yapmaz.
#   -Durum    Iki bolumun durum dosyasini ve saklanan ogelerin adlarini (degerleri degil) JSON yazar.
#   -Denetle  (30 Kas 2026; yalniz kullanici bolumu) surekli denetlenen ogeleri ($DENETLENEN: bugun yalniz hoparlor) bu
#             kullanicida uygulanmislarsa (onceki degeri saklanmissa, son islem uygulamaysa) yeniden uygular; kasa bekcisi
#             oge istenirken dakikada bir cagirir. Durum dosyasindaki oge kaydi yalniz durumu ya da nedeni degisince
#             yazilir (ust duzey "at" o zaman yenilenir; "istek" ve "derleme" aynen kalir). Uygulanmamissa ya da durum
#             dosyasi yoksa hicbir sey yapmaz, ses kodu yuklenmez.
#   -SesSec   (Windows CI) hoparlor seciminin saf islevini dener: base64 JSON { cihazlar: [{ id, ad, tur, arayuz, dahili }],
#             varsayilan }. Secilen kimligi ("SECIM <id>") ya da "SECIM YOK: neden" yazar; Windows'un ses ayarina dokunmaz,
#             kimlik ve yonetici denetiminden once doner.
# -Bolum: Makine (sunucu bekcisi bekci.mjs, SYSTEM; yonetici ister), Kullanici (kasa bekcisi kasa-yazici.ps1, oturumdaki
# kullanici) ya da Hepsi (iki kaldirici, Windows CI).
#
# Yalniz SABIT liste uygulanir ($MAKINE, $KULLANICI; shared/kasa-bilgisayari.ts ile ayni): sunucudan komut ya da yol
# gelmez, gelen yalniz oge adlari, iki saat ve subenin adi (base64, yalniz duvar kagidina yazilir). Soru sormaz, pencere
# acmaz, yonetici izni (UAC) istemez. Kullanicinin dosyalarina ve oteki programlara dokunmaz, hicbir sey kaldirmaz, Windows
# parolasi saklamaz. Yapmadiklari: otomatik oturum (yalniz Yonetim'deki kartta yonerge), gorev cubuguna sabitleme, hizli
# baslangici kapatma, program kaldirma.
#
# Makine ogeleri (onceki degerler C:\ProgramData\LafPOS\bilgisayar-modu\onceki.json, durum ayni klasorde durum.json):
#   guc            etkin planin kopyasi "AsilPOS Kasa": prizdeyken ekran, uyku, hazirda bekletme ve disk kapanmaz; USB secici
#                  askiya alma kapali; kapak kapaninca hicbir sey; uyaninca parola sorulmaz. Geri alinca onceki plan
#                  etkinlesir, kopya silinir
#   ag             ag kartlarinda "guc tasarrufu icin kapatilmasina izin ver" kapali (kart yeniden baslatilmaz: bilgisayar
#                  yeniden acilinca tam gecer)
#   etkinSaatler   Windows Update etkin saatleri (-EtkinBaslangic, -EtkinBitis; sunucu kapanis saatinden hesaplar)
#   kenarKaydirma  dokunmatik ekranda kenardan kaydirma kapali (ilke)
#   kilitEkrani    kilit ekrani gorseli AsilPOS (PersonalizationCSP; Windows Home'da "uygulanamadi")
# Kullanici ogeleri (onceki degerler kasa profillerinin klasorunde bilgisayar-modu.json, durum bilgisayar-modu-durum.json):
#   duvarKagidi        bu bilgisayarda ekran cozunurlugunde cizilen PNG (marka degradesi, AsilPOS simgesi ve adi, altta
#                      subenin adi; System.Drawing, dis kaynak yok); onceki duvar kagidinin yolu ve stili saklanir
#   ekranKoruyucu      kapali
#   baslangicGecikmesi oturum acilisindaki Baslangic gecikmesi yok
#   bildirimler        Windows bildirimleri (toast) ve kurulum sonrasi tam ekran hatirlatmasi kapali
#   dokunmatikKlavye   fiziksel klavye yokken dokunmatik klavye kendiliginden gelir
#   hoparlor           (30 Kas 2026; varsayilani KAPALI) uyari sesleri yalniz bu bilgisayarin hoparlorunden: Windows'un
#                      varsayilan ses cikisi (Konsol ve Multimedya rolleri; Iletisim'e dokunulmaz) bilgisayarin kendi
#                      hoparlorune alinir (Select-Hoparlor); kasa bekcisi dakikada bir -Denetle ile yeniden denetler. Onceki
#                      iki rolun varsayilan cikis kimlikleri saklanir; geri alinca hala takiliysa ona doner
param(
  [switch]$Uygula,
  [switch]$GeriAl,
  [switch]$Durum,
  [switch]$Denetle,
  [ValidateSet('Hepsi', 'Makine', 'Kullanici')][string]$Bolum = 'Hepsi',
  [string]$Ogeler = '',
  [ValidateRange(0, 23)][int]$EtkinBaslangic = 7,
  [ValidateRange(0, 23)][int]$EtkinBitis = 1,
  [ValidatePattern('^[A-Za-z0-9+/=]{0,200}$')][string]$SubeB64 = '',
  [ValidatePattern('^\d{0,15}$')][string]$Istek = '',
  [ValidatePattern('^\d{0,12}$')][string]$Derleme = '',
  [ValidatePattern('^[A-Za-z0-9+/=]{0,8000}$')][string]$SesSec = '',
  [string]$Veri = ''
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# 32 bit PowerShell'de (kurulum dosyasinin kaldiricisi 32 bit: nsExec SysWOW64'teki PowerShell'i acar) HKLM\SOFTWARE
# WOW6432Node'a yonlenir; geri alma Windows Update saatlerini ve kilit ekranini yanlis yere yazardi (Windows CI, 28 Kas 2026).
# Betik ayni parametrelerle 64 bit PowerShell'de (Sysnative) yeniden calisir
if ([Environment]::Is64BitOperatingSystem -and -not [Environment]::Is64BitProcess) {
  $ps64 = Join-Path $env:WINDIR 'Sysnative\WindowsPowerShell\v1.0\powershell.exe'
  if ([System.IO.File]::Exists($ps64)) {
    $a = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', $PSCommandPath)
    foreach ($k in @($PSBoundParameters.Keys)) {
      $v = $PSBoundParameters[$k]
      if ($v -is [System.Management.Automation.SwitchParameter]) {
        if ($v.IsPresent) { $a += ('-' + $k) }
      } elseif ([string]$v) {
        $a += @(('-' + $k), [string]$v)
      }
    }
    & $ps64 @a
    exit $LASTEXITCODE
  }
}

# Sabit oge listesi (shared/kasa-bilgisayari.ts MAKINE_OGELERI ve KULLANICI_OGELERI ile ayni sirada)
$MAKINE = @('guc', 'ag', 'etkinSaatler', 'kenarKaydirma', 'kilitEkrani')
$KULLANICI = @('duvarKagidi', 'ekranKoruyucu', 'baslangicGecikmesi', 'bildirimler', 'dokunmatikKlavye', 'hoparlor')
# Varsayilani kapali ogeler (shared/kasa-bilgisayari.ts VARSAYILAN_KAPALI_OGELER): -Ogeler verilmezse uygulanmaz
$VARSAYILAN_KAPALI = @('hoparlor')
# Surekli denetlenen ogeler (-Denetle; kasa bekcisi oge istenirken dakikada bir cagirir)
$DENETLENEN = @('hoparlor')
# "AsilPOS Kasa" guc planinin sabit kimligi (ikinci uygulama ayni plani bulur; geri alma yalniz bunu siler) ve Windows'un
# Dengeli plani (onceki plan bulunamazsa)
$PLAN = 'c0a1a5f0-a51f-40b5-9a5e-6e5241505053'
$PLAN_ADI = 'AsilPOS Kasa'
$DENGELI = '381b4222-f694-41f0-9685-ff5bb260df2e'

if (-not $Veri) { $Veri = Join-Path $env:ProgramData 'LafPOS' } # eski-ad: kurulu kasanin veri klasoru
$MakineKlasoru = Join-Path $Veri 'bilgisayar-modu'
$MakineOnceki = Join-Path $MakineKlasoru 'onceki.json'
$MakineDurumu = Join-Path $MakineKlasoru 'durum.json'
$KilitGorseli = Join-Path $MakineKlasoru 'kilit-ekrani.png'
$KullaniciKlasoru = Join-Path $env:LOCALAPPDATA 'LafPOS' # eski-ad: kasa profillerinin klasoru
$KullaniciOnceki = Join-Path $KullaniciKlasoru 'bilgisayar-modu.json'
$KullaniciDurumu = Join-Path $KullaniciKlasoru 'bilgisayar-modu-durum.json'
$DuvarKagidi = Join-Path $KullaniciKlasoru 'asilpos-duvar-kagidi.png'

# Ekranda gorunen Turkce metin: dosya ASCII kalsin diye harfler yer tutucuyla (kasa-yazici.ps1 ile ayni)
function Tr([string]$s) {
  foreach ($h in @(@('{c}', 0x00E7), @('{g}', 0x011F), @('{i}', 0x0131), @('{o}', 0x00F6), @('{s}', 0x015F), @('{u}', 0x00FC))) {
    $s = $s.Replace([string]$h[0], [string][char][int]$h[1])
  }
  return $s
}

function Get-An { return [DateTime]::Now.ToString('o', [System.Globalization.CultureInfo]::InvariantCulture) }

function Get-HataMetni($hata) {
  $m = ''
  try { $m = [string]$hata.Exception.Message } catch { $m = [string]$hata }
  $m = ($m -replace '[\r\n]+', ' ').Trim()
  if ($m.Length -gt 300) { $m = $m.Substring(0, 300) }
  return $m
}

# Oge adlari: yalniz sabit listeden (buyuk-kucuk harf dahil aynen); bilinmeyen ad varsa hicbir sey yapilmaz
$Istenen = $null
if ($Ogeler) {
  $Istenen = @()
  if ($Ogeler -ne 'yok') {
    foreach ($o in $Ogeler.Split(',')) {
      $t = $o.Trim()
      if (-not $t) { continue }
      if (-not (($MAKINE + $KULLANICI) -ccontains $t)) {
        Write-Output ('HATA bilinmeyen oge: ' + $t)
        exit 2
      }
      $Istenen += $t
    }
  }
}
# -Ogeler verilmezse bolumun varsayilan ogeleri: varsayilani kapali oge (hoparlor) yalniz adiyla istenince uygulanir
if ($null -eq $Istenen) { $Istenen = @(($MAKINE + $KULLANICI) | Where-Object { $VARSAYILAN_KAPALI -cnotcontains $_ }) }
$kipler = @(@($Uygula.IsPresent, $GeriAl.IsPresent, $Durum.IsPresent, $Denetle.IsPresent, [bool]$SesSec) | Where-Object { $_ })
if ($kipler.Count -ne 1) {
  Write-Output 'HATA kip: -Uygula, -GeriAl, -Durum, -Denetle ya da -SesSec'
  exit 2
}
# Windows en cok 18 saatlik etkin aralik kabul eder; gecersiz aralik varsayilana (07:00 ile 01:00) doner
$aralik = ($EtkinBitis - $EtkinBaslangic + 24) % 24
if ($aralik -eq 0 -or $aralik -gt 18) {
  $EtkinBaslangic = 7
  $EtkinBitis = 1
}
# Subenin adi yalniz duvar kagidinin alt satirina yazilir: kontrol karakteri atilir, en cok 40 harf
$Sube = ''
if ($SubeB64) {
  try { $Sube = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($SubeB64)) } catch { $Sube = '' }
  $Sube = ($Sube -replace '[\x00-\x1f\x7f]', '').Trim()
  if ($Sube.Length -gt 40) { $Sube = $Sube.Substring(0, 40) }
}
$IstekNo = $null
if ($Istek) { $IstekNo = [long]$Istek }
$DerlemeNo = $null
if ($Derleme) { $DerlemeNo = $Derleme }

# ---------------------------------------------------------------------------------------------------------------------
# Dosyalar: JSON (UTF-8, BOM'suz), yarim yazilmasin diye gecici dosyadan

function Read-Json([string]$yol) {
  if (-not [System.IO.File]::Exists($yol)) { return $null }
  $t = [System.IO.File]::ReadAllText($yol, [System.Text.Encoding]::UTF8)
  if (-not $t.Trim()) { return $null }
  return (ConvertFrom-Json $t)
}

function Write-Json([string]$yol, $nesne) {
  $dir = Split-Path -Parent $yol
  if (-not [System.IO.Directory]::Exists($dir)) { [void][System.IO.Directory]::CreateDirectory($dir) }
  $metin = ConvertTo-Json -InputObject $nesne -Depth 8
  $gecici = $yol + '.tmp'
  [System.IO.File]::WriteAllText($gecici, $metin, (New-Object System.Text.UTF8Encoding($false)))
  [System.IO.File]::Copy($gecici, $yol, $true)
  [System.IO.File]::Delete($gecici)
}

# Saklanan onceki degerler: oge adi -> @{ at; deger }. Bos kalan dosya silinir (hic uygulanmamis gibi)
function Read-Onceki([string]$yol) {
  $h = @{}
  $j = Read-Json $yol
  if ($j -and $j.ogeler) {
    foreach ($p in $j.ogeler.PSObject.Properties) { $h[$p.Name] = $p.Value }
  }
  return $h
}

function Save-Onceki([string]$yol, [hashtable]$h) {
  if ($h.Count -eq 0) {
    if ([System.IO.File]::Exists($yol)) { [System.IO.File]::Delete($yol) }
    return
  }
  Write-Json $yol ([ordered]@{ v = 1; ogeler = $h })
}

# ---------------------------------------------------------------------------------------------------------------------
# Kayit defteri: her ogenin sabit degerleri; onceki deger (yoksa "yok") ve anahtarin onceden olup olmadigi saklanir

function Get-KayitListesi([string]$oge) {
  switch ($oge) {
    'etkinSaatler' {
      $k = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
      return @(
        @{ yol = $k; ad = 'SmartActiveHoursState'; tur = 'DWord'; deger = 0 },
        @{ yol = $k; ad = 'ActiveHoursStart'; tur = 'DWord'; deger = $EtkinBaslangic },
        @{ yol = $k; ad = 'ActiveHoursEnd'; tur = 'DWord'; deger = $EtkinBitis }
      )
    }
    'kenarKaydirma' { return @(@{ yol = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\EdgeUI'; ad = 'AllowEdgeSwipe'; tur = 'DWord'; deger = 0 }) }
    'kilitEkrani' {
      $k = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\PersonalizationCSP'
      return @(
        @{ yol = $k; ad = 'LockScreenImagePath'; tur = 'String'; deger = $KilitGorseli },
        @{ yol = $k; ad = 'LockScreenImageUrl'; tur = 'String'; deger = $KilitGorseli },
        @{ yol = $k; ad = 'LockScreenImageStatus'; tur = 'DWord'; deger = 1 }
      )
    }
    'duvarKagidi' {
      $k = 'HKCU:\Control Panel\Desktop'
      return @(
        @{ yol = $k; ad = 'Wallpaper'; tur = 'String'; deger = $DuvarKagidi },
        @{ yol = $k; ad = 'WallpaperStyle'; tur = 'String'; deger = '10' },
        @{ yol = $k; ad = 'TileWallpaper'; tur = 'String'; deger = '0' },
        @{ yol = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Wallpapers'; ad = 'BackgroundType'; tur = 'DWord'; deger = 0 }
      )
    }
    'ekranKoruyucu' { return @(@{ yol = 'HKCU:\Control Panel\Desktop'; ad = 'ScreenSaveActive'; tur = 'String'; deger = '0' }) }
    'baslangicGecikmesi' {
      $k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Serialize'
      return @(
        @{ yol = $k; ad = 'StartupDelayInMSec'; tur = 'DWord'; deger = 0 },
        @{ yol = $k; ad = 'WaitForIdleState'; tur = 'DWord'; deger = 0 }
      )
    }
    'bildirimler' {
      return @(
        @{ yol = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\PushNotifications'; ad = 'ToastEnabled'; tur = 'DWord'; deger = 0 },
        @{ yol = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\UserProfileEngagement'; ad = 'ScoobeSystemSettingEnabled'; tur = 'DWord'; deger = 0 }
      )
    }
    'dokunmatikKlavye' {
      $k = 'HKCU:\Software\Microsoft\TabletTip\1.7'
      return @(
        @{ yol = $k; ad = 'EnableDesktopModeAutoInvoke'; tur = 'DWord'; deger = 1 },
        @{ yol = $k; ad = 'TouchKeyboardTapInvoke'; tur = 'DWord'; deger = 1 }
      )
    }
  }
  return @()
}

function Get-RegDeger([string]$yol, [string]$ad) {
  $o = [ordered]@{ yol = $yol; ad = $ad; anahtar = $false; var = $false; tur = ''; deger = $null }
  if (-not (Test-Path -LiteralPath $yol)) { return $o }
  $o.anahtar = $true
  $k = Get-Item -LiteralPath $yol
  if (-not ($k.GetValueNames() -contains $ad)) { return $o }
  $o.var = $true
  $o.tur = [string]$k.GetValueKind($ad)
  $d = $k.GetValue($ad, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if ($o.tur -eq 'Binary') { $d = [Convert]::ToBase64String([byte[]]$d) }
  $o.deger = $d
  return $o
}

function Set-RegDeger([string]$yol, [string]$ad, $deger, [string]$tur) {
  if (-not (Test-Path -LiteralPath $yol)) { [void](New-Item -Path $yol -Force) }
  [void](New-ItemProperty -LiteralPath $yol -Name $ad -Value $deger -PropertyType $tur -Force)
}

# Saklanan degeri turune gore geri cevirir (JSON'dan sayi Int64, dizi object[] gelir)
function Convert-RegDeger([string]$tur, $deger) {
  switch ($tur) {
    'DWord' { return [int]$deger }
    'QWord' { return [long]$deger }
    'Binary' { return , [Convert]::FromBase64String([string]$deger) }
    'MultiString' { return , [string[]]@($deger) }
  }
  return [string]$deger
}

function Restore-RegDeger($r) {
  $yol = [string]$r.yol
  $ad = [string]$r.ad
  if ($r.var -eq $true) {
    Set-RegDeger $yol $ad (Convert-RegDeger ([string]$r.tur) $r.deger) ([string]$r.tur)
    return
  }
  if (-not (Test-Path -LiteralPath $yol)) { return }
  $k = Get-Item -LiteralPath $yol
  if ($k.GetValueNames() -contains $ad) { Remove-ItemProperty -LiteralPath $yol -Name $ad -Force }
  # Anahtari bu mod actiysa ve bos kaldiysa o da gider
  if ($r.anahtar -ne $true) {
    $k = Get-Item -LiteralPath $yol
    if ($k.ValueCount -eq 0 -and $k.SubKeyCount -eq 0) { Remove-Item -LiteralPath $yol -Force }
  }
}

# ---------------------------------------------------------------------------------------------------------------------
# Win32 (derlemesiz, bellekte kurulan tip; kasa-yazici.ps1 ile ayni yol): duvar kagidi ve ekran koruyucu bildirimi, DPI

$script:YerelTip = $null
function Get-Yerel {
  if ($script:YerelTip) { return $script:YerelTip }
  $an = New-Object System.Reflection.AssemblyName('AsilPosBilgisayar')
  $tb = [AppDomain]::CurrentDomain.DefineDynamicAssembly($an, [System.Reflection.Emit.AssemblyBuilderAccess]::Run).DefineDynamicModule('AsilPosBilgisayar').DefineType('AsilPosBilgisayar', [System.Reflection.TypeAttributes]'Public, Class')
  $islevler = @(
    @('SystemParametersInfo', 'SystemParametersInfoW', ([bool]), @([uint32], [uint32], [string], [uint32])),
    @('SetProcessDPIAware', 'SetProcessDPIAware', ([bool]), @())
  )
  foreach ($f in $islevler) {
    $m = $tb.DefinePInvokeMethod([string]$f[0], 'user32.dll', [string]$f[1], [System.Reflection.MethodAttributes]'Public, Static, PinvokeImpl', [System.Reflection.CallingConventions]::Standard, [Type]$f[2], [Type[]]$f[3], [System.Runtime.InteropServices.CallingConvention]::Winapi, [System.Runtime.InteropServices.CharSet]::Unicode)
    $m.SetImplementationFlags($m.GetMethodImplementationFlags() -bor [System.Reflection.MethodImplAttributes]::PreserveSig)
  }
  $script:YerelTip = $tb.CreateType()
  return $script:YerelTip
}

# SPI_SETDESKWALLPAPER (0x14) ve SPI_SETSCREENSAVEACTIVE (0x11); SPIF_UPDATEINIFILE | SPIF_SENDCHANGE (3)
function Send-Spi([uint32]$islem, [uint32]$deger, [string]$metin) {
  $y = Get-Yerel
  return [bool]$y::SystemParametersInfo($islem, $deger, $metin, [uint32]3)
}

# ---------------------------------------------------------------------------------------------------------------------
# Gorsel (duvar kagidi ve kilit ekrani): ekran cozunurlugunde, bu bilgisayarda cizilir; dis kaynak yok

function Get-Renk([int]$r, [int]$g, [int]$b, [int]$a = 255) { return [System.Drawing.Color]::FromArgb($a, $r, $g, $b) }

function New-KoseliYol([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = [single]($r * 2)
  $p.AddArc($x, $y, $d, $d, [single]180, [single]90)
  $p.AddArc([single]($x + $w - $d), $y, $d, $d, [single]270, [single]90)
  $p.AddArc([single]($x + $w - $d), [single]($y + $h - $d), $d, $d, [single]0, [single]90)
  $p.AddArc($x, [single]($y + $h - $d), $d, $d, [single]90, [single]90)
  $p.CloseFigure()
  return $p
}

# '#rrggbb' bicimindeki renk
function Get-HexRenk([string]$hex) {
  return Get-Renk ([Convert]::ToInt32($hex.Substring(1, 2), 16)) ([Convert]::ToInt32($hex.Substring(3, 2), 16)) ([Convert]::ToInt32($hex.Substring(5, 2), 16))
}

# Asil Pos isareti (asilpos.com'un simgesi; tek kaynak src/lib/imza.ts ASILPOS_ISARET ve ASILPOS_KARO, esligini
# tests/kasa-bilgisayari.test.ts denetler: imza.ts degisince bu iki sabit testin yazdigi satirlarla yenilenir).
# Nokta matrisli "A", 36 birimlik karede; her nokta (x, y, cizgi) uclusu, cizgisi 1 olan noktalar turuncu
$ASILPOS_ISARET = @(
  18, 2, 0,
  14, 6, 0, 18, 6, 0, 22, 6, 0,
  14, 10, 0, 18, 10, 0, 22, 10, 0,
  10, 14, 0, 14, 14, 0, 22, 14, 0, 26, 14, 0,
  10, 18, 0, 14, 18, 0, 22, 18, 0, 26, 18, 0,
  6, 22, 0, 10, 22, 0, 14, 22, 1, 18, 22, 1, 22, 22, 1, 26, 22, 0, 30, 22, 0,
  6, 26, 0, 10, 26, 0, 26, 26, 0, 30, 26, 0,
  2, 30, 0, 6, 30, 0, 30, 30, 0, 34, 30, 0,
  2, 34, 0, 6, 34, 0, 30, 34, 0, 34, 34, 0
)
# Karo: isaretin birim karesi, nokta yaricapi, gece zemini, acik noktalar ve turuncu cizgi (ASILPOS_KARO); kenar karonun
# kenari isaretin biriminde (Uzaktan'in uygulama simgesiyle ayni pay, scripts/uzaktan-simge.mjs), kose kenarin payi (KOSE)
$ASILPOS_KARO = @{ kare = 36; r = 1.6; zemin = '#050607'; nokta = '#eef0ec'; cizgi = '#ff5a1f'; kenar = 58; kose = 0.22 }

# Ekranin cozunurlugu (gercek piksel). Oturumdaki kullanicida birincil ekran; SYSTEM'de (oturum 0, gorunmeyen masaustu)
# ekran kartinin cozunurlugu. Okunamazsa 1920x1080
function Get-EkranBoyu([bool]$oturum) {
  # Donen deger yalniz iki sayi: hata notu ciktiya degil $script:Not'a (yoksa boyun basina karisirdi)
  if ($oturum) {
    try {
      $y = Get-Yerel
      [void]$y::SetProcessDPIAware()
      Add-Type -AssemblyName System.Windows.Forms
      $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      if ($b.Width -ge 640 -and $b.Height -ge 480) { return @([int]$b.Width, [int]$b.Height) }
    } catch {
      $script:Not = 'ekran boyu okunamadi: ' + (Get-HataMetni $_)
    }
  }
  try {
    $v = @(Get-CimInstance -ClassName Win32_VideoController -OperationTimeoutSec 15 | Where-Object { $_.CurrentHorizontalResolution -ge 640 }) | Select-Object -First 1
    if ($v) { return @([int]$v.CurrentHorizontalResolution, [int]$v.CurrentVerticalResolution) }
  } catch {
    $script:Not = 'ekran karti okunamadi: ' + (Get-HataMetni $_)
  }
  return @(1920, 1080)
}

# Marka gorseli: zemin marka rayinin degradesi (DESIGN.md: #0B6449 > #095A42 > #074A37, acilis penceresiyle ayni), ortada
# marka karosunun acik yesiliyle (#23876A) yumusak isik, Asil Pos karosu (gece zemininde nokta matrisli "A", yuvarlak
# koseli, golgeli; $ASILPOS_ISARET ve $ASILPOS_KARO, bu bilgisayarda cizilir) ve krem (#FBF6F1) "AsilPOS", altta pirinc
# (#E8C877) subenin adi. PNG gecici dosyadan yerine konur
function New-AsilPosGorseli([string]$yol, [int]$w, [int]$h, [string]$altYazi) {
  Add-Type -AssemblyName System.Drawing
  if ($w -lt 640 -or $h -lt 480) { $w = 1920; $h = 1080 }
  if ($w -gt 7680) { $w = 7680 }
  if ($h -gt 4320) { $h = 4320 }
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $atilacak = New-Object System.Collections.ArrayList
  try {
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $alan = New-Object System.Drawing.Rectangle(0, 0, $w, $h)
    $zemin = New-Object System.Drawing.Drawing2D.LinearGradientBrush($alan, (Get-Renk 11 100 73), (Get-Renk 7 74 55), [System.Drawing.Drawing2D.LinearGradientMode]::Vertical)
    [void]$atilacak.Add($zemin)
    $karisim = New-Object System.Drawing.Drawing2D.ColorBlend(3)
    $karisim.Colors = [System.Drawing.Color[]]@((Get-Renk 11 100 73), (Get-Renk 9 90 66), (Get-Renk 7 74 55))
    $karisim.Positions = [single[]]@(0, 0.5, 1)
    $zemin.InterpolationColors = $karisim
    $g.FillRectangle($zemin, $alan)

    $kisa = [Math]::Min($w, $h)
    $cx = [single]($w / 2.0)
    $cy = [single]($h * 0.47)
    $r = [single]($kisa * 0.62)
    $elips = New-Object System.Drawing.Drawing2D.GraphicsPath
    [void]$atilacak.Add($elips)
    $elips.AddEllipse([single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r))
    $isik = New-Object System.Drawing.Drawing2D.PathGradientBrush($elips)
    [void]$atilacak.Add($isik)
    $isik.CenterColor = Get-Renk 35 135 106 110
    $isik.SurroundColors = [System.Drawing.Color[]]@((Get-Renk 35 135 106 0))
    $g.FillPath($isik, $elips)

    $boy = [single][Math]::Round($kisa * 0.17)
    $sx = [single][Math]::Round($cx - $boy / 2)
    $sy = [single][Math]::Round($cy - $boy * 0.8)
    $kose = [single]($boy * $ASILPOS_KARO.kose)
    $golge = New-KoseliYol $sx ([single]($sy + $boy * 0.05)) $boy $boy $kose
    [void]$atilacak.Add($golge)
    $golgeFirca = New-Object System.Drawing.SolidBrush((Get-Renk 4 32 24 70))
    [void]$atilacak.Add($golgeFirca)
    $g.FillPath($golgeFirca, $golge)
    $cerceve = New-KoseliYol $sx $sy $boy $boy $kose
    [void]$atilacak.Add($cerceve)
    $karoFirca = New-Object System.Drawing.SolidBrush((Get-HexRenk $ASILPOS_KARO.zemin))
    [void]$atilacak.Add($karoFirca)
    $g.FillPath($karoFirca, $cerceve)
    $noktaFirca = New-Object System.Drawing.SolidBrush((Get-HexRenk $ASILPOS_KARO.nokta))
    [void]$atilacak.Add($noktaFirca)
    $cizgiFirca = New-Object System.Drawing.SolidBrush((Get-HexRenk $ASILPOS_KARO.cizgi))
    [void]$atilacak.Add($cizgiFirca)
    # Isaretin birimi pikselde; isaret karonun ortasinda, cevresinde (kenar - kare) / 2 birim pay
    $birim = [double]$boy / $ASILPOS_KARO.kenar
    $pay = ($ASILPOS_KARO.kenar - $ASILPOS_KARO.kare) / 2.0
    $nr = $ASILPOS_KARO.r * $birim
    for ($i = 0; $i -lt $ASILPOS_ISARET.Count; $i += 3) {
      $firca = $noktaFirca
      if ($ASILPOS_ISARET[$i + 2] -eq 1) { $firca = $cizgiFirca }
      $nx = $sx + ($pay + $ASILPOS_ISARET[$i]) * $birim
      $ny = $sy + ($pay + $ASILPOS_ISARET[$i + 1]) * $birim
      $g.FillEllipse($firca, [single]($nx - $nr), [single]($ny - $nr), [single](2 * $nr), [single](2 * $nr))
    }
    $kalem = New-Object System.Drawing.Pen((Get-Renk 251 246 241 60), [single][Math]::Max(1, $boy / 160))
    [void]$atilacak.Add($kalem)
    $g.DrawPath($kalem, $cerceve)

    $orta = New-Object System.Drawing.StringFormat
    [void]$atilacak.Add($orta)
    $orta.Alignment = [System.Drawing.StringAlignment]::Center
    $adBoy = [single][Math]::Max(20, $kisa * 0.058)
    $adYazi = New-Object System.Drawing.Font('Segoe UI Semibold', $adBoy, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    [void]$atilacak.Add($adYazi)
    $krem = New-Object System.Drawing.SolidBrush((Get-Renk 251 246 241))
    [void]$atilacak.Add($krem)
    $ay = [single]($sy + $boy + $kisa * 0.034)
    $g.DrawString('AsilPOS', $adYazi, $krem, (New-Object System.Drawing.RectangleF([single]0, $ay, [single]$w, [single]($adBoy * 1.6))), $orta)
    if ($altYazi) {
      $altBoy = [single][Math]::Max(14, $kisa * 0.024)
      $altFont = New-Object System.Drawing.Font('Segoe UI', $altBoy, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
      [void]$atilacak.Add($altFont)
      $pirinc = New-Object System.Drawing.SolidBrush((Get-Renk 232 200 119))
      [void]$atilacak.Add($pirinc)
      $alty = [single]($h - $kisa * 0.08 - $altBoy * 1.6)
      $g.DrawString($altYazi, $altFont, $pirinc, (New-Object System.Drawing.RectangleF([single]0, $alty, [single]$w, [single]($altBoy * 1.6))), $orta)
    }
    $dir = Split-Path -Parent $yol
    if (-not [System.IO.Directory]::Exists($dir)) { [void][System.IO.Directory]::CreateDirectory($dir) }
    $gecici = $yol + '.tmp.png'
    $bmp.Save($gecici, [System.Drawing.Imaging.ImageFormat]::Png)
    [System.IO.File]::Copy($gecici, $yol, $true)
    [System.IO.File]::Delete($gecici)
  } finally {
    foreach ($x in $atilacak) { try { $x.Dispose() } catch { $script:Not = 'gorsel kapatilamadi: ' + (Get-HataMetni $_) } }
    $g.Dispose()
    $bmp.Dispose()
  }
}

# ---------------------------------------------------------------------------------------------------------------------
# Guc plani (powercfg; ciktisi dile gore degisir, yalniz GUID okunur)

function Invoke-Powercfg([string[]]$a) {
  $exe = Join-Path $env:SystemRoot 'System32\powercfg.exe'
  $eski = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = (& $exe @a 2>&1 | ForEach-Object { [string]$_ }) -join ' '
    $kod = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $eski
  }
  return @{ kod = $kod; cikti = $out }
}

function Get-EtkinPlan {
  $r = Invoke-Powercfg @('/getactivescheme')
  $m = [regex]::Match($r.cikti, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}')
  if (-not $m.Success) { throw ('etkin guc plani okunamadi: ' + $r.cikti) }
  return $m.Value.ToLowerInvariant()
}

function Test-Plan([string]$guid) {
  $r = Invoke-Powercfg @('/list')
  return ([string]$r.cikti).ToLowerInvariant().Contains($guid)
}

# Prizdeyken (AC) degerler. Ekran ve uyku olmazsa oge uygulanamadi
$GUC_TEMEL = @(
  @('SUB_VIDEO', 'VIDEOIDLE'),
  @('SUB_SLEEP', 'STANDBYIDLE')
)
# Hazirda bekletme ve disk, USB secici askiya alma, kapak, uyaninca parola: bilgisayarda yoksa (hazirda bekletmesiz,
# kapaksiz) zaten olmaz; not dusulur
$GUC_EK = @(
  @('SUB_SLEEP', 'HIBERNATEIDLE'),
  @('SUB_DISK', 'DISKIDLE'),
  @('2a737441-1930-4402-8d77-b2bebba308a3', '48e6b7a6-50f5-4782-a5d4-53bb8f07e226'),
  @('SUB_BUTTONS', 'LIDACTION'),
  @('SUB_NONE', 'CONSOLELOCK')
)

function Set-Guc {
  if (-not (Test-Plan $PLAN)) {
    $kaynak = Get-EtkinPlan
    if ($kaynak -eq $PLAN) { $kaynak = $DENGELI }
    $r = Invoke-Powercfg @('/duplicatescheme', $kaynak, $PLAN)
    if ($r.kod -ne 0 -or -not (Test-Plan $PLAN)) { throw ('guc plani kopyalanamadi: ' + $r.cikti) }
  }
  [void](Invoke-Powercfg @('/changename', $PLAN, $PLAN_ADI, 'AsilPOS kasa bilgisayari: prizdeyken ekran ve uyku kapanmaz'))
  foreach ($s in $GUC_TEMEL) {
    $r = Invoke-Powercfg @('/setacvalueindex', $PLAN, $s[0], $s[1], '0')
    if ($r.kod -ne 0) { throw ($s[1] + ' ayarlanamadi: ' + $r.cikti) }
  }
  $eksik = @()
  foreach ($s in $GUC_EK) {
    $r = Invoke-Powercfg @('/setacvalueindex', $PLAN, $s[0], $s[1], '0')
    if ($r.kod -ne 0) { $eksik += $s[1] }
  }
  $r = Invoke-Powercfg @('/setactive', $PLAN)
  if ($r.kod -ne 0) { throw ('guc plani etkinlestirilemedi: ' + $r.cikti) }
  if ($eksik.Count) { $script:Not = 'bu bilgisayarda olmayan ayarlar atlandi: ' + ($eksik -join ', ') }
}

function Restore-Guc($deger) {
  $hedef = [string]$deger.plan
  if (-not $hedef -or $hedef -eq $PLAN -or -not (Test-Plan $hedef)) { $hedef = $DENGELI }
  # Yalniz AsilPOS plani etkinse onceki plan geri gelir (bu arada elle secilen plan degistirilmez)
  if ((Get-EtkinPlan) -eq $PLAN) {
    $r = Invoke-Powercfg @('/setactive', $hedef)
    if ($r.kod -ne 0) { throw ('onceki guc plani etkinlestirilemedi: ' + $r.cikti) }
  }
  if (Test-Plan $PLAN) {
    $r = Invoke-Powercfg @('/delete', $PLAN)
    if ($r.kod -ne 0) { throw ('AsilPOS guc plani silinemedi: ' + $r.cikti) }
  }
}

# ---------------------------------------------------------------------------------------------------------------------
# Ag kartlari: "guc tasarrufu icin bilgisayarin bu aygiti kapatmasina izin ver". -NoRestart: kart yeniden baslatilmaz
# (kafede tablet ve yazarkasa baglantisi o an kopmasin); ayar bilgisayar yeniden acilinca tam gecer

# Ayar nesnenin ozelligi olarak degisir ve nesne geri verilir (Set-NetAdapterPowerManagement'in bu ayar icin dogrudan
# parametresi her Windows'ta yok: Windows CI'da "AllowComputerToTurnOffDevice parametresi bulunamadi")
function Set-AgGucTasarrufu([string]$ad, [string]$deger) {
  $pm = Get-NetAdapterPowerManagement -Name $ad -ErrorAction Stop
  $pm.AllowComputerToTurnOffDevice = $deger
  Set-NetAdapterPowerManagement -InputObject $pm -NoRestart -ErrorAction Stop
}

function Get-AgKartlari {
  $out = @()
  foreach ($k in @(Get-NetAdapter -Physical -ErrorAction Stop)) {
    $d = ''
    try { $d = [string](Get-NetAdapterPowerManagement -Name $k.Name -ErrorAction Stop).AllowComputerToTurnOffDevice } catch { $d = '' }
    $out += , ([ordered]@{ ad = [string]$k.Name; deger = $d })
  }
  return , $out
}

function Set-Ag($deger) {
  $kartlar = @($deger.kartlar)
  if (-not $kartlar.Count) { throw (Tr 'Fiziksel a{g} kart{i} bulunamad{i}') }
  $destekli = 0
  foreach ($x in $kartlar) {
    if ([string]$x.deger -ne 'Enabled' -and [string]$x.deger -ne 'Disabled') { continue }
    $destekli++
    $simdi = [string](Get-NetAdapterPowerManagement -Name ([string]$x.ad) -ErrorAction Stop).AllowComputerToTurnOffDevice
    if ($simdi -eq 'Enabled') { Set-AgGucTasarrufu ([string]$x.ad) 'Disabled' }
  }
  if (-not $destekli) { throw (Tr 'A{g} kartlar{i} bu ayar{i} desteklemiyor') }
}

function Restore-Ag($deger) {
  foreach ($x in @($deger.kartlar)) {
    if ([string]$x.deger -ne 'Enabled') { continue }
    $kart = Get-NetAdapter -Name ([string]$x.ad) -ErrorAction SilentlyContinue
    if (-not $kart) { continue }
    $simdi = [string](Get-NetAdapterPowerManagement -Name ([string]$x.ad) -ErrorAction Stop).AllowComputerToTurnOffDevice
    if ($simdi -eq 'Disabled') { Set-AgGucTasarrufu ([string]$x.ad) 'Enabled' }
  }
}

# ---------------------------------------------------------------------------------------------------------------------
# Uyari sesleri hoparlorde (hoparlor; 30 Kas 2026). Windows'un ses aygiti API'si (MMDevice) ve varsayilan cikis icin Ses
# panelinin de kullandigi IPolicyConfig: PowerShell bu COM arayuzlerini dogrudan cagiramaz, C# kaynagi gerekir. Kaynak
# SABITTIR (asagidaki satirlar; sunucudan gelen hicbir sey eklenmez) ve yalniz bu oge uygulanirken, geri alinirken ya da
# denetlenirken bir kez derlenir (Add-Type; oge kapaliyken hic yuklenmez). C# yalniz yalin veri verir (etkin cikislar,
# rolun varsayilani, varsayilan yap) ve hata kodunu (HRESULT) dondurur; karar PowerShell'de (Select-Hoparlor). Windows
# PowerShell 5.1'in derleyicisi C# 5: dize araya ekleme, ?., nameof, out var, ifade govdeli uye yok. Arayuzlerin yontem
# sirasi Windows'unkiyle ayni (vtable): kullanilmayan yontemler yalniz yer tutar. PROPVARIANT icin yapi yok: 24 bayt
# (x64'te gercek boy, x86'da 16) ayrilir, sifirlanir; vt ilk 2 bayt, deger 8. bayttan; sonra PropVariantClear
$SES_KAYNAGI = @(
  'using System;',
  'using System.Collections.Generic;',
  'using System.Runtime.InteropServices;',
  'namespace AsilPosSes {',
  '  [StructLayout(LayoutKind.Sequential)]',
  '  public struct OzellikAnahtari {',
  '    public Guid fmtid;',
  '    public int pid;',
  '    public OzellikAnahtari(Guid f, int p) { fmtid = f; pid = p; }',
  '  }',
  '  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  '  internal interface IMMDeviceEnumerator {',
  '    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);',
  '    [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);',
  '    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);',
  '  }',
  '  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  '  internal interface IMMDeviceCollection {',
  '    [PreserveSig] int GetCount(out int count);',
  '    [PreserveSig] int Item(int index, out IMMDevice device);',
  '  }',
  '  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  '  internal interface IMMDevice {',
  '    [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, out IntPtr iface);',
  '    [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore store);',
  '    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);',
  '    [PreserveSig] int GetState(out int state);',
  '  }',
  '  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  '  internal interface IPropertyStore {',
  '    [PreserveSig] int GetCount(out int count);',
  '    [PreserveSig] int GetAt(int index, out OzellikAnahtari key);',
  '    [PreserveSig] int GetValue(ref OzellikAnahtari key, IntPtr value);',
  '    [PreserveSig] int SetValue(ref OzellikAnahtari key, IntPtr value);',
  '    [PreserveSig] int Commit();',
  '  }',
  '  [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  '  internal interface IPolicyConfig {',
  '    [PreserveSig] int GetMixFormat(IntPtr a, IntPtr b);',
  '    [PreserveSig] int GetDeviceFormat(IntPtr a, IntPtr b, IntPtr c);',
  '    [PreserveSig] int ResetDeviceFormat(IntPtr a);',
  '    [PreserveSig] int SetDeviceFormat(IntPtr a, IntPtr b, IntPtr c);',
  '    [PreserveSig] int GetProcessingPeriod(IntPtr a, IntPtr b, IntPtr c, IntPtr d);',
  '    [PreserveSig] int SetProcessingPeriod(IntPtr a, IntPtr b);',
  '    [PreserveSig] int GetShareMode(IntPtr a, IntPtr b);',
  '    [PreserveSig] int SetShareMode(IntPtr a, IntPtr b);',
  '    [PreserveSig] int GetPropertyValue(IntPtr a, IntPtr b, IntPtr c);',
  '    [PreserveSig] int SetPropertyValue(IntPtr a, IntPtr b, IntPtr c);',
  '    [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);',
  '    [PreserveSig] int SetEndpointVisibility(IntPtr a, IntPtr b);',
  '  }',
  '  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]',
  '  internal class MMDeviceEnumeratorSinifi { }',
  '  [ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")]',
  '  internal class PolicyConfigSinifi { }',
  '  public class SesCikisi {',
  '    public string Id;',
  '    public string Ad;',
  '    public int Tur;',
  '    public string Arayuz;',
  '    public string Kap;',
  '  }',
  '  public class SesSonucu {',
  '    public int Hr;',
  '    public string Id;',
  '    public SesCikisi[] Cikislar;',
  '  }',
  '  public static class Ses {',
  '    const int E_NOTFOUND = unchecked((int)0x80070490);',
  '    const int E_NOINTERFACE = unchecked((int)0x80004002);',
  '    const int E_ACCESSDENIED = unchecked((int)0x80070005);',
  '    static readonly Guid FmtAygit = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0");',
  '    static readonly Guid FmtUc = new Guid("1DA5D803-D492-4EDD-8C23-E0C0FFEE7F0E");',
  '    static readonly Guid FmtKap = new Guid("8C7ED206-3F8A-4827-B3AB-AE9E1FAEFC6C");',
  '    [DllImport("ole32.dll")]',
  '    static extern int PropVariantClear(IntPtr pv);',
  '    static IMMDeviceEnumerator Numaralayici() {',
  '      return (IMMDeviceEnumerator)(object)(new MMDeviceEnumeratorSinifi());',
  '    }',
  '    static object Deger(IPropertyStore ps, Guid fmt, int pid) {',
  '      IntPtr pv = Marshal.AllocCoTaskMem(24);',
  '      try {',
  '        for (int i = 0; i < 24; i++) Marshal.WriteByte(pv, i, 0);',
  '        OzellikAnahtari k = new OzellikAnahtari(fmt, pid);',
  '        if (ps.GetValue(ref k, pv) < 0) return null;',
  '        try {',
  '          short vt = Marshal.ReadInt16(pv);',
  '          if (vt == 31) {',
  '            IntPtr s = Marshal.ReadIntPtr(pv, 8);',
  '            if (s == IntPtr.Zero) return null;',
  '            return Marshal.PtrToStringUni(s);',
  '          }',
  '          if (vt == 19) return Marshal.ReadInt32(pv, 8);',
  '          if (vt == 72) {',
  '            IntPtr g = Marshal.ReadIntPtr(pv, 8);',
  '            if (g == IntPtr.Zero) return null;',
  '            return (Guid)Marshal.PtrToStructure(g, typeof(Guid));',
  '          }',
  '          return null;',
  '        } finally {',
  '          PropVariantClear(pv);',
  '        }',
  '      } finally {',
  '        Marshal.FreeCoTaskMem(pv);',
  '      }',
  '    }',
  '    public static SesSonucu Cikislar() {',
  '      SesSonucu r = new SesSonucu();',
  '      List<SesCikisi> liste = new List<SesCikisi>();',
  '      try {',
  '        IMMDeviceCollection c;',
  '        int hr = Numaralayici().EnumAudioEndpoints(0, 1, out c);',
  '        if (hr < 0) { r.Hr = hr; return r; }',
  '        int n;',
  '        hr = c.GetCount(out n);',
  '        if (hr < 0) { r.Hr = hr; return r; }',
  '        for (int i = 0; i < n; i++) {',
  '          IMMDevice d;',
  '          if (c.Item(i, out d) < 0 || d == null) continue;',
  '          string id;',
  '          if (d.GetId(out id) < 0 || id == null) continue;',
  '          SesCikisi x = new SesCikisi();',
  '          x.Id = id;',
  '          x.Tur = -1;',
  '          IPropertyStore ps;',
  '          if (d.OpenPropertyStore(0, out ps) >= 0 && ps != null) {',
  '            x.Ad = Deger(ps, FmtAygit, 14) as string;',
  '            object tur = Deger(ps, FmtUc, 0);',
  '            if (tur is int) x.Tur = (int)tur;',
  '            x.Arayuz = Deger(ps, FmtAygit, 24) as string;',
  '            object kap = Deger(ps, FmtKap, 2);',
  '            if (kap is Guid) x.Kap = ((Guid)kap).ToString("D");',
  '          }',
  '          liste.Add(x);',
  '        }',
  '      } catch (COMException e) {',
  '        r.Hr = e.ErrorCode;',
  '        return r;',
  '      } catch (InvalidCastException) {',
  '        r.Hr = E_NOINTERFACE;',
  '        return r;',
  '      } catch (UnauthorizedAccessException) {',
  '        r.Hr = E_ACCESSDENIED;',
  '        return r;',
  '      }',
  '      r.Cikislar = liste.ToArray();',
  '      return r;',
  '    }',
  '    public static SesSonucu Varsayilan(int rol) {',
  '      SesSonucu r = new SesSonucu();',
  '      try {',
  '        IMMDevice d;',
  '        int hr = Numaralayici().GetDefaultAudioEndpoint(0, rol, out d);',
  '        if (hr == E_NOTFOUND) return r;',
  '        if (hr < 0) { r.Hr = hr; return r; }',
  '        string id;',
  '        hr = d.GetId(out id);',
  '        if (hr < 0) { r.Hr = hr; return r; }',
  '        r.Id = id;',
  '      } catch (COMException e) {',
  '        r.Hr = e.ErrorCode;',
  '      } catch (InvalidCastException) {',
  '        r.Hr = E_NOINTERFACE;',
  '      } catch (UnauthorizedAccessException) {',
  '        r.Hr = E_ACCESSDENIED;',
  '      }',
  '      return r;',
  '    }',
  '    public static int VarsayilanYap(string id, int rol) {',
  '      try {',
  '        IPolicyConfig p = (IPolicyConfig)(object)(new PolicyConfigSinifi());',
  '        return p.SetDefaultEndpoint(id, rol);',
  '      } catch (COMException e) {',
  '        return e.ErrorCode;',
  '      } catch (InvalidCastException) {',
  '        return E_NOINTERFACE;',
  '      } catch (UnauthorizedAccessException) {',
  '        return E_ACCESSDENIED;',
  '      }',
  '    }',
  '  }',
  '}'
) -join "`r`n"

# Derlenmis tip (surecte bir kez). Derleme ya da yukleme hatasi anlasilir onekle: kartta "Uygulanamadi: neden"
function Get-SesTipi {
  $t = 'AsilPosSes.Ses' -as [type]
  if ($t) { return $t }
  try {
    Add-Type -TypeDefinition $SES_KAYNAGI -Language CSharp -IgnoreWarnings
  } catch {
    throw ((Tr 'Windows ses ayar{i}na ula{s}{i}lamad{i}: ses bile{s}eni derlenemedi: ') + (Get-HataMetni $_))
  }
  $t = 'AsilPosSes.Ses' -as [type]
  if (-not $t) { throw (Tr 'Windows ses ayar{i}na ula{s}{i}lamad{i}: ses bile{s}eni derlenemedi: tip bulunamad{i}') }
  return $t
}

function Get-SesHatasi([int]$hr) { return ((Tr 'Windows ses ayar{i}na ula{s}{i}lamad{i}: hata 0x') + $hr.ToString('X8')) }

# Bilgisayarin kendi kabi (PKEY_Device_ContainerId): dahili aygitlar
$SES_KENDI_KABI = '00000000-0000-0000-ffff-ffffffffffff'

# Etkin ses cikislari (eRender, DEVICE_STATE_ACTIVE): kimlik, ad, tur (PKEY_AudioEndpoint_FormFactor: 1 hoparlor, 3
# kulaklik, 5 kulaklikli mikrofon, 8 SPDIF, 9 HDMI/DisplayPort ekrani, 0 uzak ag aygiti, 10 bilinmeyen), arayuz
# (PKEY_Device_EnumeratorName: HDAUDIO, INTELAUDIO, USB, BTHENUM, SWD, ROOT ...) ve bilgisayarin kendi kabinda mi
function Get-SesCikislari {
  $ses = Get-SesTipi
  $r = $ses::Cikislar()
  if ($r.Hr -ne 0) { throw (Get-SesHatasi $r.Hr) }
  $out = @()
  foreach ($c in @($r.Cikislar)) {
    if ($null -eq $c) { continue }
    $out += , ([pscustomobject]@{ id = [string]$c.Id; ad = [string]$c.Ad; tur = [int]$c.Tur; arayuz = [string]$c.Arayuz; dahili = ([string]$c.Kap -eq $SES_KENDI_KABI) })
  }
  return $out
}

# Rolun (0 Konsol, 1 Multimedya) varsayilan cikisinin kimligi; varsayilan cikis yoksa bos (hata degil)
function Get-SesVarsayilani([int]$rol) {
  $ses = Get-SesTipi
  $r = $ses::Varsayilan($rol)
  if ($r.Hr -ne 0) { throw (Get-SesHatasi $r.Hr) }
  return [string]$r.Id
}

function Set-SesVarsayilani([string]$id, [int]$rol) {
  $ses = Get-SesTipi
  $hr = [int]($ses::VarsayilanYap($id, $rol))
  if ($hr -lt 0) { throw (Get-SesHatasi $hr) }
}

# Hoparlor secimi: SAF islev (Windows'a dokunmaz, yalniz verilen listeden secer; -SesSec ile Windows CI'da denenir).
# Aday: turu hoparlor (1) VE arayuzu bilinen (bos degil) VE arayuzu dis ya da sanal degil ($SES_DIS_ARAYUZ; USB yalniz
# bilgisayarin kendi kabindaysa aday: tumlesik kasa bilgisayarinin USB ses karti). HDMI/DisplayPort ekranlari (musteri
# ekrani), kulaklik, USB ve Bluetooth hoparlor, sanal aygitlar aday degildir. Bilgisayarin kendi kabindakiler once gelir;
# en iyi sinifta su anki varsayilan varsa o kalir (iki dahili cikis arasinda gidip gelmesin), yoksa ada ve kimlige gore
# ilki. Aday yoksa kimlik bos, neden gorulen cikislarin adlarini sayar
$SES_DIS_ARAYUZ = @('USB', 'BTHENUM', 'BTHHFENUM', 'BTHLEDEVICE', 'BTHLE', 'BTH', 'SWD', 'SW', 'ROOT', 'UMB', 'MMDEVAPI')
function Select-Hoparlor($cihazlar, [string]$varsayilan) {
  $adaylar = @()
  $gorulen = @()
  foreach ($c in @($cihazlar)) {
    if ($null -eq $c) { continue }
    $id = [string]$c.id
    $ad = [string]$c.ad
    if (-not $ad) { $ad = $id }
    $gorulen += $ad
    $arayuz = ([string]$c.arayuz).Trim().ToUpperInvariant()
    $dahili = ($c.dahili -eq $true)
    if (-not $id -or [int]$c.tur -ne 1 -or -not $arayuz) { continue }
    if (($SES_DIS_ARAYUZ -contains $arayuz) -and -not ($arayuz -eq 'USB' -and $dahili)) { continue }
    $sinif = 1
    if ($dahili) { $sinif = 0 }
    $adaylar += , ([pscustomobject]@{ id = $id; ad = $ad; sinif = $sinif })
  }
  if ($adaylar.Count -eq 0) {
    $liste = 'yok'
    if ($gorulen.Count) { $liste = $gorulen -join ', ' }
    return @{ id = ''; ad = ''; neden = ((Tr 'Bu bilgisayarda kendi hoparl{o}r{u} bulunamad{i}; g{o}r{u}len ses {c}{i}k{i}{s}lar{i}: ') + $liste) }
  }
  $en = 1
  foreach ($a in $adaylar) { if ($a.sinif -lt $en) { $en = $a.sinif } }
  $iyi = @($adaylar | Where-Object { $_.sinif -eq $en })
  if ($varsayilan) {
    foreach ($a in $iyi) { if ($a.id -eq $varsayilan) { return @{ id = $a.id; ad = $a.ad; neden = $null } } }
  }
  $sec = @($iyi | Sort-Object -Property ad, id)[0]
  return @{ id = $sec.id; ad = $sec.ad; neden = $null }
}

# Uygulama (ve -Denetle): secilen hoparlor iki rolde (Konsol, Multimedya; Ses panelindeki "Varsayilan aygit") varsayilan
# degilse varsayilan yapilir. Aday yoksa hicbir sey degismez, oge "uygulanamadi"
function Set-Hoparlor {
  $cikislar = @(Get-SesCikislari)
  $s = Select-Hoparlor $cikislar (Get-SesVarsayilani 0)
  if (-not $s.id) { throw $s.neden }
  $degisti = $false
  foreach ($rol in @(0, 1)) {
    if ((Get-SesVarsayilani $rol) -ne $s.id) {
      Set-SesVarsayilani $s.id $rol
      $degisti = $true
    }
  }
  $script:Not = 'ses cikisi: ' + $s.ad
  if ($degisti) { $script:Not = $script:Not + ' (varsayilan yapildi)' }
}

# Geri alma: saklanan varsayilan cikis hala etkinse rol ona doner; yoksa (aygit cikarilmis) oldugu gibi kalir, not dusulur
function Restore-Hoparlor($deger) {
  # Uygulamadan once varsayilan cikis yoktu (ses aygiti yok): geri konacak bir sey yok, ses koduna gerek yok
  if (-not [string]$deger.konsol -and -not [string]$deger.multimedya) { return }
  $etkin = @(Get-SesCikislari | ForEach-Object { $_.id })
  $kalan = @()
  foreach ($x in @(@(0, [string]$deger.konsol), @(1, [string]$deger.multimedya))) {
    $rol = [int]$x[0]
    $id = [string]$x[1]
    if (-not $id) { continue }
    if ($etkin -notcontains $id) {
      $kalan += $rol
      continue
    }
    if ((Get-SesVarsayilani $rol) -ne $id) { Set-SesVarsayilani $id $rol }
  }
  if ($kalan.Count) { $script:Not = 'onceki ses cikisi artik yok, oldugu gibi birakildi (rol ' + ($kalan -join ', ') + ')' }
}

# ---------------------------------------------------------------------------------------------------------------------
# Ogeler: onceki deger (ilk uygulamada bir kez), uygulama, geri alma

function Get-OncekiDeger([string]$oge) {
  switch ($oge) {
    'guc' { return [ordered]@{ plan = (Get-EtkinPlan) } }
    'ag' { return [ordered]@{ kartlar = (Get-AgKartlari) } }
    'hoparlor' { return [ordered]@{ konsol = (Get-SesVarsayilani 0); multimedya = (Get-SesVarsayilani 1) } }
  }
  $kayitlar = @()
  foreach ($k in @(Get-KayitListesi $oge)) { $kayitlar += , (Get-RegDeger $k.yol $k.ad) }
  return [ordered]@{ kayitlar = $kayitlar }
}

function Set-Oge([string]$oge, $deger) {
  switch ($oge) {
    'guc' { Set-Guc; return }
    'ag' { Set-Ag $deger; return }
    'hoparlor' { Set-Hoparlor; return }
    'kilitEkrani' {
      $ed = [string](Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').EditionID
      if ($ed -match '^Core') { throw (Tr ('Windows Home (' + $ed + ') kilit ekran{i} g{o}rselinin ayarlanmas{i}n{i} desteklemiyor')) }
      $boy = Get-EkranBoyu $false
      New-AsilPosGorseli $KilitGorseli $boy[0] $boy[1] $Sube
    }
    'duvarKagidi' {
      $ilke = Get-RegDeger 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Policies\System' 'Wallpaper'
      if ($ilke.var) { throw (Tr 'Duvar ka{g}{i}d{i} Windows ilkesiyle sabitlenmi{s}') }
      $boy = Get-EkranBoyu $true
      New-AsilPosGorseli $DuvarKagidi $boy[0] $boy[1] $Sube
    }
  }
  foreach ($k in @(Get-KayitListesi $oge)) { Set-RegDeger $k.yol $k.ad $k.deger $k.tur }
  if ($oge -eq 'duvarKagidi') {
    if (-not (Send-Spi 0x14 0 $DuvarKagidi)) { $script:Not = 'oturum yeniden acilinca gorunur' }
  }
  if ($oge -eq 'ekranKoruyucu') { [void](Send-Spi 0x11 0 $null) }
}

function Restore-Oge([string]$oge, $deger) {
  switch ($oge) {
    'guc' { Restore-Guc $deger; return }
    'ag' { Restore-Ag $deger; return }
    'hoparlor' { Restore-Hoparlor $deger; return }
  }
  # Once Windows'a bildirilir (SystemParametersInfo kayit degerini kendisi de yazar), sonra saklanan degerler aynen yerine
  # konur: degeri hic olmayan ayar yine olmaz
  if ($oge -eq 'duvarKagidi') {
    $eski = ''
    foreach ($r in @($deger.kayitlar)) { if ([string]$r.ad -eq 'Wallpaper' -and $r.var -eq $true) { $eski = [string]$r.deger } }
    [void](Send-Spi 0x14 0 $eski)
  }
  if ($oge -eq 'ekranKoruyucu') {
    $acik = 0
    foreach ($r in @($deger.kayitlar)) { if ([string]$r.ad -eq 'ScreenSaveActive' -and [string]$r.deger -eq '1') { $acik = 1 } }
    [void](Send-Spi 0x11 $acik $null)
  }
  foreach ($r in @($deger.kayitlar)) { Restore-RegDeger $r }
  if ($oge -eq 'duvarKagidi' -and [System.IO.File]::Exists($DuvarKagidi)) { [System.IO.File]::Delete($DuvarKagidi) }
  if ($oge -eq 'kilitEkrani' -and [System.IO.File]::Exists($KilitGorseli)) { [System.IO.File]::Delete($KilitGorseli) }
}

# Bir bolum: istenen ogeler uygulanir (onceki deger yalniz ilk kez saklanir, degistirmeden once diske yazilir), istenmeyip
# uygulanmis olanlar geri alinir. Uygulanamayan oge otekileri durdurmaz. Sonunda durum dosyasi
function Invoke-Bolum([string]$bolum, [string[]]$liste, [string]$oncekiYolu, [string]$durumYolu, [string]$islem) {
  $onceki = Read-Onceki $oncekiYolu
  if ($islem -eq 'geri-al' -and $onceki.Count -eq 0 -and -not [System.IO.File]::Exists($durumYolu)) {
    Write-Output ('TAMAM ' + $bolum + ': geri alinacak bir sey yok')
    return
  }
  $durum = [ordered]@{ v = 1; bolum = $bolum; islem = $islem; at = (Get-An); istek = $IstekNo; derleme = $DerlemeNo; ogeler = [ordered]@{} }
  $sayac = @{ uygulandi = 0; uygulanamadi = 0; kapali = 0; 'geri-alinamadi' = 0 }
  foreach ($oge in $liste) {
    $script:Not = $null
    $sonuc = [ordered]@{ durum = 'kapali'; at = (Get-An); neden = $null; not = $null }
    $uygula = ($islem -eq 'uygula') -and (($null -eq $Istenen) -or ($Istenen -ccontains $oge))
    try {
      if ($uygula) {
        if (-not $onceki.ContainsKey($oge)) {
          $onceki[$oge] = [ordered]@{ at = (Get-An); deger = (Get-OncekiDeger $oge) }
          Save-Onceki $oncekiYolu $onceki
        }
        Set-Oge $oge $onceki[$oge].deger
        $sonuc.durum = 'uygulandi'
      } elseif ($onceki.ContainsKey($oge)) {
        Restore-Oge $oge $onceki[$oge].deger
        $onceki.Remove($oge)
        Save-Onceki $oncekiYolu $onceki
      }
    } catch {
      if ($uygula) { $sonuc.durum = 'uygulanamadi' } else { $sonuc.durum = 'geri-alinamadi' }
      $sonuc.neden = Get-HataMetni $_
    }
    $sonuc.not = $script:Not
    $durum.ogeler[$oge] = $sonuc
    $sayac[$sonuc.durum]++
    $satir = 'OGE ' + $oge + ' ' + $sonuc.durum
    if ($sonuc.neden) { $satir = $satir + ': ' + $sonuc.neden }
    Write-Output $satir
  }
  # Saklanan onceki degerler yalniz degisince yazildi (yukarida): ikinci uygulama dosyaya hic dokunmaz
  Write-Json $durumYolu $durum
  Write-Output ('TAMAM ' + $bolum + ' ' + $islem + ': ' + $sayac.uygulandi + ' uygulandi, ' + $sayac.uygulanamadi + ' uygulanamadi, ' + $sayac['geri-alinamadi'] + ' geri alinamadi')
}

# -Denetle: surekli denetlenen ogeler ($DENETLENEN) bu kullanicida uygulanmissa yeniden uygulanir: onceki degeri saklanmis,
# durum dosyasinin son islemi uygulama ve ogenin kaydi "uygulandi" ya da "uygulanamadi" (geri alinamamis oge yeniden
# uygulanmaz). Durum dosyasi yalniz bir ogenin durumu ya da nedeni degisince yazilir: ust duzey "at" o zaman yenilenir,
# "istek" ve "derleme" aynen kalir (bekcinin son uygulanan karsilastirmasi ve sunucunun guncel hesabi bozulmasin).
# Uygulanmamissa ya da durum dosyasi yoksa hicbir sey yapilmaz (ses kodu yuklenmez)
function Invoke-Denetim([string]$bolum, [string[]]$liste, [string]$oncekiYolu, [string]$durumYolu) {
  $onceki = Read-Onceki $oncekiYolu
  $durum = Read-Json $durumYolu
  if (-not $durum -or [string]$durum.islem -ne 'uygula' -or $null -eq $durum.ogeler) {
    Write-Output ('TAMAM ' + $bolum + ' denetle: denetlenecek oge yok')
    return
  }
  $degisen = 0
  foreach ($oge in $DENETLENEN) {
    if (($liste -cnotcontains $oge) -or -not $onceki.ContainsKey($oge)) { continue }
    $eski = $durum.ogeler.PSObject.Properties[$oge]
    if (-not $eski -or $null -eq $eski.Value) { continue }
    $eskiDurum = [string]$eski.Value.durum
    if ($eskiDurum -ne 'uygulandi' -and $eskiDurum -ne 'uygulanamadi') { continue }
    $script:Not = $null
    $sonuc = [ordered]@{ durum = 'uygulandi'; at = (Get-An); neden = $null; not = $null }
    try {
      Set-Oge $oge $onceki[$oge].deger
    } catch {
      $sonuc.durum = 'uygulanamadi'
      $sonuc.neden = Get-HataMetni $_
    }
    $sonuc.not = $script:Not
    $satir = 'OGE ' + $oge + ' ' + $sonuc.durum
    if ($sonuc.neden) { $satir = $satir + ': ' + $sonuc.neden }
    if ($eskiDurum -ceq $sonuc.durum -and [string]$eski.Value.neden -ceq [string]$sonuc.neden) {
      Write-Output ($satir + ' (degismedi)')
      continue
    }
    $eski.Value = $sonuc
    $degisen++
    Write-Output $satir
  }
  if ($degisen -gt 0) {
    if ($durum.PSObject.Properties['at']) { $durum.at = Get-An } else { $durum | Add-Member -NotePropertyName 'at' -NotePropertyValue (Get-An) }
    Write-Json $durumYolu $durum
  }
  Write-Output ('TAMAM ' + $bolum + ' denetle: ' + $degisen + ' degisti')
}

# Ayni bolumde ayni anda tek calisma (bekci ve kaldirici ust uste gelirse): adli kilit, en cok 2 dakika beklenir. Kilit
# kurulamazsa (izin) kilitsiz surer
function Invoke-Kilitli([string]$ad, [scriptblock]$is) {
  $mx = $null
  $bende = $false
  try {
    try {
      $mx = New-Object System.Threading.Mutex($false, $ad)
      try { $bende = $mx.WaitOne(120000) } catch [System.Threading.AbandonedMutexException] { $bende = $true }
    } catch {
      Write-Output ('NOT kilit: ' + (Get-HataMetni $_))
    }
    & $is
  } finally {
    if ($bende) { try { $mx.ReleaseMutex() } catch { Write-Output 'NOT kilit birakilamadi' } }
    if ($mx) { $mx.Dispose() }
  }
}

# ---------------------------------------------------------------------------------------------------------------------

# -SesSec (Windows CI): hoparlor seciminin saf islevi; Windows'un ses ayarina, kimlik ve yonetici denetimine gelmeden doner
if ($SesSec) {
  $j = ConvertFrom-Json ([System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($SesSec)))
  $s = Select-Hoparlor @($j.cihazlar) ([string]$j.varsayilan)
  if ($s.id) { Write-Output ('SECIM ' + $s.id) } else { Write-Output ('SECIM YOK: ' + $s.neden) }
  exit 0
}

$kimlik = [Security.Principal.WindowsIdentity]::GetCurrent()
$system = ($kimlik.User.Value -eq 'S-1-5-18')
$yonetici = $system -or (New-Object Security.Principal.WindowsPrincipal($kimlik)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if ($Durum) {
  $o = [ordered]@{}
  foreach ($b in @(@('makine', $MakineDurumu, $MakineOnceki), @('kullanici', $KullaniciDurumu, $KullaniciOnceki))) {
    $d = $null
    $saklanan = @()
    try {
      $d = Read-Json $b[1]
      $saklanan = @((Read-Onceki $b[2]).Keys | Sort-Object)
    } catch {
      $d = [ordered]@{ hata = (Get-HataMetni $_) }
    }
    $o[$b[0]] = [ordered]@{ durum = $d; saklanan = $saklanan }
  }
  Write-Output (ConvertTo-Json -InputObject $o -Depth 8 -Compress)
  exit 0
}

# -Denetle (kasa bekcisi, dakikada bir): yalniz kullanici bolumu; makine bolumunde denetlenen oge yok
if ($Denetle) {
  $kod = 0
  if ($Bolum -eq 'Makine') {
    Write-Output 'TAMAM makine denetle: denetlenecek oge yok'
  } elseif ($system) {
    Write-Output 'ATLANDI kullanici: SYSTEM hesabinin kullanici ayari yok'
    if ($Bolum -eq 'Kullanici') { $kod = 3 }
  } else {
    Invoke-Kilitli 'Local\AsilPOS-BilgisayarModu-Kullanici' { Invoke-Denetim 'kullanici' $KULLANICI $KullaniciOnceki $KullaniciDurumu }
  }
  exit $kod
}

$islem = 'geri-al'
if ($Uygula) { $islem = 'uygula' }
$kod = 0
if ($Bolum -ne 'Kullanici') {
  if (-not $yonetici) {
    Write-Output 'ATLANDI makine: yonetici izni gerekir'
    if ($Bolum -eq 'Makine') { $kod = 3 }
  } else {
    Invoke-Kilitli 'Global\AsilPOS-BilgisayarModu-Makine' { Invoke-Bolum 'makine' $MAKINE $MakineOnceki $MakineDurumu $islem }
  }
}
if ($Bolum -ne 'Makine') {
  if ($system) {
    Write-Output 'ATLANDI kullanici: SYSTEM hesabinin kullanici ayari yok'
    if ($Bolum -eq 'Kullanici') { $kod = 3 }
  } else {
    Invoke-Kilitli 'Local\AsilPOS-BilgisayarModu-Kullanici' { Invoke-Bolum 'kullanici' $KULLANICI $KullaniciOnceki $KullaniciDurumu $islem }
  }
}
exit $kod
