# AsilPOS kurulum onarımı (KK1, 4 Aralık 2026). İki kurulum da (asilpos.nsi, web-kurucu.ps1) "LafPOS Sunucu" görevini
# kapatmadan hemen önce bu betiği kurulum klasörüne yazar ve "AsilPOS Kurulum Onarimi" görevini kurar: açılışta bir kez,
# SYSTEM olarak. Kurulum bitince (başarıyla ya da geri alınarak) görevi ve betiği kendisi siler; görev yalnız kurulum
# yarıda kesilince (elektrik gitti, bilgisayar kapandı, pencere kapatıldı) kalır ve bilgisayar açılınca çalışır:
#   1. Klasörlerin yer değiştirmesi yarıda kaldıysa (kurulum.gecici duruyor ve app\ ya da node\ eksik) eski sürüm geri
#      gelir: yarım yeni app\ app.bozuk olur (kurulumlar siler), yarım node\ silinir; app.eski ve node.eski yerine döner.
#   2. Sunucu görevi yeniden açılır ve çalıştırılır (kurulum öncesindeki gibi).
#   3. Program tamsa yarım kurulumun artıkları (kurulum.gecici, app.bozuk) silinir.
#   4. Görev kendini siler, betik kendini siler. Ne yaptığı veri klasöründeki kurulum-onarim.log'a yazılır.
# Başka bir kurulum sürüyorsa (aynı kilit, Global\AsilPOS-Kurulum) hiçbir şey yapmaz; o kurulum görevi siler.
# Otomatik güncellemenin (guncelle.mjs) yer değiştirmesine karışmaz: o kurulum.gecici kullanmaz (app.yeni), ve app\ ile
# node\ tamken klasörlere dokunulmaz. baslat.cmd'ye dokunmaz. Testi tests/kurulum-onarim.test.ts, Windows'ta
# ci-kurulum.mjs (adım F2d). Windows PowerShell 5.1 ile uyumlu.

$ErrorActionPreference = 'Continue'
$Kur = $PSScriptRoot
$Sys = Join-Path $env:SystemRoot 'System32'
$schtasks = Join-Path $Sys 'schtasks.exe'
$Gorev = 'LafPOS Sunucu' # eski-ad: kurulu kasanın sunucu görevi
$Onarim = 'AsilPOS Kurulum Onarimi'
# Günlük veri klasöründe (kaldırınca silinmeyen yer; program klasöründe iz kalmasın)
$Gunluk = Join-Path $env:ProgramData 'LafPOS\kurulum-onarim.log' # eski-ad: veri klasörü

function Yaz([string]$Metin) {
  try { Add-Content -LiteralPath $Gunluk -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $Metin) -Encoding UTF8 } catch { }
}

# Kurulum sürüyor: kilit var demektir (süreç bitince Windows kilidi kaldırır)
$kilit = $null
try {
  if ([System.Threading.Mutex]::TryOpenExisting('Global\AsilPOS-Kurulum', [ref]$kilit)) {
    $kilit.Dispose()
    Yaz 'Kurulum sürüyor; onarım yapılmadı'
    exit 0
  }
} catch { }

function Tam([string]$App, [string]$Node) {
  return ((Test-Path -LiteralPath (Join-Path $App 'bekci.mjs')) -and (Test-Path -LiteralPath (Join-Path $App 'package.json')) -and (Test-Path -LiteralPath (Join-Path $Node 'node.exe')))
}

# Yarım app\ kenara: önceki artık silinir, yarım klasör app.bozuk adını alır (silmekten hızlı; elektrik yine giderse yarım
# silinmiş klasör kalmaz). Kurulumlar ve kaldırıcılar app.bozuk'u siler
function Kenara([string]$Yol) {
  if (-not (Test-Path -LiteralPath $Yol)) { return }
  $bozuk = $Yol + '.bozuk'
  if (Test-Path -LiteralPath $bozuk) { Remove-Item -LiteralPath $bozuk -Recurse -Force -ErrorAction SilentlyContinue }
  Rename-Item -LiteralPath $Yol -NewName (Split-Path -Leaf $bozuk) -ErrorAction Stop
}

$app = Join-Path $Kur 'app'
$node = Join-Path $Kur 'node'
$appEski = Join-Path $Kur 'app.eski'
$nodeEski = Join-Path $Kur 'node.eski'
$gecici = Join-Path $Kur 'kurulum.gecici'

if ((Test-Path -LiteralPath $gecici) -and -not (Tam $app $node)) {
  Yaz 'Yer değiştirme yarıda kalmış; eski sürüm geri konuyor'
  try {
    if (Test-Path -LiteralPath (Join-Path $appEski 'bekci.mjs')) {
      Kenara $app
      Rename-Item -LiteralPath $appEski -NewName 'app' -ErrorAction Stop
      Yaz 'app.eski -> app'
    }
    if (Test-Path -LiteralPath (Join-Path $nodeEski 'node.exe')) {
      if (Test-Path -LiteralPath $node) { Remove-Item -LiteralPath $node -Recurse -Force -ErrorAction Stop }
      Rename-Item -LiteralPath $nodeEski -NewName 'node' -ErrorAction Stop
      Yaz 'node.eski -> node'
    }
  } catch {
    Yaz ('Geri konamadı: ' + $_.Exception.Message)
  }
  if (Tam $app $node) { Yaz 'Eski sürüm yerinde' } else { Yaz 'Program eksik; kurulumu yeniden çalıştırın' }
}
# Program tamsa yarım kurulumun artıkları kalkar (kurulum sürmüyor: kilit yok). Eksikse dokunulmaz: kurulum yeniden
# çalıştırılınca kendisi siler
if ((Test-Path -LiteralPath $gecici) -and (Tam $app $node)) {
  foreach ($artik in @($gecici, (Join-Path $Kur 'app.bozuk'))) {
    if (Test-Path -LiteralPath $artik) { Remove-Item -LiteralPath $artik -Recurse -Force -ErrorAction SilentlyContinue }
  }
  Yaz 'Yarım kurulumun artıkları silindi'
}

& $schtasks /Change /TN $Gorev /ENABLE 2>&1 | Out-Null
Yaz ('Sunucu görevi açıldı (kod ' + $LASTEXITCODE + ')')
& $schtasks /Run /TN $Gorev 2>&1 | Out-Null
& $schtasks /Delete /TN $Onarim /F 2>&1 | Out-Null
Yaz 'Onarım görevi silindi'
Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
exit 0
