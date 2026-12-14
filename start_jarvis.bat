@echo off
chcp 65001 >nul
title J.A.R.V.I.S. Core Server
cd /d "%~dp0"
cls
echo ========================================================
echo   [J.A.R.V.I.S.] AI Hybrid Core v4.0 Online
echo   Boss, system is active. Minimize this window.
echo ========================================================
echo.
REM 1. Port 3333 Cleanup
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3333"') do taskkill /f /pid %%a >nul 2>&1
REM 2. Start Node Server
start /b "" "C:\Program Files\nodejs\node.exe" server.js
ping 127.0.0.1 -n 2 >nul
REM 3. Launch App Window
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
    start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=http://localhost:3333 --window-size=1320,900
) else if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
    start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3333 --window-size=1320,900
) else (
    start http://localhost:3333
)
echo.
echo J.A.R.V.I.S. is running. Do not close this window.
pause >nul
