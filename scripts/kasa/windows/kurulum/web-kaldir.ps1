# AsilPOS'u kaldırır: siteden kurulumun (AsilPOS-Kur.cmd) kaldırıcısı, kurulum klasörüne LafPOS-Kaldir.ps1 olarak yazılır.
# Kurulum dosyasıyla (AsilPOS-Kurulum.exe) kurulan bilgisayarda Kaldir.exe aynı işi yapar; ad değişikliğinden önceki
# kurulum dosyasıyla kurulup kendiliğinden güncellenen bilgisayarda eski Kaldir.exe'nin yerine bu çalışır
# (kisayollar.ps1). Veriler ve yedekler (C:\ProgramData\LafPOS) silinmez. Windows PowerShell 5.1 ile uyumlu kalır
# (tests/web-kurucu.test.ts). Kasa bilgisayarı modu (docs/05-KASA-BILGISAYARI.md §10) önce önceki hâline döner.
# -Sessiz: soru sormaz, Enter beklemez (Windows CI; Uygulamalar listesi bunu vermez, kaldırma sorar).
param([switch]$Sessiz)

$ErrorActionPreference = 'Continue'
$kimlik = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $kimlik.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $ek = @()
  if ($Sessiz) { $ek = @('-Sessiz') }
  Start-Process powershell.exe -Verb RunAs -ArgumentList (@('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"')) + $ek)
  exit
}

# Kasanın dili (26 Aralık 2026): bekçi app\dil.txt'ye yazar (yalnız İngilizce şubede; kurulum-yenile.mjs), app\ silinmeden
# önce okunur. Dosya yoksa ya da okunamazsa Türkçe
$Dil = 'tr'
try {
  $dilDosyasi = Join-Path $PSScriptRoot 'app\dil.txt'
  if ([System.IO.File]::Exists($dilDosyasi) -and [System.IO.File]::ReadAllText($dilDosyasi).Trim() -eq 'en') { $Dil = 'en' }
} catch { $Dil = 'tr' }
function Metin([string]$Tr, [string]$En) {
  if ($Dil -eq 'en') { return $En }
  return $Tr
}

if (-not $Sessiz) {
  $cevap = Read-Host (Metin 'AsilPOS bu bilgisayardan kaldırılsın mı? Veriler silinmez. (E/H)' 'Remove AsilPOS from this computer? The data isn''t deleted. (Y/N)')
  if ($cevap -notmatch '^\s*[eEyY]') { exit }
}

$kur = Split-Path -Parent $PSCommandPath
$veri = Join-Path $env:ProgramData 'LafPOS' # eski-ad: kurulu kasanın veri klasörü
$sys = Join-Path $env:SystemRoot 'System32'
$gorev = 'LafPOS Sunucu'

# Kasa penceresi, müşteri ekranı ve kasa bekçisi (oturumdaki kullanıcının süreçleri) kapanır: kaldırınca bekçi ve boş tam
# ekran kalmasın (kurulum dosyasının Kaldir.exe'si de aynısını yapar)
Get-CimInstance -ClassName Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and ($_.CommandLine -match 'kasa-yazici\.ps1' -or $_.CommandLine -match '\\LafPOS\\(chrome|edge)') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

& (Join-Path $sys 'schtasks.exe') /End /TN $gorev 2>&1 | Out-Null
& (Join-Path $sys 'schtasks.exe') /Delete /TN $gorev /F 2>&1 | Out-Null
# Yarıda kalmış bir kurulumun onarım görevi kaldıysa o da (KK1)
& (Join-Path $sys 'schtasks.exe') /Delete /TN 'AsilPOS Kurulum Onarimi' /F 2>&1 | Out-Null
Start-Sleep -Seconds 2
& (Join-Path $sys 'netsh.exe') advfirewall firewall delete rule ('name=' + $gorev) 2>&1 | Out-Null

# Kasa bilgisayarı modu önceki hâline döner (güç planı, ağ kartı, Windows Update saatleri, kilit ekranı; bu kullanıcının
# duvar kâğıdı, ekran koruyucusu, bildirimleri...): uygulama silinmeden önce, bekçiler durduktan sonra. Uygulanmadıysa
# betik bir şey yapmaz
$modBetigi = Join-Path $kur 'app\kasa-bilgisayari.ps1'
if (Test-Path -LiteralPath $modBetigi) {
  Write-Host (Metin 'Kasa bilgisayarı modu geri alınıyor' 'Restoring the settings from before till computer mode')
  & (Join-Path $sys 'WindowsPowerShell\v1.0\powershell.exe') -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $modBetigi -GeriAl -Veri $veri 2>&1 | ForEach-Object { Write-Host ('  ' + $_) }
}

Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) 'AsilPOS Kasa.lnk') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('CommonStartup')) 'AsilPOS Kasa.lnk') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('CommonStartup')) 'AsilPOS Kasa Bekcisi.lnk') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'AsilPOS') -Recurse -Force -ErrorAction SilentlyContinue
# Ad değişikliğinden (26 Kasım 2026) önceki kısayollar: güncellemeyle yenisine geçmemiş olabilir
$eskiAd = 'LafPOS' # eski-ad: shared/eski-adlar.ts
foreach ($ozel in @('CommonDesktopDirectory', 'CommonStartup')) {
  foreach ($ad in @(($eskiAd + ' Kasa.lnk'), ($eskiAd + ' Kasa Bekcisi.lnk'))) {
    Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath($ozel)) $ad) -Force -ErrorAction SilentlyContinue
  }
}
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('CommonPrograms')) $eskiAd) -Recurse -Force -ErrorAction SilentlyContinue

foreach ($ad in @('app', 'node', 'app.eski', 'app.yeni', 'app.bozuk', 'node.eski', 'node.yeni', 'kurulum.gecici', 'baslat.cmd', 'AsilPOS-Kasa.bat', 'LafPOS-Kasa.bat', 'yonet.ps1', 'asilpos.ico', 'lafpos.ico', 'BENIOKU.txt', 'ayarlar.env.ornek', 'kurulum-onarim.ps1', 'Kaldir.exe', 'LafPOS-Kaldir.ps1')) {
  Remove-Item -LiteralPath (Join-Path $kur $ad) -Recurse -Force -ErrorAction SilentlyContinue
}
# Klasör yalnız boşsa silinir (içine başka bir şey konduysa kalır)
if (-not (Get-ChildItem -LiteralPath $kur -Force -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $kur -Force -ErrorAction SilentlyContinue }
Remove-Item -LiteralPath 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\LafPOS' -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ((Metin 'AsilPOS kaldırıldı. Veriler ve yedekler silinmedi: ' 'AsilPOS was removed. Data and backups weren''t deleted: ') + $veri)
if (-not $Sessiz) { [void](Read-Host (Metin 'Pencereyi kapatmak için Enter tuşuna basın' 'Press Enter to close this window')) }
