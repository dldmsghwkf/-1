# J.A.R.V.I.S. PowerShell Launcher
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "   ⚡ J.A.R.V.I.S. MARK VII PERSONAL ASSISTANT ONLINE" -ForegroundColor Yellow
Write-Host "   Welcome back, Boss!" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

$serverProcess = Start-Process node -ArgumentList "server.js" -PassThru -NoNewWindow
Start-Sleep -Seconds 2

$chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$edgePath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

if (Test-Path $chromePath) {
    Start-Process $chromePath -ArgumentList "--app=http://localhost:3333 --window-size=1300,880"
} elseif (Test-Path $edgePath) {
    Start-Process $edgePath -ArgumentList "--app=http://localhost:3333 --window-size=1300,880"
} else {
    Start-Process "http://localhost:3333"
}

Write-Host "`n[J.A.R.V.I.S.] 가동되었습니다. 종료하려면 아무 키나 누르십시오..." -ForegroundColor Green
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")

Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue
