# AsilPOS siteden kurulum: AsilPOS-Kur.cmd'nin PowerShell gövdesi (Windows PowerShell 5.1). Bu dosya tek başına
# çalışmaz: web-kurucu.mjs onu .cmd başlığının ardına koyar, üç yer tutucunun ($Gomulu, $Dosyalar ve $OnarimBetigi)
# yerine derlemenin değerlerini yazar. Kanal derlemesi (kanal.mjs) çıktıyı dist/web/guncelleme/AsilPOS-Kur.cmd'ye yazar.
#
# Kurulum dosyasıyla (asilpos.nsi) aynı programı kurar: aynı klasörler, görev, güvenlik duvarı, kısayollar (aynı listeden
# aynı betikle: app\kurulum-yenile.mjs kisayollar), Uygulamalar kaydı ve güncelleme kanalı. Farkı yalnız kaynağı (bu dosya
# programı internetten indirir, kurulum dosyası içinde taşır) ve kaldırıcısı (LafPOS-Kaldir.ps1, kurulum dosyasında
# Kaldir.exe). Testi tests/web-kurucu.test.ts ve tests/masaustu-programi.test.ts; gerçek Windows'ta CI (ci-kurulum.mjs).
#
# Ne yapar: yönetici izni ister; aynı anda tek kurulum çalışır; güncelleme kanalının surum.json'unu okur (okunamazsa
# dosyaya gömülü derlemeyi kullanır); kurulu sürüm daha yeniyse kurmaz; Node'u nodejs.org'dan, better-sqlite3'ün Windows
# ikilisini GitHub'dan, uygulama yükünü kanaldan indirir ve üçünü de SHA-256 ile doğrular; çalışan sunucuyu durdurur
# (görev ve kurulum klasöründeki Node süreçleri), veritabanının kopyasını alır, Program Files\LafPOS'u kurar (yer
# değiştirme olmazsa eski sürüm geri gelir ve sunucusu yeniden açılır), "LafPOS Sunucu" görevini, güvenlik duvarı
# iznini, kısayolları, güç ayarlarını ve Uygulamalar listesindeki kaydı yazar, sunucuyu başlatır. Yeniden çalıştırmak
# onarır ya da son sürüme günceller; veriler (C:\ProgramData\LafPOS) ve ayarlar kalır. Anahtar ya da parola taşımaz.
#
# PowerShell 5.1 ile uyumlu kalır (tests/web-kurucu.test.ts denetler): boş birleştirme, üçlü koşul ve zincir işleçleri yok.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# Konsol UTF-8'e (65001) geçer, Türkçe iletiler bozulmaz. Özgün kod sayfası saklanır: dış komutlar (schtasks, netsh)
# onunla çalışır (Calistir). Bazı Windows komutları 65001'de hata koduyla dönebilir; sahibin kasasında görev sorgusu
# çalışan görevi bulamadı ve sunucu durdurulmadan yer değiştirme denendi (28 Kasım 2026)
$OzgunKodlama = $null
try { $OzgunKodlama = [Console]::OutputEncoding } catch { }
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
try { $Host.UI.RawUI.WindowTitle = 'AsilPOS kurulumu' } catch { }

$Kaynak = $env:ASILPOS_KUR
$Kanal = @('https://lafpos.laffogato.net/guncelleme/', 'https://lafpos.vercel.app/guncelleme/')
# Yalnız CI denemesi (ci-kurulum.mjs): kanal bu bilgisayardaki yerel sunucudan okunur (başka adres kabul edilmez) ve
# kurulum soru sormadan biter (gün açıksa kurmaz, sonda Enter beklemez, kasa ekranını açmaz)
if ([string]$env:ASILPOS_KUR_KANAL -match '^http://127\.0\.0\.1:[0-9]{2,5}/[A-Za-z0-9/_-]*/$') { $Kanal = @([string]$env:ASILPOS_KUR_KANAL) }
$Sessiz = ([string]$env:ASILPOS_KUR_SESSIZ -eq '1')
$Gorev = 'LafPOS Sunucu'
$Port = 4000
$Gomulu = __GOMULU__
$Dosyalar = __DOSYALAR__
# Kurulum onarım betiği (KK1, kurulum-onarim.ps1; base64): görev kapalıyken kurulum yarıda kesilirse açılışta sunucuyu
# geri açar. Kurulum süresince kurulum klasöründe durur
$OnarimBetigi = __ONARIM__
$OnarimGorevi = 'AsilPOS Kurulum Onarimi'
# Şubenin kurulum kodu: ladmin (Ayarlar › Şubeler) şubeye özel indirmede bu iki satırı doldurur (docs/03-ENTEGRASYON.md
# "Şube kurulumu"). Kod tek kullanımlıktır; kasa ilk açılışta onunla ladmin'den şubesini ve bağlantı bilgilerini alır.
# Kanaldaki genel kurucuda ikisi de boştur
$KurulumAdresi = ''
$KurulumKodu = ''

$Sys = Join-Path $env:SystemRoot 'System32'
$ProgramKlasoru = $env:ProgramW6432
if (-not $ProgramKlasoru) { $ProgramKlasoru = $env:ProgramFiles }
# Klasörler ad değişikliğinden (26 Kasım 2026) önceki adla kalır: kurulu kasa, görev ve güncelleyici bunları bilir
$Kur = Join-Path $ProgramKlasoru 'LafPOS' # eski-ad
$Veri = Join-Path $env:ProgramData 'LafPOS' # eski-ad
$Gecici = Join-Path $Kur 'kurulum.gecici'
$SunucuDurdu = $false
$GorevVardi = $false

# İletilerin dili (26 Aralık 2026): kurulu kasada (app\ ya da veri klasörü duruyor) kasanın dili. Bekçi onu app\dil.txt'ye
# yazar, sunucu veri klasöründe guncelleme\profil.json'a (yalnız yöneticiler okur); ikisi de yoksa, okunamazsa ya da eskiyse
# Türkçe, bugünkü gibi. Hiç kurulmamış bilgisayarda Windows'un görüntü dili: Türkçe değilse İngilizce. Yeni soru ve istek yok
function KasaDili {
  try {
    if ((Test-Path -LiteralPath (Join-Path $Kur 'app')) -or (Test-Path -LiteralPath $Veri)) {
      $dosya = Join-Path $Kur 'app\dil.txt'
      if ([IO.File]::Exists($dosya) -and [IO.File]::ReadAllText($dosya).Trim() -eq 'en') { return 'en' }
      $dosya = Join-Path $Veri 'guncelleme\profil.json'
      if ([IO.File]::Exists($dosya) -and [string]([IO.File]::ReadAllText($dosya) | ConvertFrom-Json).dil -eq 'en') { return 'en' }
      return 'tr'
    }
    if ([Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -ne 'tr') { return 'en' }
  } catch { }
  return 'tr'
}
$Dil = KasaDili
function Metin([string]$Tr, [string]$En) {
  if ($Dil -eq 'en') { return $En }
  return $Tr
}
if ($Dil -eq 'en') { try { $Host.UI.RawUI.WindowTitle = 'AsilPOS setup' } catch { } }

# Program klasörü değiştirilemeyince (bir program app\ ya da node\ klasörünü tutuyor) söylenen: ne oldu, ne yapılır
$KullanimdaIletisi = (Metin 'Program dosyaları kullanımda olduğu için değiştirilemedi; eski sürüm çalışıyor. En kolayı: Yönetim > Ayarlar ve yedek > Sürüm ve güncelleme > Şimdi güncelle. Ya da bilgisayarı yeniden başlatıp bu dosyayı yeniden çalıştırın.' 'The program files are in use and couldn''t be replaced; the old version is running. The easiest way: Admin > Settings and backup > Version and updates > Update now. Or restart the computer and run this file again.')

function Adim([string]$Metin) {
  Write-Host ''
  Write-Host ('> ' + $Metin) -ForegroundColor Cyan
}

# Hata ve uyarıda pencere Enter'a dek açık kalır (ileti okunsun)
function Bekle {
  if ($Sessiz) { return }
  Write-Host ''
  try { [void](Read-Host (Metin 'Pencereyi kapatmak için Enter tuşuna basın' 'Press Enter to close this window')) } catch { }
}

# Başarıda pencere birkaç saniye sonra kendiliğinden kapanır
function KendiligindenKapan([int]$Saniye) {
  if ($Sessiz) { return }
  Write-Host ''
  Write-Host ((Metin 'Bu pencere ' 'This window closes by itself in ') + $Saniye + (Metin ' saniye sonra kendiliğinden kapanır.' ' seconds.'))
  Start-Sleep -Seconds $Saniye
}

# Dış komut; sonuç çıkış kodu. Çağrı süresince konsol özgün kod sayfasına döner (yukarıda): komutun başarısı konsolun
# UTF-8'ine bağlı kalmasın
function Calistir([string]$Exe, [string[]]$Arg) {
  $eski = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $kod = 1
  $dondu = $false
  if ($null -ne $OzgunKodlama) {
    try { [Console]::OutputEncoding = $OzgunKodlama; $dondu = $true } catch { }
  }
  try {
    & $Exe @Arg 2>&1 | Out-Null
    $kod = $LASTEXITCODE
  } catch {
    $kod = 1
  } finally {
    if ($dondu) { try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { } }
  }
  $ErrorActionPreference = $eski
  return $kod
}

function Sil([string]$Yol) {
  for ($i = 0; $i -lt 20; $i++) {
    if (-not (Test-Path -LiteralPath $Yol)) { return }
    try { Remove-Item -LiteralPath $Yol -Recurse -Force } catch { Start-Sleep -Milliseconds 500 }
  }
  if (Test-Path -LiteralPath $Yol) { throw ($Yol + (Metin ' silinemedi (bir program kullanıyor olabilir)' ' couldn''t be deleted (a program may be using it)')) }
}

# Klasörün adını değiştirir (aynı sürücüde taşıma). Sunucu yeni durdu: Windows ya da virüs taraması dosyayı bir an
# tutabilir, 10 sn'ye kadar yeniden denenir (20 x 500 ms; asilpos.nsi Tasi ve guncelle.mjs de yeniden dener). Hedef
# varsa taşınmaz: Move-Item klasörü onun içine koyardı
function Tasi([string]$Nereden, [string]$Nereye) {
  if (Test-Path -LiteralPath $Nereye) { throw ($Nereye + (Metin ' zaten var' ' already exists')) }
  for ($i = 1; $i -le 20; $i++) {
    try {
      Move-Item -LiteralPath $Nereden -Destination $Nereye -ErrorAction Stop
      return
    } catch {
      if ($i -ge 20) { throw }
      Start-Sleep -Milliseconds 500
    }
  }
}

# Kurulum klasöründeki Node'dan çalışan süreçler: sunucu bekçisi, sunucu, güncellemenin deneme açılışı (node.yeni).
# Göreve bakılmaz: görev bulunamasa ya da durdurulamasa da çalışan sunucunun çalışma klasörü app\'tir, klasörü tutar
function KurulumSurecleri {
  $nodeKoku = (Join-Path $Kur 'node') + '\'
  $yeniKoku = (Join-Path $Kur 'node.yeni') + '\'
  try {
    return @(Get-CimInstance -ClassName Win32_Process -Filter "Name='node.exe'" -OperationTimeoutSec 15 | Where-Object {
        $yol = [string]$_.ExecutablePath
        $yol -and ($yol.StartsWith($nodeKoku, [StringComparison]::OrdinalIgnoreCase) -or $yol.StartsWith($yeniKoku, [StringComparison]::OrdinalIgnoreCase))
      })
  } catch {
    return @()
  }
}

# Kurulum klasöründeki Node süreçlerini durdurur; bekçi (komut satırında bekci.mjs) önce, yoksa durdurulan sunucuyu bir
# saniyede yeniden açar. Hiçbiri kalmayana dek en çok 20 sn. Sonuç: durdurulan süreç sayısı (0: çalışan yoktu)
function SurecleriDurdur {
  $durdurulan = 0
  $bitis = (Get-Date).AddSeconds(20)
  while ($true) {
    $kalan = @(KurulumSurecleri)
    if ($kalan.Count -eq 0 -or (Get-Date) -gt $bitis) { return $durdurulan }
    $bekciler = @($kalan | Where-Object { [string]$_.CommandLine -match 'bekci\.mjs' })
    $digerleri = @($kalan | Where-Object { [string]$_.CommandLine -notmatch 'bekci\.mjs' })
    foreach ($p in ($bekciler + $digerleri)) {
      try {
        Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop
      } catch {
        [void](Calistir (Join-Path $Sys 'taskkill.exe') @('/F', '/PID', [string]$p.ProcessId))
      }
      $durdurulan++
    }
    Start-Sleep -Milliseconds 500
  }
}

# Kurulum yarıda kalırsa sunucu yeniden açılır: kafe sunucusuz kalmasın. Görev vardıysa yeniden açılıp çalıştırılır.
# Görev yoktu (ya da kapatılamadı) ama kurulum klasöründen çalışan sunucu durdurulduysa önce görev denenir; sunucu
# gelmezse başlatıcı görevin komutuyla bu pencereden bağımsız açılır. Döner: sunucu görevi açık mı (kapatılmadıysa da
# $true); açılamadıysa onarım görevi kalır (KK1)
function SunucuyuGeriAc {
  if (-not $SunucuDurdu) { return $true }
  $acildi = $true
  $schtasks = Join-Path $Sys 'schtasks.exe'
  if ($GorevVardi) {
    $acildi = ((Calistir $schtasks @('/Change', '/TN', $Gorev, '/ENABLE')) -eq 0)
    [void](Calistir $schtasks @('/Run', '/TN', $Gorev))
  } else {
    [void](Calistir $schtasks @('/Run', '/TN', $Gorev))
    $calisiyor = $false
    for ($i = 0; $i -lt 20 -and -not $calisiyor; $i++) {
      Start-Sleep -Milliseconds 500
      $calisiyor = (@(KurulumSurecleri).Count -gt 0)
    }
    $baslatici = Join-Path $Kur 'baslat.cmd'
    if (-not $calisiyor -and (Test-Path -LiteralPath $baslatici)) {
      try { Start-Process -FilePath (Join-Path $Sys 'cmd.exe') -ArgumentList ('/d /c ""' + $baslatici + '""') -WorkingDirectory $Kur -WindowStyle Hidden } catch { }
    }
  }
  Write-Host (Metin 'AsilPOS sunucusu yeniden başlatıldı.' 'The AsilPOS server was restarted.') -ForegroundColor Yellow
  return $acildi
}

# Onarım görevi (KK1; asilpos.nsi OnarimKur ile aynı): sunucu görevi kapatılmadan önce kurulur. Kurulum elektrik
# kesintisinde, bilgisayar kapanınca ya da pencere kapatılınca yarıda kalırsa görev kapalı kalırdı, açılışta sunucu
# başlamazdı; bu görev açılışta ve oturum açılınca SYSTEM olarak kurulum-onarim.ps1'i çalıştırır: yer değiştirme yarıda kaldıysa eski
# sürümü geri koyar, sunucu görevini açar, kendini siler. Betik program klasöründe (yalnız yöneticiler yazabilir).
# Kurulamazsa kurulum yine sürer (bugünkü gibi)
function OnarimKur {
  # İlk kurulum: açılışta açılacak sunucu görevi de yok
  if ($IlkKurulum) { return }
  $schtasks = Join-Path $Sys 'schtasks.exe'
  try {
    $betik = Join-Path $Kur 'kurulum-onarim.ps1'
    [IO.File]::WriteAllBytes($betik, [Convert]::FromBase64String($OnarimBetigi))
    $ps = Join-Path $Sys 'WindowsPowerShell\v1.0\powershell.exe'
    $xml = @(
      '<?xml version="1.0" encoding="UTF-16"?>'
      '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">'
      '  <RegistrationInfo><Description>AsilPOS kurulum onarımı: kurulum yarıda kesildiyse açılışta sunucuyu geri açar, sonra kendini siler</Description></RegistrationInfo>'
      '  <Triggers><BootTrigger><Enabled>true</Enabled></BootTrigger><LogonTrigger><Enabled>true</Enabled></LogonTrigger></Triggers>'
      '  <Principals><Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>'
      '  <Settings>'
      '    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>'
      '    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>'
      '    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>'
      '    <AllowHardTerminate>true</AllowHardTerminate>'
      '    <StartWhenAvailable>true</StartWhenAvailable>'
      '    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>'
      '    <AllowStartOnDemand>true</AllowStartOnDemand>'
      '    <Enabled>true</Enabled>'
      '    <Hidden>false</Hidden>'
      '    <ExecutionTimeLimit>PT10M</ExecutionTimeLimit>'
      '  </Settings>'
      '  <Actions Context="Author"><Exec>'
      ('    <Command>' + $ps + '</Command>')
      ('    <Arguments>-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $betik + '"</Arguments>')
      ('    <WorkingDirectory>' + $Kur + '</WorkingDirectory>')
      '  </Exec></Actions>'
      '</Task>'
    ) -join "`r`n"
    $xmlYol = Join-Path $env:TEMP 'asilpos-onarim.xml'
    [IO.File]::WriteAllText($xmlYol, $xml, [Text.Encoding]::Unicode)
    $kod = Calistir $schtasks @('/Create', '/TN', $OnarimGorevi, '/XML', $xmlYol, '/RU', 'SYSTEM', '/F')
    Remove-Item -LiteralPath $xmlYol -Force -ErrorAction SilentlyContinue
    if ($kod -ne 0) { Write-Host ((Metin '  Onarım görevi kurulamadı (kod ' '  The repair task couldn''t be created (code ') + $kod + (Metin '); kurulum sürüyor.' '); the setup continues.')) -ForegroundColor Yellow }
  } catch {
    Write-Host ((Metin '  Onarım görevi kurulamadı; kurulum sürüyor. ' '  The repair task couldn''t be created; the setup continues. ') + $_.Exception.Message) -ForegroundColor Yellow
  }
}

# Kurulum bitti (başarıyla ya da geri alınarak): onarım görevi ve betiği kalkar. Görev yoksa bir şey yapmaz
# Yalnız Windows CI (ci-kurulum.mjs F5c): sessiz kurulumda onarım görevi sonda silinmez; deneme kurulumun gerçek görevini
# (XML, tetikler, SYSTEM) sorgular ve onunla yarıda kesilen kurulumu onarır
$OnarimKalsin = $Sessiz -and ([string]$env:ASILPOS_KUR_ONARIM_KALSIN -eq '1')

function OnarimSil {
  if ($OnarimKalsin) { return }
  $schtasks = Join-Path $Sys 'schtasks.exe'
  [void](Calistir $schtasks @('/Delete', '/TN', $OnarimGorevi, '/F'))
  Remove-Item -LiteralPath (Join-Path $Kur 'kurulum-onarim.ps1') -Force -ErrorAction SilentlyContinue
}

function Dur([string]$Metin) {
  Write-Host ''
  Write-Host $Metin -ForegroundColor Red
  Bekle
  exit 1
}

# ─── Yönetici izni ───────────────────────────────────────────────────────────

$kimlik = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $kimlik.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host (Metin 'AsilPOS yönetici izniyle kurulur. Windows "değişiklik yapmasına izin verilsin mi" diye soracak: Evet deyin.' 'AsilPOS is installed with administrator permission. Windows will ask whether to allow this app to make changes: choose Yes.')
  if (-not $Kaynak -or $Sessiz) { Dur (Metin 'Kurulum dosyası bulunamadı. AsilPOS-Kur.cmd dosyasına çift tıklayarak çalıştırın.' 'The setup file wasn''t found. Double-click AsilPOS-Kur.cmd to run it.') }
  try { Unblock-File -LiteralPath $Kaynak } catch { }
  try {
    Start-Process -FilePath $Kaynak -Verb RunAs | Out-Null
  } catch {
    Dur (Metin 'İzin verilmedi; kurulum yapılmadı. Dosyayı yeniden çalıştırıp Evet deyin.' 'Permission wasn''t given; nothing was installed. Run the file again and choose Yes.')
  }
  exit 0
}

# Aynı anda tek kurulum: ikisi de kurulum.gecici'yi baştan siler ve aynı klasörleri taşır. Kilit süreç bitince bırakılır;
# kilit hiç kurulamazsa (Windows izin vermedi) kurulum kilitsiz sürer
$kilitBende = $true
try {
  $Kilit = New-Object System.Threading.Mutex($false, 'Global\AsilPOS-Kurulum')
  try { $kilitBende = $Kilit.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $kilitBende = $true }
} catch { }
if (-not $kilitBende) {
  Dur (Metin 'Bu bilgisayarda başka bir AsilPOS kurulumu sürüyor; bu pencere bir şey değiştirmedi. O bitince gerekirse bu dosyayı yeniden çalıştırın.' 'Another AsilPOS setup is running on this computer; this window didn''t change anything. When it finishes, run this file again if needed.')
}

Write-Host (Metin 'AsilPOS kurulumu' 'AsilPOS setup') -ForegroundColor Green
Write-Host (Metin 'Program indirilip doğrulanacak ve bu bilgisayara kurulacak. İnternet hızına göre birkaç dakika sürer.' 'The program will be downloaded, checked and installed on this computer. This takes a few minutes, depending on your internet speed.')
Write-Host (Metin 'Verileriniz ve ayarlarınız (C:\ProgramData\LafPOS) korunur.' 'Your data and settings (C:\ProgramData\LafPOS) are kept.')

if ((-not [Environment]::Is64BitOperatingSystem) -or ([Environment]::OSVersion.Version.Major -lt 10)) {
  Dur (Metin 'AsilPOS 64 bit Windows 10 ya da 11 ister.' 'AsilPOS needs 64-bit Windows 10 or 11.')
}
if (-not [Environment]::Is64BitProcess) {
  Dur (Metin 'Kurulum 64 bit PowerShell ister. AsilPOS-Kur.cmd dosyasına Gezgin''den çift tıklayarak çalıştırın.' 'The setup needs 64-bit PowerShell. Double-click AsilPOS-Kur.cmd in File Explorer to run it.')
}
$Tar = Join-Path $Sys 'tar.exe'
if (-not (Test-Path -LiteralPath $Tar)) { Dur (Metin 'Windows güncel değil (tar.exe yok). Windows Update ile güncelleyip yeniden deneyin.' 'Windows isn''t up to date (tar.exe is missing). Update it with Windows Update and try again.') }

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# ─── Hangi sürüm ─────────────────────────────────────────────────────────────

# surum.json, güncelleyicinin (guncelle.mjs parseManifest) kurallarıyla
function GecerliSurum($m) {
  if ($null -eq $m) { return $false }
  if ([string]$m.v -ne '1') { return $false }
  $b = [string]$m.build
  if ($b -notmatch '^\d{10,11}$') { return $false }
  if ([string]$m.version -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}$') { return $false }
  if ([string]$m.app.file -ne ('lafpos-app-' + $b + '.zip')) { return $false }
  if ([string]$m.app.sha256 -notmatch '^[0-9a-f]{64}$') { return $false }
  if ([string]$m.app.size -notmatch '^\d{1,9}$') { return $false }
  if ([string]$m.node.version -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}$') { return $false }
  if ([string]$m.node.abi -notmatch '^\d{2,4}$') { return $false }
  if ([string]$m.node.sha256 -notmatch '^[0-9a-f]{64}$') { return $false }
  if ([string]$m.sqlite.version -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}$') { return $false }
  if ([string]$m.sqlite.sha256 -notmatch '^[0-9a-f]{64}$') { return $false }
  return $true
}

Adim (Metin 'Son sürüm soruluyor' 'Checking for the latest version')
$Surum = $null
foreach ($taban in $Kanal) {
  try {
    $m = Invoke-RestMethod -UseBasicParsing -Uri ($taban + 'surum.json') -TimeoutSec 30 -Headers @{ 'Cache-Control' = 'no-cache' }
    if (GecerliSurum $m) {
      $Surum = @{
        taban = $taban; build = [string]$m.build; version = [string]$m.version
        appFile = [string]$m.app.file; appSha = [string]$m.app.sha256; appSize = [long]$m.app.size
        nodeVersion = [string]$m.node.version; nodeAbi = [string]$m.node.abi; nodeSha = [string]$m.node.sha256
        sqliteVersion = [string]$m.sqlite.version; sqliteSha = [string]$m.sqlite.sha256
        # Derlemenin bildiği menü kipleri (MO-51a); alan yoksa hiçbiri
        menuKipleri = (',' + ((@($m.menuKipleri) | Where-Object { $_ -is [string] }) -join ',') + ',')
        # Kip yetenek seviyesi (alan yoksa 0)
        menuKipSeviyesi = $(if ([string]$m.menuKipSeviyesi -match '^[1-9][0-9]{0,5}$') { [int]$m.menuKipSeviyesi } else { 0 })
        # Profil yetenek seviyesi (KP-4; alan yoksa 0)
        profilSeviyesi = $(if ([string]$m.profilSeviyesi -match '^[1-9][0-9]{0,5}$') { [int]$m.profilSeviyesi } else { 0 })
      }
      break
    }
  } catch { }
}
if ($null -eq $Surum) {
  Write-Host (Metin '  Güncelleme kanalı okunamadı; bu dosyanın sürümü kurulacak.' '  The update channel couldn''t be read; the version in this file will be installed.') -ForegroundColor Yellow
  $Surum = $Gomulu.Clone()
  $Surum.taban = $Kanal[0]
}
Write-Host ('  AsilPOS ' + $Surum.version + (Metin ' (derleme ' ' (build ') + $Surum.build + ')')

# Sürüm geri düşmez: kurulu derleme (app\package.json; güncelleyici de oradan okur, guncelle.mjs readInstalled) bundan
# yeniyse kurulmaz. Eski bir kurulum dosyası ya da kanal okunamayınca gömülü sürüm yeni kasayı eskisiyle değiştirmesin
function KuruluDerleme {
  try {
    $p = Get-Content -LiteralPath (Join-Path $Kur 'app\package.json') -Raw | ConvertFrom-Json
    if ([string]$p.build -match '^\d{10,11}$') { return [long]$p.build }
  } catch { }
  return [long]0
}
$kuruluDerleme = KuruluDerleme
if ($kuruluDerleme -gt [long]$Surum.build) {
  Write-Host ''
  Write-Host ((Metin 'Bu bilgisayarda daha yeni bir AsilPOS kurulu (derleme ' 'This computer already has a newer AsilPOS (build ') + $kuruluDerleme + (Metin '); bu dosyadaki sürüm kurulmadı.' '); the version in this file wasn''t installed.')) -ForegroundColor Green
  Write-Host (Metin 'Bir şey yapmanız gerekmez. Yeni sürümler kendiliğinden gelir: Yönetim > Ayarlar ve yedek > Sürüm ve güncelleme.' 'You don''t need to do anything. New versions arrive by themselves: Admin > Settings and backup > Version and updates.')
  KendiligindenKapan 10
  exit 0
}

# Menünün kaynağı (MO-51a): kasa menüyü Asil yönetim panelinden alıyorsa (veri klasöründe guncelleme\menu-kipi.json;
# sunucu yazar, kip ve gün kapanınca uygulanacak kip, kurulu sürümün kip seviyesi) o kipi bilmeyen ya da seviyesi
# kayıttakinden düşük sürüm kurulmaz (güncelleyicinin kuralı, guncelle.mjs readMenuKipi). Kip `site` iken ya da dosya
# yoksa (okunamazsa) bugünkü gibi kurulur
function MenuKipiEngeli {
  try {
    $k = Get-Content -LiteralPath (Join-Path $Veri 'guncelleme\menu-kipi.json') -Raw | ConvertFrom-Json
    $v = 0
    if ([string]$k.seviye -match '^[1-9][0-9]{0,5}$') { $v = [int]$k.seviye }
    foreach ($x in @($k.kip, $k.bekleyen)) {
      $s = [string]$x
      if ($s -match '^[a-z][a-z0-9-]{0,19}$' -and $s -ne 'site' -and (([string]$Surum.menuKipleri).IndexOf(',' + $s + ',') -lt 0 -or $v -gt [int]$Surum.menuKipSeviyesi)) { return $s }
    }
  } catch { }
  return $null
}
if (MenuKipiEngeli) {
  Dur ((Metin 'Bu kasa menüyü Asil yönetim panelinden alıyor; AsilPOS ' 'This till gets its product list from the Asil admin panel; AsilPOS ') + $Surum.version + (Metin ' bunu bilmiyor. Menü bozulmasın diye kurulmadı, kurulu sürüm çalışmaya devam ediyor. Daha yeni bir sürüm çıkınca yeniden deneyin.' ' can''t do that. It wasn''t installed, so the list stays correct, and the installed version keeps running. Try again when a newer version is out.'))
}

# Şube profili (KP-4, profil seviyesi): profili varsayılan olmayan kasada (veri klasöründe guncelleme\profil.json; sunucu
# yazar, kurulu sürümün profil seviyesi) seviyesi kayıttakinden düşük sürüm kurulmaz (güncelleyicinin kuralı, guncelle.mjs
# readProfil). Profil varsayılansa dosya yoktur (okunamazsa da) ve bugünkü gibi kurulur
function ProfilEngeli {
  try {
    $p = Get-Content -LiteralPath (Join-Path $Veri 'guncelleme\profil.json') -Raw | ConvertFrom-Json
    if ([string]$p.seviye -match '^[1-9][0-9]{0,5}$' -and [int]$p.seviye -gt [int]$Surum.profilSeviyesi) { return $true }
  } catch { }
  return $false
}
if (ProfilEngeli) {
  Dur ((Metin 'Bu kasanın şube profili (ülke, para birimi, vergi) var; AsilPOS ' 'This till has a branch profile (country, currency, tax); AsilPOS ') + $Surum.version + (Metin ' onu bilmiyor. Tutarlar ve vergi yanlış görünmesin diye kurulmadı, kurulu sürüm çalışmaya devam ediyor. Daha yeni bir sürüm çıkınca yeniden deneyin.' ' doesn''t support it. It wasn''t installed, so amounts and tax stay correct, and the installed version keeps running. Try again when a newer version is out.'))
}

# ─── İndir ve doğrula ────────────────────────────────────────────────────────

function Indir([string]$Url, [string]$Hedef, [string]$Sha, [string]$Ad) {
  for ($i = 1; $i -le 3; $i++) {
    try {
      Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Hedef -TimeoutSec 900
      $h = (Get-FileHash -LiteralPath $Hedef -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($h -eq $Sha) {
        Write-Host ('  ' + $Ad + (Metin ': doğrulandı' ': verified')) -ForegroundColor Green
        return
      }
      Write-Host ('  ' + $Ad + (Metin ': SHA-256 özeti tutmadı, yeniden indiriliyor' ': the SHA-256 checksum doesn''t match, downloading again')) -ForegroundColor Yellow
    } catch {
      Write-Host ('  ' + $Ad + (Metin ' indirilemedi: ' ' couldn''t be downloaded: ') + $_.Exception.Message) -ForegroundColor Yellow
    }
    if (Test-Path -LiteralPath $Hedef) { Remove-Item -LiteralPath $Hedef -Force }
    Start-Sleep -Seconds (5 * $i)
  }
  throw ($Ad + (Metin ' indirilemedi ya da doğrulanamadı. İnternet bağlantısını kontrol edip dosyayı yeniden çalıştırın.' ' couldn''t be downloaded or verified. Check the internet connection and run the file again.'))
}

# Kasa bilgisayarı modu yalnız daha önce kurulu olmayan bilgisayarda açık başlar: program klasörü henüz yoksa ilk kurulum
# (asilpos.nsi ile aynı kural). Üstüne kurulum ve onarım ilk kurulum sayılmaz
$IlkKurulum = -not (Test-Path -LiteralPath $Kur)
try {
  if (-not (Test-Path -LiteralPath $Kur)) { New-Item -ItemType Directory -Path $Kur | Out-Null }
  Sil $Gecici
  $indirilen = Join-Path $Gecici 'indirilen'
  New-Item -ItemType Directory -Path $indirilen | Out-Null

  Adim (Metin 'İndiriliyor (Node, veritabanı modülü, AsilPOS)' 'Downloading (Node, database module, AsilPOS)')
  $nodeZip = Join-Path $indirilen ('node-v' + $Surum.nodeVersion + '-win-x64.zip')
  Indir ('https://nodejs.org/dist/v' + $Surum.nodeVersion + '/node-v' + $Surum.nodeVersion + '-win-x64.zip') $nodeZip $Surum.nodeSha ('Node ' + $Surum.nodeVersion)
  $sqliteAd = 'better-sqlite3-v' + $Surum.sqliteVersion + '-node-v' + $Surum.nodeAbi + '-win32-x64.tar.gz'
  $sqliteTgz = Join-Path $indirilen $sqliteAd
  Indir ('https://github.com/WiseLibs/better-sqlite3/releases/download/v' + $Surum.sqliteVersion + '/' + $sqliteAd) $sqliteTgz $Surum.sqliteSha ('better-sqlite3 ' + $Surum.sqliteVersion)
  $appZip = Join-Path $indirilen $Surum.appFile
  Indir ($Surum.taban + $Surum.appFile) $appZip $Surum.appSha ('AsilPOS ' + $Surum.version)
  if ((Get-Item -LiteralPath $appZip).Length -ne $Surum.appSize) { throw (Metin 'AsilPOS yükünün boyu surum.json''dakiyle aynı değil' 'The size of the AsilPOS package doesn''t match surum.json') }

  Adim (Metin 'Dosyalar hazırlanıyor' 'Preparing the files')
  $yeniApp = Join-Path $Gecici 'app'
  [IO.Compression.ZipFile]::ExtractToDirectory($appZip, $yeniApp)
  $paket = Get-Content -LiteralPath (Join-Path $yeniApp 'package.json') -Raw | ConvertFrom-Json
  if ([string]$paket.build -ne $Surum.build) { throw (Metin 'AsilPOS yükünün derleme numarası beklenenle aynı değil' 'The build number of the AsilPOS package isn''t the expected one') }
  $sqliteKlasoru = Join-Path $yeniApp 'node_modules\better-sqlite3'
  if ((Calistir $Tar @('-xzf', $sqliteTgz, '-C', $sqliteKlasoru)) -ne 0) { throw (Metin 'better-sqlite3 açılamadı' 'better-sqlite3 couldn''t be unpacked') }
  if (-not (Test-Path -LiteralPath (Join-Path $sqliteKlasoru 'build\Release\better_sqlite3.node'))) { throw (Metin 'better-sqlite3 ikilisi pakette yok' 'The better-sqlite3 binary is missing from the package') }
  $yeniNode = Join-Path $Gecici 'node'
  New-Item -ItemType Directory -Path $yeniNode | Out-Null
  $zip = [IO.Compression.ZipFile]::OpenRead($nodeZip)
  try {
    foreach ($ad in @('node.exe', 'LICENSE')) {
      $kayit = $zip.GetEntry('node-v' + $Surum.nodeVersion + '-win-x64/' + $ad)
      if ($null -eq $kayit) { throw ((Metin 'Node arşivinde ' 'The Node archive has no ') + $ad + (Metin ' yok' '')) }
      [IO.Compression.ZipFileExtensions]::ExtractToFile($kayit, (Join-Path $yeniNode $ad), $true)
    }
  } finally {
    $zip.Dispose()
  }
  $kabuk = Join-Path $Gecici 'kabuk'
  New-Item -ItemType Directory -Path $kabuk | Out-Null
  foreach ($ad in $Dosyalar.Keys) {
    [IO.File]::WriteAllBytes((Join-Path $kabuk $ad), [Convert]::FromBase64String($Dosyalar[$ad]))
  }
} catch {
  $hata = $_.Exception.Message
  try { Sil $Gecici } catch { }
  Dur ((Metin 'Kurulum yapılamadı: ' 'The setup failed: ') + $hata)
}

# ─── Açık gün ────────────────────────────────────────────────────────────────

# Bu bilgisayardaki sunucu açıksa gün açık mı diye sorulur: satış sırasında kurmak sunucuyu bir dakika durdurur
try {
  $gun = Invoke-RestMethod -UseBasicParsing -Uri ('http://127.0.0.1:' + $Port + '/api/kasa/guncelleme-durumu') -TimeoutSec 5
  if ($gun.dayOpen -eq $true) {
    Write-Host ''
    Write-Host (Metin 'Kasada gün açık. Kurulum sırasında AsilPOS bir dakika kadar kapanır, tabletler o sırada bağlanamaz.' 'The day is open on the till. AsilPOS closes for about a minute during the setup, and tablets can''t connect in the meantime.') -ForegroundColor Yellow
    $cevap = 'H'
    if (-not $Sessiz) { $cevap = Read-Host (Metin 'Yine de şimdi kurulsun mu? (E/H)' 'Install now anyway? (Y/N)') }
    if ($cevap -notmatch '^\s*[eEyY]') {
      try { Sil $Gecici } catch { }
      Write-Host (Metin 'Kurulum bırakıldı. Gün sonundan sonra dosyayı yeniden çalıştırın.' 'The setup was stopped. Run the file again after end of day.')
      Bekle
      exit 0
    }
  }
} catch { }

# ─── Kur ─────────────────────────────────────────────────────────────────────

try {
  Adim (Metin 'Çalışan AsilPOS sunucusu durduruluyor' 'Stopping the running AsilPOS server')
  $schtasks = Join-Path $Sys 'schtasks.exe'
  # Görevin var olup olmadığı ayrıca sorulmaz (sorgu yanılabilir, yukarıda): görev her durumda kapatılmaya çalışılır,
  # başarısı görevin var olduğunu söyler (asilpos.nsi de böyle). Önce görev kapatılır, yoksa beş dakikalık güvence
  # tetiği kurulum sürerken eski sürümü yeniden başlatabilir
  # Önce onarım görevi (KK1): görev kapalıyken kurulum yarıda kesilirse açılışta o açar. Görev yoksa (ilk kurulum)
  # açılacak bir şey yok, silinir
  OnarimKur
  $GorevVardi = ((Calistir $schtasks @('/Change', '/TN', $Gorev, '/DISABLE')) -eq 0)
  if ($GorevVardi) { $SunucuDurdu = $true } else { OnarimSil }
  [void](Calistir $schtasks @('/End', '/TN', $Gorev))
  if ($GorevVardi) { Start-Sleep -Seconds 3 }
  # Görevden bağımsız: kurulum klasöründeki Node'dan çalışan her süreç (bekçi önce) durur, yoksa app\ klasörü taşınamaz
  if ((SurecleriDurdur) -gt 0) { $SunucuDurdu = $true }

  $db = Join-Path $Veri 'lafpos.db'
  if (Test-Path -LiteralPath $db) {
    $yedekler = Join-Path $Veri 'backups'
    if (-not (Test-Path -LiteralPath $yedekler)) { New-Item -ItemType Directory -Path $yedekler | Out-Null }
    $yedek = Join-Path $yedekler ('lafpos-guncelleme-' + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '.db')
    try {
      Copy-Item -LiteralPath $db -Destination $yedek
      if (Test-Path -LiteralPath ($db + '-wal')) { Copy-Item -LiteralPath ($db + '-wal') -Destination ($yedek + '-wal') }
    } catch {
      throw ((Metin 'Veritabanının kopyası alınamadı (' 'The database couldn''t be copied (') + $yedek + (Metin '); eski sürüm çalışmaya devam ediyor' '); the old version keeps running'))
    }
    Write-Host ((Metin '  Veritabanının kopyası: ' '  Copy of the database: ') + $yedek)
  }

  Adim (Metin 'AsilPOS kuruluyor' 'Installing AsilPOS')
  $app = Join-Path $Kur 'app'
  $node = Join-Path $Kur 'node'
  $appEski = Join-Path $Kur 'app.eski'
  $nodeEski = Join-Path $Kur 'node.eski'
  # Yer değiştirme: app -> app.eski, node -> node.eski, yeniler yerine. Dördü tek denemede; biri olmazsa yerine konan yeni
  # klasör kaldırılır, eskiler ayrı ayrı geri gelir (kafe programsız kalmaz). Hangisinin taşındığı bayrakla izlenir:
  # var olan klasöre bakmak yanıltır (önceki kurulumdan kalan app.eski'yi eski sürüm sanıp çalışan app\ silinirdi)
  $eskiAppTasindi = $false
  $eskiNodeTasindi = $false
  $yeniAppKondu = $false
  try {
    # Otomatik güncellemenin bıraktığı klasörler kalmasın; node.yeni kalırsa başlatıcı onu Node'un yerine koyardı
    foreach ($k in @('app.eski', 'app.yeni', 'app.bozuk', 'node.eski', 'node.yeni')) { Sil (Join-Path $Kur $k) }
    if (Test-Path -LiteralPath $app) { Tasi $app $appEski; $eskiAppTasindi = $true }
    if (Test-Path -LiteralPath $node) { Tasi $node $nodeEski; $eskiNodeTasindi = $true }
    Tasi (Join-Path $Gecici 'app') $app
    $yeniAppKondu = $true
    Tasi (Join-Path $Gecici 'node') $node
  } catch {
    $neden = $_.Exception.Message
    # Yarım kalan yeni klasör kaldırılır, eski sürüm yerine döner; her adımın hatası yutulur, öbürü yine denenir
    $eskiYerinde = $true
    if ($yeniAppKondu) { try { Sil $app } catch { $eskiYerinde = $false } }
    if ($eskiAppTasindi) { try { Tasi $appEski $app } catch { $eskiYerinde = $false } }
    if ($eskiNodeTasindi) { try { Tasi $nodeEski $node } catch { $eskiYerinde = $false } }
    if ($eskiYerinde -and (Test-Path -LiteralPath (Join-Path $app 'bekci.mjs')) -and (Test-Path -LiteralPath (Join-Path $node 'node.exe'))) {
      throw ($KullanimdaIletisi + (Metin ' Ayrıntı: ' ' Details: ') + $neden)
    }
    throw ((Metin 'Program klasörü yazılamadı: ' 'The program folder couldn''t be written: ') + $neden + (Metin '. Bilgisayarı yeniden başlatıp bu dosyayı yeniden çalıştırın; veriler yerinde.' '. Restart the computer and run this file again; your data is safe.'))
  }
  # Eski sürümün artıkları: silinemezse kurulum yine tamamdır (sonraki kurulum ve güncelleme siler)
  foreach ($k in @($appEski, $nodeEski)) {
    try { Sil $k } catch { Write-Host ('  ' + $k + (Metin ' silinemedi; zararı yok, sonraki güncelleme siler.' ' couldn''t be deleted; no harm done, the next update deletes it.')) -ForegroundColor Yellow }
  }
  Get-ChildItem -LiteralPath (Join-Path $Gecici 'kabuk') | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $Kur $_.Name) -Force }
  try { Sil $Gecici } catch { Write-Host ('  ' + $Gecici + (Metin ' silinemedi; sonraki kurulum siler.' ' couldn''t be deleted; the next setup deletes it.')) -ForegroundColor Yellow }

  # Veri klasörü: yalnız SYSTEM (sunucu) ve Yöneticiler. Türkçe Windows'ta grup adı farklı, SID kullanılır
  if (-not (Test-Path -LiteralPath $Veri)) { New-Item -ItemType Directory -Path $Veri | Out-Null }
  [void](Calistir (Join-Path $Sys 'icacls.exe') @($Veri, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'))
  if (-not (Test-Path -LiteralPath (Join-Path $Veri 'ayarlar.env'))) {
    Copy-Item -LiteralPath (Join-Path $Kur 'ayarlar.env.ornek') -Destination (Join-Path $Veri 'ayarlar.env')
  }
  # Şubeye özel kurucu: kod veri klasörüne yazılır, sunucu ilk açılışta ladmin'den şubesini ve bağlantılarını alır
  if ($KurulumKodu -and $KurulumAdresi) {
    $kodJson = '{"adres":"' + $KurulumAdresi + '","kod":"' + $KurulumKodu + '"}'
    [IO.File]::WriteAllText((Join-Path $Veri 'kurulum-kodu.json'), $kodJson, (New-Object Text.UTF8Encoding($false)))
    Write-Host (Metin 'Şube kurulum kodu kaydedildi: kasa açılınca şubesine kendiliğinden bağlanır.' 'The branch setup code was saved: the till connects to its branch by itself when it starts.')
  }

  # Kasa bilgisayarı modu (docs/05-KASA-BILGISAYARI.md §10): yalnız ilk kurulumda modu açan işaret; sunucu açılışta alır,
  # ayar zaten varsa ya da kasanın geçmişi varsa yok sayar. Üstüne kurulum işaret bırakmaz: var olan kasada (Marina)
  # hiçbir Windows ayarı kendiliğinden değişmez
  if ($IlkKurulum) {
    $modKlasoru = Join-Path $Veri 'bilgisayar-modu'
    if (-not (Test-Path -LiteralPath $modKlasoru)) { New-Item -ItemType Directory -Path $modKlasoru | Out-Null }
    [IO.File]::WriteAllText((Join-Path $modKlasoru 'yeni-kurulum.json'), '{"by":"siteden-kurulum"}', (New-Object Text.UTF8Encoding($false)))
  }

  Adim (Metin 'Sunucu görevi, güvenlik duvarı ve kısayollar' 'Server task, firewall and shortcuts')
  # Görev asilpos.nsi'dekiyle aynı: açılışta SYSTEM olarak, süre sınırı yok, pilde de çalışır, beş dakikada bir güvence
  $baslat = Join-Path $Kur 'baslat.cmd'
  $xml = @(
    '<?xml version="1.0" encoding="UTF-16"?>'
    '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">'
    '  <RegistrationInfo><Description>AsilPOS yerel sunucusu: kasa, tablet ve telefonlar buna bağlanır</Description></RegistrationInfo>'
    '  <Triggers>'
    '    <BootTrigger><Enabled>true</Enabled></BootTrigger>'
    '    <TimeTrigger><Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition><StartBoundary>2026-01-01T00:00:00</StartBoundary><Enabled>true</Enabled></TimeTrigger>'
    '  </Triggers>'
    '  <Principals><Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>'
    '  <Settings>'
    '    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>'
    '    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>'
    '    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>'
    '    <AllowHardTerminate>true</AllowHardTerminate>'
    '    <StartWhenAvailable>true</StartWhenAvailable>'
    '    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>'
    '    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>'
    '    <AllowStartOnDemand>true</AllowStartOnDemand>'
    '    <Enabled>true</Enabled>'
    '    <Hidden>false</Hidden>'
    '    <RunOnlyIfIdle>false</RunOnlyIfIdle>'
    '    <WakeToRun>false</WakeToRun>'
    '    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>'
    '    <Priority>5</Priority>'
    '    <RestartOnFailure><Interval>PT1M</Interval><Count>255</Count></RestartOnFailure>'
    '  </Settings>'
    '  <Actions Context="Author"><Exec>'
    ('    <Command>' + (Join-Path $Sys 'cmd.exe') + '</Command>')
    ('    <Arguments>/d /c ""' + $baslat + '""</Arguments>')
    ('    <WorkingDirectory>' + $Kur + '</WorkingDirectory>')
    '  </Exec></Actions>'
    '</Task>'
  ) -join "`r`n"
  $xmlYol = Join-Path $env:TEMP 'asilpos-gorev.xml'
  [IO.File]::WriteAllText($xmlYol, $xml, [Text.Encoding]::Unicode)
  $kod = Calistir $schtasks @('/Create', '/TN', $Gorev, '/XML', $xmlYol, '/RU', 'SYSTEM', '/F')
  Remove-Item -LiteralPath $xmlYol -Force
  if ($kod -ne 0) {
    [void](Calistir $schtasks @('/Change', '/TN', $Gorev, '/ENABLE'))
    throw ((Metin 'Sunucu görevi oluşturulamadı (kod ' 'The server task couldn''t be created (code ') + $kod + ')')
  }

  # Güvenlik duvarı: yalnız kafenin ağı ve Tailscale (100.64.0.0/10); internete açık port yok
  $netsh = Join-Path $Sys 'netsh.exe'
  [void](Calistir $netsh @('advfirewall', 'firewall', 'delete', 'rule', ('name=' + $Gorev)))
  foreach ($uzak in @('localsubnet', '100.64.0.0/10')) {
    [void](Calistir $netsh @('advfirewall', 'firewall', 'add', 'rule', ('name=' + $Gorev), 'dir=in', 'action=allow', 'protocol=TCP', ('localport=' + $Port), ('remoteip=' + $uzak), 'profile=any'))
  }

  # Kısayollar: kurulum dosyasıyla ve güncellemeyle aynı liste, aynı betik (app\kurulum-yenile.mjs kisayollar; kasa
  # kısayolları konsolsuz kasa programını açar). Önce eski Başlat menüsü ve ad değişikliğinden (26 Kasım 2026) önceki
  # kurulumun kısayolları silinir. Kaldırma kısayolu kuruluma özgü (kurulum dosyasında Kaldir.exe)
  $ikon = (Join-Path $Kur 'asilpos.ico') + ',0'
  $kabukNesnesi = New-Object -ComObject WScript.Shell
  # WScript.Shell kısayolun yolunu ANSI'ye çevirir: Türkçe olmayan Windows'ta "AsilPOS'u kaldır.lnk" "kaldir.lnk" diye
  # yazılırdı (kurulum dosyasınınki doğru adla). ASCII adlı geçici kopyada yazılır, asıl adına .NET kopyalar (kisayollar.ps1)
  function Kisayol([string]$Yol, [string]$Hedef, [string]$Arguman, [string]$Aciklama, [int]$Pencere) {
    $gecici = Join-Path (Split-Path -Parent $Yol) ('~asilpos-' + [guid]::NewGuid().ToString('N') + '.lnk')
    try {
      $k = $kabukNesnesi.CreateShortcut($gecici)
      $k.TargetPath = $Hedef
      $k.Arguments = $Arguman
      $k.WorkingDirectory = $Kur
      $k.IconLocation = $ikon
      $k.WindowStyle = $Pencere
      $k.Description = $Aciklama
      $k.Save()
      [System.IO.File]::Copy($gecici, $Yol, $true)
    } finally {
      Remove-Item -LiteralPath $gecici -Force -ErrorAction SilentlyContinue
    }
  }
  $menu = Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'AsilPOS'
  $masaustu = [Environment]::GetFolderPath('CommonDesktopDirectory')
  $baslangic = [Environment]::GetFolderPath('CommonStartup')
  Sil $menu
  $EskiAd = 'LafPOS' # eski-ad: shared/eski-adlar.ts
  Sil (Join-Path ([Environment]::GetFolderPath('CommonPrograms')) $EskiAd)
  foreach ($eski in @((Join-Path $masaustu ($EskiAd + ' Kasa.lnk')), (Join-Path $baslangic ($EskiAd + ' Kasa.lnk')), (Join-Path $baslangic ($EskiAd + ' Kasa Bekcisi.lnk')))) {
    Remove-Item -LiteralPath $eski -Force -ErrorAction SilentlyContinue
  }
  New-Item -ItemType Directory -Path $menu | Out-Null
  $ps = Join-Path $Sys 'WindowsPowerShell\v1.0\powershell.exe'
  $kisayolKodu = Calistir (Join-Path $Kur 'node\node.exe') @((Join-Path $Kur 'app\kurulum-yenile.mjs'), 'kisayollar', '--gruplar', 'masaustu,baslangic')
  if ($kisayolKodu -ne 0) { Write-Host ((Metin '  Kısayollar yazılamadı (kod ' '  The shortcuts couldn''t be written (code ') + $kisayolKodu + (Metin '); AsilPOS açılınca Başlat menüsündekiler yeniden denenir.' '); the Start menu ones are tried again when AsilPOS starts.')) -ForegroundColor Yellow }
  $kaldirExe = Join-Path $Kur 'Kaldir.exe'
  $kaldirPs = Join-Path $Kur 'LafPOS-Kaldir.ps1'
  $anahtar = 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\LafPOS'
  # Kurulum dosyasının Kaldir.exe'si yalnız kayıtta görünen ad AsilPOS ise yenidir. Ad değişikliğinden önceki Kaldir.exe
  # yeni adlı kısayolları bilmez (kaldırınca Başlangıç'taki kasa kısayolu kalır): silinir, kaldırma bu kurulumun
  # kaldırıcısına geçer (kurulum-yenile.mjs ile aynı kural)
  $gorunenAd = $null
  try { $gorunenAd = [string](Get-ItemProperty -LiteralPath $anahtar -ErrorAction Stop).DisplayName } catch { }
  $kaldirExeYeni = (Test-Path -LiteralPath $kaldirExe) -and ($gorunenAd -eq 'AsilPOS')
  if ((Test-Path -LiteralPath $kaldirExe) -and -not $kaldirExeYeni) { Remove-Item -LiteralPath $kaldirExe -Force -ErrorAction SilentlyContinue }
  if ($kaldirExeYeni) {
    Kisayol (Join-Path $menu 'AsilPOS''u kaldır.lnk') $kaldirExe '' '' 1
    $kaldirKomutu = '"' + $kaldirExe + '"'
  } else {
    Kisayol (Join-Path $menu 'AsilPOS''u kaldır.lnk') $ps ('-NoProfile -ExecutionPolicy Bypass -File "' + $kaldirPs + '"') '' 1
    $kaldirKomutu = '"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + $kaldirPs + '"'
  }

  # Prizdeyken uyku kapalı: uyuyan bilgisayara tabletler bağlanamaz; USB aygıtları (yazıcı, dokunmatik) askıya alınmaz
  $powercfg = Join-Path $Sys 'powercfg.exe'
  [void](Calistir $powercfg @('/change', 'standby-timeout-ac', '0'))
  [void](Calistir $powercfg @('/change', 'hibernate-timeout-ac', '0'))
  [void](Calistir $powercfg @('/setacvalueindex', 'SCHEME_CURRENT', '2a737441-1930-4402-8d77-b2bebba308a3', '48e6b7a6-50f5-4782-a5d4-53bb8f07e226', '0'))
  [void](Calistir $powercfg @('/setactive', 'SCHEME_CURRENT'))

  # Uygulamalar listesi: kurulum dosyasıyla (32 bit NSIS) aynı kayıt
  if (-not (Test-Path -LiteralPath $anahtar)) { New-Item -Path $anahtar | Out-Null }
  $boyut = [int]((Get-ChildItem -LiteralPath $Kur -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1024)
  Set-ItemProperty -LiteralPath $anahtar -Name 'DisplayName' -Value 'AsilPOS'
  Set-ItemProperty -LiteralPath $anahtar -Name 'DisplayVersion' -Value $Surum.version
  Set-ItemProperty -LiteralPath $anahtar -Name 'Publisher' -Value 'L''Affogato'
  Set-ItemProperty -LiteralPath $anahtar -Name 'DisplayIcon' -Value (Join-Path $Kur 'asilpos.ico')
  Set-ItemProperty -LiteralPath $anahtar -Name 'InstallLocation' -Value $Kur
  Set-ItemProperty -LiteralPath $anahtar -Name 'UninstallString' -Value $kaldirKomutu
  # Kurulum dosyasının sessiz kaldırma satırı yalnız onun Kaldir.exe'si için (PowerShell kaldırıcısı soru sorar)
  if (-not $kaldirExeYeni) { Remove-ItemProperty -LiteralPath $anahtar -Name 'QuietUninstallString' -ErrorAction SilentlyContinue }
  New-ItemProperty -LiteralPath $anahtar -Name 'NoModify' -Value 1 -PropertyType DWord -Force | Out-Null
  New-ItemProperty -LiteralPath $anahtar -Name 'NoRepair' -Value 1 -PropertyType DWord -Force | Out-Null
  New-ItemProperty -LiteralPath $anahtar -Name 'EstimatedSize' -Value $boyut -PropertyType DWord -Force | Out-Null

  Adim (Metin 'AsilPOS sunucusu başlatılıyor' 'Starting the AsilPOS server')
  [void](Calistir $schtasks @('/Run', '/TN', $Gorev))
  $SunucuDurdu = $false
  # Görev yeniden kuruldu ve açık: onarım görevi gereksiz (KK1)
  OnarimSil
} catch {
  # Önce sunucu geri açılır, sonra geçici klasör silinmeye çalışılır: silinemese de kafe sunucusuz kalmaz. Onarım görevi
  # kalkar (geri alma burada yapıldı)
  $hata = $_.Exception.Message
  $gorevAcildi = SunucuyuGeriAc
  # Onarım görevi ve yan klasör yalnız program yerinde ve görev açıksa kalkar: geri alma ya da görevi açmak olmadıysa
  # açılışta (ya da oturum açılınca) onarım görevi yan klasörü görüp yeniden dener
  if ((Test-Path -LiteralPath (Join-Path $Kur 'app\bekci.mjs')) -and (Test-Path -LiteralPath (Join-Path $Kur 'node\node.exe')) -and $gorevAcildi) {
    OnarimSil
    try { Sil $Gecici } catch { }
  }
  Dur ((Metin 'Kurulum yarıda kaldı: ' 'The setup was interrupted: ') + $hata)
}

# Sunucu bu derlemeyle (ya da arada kendiliğinden gelen daha yenisiyle) açılana dek
$acildi = $false
for ($i = 0; $i -lt 90; $i++) {
  try {
    $saglik = Invoke-RestMethod -UseBasicParsing -Uri ('http://127.0.0.1:' + $Port + '/api/health') -TimeoutSec 2
    if ([long]$saglik.build -ge [long]$Surum.build) { $acildi = $true; break }
  } catch { }
  Start-Sleep -Seconds 1
}

Write-Host ''
if ($acildi) {
  Write-Host ('AsilPOS ' + $Surum.version + (Metin ' kuruldu ve çalışıyor.' ' is installed and running.')) -ForegroundColor Green
  Write-Host (Metin 'Kasa ekranı masaüstündeki "AsilPOS Kasa" kısayoluyla açılır; şimdi açılıyor.' 'The till screen opens with the "AsilPOS Kasa" shortcut on the desktop; it is opening now.')
  Write-Host (Metin 'Ayarlar: Başlat > AsilPOS > AsilPOS ayarları. Tabletler için adres ve karekod: Yönetim > Ağ ve uzaktan erişim.' 'Settings: Start > AsilPOS. Address and QR code for tablets: Admin > Network access.')
  # Kurulum yönetici olarak çalışır; kasa ekranı Gezgin üzerinden normal kullanıcı olarak açılır
  if (-not $Sessiz) {
    try { Start-Process -FilePath (Join-Path $env:WINDIR 'explorer.exe') -ArgumentList ('"' + (Join-Path $menu 'AsilPOS Kasa.lnk') + '"') } catch { }
  }
  # Başarı: Enter beklenmez, pencere kendiliğinden kapanır
  KendiligindenKapan 10
} else {
  Write-Host (Metin 'AsilPOS kuruldu ama sunucu 90 saniyede açılmadı.' 'AsilPOS is installed, but the server didn''t start within 90 seconds.') -ForegroundColor Yellow
  Write-Host (Metin 'Bir dakika sonra masaüstündeki "AsilPOS Kasa"yı açın. Açılmazsa bilgisayarı yeniden başlatın;' 'In a minute, open "AsilPOS Kasa" on the desktop. If it doesn''t open, restart the computer;')
  Write-Host (Metin 'sunucu günlüğü: Başlat > AsilPOS > Sunucu günlüğü.' 'the server log is under Start > AsilPOS.')
  Bekle
}
if (-not $acildi -and $Sessiz) { exit 4 }
exit 0
