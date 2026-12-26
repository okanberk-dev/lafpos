# AsilPOS kasa hazirligi (Baslat > AsilPOS > Kasa hazirligi): bilgisayar yeniden acilinca her sey kendiliginden calissin
# diye istege bagli Windows ayarlari. Her adim once sorulur (Evet / Hayir); hicbir sey sormadan degismez, hicbir parola
# saklanmaz. Betik guncellemeyle gelir (app\). Yalniz ASCII (Windows PowerShell 5.1 BOM'suz dosyayi ANSI okur).
#
# Eski kasa programi uyarisi kalkti (28 Kas 2026, sahibin istegi): kasa acilisinda haftada bir cikan "eski kasa programi
# bilgisayar acilinca hala basliyor" sorusu da, buradaki ayni soru da. -SadeceModpos o haftalik cagrinin anahtariydi:
# eski surumden kalan bir cagri (guncelleme anina denk gelen eski kasa programi) hata gostermesin diye kabul edilir,
# betik hicbir sey yapmadan cikar.
param([switch]$SadeceModpos)
if ($SadeceModpos) { exit 0 }
Add-Type -AssemblyName System.Windows.Forms

# Kasanin dili (subenin dili; 26 Ara 2026): bekci bu betigin yanina yazar (dil.txt, yalniz Ingilizce subede;
# kurulum-yenile.mjs). Dosya yoksa ya da okunamazsa Turkce
$Dil = 'tr'
try {
  $dilDosyasi = Join-Path $PSScriptRoot 'dil.txt'
  if ([System.IO.File]::Exists($dilDosyasi) -and [System.IO.File]::ReadAllText($dilDosyasi).Trim() -eq 'en') { $Dil = 'en' }
} catch { $Dil = 'tr' }
function Metin([string]$tr, [string]$en) {
  if ($Dil -eq 'en') { return $en }
  return $tr
}
$Baslik = Metin 'AsilPOS kasa hazirligi' 'AsilPOS till preparation'

function Sor([string]$tr, [string]$en) {
  return [System.Windows.Forms.MessageBox]::Show((Metin $tr $en), $Baslik, 'YesNo', 'Question') -eq 'Yes'
}
function Bilgi([string]$metin) {
  [System.Windows.Forms.MessageBox]::Show($metin, $Baslik, 'OK', 'Information') | Out-Null
}

# Ayarlarin cogu yonetici ister: gerekirse yonetici olarak yeniden acilir (Windows izin sorar)
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  exit
}

$yapilan = @()
if (Sor "Ekran ve bilgisayar hic kapanmasin / uykuya gecmesin mi? (Kasa ve musteri ekrani gun boyu acik kalir)" "Keep the screen and computer always on? (The till and the customer display stay on all day)") {
  powercfg.exe /change monitor-timeout-ac 0 | Out-Null
  powercfg.exe /change standby-timeout-ac 0 | Out-Null
  powercfg.exe /change hibernate-timeout-ac 0 | Out-Null
  $yapilan += Metin 'Ekran ve uyku: hicbir zaman kapanmaz' 'Screen and sleep: never turn off'
}
if (Sor "Windows Update kafenin calisma saatlerinde (07:00 - 01:00) yeniden baslatmasin mi? (Guncellemeler gece kurulur)" "Don't let Windows Update restart the computer during opening hours (07:00 - 01:00)? (Updates are installed at night)") {
  try {
    $k = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
    if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
    Set-ItemProperty -Path $k -Name 'SmartActiveHoursState' -Value 0 -Type DWord
    Set-ItemProperty -Path $k -Name 'ActiveHoursStart' -Value 7 -Type DWord
    Set-ItemProperty -Path $k -Name 'ActiveHoursEnd' -Value 1 -Type DWord
    $yapilan += Metin 'Windows Update etkin saatleri: 07:00 - 01:00' 'Windows Update active hours: 07:00 - 01:00'
  } catch { $yapilan += Metin 'Windows Update etkin saatleri ayarlanamadi' 'Windows Update active hours couldn''t be set' }
}
if (Sor "Ag karti guc tasarrufu kapatilsin mi? (Windows ag kartini kapatip Pavo ve tabletlerle baglantiyi koparmasin)" "Turn off power saving on the network card? (So Windows doesn't cut the connection to the tablets and other devices)") {
  try {
    Get-NetAdapter -Physical -ErrorAction Stop | ForEach-Object { Set-NetAdapterPowerManagement -Name $_.Name -AllowComputerToTurnOffDevice Disabled -ErrorAction SilentlyContinue }
    $yapilan += Metin 'Ag karti guc tasarrufu: kapali' 'Network card power saving: off'
  } catch { $yapilan += Metin 'Ag karti guc tasarrufu ayarlanamadi' 'Network card power saving couldn''t be changed' }
}
if (Sor "Bilgisayar acilinca otomatik oturum acilsin mi? Windows'un kendi 'Kullanici hesaplari' ekrani acilir: 'Kullanicilar bu bilgisayari kullanmak icin...' kutusunun isaretini kaldirip parolanizi orada girin. AsilPOS parolanizi saklamaz." "Sign in to Windows automatically when the computer starts? Windows opens its own 'User Accounts' window: clear the box 'Users must enter a user name and password to use this computer' and enter your password there. AsilPOS doesn't store your password.") {
  Start-Process 'netplwiz.exe'
  $yapilan += Metin 'Otomatik oturum: Windows ekrani acildi' 'Automatic sign-in: the Windows screen was opened'
}
if ($Dil -eq 'en') {
  Bilgi ("Done.`n`n" + ($(if ($yapilan.Count) { $yapilan -join "`n" } else { 'No setting was changed.' })) + "`n`nThe AsilPOS server, till screen and customer display start by themselves when the computer starts.")
  exit
}
Bilgi ("Tamamlandi.`n`n" + ($(if ($yapilan.Count) { $yapilan -join "`n" } else { 'Hicbir ayar degismedi.' })) + "`n`nAsilPOS sunucusu, kasa ekrani ve musteri ekrani bilgisayar acilinca kendiliginden baslar.")
