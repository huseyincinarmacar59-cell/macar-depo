# Deppo otomatik yedek. Görev Zamanlayıcı günde üç kez çalıştırır, işi bitince kapanır.
# Sadece okur: Deppo'da hiçbir şeyi değiştirmez. Yalnızca kendi yedek dosyalarını siler.
param([string]$Klasor = (Split-Path $PSScriptRoot -Parent), [string]$Veri = "$env:LOCALAPPDATA\DeppoYedek", [int]$Deneme = 5, [int]$Bekle = 60,
  [string]$Jeton = "https://securetoken.googleapis.com/v1/token", [string]$Kok = "https://firestore.googleapis.com/v1")
$ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Anahtar = "AIzaSyANp6T99lwUHCk49x4M2P5XfJA9us4mJAI"
$Sinir = 30
$Uyari = Join-Path $Klasor "YEDEK ALINAMADI.txt"
$Kalip = '^Deppo (\d{4}-\d{2}-\d{2}) (sabah|ogle|aksam)\.json$'

function Coz($v) {
  if ($null -eq $v) { return $null }
  $p = @($v.PSObject.Properties)[0]
  switch ($p.Name) {
    "mapValue" { return (Alanlar $p.Value) }
    "arrayValue" { $l = @(); if ($p.Value.PSObject.Properties["values"]) { foreach ($x in $p.Value.values) { $l += , (Coz $x) } }; return , $l }
    "integerValue" { return [long]$p.Value }
    "doubleValue" { return [double]$p.Value }
    "booleanValue" { return [bool]$p.Value }
    "nullValue" { return $null }
    "timestampValue" { if ($p.Value -is [datetime]) { return $p.Value.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ") }; return [string]$p.Value }
    default { return $p.Value }
  }
}
function Alanlar($m) {
  $o = [ordered]@{}
  if ($m -and $m.PSObject.Properties["fields"]) { foreach ($p in $m.fields.PSObject.Properties) { $o[$p.Name] = Coz $p.Value } }
  return $o
}
function Liste($kod, $ad, $kimlik) {
  $hepsi = New-Object System.Collections.ArrayList; $sayfa = ""
  do {
    $u = "$Kok/projects/macar-stok/databases/(default)/documents/dukkanlar/$kod/${ad}?pageSize=300"
    if ($sayfa) { $u += "&pageToken=" + [uri]::EscapeDataString($sayfa) }
    $r = Invoke-RestMethod -Uri $u -Headers @{ Authorization = "Bearer $kimlik" } -TimeoutSec 60 -UseBasicParsing
    if ($r.PSObject.Properties["documents"]) {
      foreach ($d in $r.documents) { $o = [ordered]@{ id = ($d.name -split "/")[-1] }; $a = Alanlar $d; foreach ($k in $a.Keys) { $o[$k] = $a[$k] }; [void]$hepsi.Add($o) }
    }
    $sayfa = if ($r.PSObject.Properties["nextPageToken"]) { $r.nextPageToken } else { "" }
  } while ($sayfa)
  return , $hepsi
}
function YedekAl {
  $ayar = Get-Content (Join-Path $Veri "giris.json") -Raw -Encoding UTF8 | ConvertFrom-Json
  $acik = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR((ConvertTo-SecureString $ayar.jeton)))
  $t = Invoke-RestMethod -Method Post -Uri "${Jeton}?key=$Anahtar" -Body @{ grant_type = "refresh_token"; refresh_token = $acik } -TimeoutSec 60 -UseBasicParsing
  $kimlik = $t.id_token; $kod = $ayar.dukkan
  $depolar = Liste $kod "depolar" $kimlik; $ilaclar = Liste $kod "ilaclar" $kimlik; $hareketler = Liste $kod "hareketler" $kimlik
  $genel = 0; foreach ($x in (Liste $kod "ayar" $kimlik)) { if ($x.id -eq "genel" -and $x.genelSinir) { $genel = $x.genelSinir } }
  # Telefon listesi bilgi içindir; şifre özetleri yedeğe yazılmaz
  $tel = New-Object System.Collections.ArrayList
  foreach ($x in (Liste $kod "uyeler" $kimlik)) { [void]$tel.Add([ordered]@{ ad = $x.ad; cihaz = $x.cihaz; yetki = $x.yetki }) }
  if ($depolar.Count -eq 0 -or $ilaclar.Count -eq 0) { throw "Depo ya da ilaç listesi boş geldi." }
  $o = [ordered]@{ program = "macar-depo"; surum = "otomatik"; tarih = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ"); dukkan = $kod; genelSinir = $genel
    depolar = $depolar; ilaclar = $ilaclar; hareketler = $hareketler; telefonlar = $tel }
  $s = (Get-Date).Hour; $vakit = if ($s -lt 12) { "sabah" } elseif ($s -lt 17) { "ogle" } else { "aksam" }
  $ad = "Deppo $(Get-Date -Format 'yyyy-MM-dd') $vakit.json"; $hedef = Join-Path $Klasor $ad; $gecici = "$hedef.yarim"
  [IO.File]::WriteAllText($gecici, (ConvertTo-Json -InputObject $o -Depth 20 -Compress), (New-Object Text.UTF8Encoding $false))
  # Yazılanı geri okuyup say: eksikse eski yedeklere dokunma
  $metin = [IO.File]::ReadAllText($gecici)
  if ($metin.Length -lt 50 -or -not $metin.EndsWith("}") -or ([regex]::Matches($metin, '"ilacAd":')).Count -lt $hareketler.Count) { Remove-Item -LiteralPath $gecici; throw "Yedek dosyası eksik yazıldı." }
  Move-Item -LiteralPath $gecici -Destination $hedef -Force
  $sira = @{ sabah = 1; ogle = 2; aksam = 3 }
  $eski = @(Get-ChildItem -LiteralPath $Klasor -File | Where-Object { $_.Name -match $Kalip } | Sort-Object { $null = $_.Name -match $Kalip; $Matches[1] + $sira[$Matches[2]] } -Descending | Select-Object -Skip $Sinir)
  foreach ($e in $eski) { Remove-Item -LiteralPath $e.FullName }
  if (Test-Path -LiteralPath $Uyari) { Remove-Item -LiteralPath $Uyari }
  return "$ad alındı: $($ilaclar.Count) ilaç, $($hareketler.Count) hareket, $($depolar.Count) depo."
}
$son = $null
for ($n = 1; $n -le $Deneme; $n++) {
  try { Write-Output (YedekAl); exit 0 }
  catch { $son = $_.Exception.Message; if ($_.Exception.PSObject.Properties["Response"] -and $_.Exception.Response) { try { $son += " (kod $([int]$_.Exception.Response.StatusCode))" } catch {} } }
  if ($n -lt $Deneme) { Start-Sleep -Seconds $Bekle }
}
[IO.File]::WriteAllText($Uyari, "Deppo yedeği $(Get-Date -Format 'dd.MM.yyyy HH:mm') saatinde alınamadı.`r`nSebep: $son`r`n`r`nİnternet vardıysa kurulum klasöründeki KUR.bat dosyasını yeniden çalıştır.`r`nEski yedekler duruyor. Bir sonraki yedek alınınca bu dosya kendiliğinden silinir.`r`n", (New-Object Text.UTF8Encoding $true))
Write-Output "Alınamadı: $son"; exit 1
