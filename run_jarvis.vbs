Option Explicit
Dim WshShell, fso, appDir, chromePath, edgePath, nodeExe

Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

appDir = "C:\Users\jyung\.gemini\antigravity\scratch\jarvis-ai"
WshShell.CurrentDirectory = appDir

' 1. 기존 포트 3333 프로세스 자동 정리
WshShell.Run "cmd /c for /f ""tokens=5"" %a in ('netstat -aon ^| findstr "":3333 "" ^| findstr ""LISTENING""') do taskkill /f /pid %a", 0, True

' 2. 노드 실행 파일 결정
nodeExe = "node.exe"
If fso.FileExists("C:\Program Files\nodejs\node.exe") Then
    nodeExe = "C:\Program Files\nodejs\node.exe"
End If

' 3. 백그라운드 노드 서버 실행
WshShell.Run "cmd /c """"" & nodeExe & """ server.js""", 0, False

WScript.Sleep 1200

' 4. 브라우저 전용 앱 창 실행
chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
edgePath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

Dim appFlags
appFlags = " --app=http://localhost:3333 --window-size=1320,900"

If fso.FileExists(chromePath) Then
    WshShell.Run """" & chromePath & """" & appFlags, 1, False
ElseIf fso.FileExists(edgePath) Then
    WshShell.Run """" & edgePath & """" & appFlags, 1, False
Else
    WshShell.Run "http://localhost:3333", 1, False
End If
