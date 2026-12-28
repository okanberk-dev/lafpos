# Windows CI yardimcisi (ci-kurulum.mjs cagirir; .github/workflows/windows.yml). Kasaya gitmez (paket.mjs almaz).
# Kurulu programin Windows'taki halini JSON olarak okur ve kasa penceresini kisayolun yaptigi gibi acar:
#   kisayollar   Baslat menusu (AsilPOS ve eski adli klasor), ortak masaustu ve ortak Baslangic'taki AsilPOS kisayollari
#   surecler     kasa penceresi, musteri ekrani (Chrome/Edge ana surecleri) ve kasa bekcileri (powershell -Bekci)
#   on           on plandaki pencere (surec ve baslik) ve oturum (0: etkilesimsiz)
#   kayit        Uygulamalar listesindeki kayit
#   gorev        "LafPOS Sunucu" gorevinin XML'i (kayit tarihi ve yazar disinda; Gorev Zamanlayici nesnesinden)
#   gorev-durum  gorev acik mi, calisiyor mu (Gorev Zamanlayici nesnesinden; dil ve konsol kod sayfasindan bagimsiz)
#   sunucu       -Klasor'deki Node'dan calisan surecler (bekci, sunucu): pid ve komut satiri
#   duvar        guvenlik duvari kurallari
#   agac         kurulum klasoru: kok dosyalar (ozetle), app\ ve node\ dosyalarinin yollari
#   ac           -Kisayol'un hedefini ve argumanlarini bu surecin ortamiyla calistirir (kisayolun yaptigi)
#   kapat        kasa penceresini (kasa profiliyle calisan tarayicinin butun surecleri) zorla kapatir (cokme gibi: profil
#                "Crashed" kalir); -Duzgun ile kullanicinin Alt+F4'u gibi pencereye kapatma iletisi gider, surecler kendiliginden
#                biter (en cok 30 sn; sonuc gonderilen ileti ve kalan surec sayisi)
#   bekci-kapat  kasa bekcilerini kapatir
#   not-defteri  Not Defteri'ni acip one getirir (one getirme denemesi icin)
#   ekran        ekranin goruntusunu -Dosya'ya yazar
#   pencere      -Surec'in gorunen pencereleri ve icindeki yazilar (kurulumun iletisi, kaldiricinin sayfasi); -Duzgun ile
#                pencerelere kapatma iletisi gider
#   politika     Edge ve Chrome politikalari (HKLM ve HKCU): InPrivate'i zorlayan ya da cikista veriyi silen ayar var mi
#   ayristir     -Klasor'deki butun .ps1 dosyalari Windows PowerShell 5.1'in ayristiricisindan: dosya ve hatalari (UTF-8 okunur;
#                ASCII dosyada 5.1'in okuyusuyla ayni, BOM'lu ve siteden kurulumun UTF-8 govdesinde de calistirildigi gibi)
#   bilgisayar-dokum  kasa bilgisayari modunun dokundugu her deger (kasa-bilgisayari.ps1): etkin guc plani ve plan listesi,
#                sabit kayit defteri degerleri (tur:deger ya da yok), ag kartlarinin guc tasarrufu. -GeriAl sonrasi baslangictakiyle
#                ayni olmali
#   guc-plan     etkin guc planinin kimligi, adi ve prizdeyken ekran, uyku, hazirda bekletme, disk degerleri (sn; yoksa null)
#   esle         -Kisayol'daki dosyayi -Surec ms bellekte esler (Gezgin, dizin olusturucu ya da virus tarayicisi gibi), eslenince
#                -Dosya'yi yazar; esleme surerken dosyanin uzerine yazilamaz (ERROR_USER_MAPPED_FILE)
#   tut          -Kisayol'daki dosyayi -Surec ms silmeye izin vermeden acik tutar, acinca -Dosya'yi yazar; bu surede
#                silinemez (paylasim hatasi)
# Yalniz ASCII (Windows PowerShell 5.1).
param([Parameter(Mandatory = $true)][string]$Islem, [string]$Kisayol = '', [string]$Dosya = '', [string]$Klasor = '', [string]$Profil = 'chrome', [int]$Surec = 0, [switch]$Duzgun)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# Kisayol adlarindaki Turkce harfler (Sunucu gunlugu) Node'a bozulmadan gitsin
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# Yerel komut (schtasks, netsh): Windows PowerShell 5.1'de hata akisi Stop'ta istisna olur
function Native([string]$exe, [string[]]$a) {
  $eski = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = (& $exe @a 2>$null) -join "`n"
    return [ordered]@{ kod = $LASTEXITCODE; cikti = $out }
  } finally {
    $ErrorActionPreference = $eski
  }
}

function Json($x) { ConvertTo-Json -InputObject $x -Depth 6 -Compress }

# Dosyanin SHA-256 ozeti (.NET; Get-FileHash modulden gelir, PowerShell 7'nin PSModulePath'iyle 5.1'de bulunamayabilir)
function Get-Sha256([string]$yol) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $fs = [System.IO.File]::OpenRead($yol)
  try { return ([BitConverter]::ToString($sha.ComputeHash($fs))).Replace('-', '') } finally { $fs.Dispose(); $sha.Dispose() }
}

function Read-Link([string]$yol) {
  if ($yol.EndsWith('.url')) {
    $url = (Get-Content -LiteralPath $yol | Where-Object { $_ -like 'URL=*' } | Select-Object -First 1)
    return [ordered]@{ yol = $yol; ad = (Split-Path -Leaf $yol); url = ([string]$url).Substring(4) }
  }
  # WScript.Shell kisayol yolunu ANSI'ye cevirir: Turkce harfli ad (AsilPOS ayarlar{i}.lnk) Turkce olmayan Windows'ta
  # okunamaz (bos doner). ASCII adli gecici kopyadan okunur (kisayollar.ps1 de boyle yazar)
  $gecici = Join-Path $env:TEMP ('asilpos-ci-' + [guid]::NewGuid().ToString('N') + '.lnk')
  try {
    [System.IO.File]::Copy($yol, $gecici, $true)
    $sh = New-Object -ComObject WScript.Shell
    $l = $sh.CreateShortcut($gecici)
    return [ordered]@{ yol = $yol; ad = (Split-Path -Leaf $yol); hedef = $l.TargetPath; arguman = $l.Arguments; calismaKlasoru = $l.WorkingDirectory; ikon = $l.IconLocation; pencere = $l.WindowStyle }
  } finally {
    Remove-Item -LiteralPath $gecici -Force -ErrorAction SilentlyContinue
  }
}

switch ($Islem) {
  'kisayollar' {
    $out = @()
    foreach ($ozel in @('CommonPrograms', 'CommonDesktopDirectory', 'CommonStartup')) {
      $kok = [Environment]::GetFolderPath($ozel)
      $adaylar = @()
      if ($ozel -eq 'CommonPrograms') {
        foreach ($m in @('AsilPOS', 'LafPOS')) { # eski-ad: kurulu kasanin adlari
          $d = Join-Path $kok $m
          if (Test-Path -LiteralPath $d) { $adaylar += @(Get-ChildItem -LiteralPath $d -File | ForEach-Object { $_.FullName }) }
        }
      } else {
        $adaylar = @(Get-ChildItem -LiteralPath $kok -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'AsilPOS*' -or $_.Name -like 'LafPOS*' } | ForEach-Object { $_.FullName }) # eski-ad: kurulu kasanin adlari
      }
      foreach ($y in $adaylar) {
        $k = Read-Link $y
        $k.klasor = $ozel
        $k.goreli = $y.Substring($kok.Length + 1)
        $out += , $k
      }
    }
    Json $out
  }
  'surecler' {
    $tarayici = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -match '\\LafPOS\\' -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { # eski-ad: kurulu kasanin adlari
        $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
        [ordered]@{ pid = $_.ProcessId; ad = $_.Name; komut = $_.CommandLine; oturum = $_.SessionId; baslik = $(if ($p) { $p.MainWindowTitle } else { '' }); pencere = $(if ($p) { [int64]$p.MainWindowHandle } else { 0 }) }
      })
    $bekci = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*kasa-yazici.ps1*-Bekci*' } | ForEach-Object { [ordered]@{ pid = $_.ProcessId; komut = $_.CommandLine } })
    Json ([ordered]@{ tarayici = $tarayici; bekci = $bekci })
  }
  'on' {
    Add-Type -Namespace AsilPosCi -Name On -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);'
    $h = [AsilPosCi.On]::GetForegroundWindow()
    $p = [uint32]0
    [void][AsilPosCi.On]::GetWindowThreadProcessId($h, [ref]$p)
    $sb = New-Object System.Text.StringBuilder 512
    [void][AsilPosCi.On]::GetWindowText($h, $sb, 512)
    Json ([ordered]@{ pencere = [int64]$h; pid = [int]$p; baslik = $sb.ToString(); oturum = (Get-Process -Id $PID).SessionId; etkilesimli = [Environment]::UserInteractive })
  }
  'kayit' {
    $a = 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\LafPOS'
    if (-not (Test-Path -LiteralPath $a)) { Json $null; break }
    $v = Get-ItemProperty -LiteralPath $a
    $o = [ordered]@{}
    foreach ($n in @('DisplayName', 'DisplayVersion', 'Publisher', 'DisplayIcon', 'InstallLocation', 'UninstallString', 'QuietUninstallString', 'NoModify', 'NoRepair', 'InstallDate', 'EstimatedSize')) { $o[$n] = $v.$n }
    Json $o
  }
  'gorev' {
    # Gorev Zamanlayici nesnesinden (gorev-durum gibi; dil ve konsol kod sayfasindan bagimsiz), olmazsa schtasks. Ikisi de
    # okuyamazsa null: karsilastirma (ci-kurulum.mjs compareInstalls) bunu hata sayar
    $x = $null
    try {
      $zs = New-Object -ComObject Schedule.Service
      $zs.Connect()
      $x = [string]$zs.GetFolder('\').GetTask('LafPOS Sunucu').Xml # eski-ad: gorev adi
    } catch { $x = $null }
    if (-not $x) {
      $r = Native (Join-Path $env:SystemRoot 'System32\schtasks.exe') @('/Query', '/TN', 'LafPOS Sunucu', '/XML') # eski-ad: gorev adi
      if ($r.kod -eq 0) { $x = $r.cikti }
    }
    if (-not $x) { Json $null; break }
    $x = $x -replace '<Date>[^<]*</Date>', '' -replace '<Author>[^<]*</Author>', '' -replace '<URI>[^<]*</URI>', ''
    Json $x
  }
  'gorev-durum' {
    # State: 1 kapali, 3 hazir, 4 calisiyor
    try {
      $zs = New-Object -ComObject Schedule.Service
      $zs.Connect()
      $g = $zs.GetFolder('\').GetTask('LafPOS Sunucu') # eski-ad: gorev adi
      Json ([ordered]@{ acik = [bool]$g.Enabled; durum = [int]$g.State })
    } catch {
      Json $null
    }
  }
  'sunucu' {
    $kok = (Join-Path $Klasor 'node') + '\'
    $l = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -and ([string]$_.ExecutablePath).StartsWith($kok, [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { [ordered]@{ pid = [int]$_.ProcessId; komut = [string]$_.CommandLine } })
    Json $l
  }
  'duvar' {
    $r = Native (Join-Path $env:SystemRoot 'System32\netsh.exe') @('advfirewall', 'firewall', 'show', 'rule', 'name=LafPOS Sunucu') # eski-ad: kural adi
    Json $r.cikti
  }
  'agac' {
    $kok = @(Get-ChildItem -LiteralPath $Klasor -File | Sort-Object Name | ForEach-Object { [ordered]@{ ad = $_.Name; ozet = (Get-Sha256 $_.FullName) } })
    $klasorler = @(Get-ChildItem -LiteralPath $Klasor -Directory | Sort-Object Name | ForEach-Object { $_.Name })
    $dosyalar = @()
    foreach ($d in @('app', 'node')) {
      $tam = Join-Path $Klasor $d
      if (Test-Path -LiteralPath $tam) { $dosyalar += @(Get-ChildItem -LiteralPath $tam -File -Recurse | ForEach-Object { $_.FullName.Substring($Klasor.Length + 1) }) }
    }
    Json ([ordered]@{ kok = $kok; klasorler = $klasorler; dosyalar = @($dosyalar | Sort-Object) })
  }
  'ac' {
    $sh = New-Object -ComObject WScript.Shell
    $l = $sh.CreateShortcut($Kisayol)
    $stil = 'Normal'
    if ($l.WindowStyle -eq 7) { $stil = 'Minimized' }
    $wd = $l.WorkingDirectory
    if (-not $wd) { $wd = Split-Path -Parent $l.TargetPath }
    if ($l.Arguments) {
      $p = Start-Process -FilePath $l.TargetPath -ArgumentList $l.Arguments -WorkingDirectory $wd -WindowStyle $stil -PassThru
    } else {
      $p = Start-Process -FilePath $l.TargetPath -WorkingDirectory $wd -WindowStyle $stil -PassThru
    }
    Json ([ordered]@{ pid = $p.Id; hedef = $l.TargetPath; arguman = $l.Arguments })
  }
  'kapat' {
    $re = '\\LafPOS\\' + $Profil + '(?![\w-])' # eski-ad: kurulu kasanin adlari
    if ($Duzgun) {
      # Ana surecin (--type= tasimayan) penceresine WM_CLOSE: tarayici profili "Normal" yazip kapanir
      $gonderilen = 0
      Get-CimInstance -ClassName Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -match $re -and $_.CommandLine -notmatch '--type=' } | ForEach-Object {
        $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
        if ($p -and $p.CloseMainWindow()) { $gonderilen++ }
      }
      $kalan = 0
      $son = (Get-Date).AddSeconds(30)
      while ($true) {
        $kalan = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -match $re }).Count
        if ($kalan -eq 0 -or (Get-Date) -ge $son) { break }
        Start-Sleep -Milliseconds 500
      }
      Json ([ordered]@{ gonderilen = $gonderilen; kalan = $kalan })
      break
    }
    $n = 0
    Get-CimInstance -ClassName Win32_Process -Filter "Name='chrome.exe' OR Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -match $re } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $n++ }
    Json $n
  }
  'bekci-kapat' {
    $n = 0
    Get-CimInstance -ClassName Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*kasa-yazici.ps1*' -and $_.ProcessId -ne $PID } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $n++ }
    Json $n
  }
  'esle' {
    $akis = New-Object System.IO.FileStream($Kisayol, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete))
    $esleme = [System.IO.MemoryMappedFiles.MemoryMappedFile]::CreateFromFile($akis, [NullString]::Value, 0, [System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read, $null, [System.IO.HandleInheritability]::None, $false)
    $gorunum = $esleme.CreateViewAccessor(0, 0, [System.IO.MemoryMappedFiles.MemoryMappedFileAccess]::Read)
    # Dosyanin kendisi kapanir, yalniz esleme kalir: ustune yazan paylasim hatasi degil esleme hatasi alir
    $akis.Dispose()
    [System.IO.File]::WriteAllText($Dosya, 'eslendi')
    Start-Sleep -Milliseconds $Surec
    $gorunum.Dispose()
    $esleme.Dispose()
    Json $true
  }
  'tut' {
    # Silmeye izin vermeyen acik dosya (paylasim hatasi): birakilana kadar silinemez
    $akis = New-Object System.IO.FileStream($Kisayol, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::Read)
    [System.IO.File]::WriteAllText($Dosya, 'tutuldu')
    Start-Sleep -Milliseconds $Surec
    $akis.Dispose()
    Json $true
  }
  'not-defteri' {
    $p = Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\notepad.exe') -PassThru
    Start-Sleep -Seconds 2
    Json ([ordered]@{ pid = $p.Id })
  }
  'ekran' {
    try {
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName System.Drawing
      $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
      $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
      $bmp.Save($Dosya, [System.Drawing.Imaging.ImageFormat]::Png)
      $g.Dispose()
      $bmp.Dispose()
      Json $true
    } catch {
      Json ('ekran alinamadi: ' + $_.Exception.Message)
    }
  }
  'pencere' {
    Add-Type -TypeDefinition ('using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; ' +
      'public static class AsilPosCiPencere { delegate bool Cb(IntPtr h, IntPtr l); ' +
      '[DllImport("user32.dll")] static extern bool EnumWindows(Cb c, IntPtr l); ' +
      '[DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Cb c, IntPtr l); ' +
      '[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); ' +
      '[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); ' +
      '[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, StringBuilder l, uint f, uint t, out IntPtr r); ' +
      '[DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); ' +
      'static string Oku(IntPtr h) { StringBuilder b = new StringBuilder(4096); IntPtr r; SendMessageTimeout(h, 13, (IntPtr)4096, b, 2, 2000, out r); return b.ToString(); } ' +
      'public static string[] Metinler(int surec, bool kapat) { List<string> l = new List<string>(); EnumWindows(delegate(IntPtr h, IntPtr x) { uint p; GetWindowThreadProcessId(h, out p); ' +
      'if (p != (uint)surec || !IsWindowVisible(h)) return true; l.Add(Oku(h)); EnumChildWindows(h, delegate(IntPtr c, IntPtr y) { l.Add(Oku(c)); return true; }, IntPtr.Zero); ' +
      'if (kapat) PostMessage(h, 16, IntPtr.Zero, IntPtr.Zero); return true; }, IntPtr.Zero); return l.ToArray(); } }')
    Json @([AsilPosCiPencere]::Metinler($Surec, [bool]$Duzgun) | Where-Object { $_ })
  }
  'politika' {
    $o = [ordered]@{}
    foreach ($k in @('HKLM:\SOFTWARE\Policies\Microsoft\Edge', 'HKCU:\SOFTWARE\Policies\Microsoft\Edge', 'HKLM:\SOFTWARE\Policies\Google\Chrome', 'HKCU:\SOFTWARE\Policies\Google\Chrome')) {
      if (-not (Test-Path -LiteralPath $k)) { continue }
      $d = [ordered]@{}
      $v = Get-ItemProperty -LiteralPath $k -ErrorAction SilentlyContinue
      if ($v) { foreach ($p in $v.PSObject.Properties) { if ($p.Name -notlike 'PS*') { $d[$p.Name] = [string]$p.Value } } }
      $o[$k] = $d
    }
    Json $o
  }
  'ayristir' {
    $out = @()
    foreach ($f in @(Get-ChildItem -LiteralPath $Klasor -Recurse -File -Filter '*.ps1' | Sort-Object FullName)) {
      $metin = [System.IO.File]::ReadAllText($f.FullName, [System.Text.Encoding]::UTF8)
      $tok = $null
      $err = $null
      [void][System.Management.Automation.Language.Parser]::ParseInput($metin, [ref]$tok, [ref]$err)
      $out += , ([ordered]@{ dosya = $f.FullName.Substring($Klasor.Length).TrimStart('\'); hata = @($err | ForEach-Object { [string]$_.Extent.StartLineNumber + ': ' + $_.Message }) })
    }
    Json ([ordered]@{ surum = $PSVersionTable.PSVersion.ToString(); dosyalar = $out })
  }
  'bilgisayar-dokum' {
    $pc = Join-Path $env:SystemRoot 'System32\powercfg.exe'
    $guidRe = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
    $o = [ordered]@{}
    $o.aktifPlan = ([regex]::Match((Native $pc @('/getactivescheme')).cikti, $guidRe)).Value.ToLowerInvariant()
    $o.planlar = @([regex]::Matches((Native $pc @('/list')).cikti, $guidRe) | ForEach-Object { $_.Value.ToLowerInvariant() } | Sort-Object -Unique)
    $liste = @(
      @('HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings', @('SmartActiveHoursState', 'ActiveHoursStart', 'ActiveHoursEnd')),
      @('HKLM:\SOFTWARE\Policies\Microsoft\Windows\EdgeUI', @('AllowEdgeSwipe')),
      @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\PersonalizationCSP', @('LockScreenImagePath', 'LockScreenImageUrl', 'LockScreenImageStatus')),
      @('HKCU:\Control Panel\Desktop', @('Wallpaper', 'WallpaperStyle', 'TileWallpaper', 'ScreenSaveActive')),
      @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Wallpapers', @('BackgroundType')),
      @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Serialize', @('StartupDelayInMSec', 'WaitForIdleState')),
      @('HKCU:\Software\Microsoft\Windows\CurrentVersion\PushNotifications', @('ToastEnabled')),
      @('HKCU:\Software\Microsoft\Windows\CurrentVersion\UserProfileEngagement', @('ScoobeSystemSettingEnabled')),
      @('HKCU:\Software\Microsoft\TabletTip\1.7', @('EnableDesktopModeAutoInvoke', 'TouchKeyboardTapInvoke'))
    )
    $k = [ordered]@{}
    foreach ($x in $liste) {
      foreach ($ad in $x[1]) {
        $v = 'yok'
        if (Test-Path -LiteralPath $x[0]) {
          $it = Get-Item -LiteralPath $x[0]
          if ($it.GetValueNames() -contains $ad) { $v = [string]$it.GetValueKind($ad) + ':' + [string]$it.GetValue($ad, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) }
        }
        $k[$x[0] + '\' + $ad] = $v
      }
    }
    $o.kayit = $k
    $ag = [ordered]@{}
    try {
      foreach ($n in @(Get-NetAdapter -Physical -ErrorAction Stop)) { $ag[[string]$n.Name] = [string](Get-NetAdapterPowerManagement -Name $n.Name -ErrorAction SilentlyContinue).AllowComputerToTurnOffDevice }
    } catch { $ag['hata'] = $_.Exception.Message }
    $o.ag = $ag
    Json $o
  }
  'guc-plan' {
    $pc = Join-Path $env:SystemRoot 'System32\powercfg.exe'
    $m = [regex]::Match((Native $pc @('/getactivescheme')).cikti, '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\s*\((.*)\)')
    $guid = $m.Groups[1].Value.ToLowerInvariant()
    $ac = [ordered]@{}
    foreach ($a in @(@('SUB_VIDEO', 'VIDEOIDLE'), @('SUB_SLEEP', 'STANDBYIDLE'), @('SUB_SLEEP', 'HIBERNATEIDLE'), @('SUB_DISK', 'DISKIDLE'))) {
      $q = Native $pc @('/query', $guid, $a[0], $a[1])
      $h = [regex]::Matches([string]$q.cikti, '0x([0-9a-fA-F]{8})')
      if ($q.kod -eq 0 -and $h.Count -ge 2) { $ac[$a[1]] = [Convert]::ToInt64($h[$h.Count - 2].Groups[1].Value, 16) } else { $ac[$a[1]] = $null }
    }
    Json ([ordered]@{ guid = $guid; ad = $m.Groups[2].Value.Trim(); ac = $ac })
  }
  default { throw ('bilinmeyen islem: ' + $Islem) }
}
