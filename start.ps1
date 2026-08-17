$wd = "C:\Users\LENOVO\OneDrive\Documents\Default Project\mido-minecraft-join\backend"
Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $wd -RedirectStandardOutput "$wd\backend.log" -RedirectStandardError "$wd\backend.err" -WindowStyle Hidden
Start-Process -FilePath "$wd\cloudflared-windows-amd64.exe" -ArgumentList "tunnel --url http://localhost:8080 --no-autoupdate" -WorkingDirectory $wd -RedirectStandardOutput "$wd\tunnel.log" -RedirectStandardError "$wd\tunnel.err" -WindowStyle Hidden
Start-Sleep -Seconds 12
$url = (Select-String -Path "$wd\tunnel.err" -Pattern "trycloudflare\.com" | ForEach-Object { ($_ -split '\|')[3] } | ForEach-Object { $_.Trim() })
if (-not $url) {
  $url = (Get-Content "$wd\tunnel.err" | Select-String -Pattern "https://.*trycloudflare\.com" | ForEach-Object { $_.Matches[0].Value })
}
Write-Host ""
Write-Host "=== Backend + Tunnel running ===" -ForegroundColor Green
Write-Host ""
Write-Host "New tunnel URL: $url"
Write-Host ""
Write-Host "Update BOTH of these now:"
Write-Host "1. Minefort -> Files -> plugins/MidoActivate/config.yml -> backend-url" -ForegroundColor Yellow
Write-Host "2. Notepad %APPDATA%\MidoX\config.json -> serverUrl" -ForegroundColor Yellow
Write-Host ""
Write-Host "Press Enter to stop both processes."
Read-Host
Stop-Process -Name node -Force -ErrorAction SilentlyContinue
Stop-Process -Name cloudflared-windows-amd64 -Force -ErrorAction SilentlyContinue
Write-Host "Stopped." -ForegroundColor Red
