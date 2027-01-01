# Deppo yedek kurulumu: bir kere çalışır. Dükkan şifresi hiçbir yere kaydedilmez.
param([string]$Veri = "$env:LOCALAPPDATA\DeppoYedek", [string]$Giris = "https://identitytoolkit.googleapis.com/v1/accounts:signUp", [string]$Kok = "https://firestore.googleapis.com/v1", [switch]$Gorevsiz)
$ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Anahtar = "AIzaSyANp6T99lwUHCk49x4M2P5XfJA9us4mJAI"
$Klasor = Split-Path $PSScriptRoot -Parent
function SifreMetni($s) { [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }
Write-Host ""; Write-Host "  DEPPO YEDEK KURULUMU"; Write-Host "  Yedekler buraya inecek: $Klasor"; Write-Host ""
try {
  $dosya = Join-Path $Veri "giris.json"; $gecerli = $false
  if (Test-Path -LiteralPath $dosya) { $c = Read-Host "  Bu bilgisayar daha önce kurulmuş. Yeniden giriş yapılsın mı? (E/H)"; $gecerli = $c -notmatch '^[eE]' }
  if (-not $gecerli) {
    $kod = (Read-Host "  Dükkan kodu").Trim().ToLowerInvariant()
    if ($kod -notmatch '^[a-z0-9-]{3,24}$') { throw "Dükkan kodu hatalı." }
    $sifre = SifreMetni (Read-Host "  Dükkan şifresi (yazarken yıldız görünür)" -AsSecureString)
    Write-Host ""; Write-Host "  Giriş yapılıyor..."
    $h = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes("macar-depo|" + $sifre)); $sifre = $null
    $ozet = -join ($h | ForEach-Object { $_.ToString("x2") })
    $k = Invoke-RestMethod -Method Post -Uri "${Giris}?key=$Anahtar" -ContentType "application/json" -Body '{"returnSecureToken":true}' -TimeoutSec 60 -UseBasicParsing
    $govde = ConvertTo-Json -Depth 6 -Compress @{ fields = @{ ad = @{ stringValue = "Yedek bilgisayarı" }; cihaz = @{ stringValue = "Otomatik yedek" }; anahtar = @{ stringValue = $ozet }; zaman = @{ timestampValue = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ") } } }
    try { $null = Invoke-RestMethod -Method Patch -Uri "$Kok/projects/macar-stok/databases/(default)/documents/dukkanlar/$kod/uyeler/$($k.localId)" -Headers @{ Authorization = "Bearer $($k.idToken)" } -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($govde)) -TimeoutSec 60 -UseBasicParsing }
    catch { if ($_.Exception.PSObject.Properties["Response"] -and $_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 403) { throw "Dükkan kodu ya da şifre yanlış." } else { throw } }
    New-Item -ItemType Directory -Force -Path $Veri | Out-Null
    # Giriş anahtarı Windows hesabına kilitli saklanır, başka bilgisayarda açılmaz
    $gizli = ConvertFrom-SecureString (ConvertTo-SecureString $k.refreshToken -AsPlainText -Force)
    [IO.File]::WriteAllText($dosya, (ConvertTo-Json @{ dukkan = $kod; jeton = $gizli }), (New-Object Text.UTF8Encoding $false))
  }
  Write-Host "  İlk yedek alınıyor..."
  $c = & (Join-Path $PSScriptRoot "yedek.ps1") -Veri $Veri -Kok $Kok -Deneme 1; if ($LASTEXITCODE -ne 0) { throw ($c -join " ") }
  Write-Host "  $c"
  if (-not $Gorevsiz) {
    $is = New-ScheduledTaskAction -Execute "wscript.exe" -Argument ('"' + (Join-Path $PSScriptRoot "sessiz.vbs") + '"')
    $ne = "09:00", "13:00", "19:00" | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ }
    $ay = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
    $null = Register-ScheduledTask -TaskName "Deppo Yedek" -Action $is -Trigger $ne -Settings $ay -Description "Deppo kayıtlarını her gün 09.00, 13.00 ve 19.00'da yedekler." -Force
    Write-Host "  Her gün 09.00, 13.00 ve 19.00'da kendiliğinden alınacak."
  }
  Write-Host ""; Write-Host "  TAMAM. Bu pencereyi kapatabilirsin." -ForegroundColor Green
} catch { Write-Host ""; Write-Host "  OLMADI: $($_.Exception.Message)" -ForegroundColor Red }
Write-Host ""
