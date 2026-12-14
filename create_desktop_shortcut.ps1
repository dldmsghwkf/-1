$desktopPath = [Environment]::GetFolderPath([System.Environment+SpecialFolder]::Desktop)
if (-not (Test-Path $desktopPath)) {
    $desktopPath = "C:\Users\jyung\Desktop"
}

$shortcutPath = Join-Path $desktopPath "J.A.R.V.I.S..lnk"
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)

$sc.TargetPath = "C:\Users\jyung\.gemini\antigravity\scratch\jarvis-ai\start_jarvis.bat"
$sc.WorkingDirectory = "C:\Users\jyung\.gemini\antigravity\scratch\jarvis-ai"
$sc.Description = "J.A.R.V.I.S. Iron Man Assistant"
$sc.IconLocation = "imageres.dll, 102"
$sc.Save()

Write-Host "바탕화면 바로가기 업데이트 완료: $shortcutPath"
