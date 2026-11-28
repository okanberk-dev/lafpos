# AsilPOS kasa bilgisayari modu (28 Kas 2026, sahibin istegi: "PC'yi dogrudan AsilPOS surumune gecir; ana masaustu
# ekranini AsilPOS icin duzenle, sistemi guzellestir, estetiklestir, hizlandir"). Kurulan Windows bilgisayari tek anahtarla
# (Yonetim > Ayarlar ve yedek > Kasa bilgisayari modu) bir kasa bilgisayari gibi gorunur ve davranir. Ayrinti:
# docs/05-KASA-BILGISAYARI.md. Yalniz ASCII ve CRLF (Windows PowerShell 5.1 BOM'suz dosyayi ANSI okur): ekranda gorunen
# Turkce harfler Tr ile yer tutucudan ({c}, {i} gibi) yazilir.
#
# Kipler (biri):
#   -Uygula   -Ogeler'deki ogeleri uygular (verilmezse bolumun hepsi; 'yok' hicbiri); bolumde olup listede olmayan ve daha
#             once uygulanmis oge geri alinir. Her ogenin ONCEKI degeri ilk uygulamada bir kez saklanir: ikinci uygulama
#             saklananin ustune yazmaz. Uygulanamayan oge otekileri durdurmaz; durumu "uygulanamadi: neden".
#   -GeriAl   Uygulanmis her ogeyi saklanan onceki degerine dondurur, saklanani siler. Hic uygulanmamissa bir sey yapmaz.
#   -Durum    Iki bolumun durum dosyasini ve saklanan ogelerin adlarini (degerleri degil) JSON yazar.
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
param(
  [switch]$Uygula,
  [switch]$GeriAl,
  [switch]$Durum,
  [ValidateSet('Hepsi', 'Makine', 'Kullanici')][string]$Bolum = 'Hepsi',
  [string]$Ogeler = '',
  [ValidateRange(0, 23)][int]$EtkinBaslangic = 7,
  [ValidateRange(0, 23)][int]$EtkinBitis = 1,
  [ValidatePattern('^[A-Za-z0-9+/=]{0,200}$')][string]$SubeB64 = '',
  [ValidatePattern('^\d{0,15}$')][string]$Istek = '',
  [ValidatePattern('^\d{0,12}$')][string]$Derleme = '',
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
$KULLANICI = @('duvarKagidi', 'ekranKoruyucu', 'baslangicGecikmesi', 'bildirimler', 'dokunmatikKlavye')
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
$kipler = @(@($Uygula.IsPresent, $GeriAl.IsPresent, $Durum.IsPresent) | Where-Object { $_ })
if ($kipler.Count -ne 1) {
  Write-Output 'HATA kip: -Uygula, -GeriAl ya da -Durum'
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

# Uygulamanin simgesi: arayuzun 512'lik simgesi (app\dist\web\icons), yoksa kurulum klasorundeki asilpos.ico (256)
function Get-Simge {
  $png = Join-Path $PSScriptRoot 'dist\web\icons\icon-512.png'
  if ([System.IO.File]::Exists($png)) {
    $ms = New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($png))
    return [System.Drawing.Image]::FromStream($ms)
  }
  $ico = Join-Path (Split-Path -Parent $PSScriptRoot) 'asilpos.ico'
  if ([System.IO.File]::Exists($ico)) { return (New-Object System.Drawing.Icon($ico, 256, 256)).ToBitmap() }
  return $null
}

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
# marka karosunun acik yesiliyle (#23876A) yumusak isik, AsilPOS simgesi (yuvarlak koseli, golgeli) ve krem (#FBF6F1) "AsilPOS",
# altta pirinc (#E8C877) subenin adi. PNG gecici dosyadan yerine konur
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
    $kose = [single]($boy * 0.23)
    $resim = Get-Simge
    if ($resim) {
      [void]$atilacak.Add($resim)
      $golge = New-KoseliYol $sx ([single]($sy + $boy * 0.05)) $boy $boy $kose
      [void]$atilacak.Add($golge)
      $golgeFirca = New-Object System.Drawing.SolidBrush((Get-Renk 4 32 24 70))
      [void]$atilacak.Add($golgeFirca)
      $g.FillPath($golgeFirca, $golge)
      $cerceve = New-KoseliYol $sx $sy $boy $boy $kose
      [void]$atilacak.Add($cerceve)
      $g.SetClip($cerceve)
      $g.DrawImage($resim, (New-Object System.Drawing.RectangleF($sx, $sy, $boy, $boy)))
      $g.ResetClip()
      $kalem = New-Object System.Drawing.Pen((Get-Renk 251 246 241 60), [single][Math]::Max(1, $boy / 160))
      [void]$atilacak.Add($kalem)
      $g.DrawPath($kalem, $cerceve)
    }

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
# Ogeler: onceki deger (ilk uygulamada bir kez), uygulama, geri alma

function Get-OncekiDeger([string]$oge) {
  switch ($oge) {
    'guc' { return [ordered]@{ plan = (Get-EtkinPlan) } }
    'ag' { return [ordered]@{ kartlar = (Get-AgKartlari) } }
  }
  $kayitlar = @()
  foreach ($k in @(Get-KayitListesi $oge)) { $kayitlar += , (Get-RegDeger $k.yol $k.ad) }
  return [ordered]@{ kayitlar = $kayitlar }
}

function Set-Oge([string]$oge, $deger) {
  switch ($oge) {
    'guc' { Set-Guc; return }
    'ag' { Set-Ag $deger; return }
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
