$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$server = Join-Path $PSScriptRoot 'jellyfin\jellyfin.exe'
if (!(Test-Path $server)) { throw "Missing portable Jellyfin for Windows" }
$data = Join-Path $PSScriptRoot 'data'
$config = Join-Path $data 'config'
New-Item -Type Directory -Force -Path $config | Out-Null
$net = Join-Path $config 'network.xml'
if (!(Test-Path $net)) {
@'
<NetworkConfiguration>
  <EnableRemoteAccess>false</EnableRemoteAccess>
  <AutoDiscovery>false</AutoDiscovery>
  <EnableUPnP>false</EnableUPnP>
  <LocalNetworkAddresses><string>127.0.0.1</string></LocalNetworkAddresses>
</NetworkConfiguration>
'@ | Set-Content -LiteralPath $net -Encoding UTF8
}
if (Get-NetTCPConnection -LocalPort 8096 -State Listen -ErrorAction SilentlyContinue) {
    throw "Port 8096 already in use. Check http://127.0.0.1:8096"
}
& $server --datadir $data --configdir $config --webdir "$PSScriptRoot\jellyfin\jellyfin-web" --ffmpeg "$PSScriptRoot\jellyfin\ffmpeg.exe"
