/**
 * J.A.R.V.I.S. Commercial Pro Tools (v6.0)
 *
 * 실사용 & 상용 제품 수준의 PC 에이전트 도구 모음:
 *   - 바탕화면 / 작업폴더 실제 파일 조회
 *   - 실행 중인 윈도우 창 목록 조회 / 특정 창 포커스 / 닫기
 *   - 윈도우 클립보드 읽기 / 쓰기
 *   - AI 작성 문서/코드 저장 및 즉시 오픈
 *   - 화면 스크린샷 캡처 저장
 *   - 미디어 재생/일시정지/다음곡/이전곡 제어
 *   - 실시간 웹 정보(날씨/환율/뉴스/사실) 라이브 스니펫 추출
 *   - 실시간 타이머 & 리마인더 스케줄러
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');
const { getDesktopPath } = require('./desktopOrganizer');

// 알림/타이머 큐
const activeReminders = [];
const dueNotifications = [];

function runPowerShell(psCmd, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const encoded = Buffer.from(psCmd, 'utf16le').toString('base64');
    exec(`powershell -NoProfile -EncodedCommand ${encoded}`, { timeout: timeoutMs }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: (stdout || '').trim(),
        stderr: (stderr || '').trim()
      });
    });
  });
}

/**
 * 1. 바탕화면 및 Jarvis_Creations 파일 목록 조회
 */
function listDesktopFiles() {
  const desktopPath = getDesktopPath();
  const files = [];
  const folders = [];

  try {
    if (fs.existsSync(desktopPath)) {
      for (const name of fs.readdirSync(desktopPath)) {
        if (name.toLowerCase() === 'desktop.ini') continue;
        const full = path.join(desktopPath, name);
        try {
          const stat = fs.lstatSync(full);
          if (stat.isDirectory()) folders.push(name);
          else files.push({ name, ext: path.extname(name).toLowerCase(), sizeKB: Math.round(stat.size / 1024) });
        } catch (e) {}
      }
    }
  } catch (e) {
    return { success: false, desktopPath, error: e.message };
  }

  return {
    success: true,
    desktopPath,
    totalFiles: files.length,
    totalFolders: folders.length,
    folders: folders.slice(0, 20),
    files: files.slice(0, 35)
  };
}

/**
 * 2. 현재 열려있는 윈도우 창 목록 조회
 */
async function listOpenWindows() {
  const ps = `Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object Id, ProcessName, MainWindowTitle | ConvertTo-Json -Compress`;
  const res = await runPowerShell(ps);
  if (!res.ok || !res.stdout) {
    return { success: true, windows: [] };
  }
  try {
    const parsed = JSON.parse(res.stdout);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return {
      success: true,
      windows: list.map(w => ({
        pid: w.Id,
        process: w.ProcessName,
        title: w.MainWindowTitle
      }))
    };
  } catch (e) {
    return { success: true, windows: [] };
  }
}

/**
 * 3. 특정 창 포커스(앞으로 가져오기) 또는 닫기
 */
async function focusOrCloseWindow(targetName, mode = 'focus') {
  const safeTarget = (targetName || '').replace(/['"`$]/g, '').trim();
  if (!safeTarget) return { success: false, message: '대상 창 이름을 지정해 주세요.' };

  if (mode === 'close') {
    const ps = `$p = Get-Process | Where-Object { $_.MainWindowTitle -like '*${safeTarget}*' -or $_.ProcessName -like '*${safeTarget}*' } | Select-Object -First 1; if ($p) { $p.CloseMainWindow() | Out-Null; Write-Output $p.MainWindowTitle }`;
    const res = await runPowerShell(ps);
    if (res.stdout) {
      return { success: true, message: `보스, "${res.stdout}" 창을 닫았습니다.` };
    }
    return { success: false, message: `보스, "${safeTarget}"와 일치하는 열린 창을 찾지 못했습니다.` };
  }

  const ps = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinFocus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
$p = Get-Process | Where-Object { $_.MainWindowTitle -like '*${safeTarget}*' -or $_.ProcessName -like '*${safeTarget}*' } | Select-Object -First 1
if ($p -and $p.MainWindowHandle -ne 0) {
  [WinFocus]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
  [WinFocus]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  Write-Output $p.MainWindowTitle
}
`;
  const res = await runPowerShell(ps);
  if (res.stdout) {
    return { success: true, message: `보스, "${res.stdout}" 창으로 전환했습니다.` };
  }
  return { success: false, message: `보스, "${safeTarget}" 창을 찾지 못했습니다.` };
}

/**
 * 4. 클립보드 읽기 / 쓰기
 */
async function readClipboard() {
  const res = await runPowerShell('Get-Clipboard -Raw');
  if (res.ok && res.stdout) {
    return { success: true, text: res.stdout.slice(0, 4000) };
  }
  return { success: false, text: '', message: '클립보드가 비어 있거나 읽을 수 없습니다.' };
}

async function writeClipboard(text) {
  if (!text) return { success: false };
  const b64 = Buffer.from(String(text), 'utf8').toString('base64');
  const ps = `$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}')); Set-Clipboard -Value $txt`;
  const res = await runPowerShell(ps);
  return { success: res.ok };
}

/**
 * 5. AI 생성 스마트 문서/코드 저장 및 열기
 */
function createSmartDocument(title, content, format = 'md') {
  const home = os.homedir();
  const primaryDir = path.join(home, 'Desktop', 'Jarvis_Creations', 'Notes');
  const fallbackDir = path.join(__dirname, '..', 'creations', 'Notes');

  let targetDir = primaryDir;
  try {
    if (!fs.existsSync(primaryDir)) fs.mkdirSync(primaryDir, { recursive: true });
  } catch (e) {
    targetDir = fallbackDir;
    if (!fs.existsSync(fallbackDir)) fs.mkdirSync(fallbackDir, { recursive: true });
  }

  const cleanTitle = (title || 'jarvis_note').replace(/[\\/:*?"<>|]/g, '_').slice(0, 50);
  const ext = ['md', 'txt', 'html', 'py', 'js'].includes(format) ? format : 'md';
  const stamp = new Date().toISOString().slice(0, 10);
  const filePath = path.join(targetDir, `${stamp}_${cleanTitle}.${ext}`);

  fs.writeFileSync(filePath, content || '', 'utf-8');
  exec(`start "" "${filePath}"`);

  return {
    success: true,
    filePath,
    message: `보스, "${cleanTitle}.${ext}" 문서를 작성하여 저장하고 열었습니다.`
  };
}

/**
 * 6. 화면 스크린샷 캡처
 */
async function takeScreenshot() {
  const home = os.homedir();
  let saveDir = path.join(home, 'Desktop', 'Jarvis_Creations', 'Screenshots');
  try {
    if (!fs.existsSync(saveDir)) fs.mkdirSync(saveDir, { recursive: true });
  } catch (e) {
    saveDir = path.join(__dirname, '..', 'creations', 'Screenshots');
    if (!fs.existsSync(saveDir)) fs.mkdirSync(saveDir, { recursive: true });
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filePath = path.join(saveDir, `screenshot_${stamp}.png`);

  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
$gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bmp.Save('${filePath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$gfx.Dispose()
$bmp.Dispose()
`;
  const res = await runPowerShell(ps, 6000);
  if (res.ok && fs.existsSync(filePath)) {
    return {
      success: true,
      filePath,
      message: `보스, 현재 화면을 캡처하여 저장했습니다. (${path.basename(filePath)})`
    };
  }
  return {
    success: false,
    message: '보스, 화면 캡처 중 권한 또는 디스플레이 오류가 발생했습니다.'
  };
}

/**
 * 7. 미디어 재생 제어 (재생/일시정지, 다음곡, 이전곡)
 */
async function mediaControl(action) {
  let vk = 0xB3; // VK_MEDIA_PLAY_PAUSE
  let label = '재생/일시정지를 전환했습니다.';
  if (action === 'next' || action.includes('다음')) {
    vk = 0xB0; // VK_MEDIA_NEXT_TRACK
    label = '다음 트랙으로 넘겼습니다.';
  } else if (action === 'prev' || action.includes('이전')) {
    vk = 0xB1; // VK_MEDIA_PREV_TRACK
    label = '이전 트랙으로 돌아갔습니다.';
  }

  const ps = `
Add-Type @"
using System.Runtime.InteropServices;
public class MediaKey {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);
}
"@
[MediaKey]::keybd_event(${vk}, 0, 0, 0)
[MediaKey]::keybd_event(${vk}, 0, 2, 0)
`;
  await runPowerShell(ps);
  return { success: true, message: `보스, ${label}` };
}

/**
 * 8. 실시간 웹 정보 스니펫 수집 (날씨, 환율, 최신 뉴스, 실시간 사실)
 */
async function fetchLiveWebInfo(query) {
  if (!query || query.trim().length < 2) return { success: false, snippet: '' };
  try {
    const url = 'https://search.naver.com/search.naver?query=' + encodeURIComponent(query.trim());
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'ko-KR,ko;q=0.9'
      }
    });
    clearTimeout(timeout);
    if (!res.ok) return { success: false, snippet: '' };

    const html = await res.text();
    // 메인 콘텐츠 영역 위주로 추출 (상단 메뉴 제거)
    const mainIdx = html.indexOf('id="main_pack"');
    const slice = mainIdx !== -1 ? html.slice(mainIdx, mainIdx + 45000) : html.slice(0, 45000);

    const cleanText = slice
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;|&#39;/g, ' ')
      .replace(/id="main_pack"[^>]*>/g, '')
      .replace(/검색옵션[\s\S]*?새 창 열림/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      success: cleanText.length > 20,
      query: query.trim(),
      url,
      snippet: cleanText.slice(0, 2200)
    };
  } catch (e) {
    return { success: false, snippet: '' };
  }
}

/**
 * 9. 실시간 타이머 & 리마인더 스케줄러
 */
function addReminder(seconds, message) {
  const sec = Math.max(1, Math.min(86400, parseInt(seconds, 10) || 60));
  const msg = (message || '설정하신 타이머가 완료되었습니다.').trim();
  const id = 'rem_' + Date.now();
  const dueAt = Date.now() + sec * 1000;

  const entry = { id, seconds: sec, message: msg, dueAt };
  activeReminders.push(entry);

  setTimeout(() => {
    const idx = activeReminders.findIndex(r => r.id === id);
    if (idx !== -1) activeReminders.splice(idx, 1);
    dueNotifications.push({
      id,
      type: 'reminder',
      message: `보스, 예약하신 알림입니다: ${msg}`,
      timestamp: Date.now()
    });
  }, sec * 1000);

  const min = Math.floor(sec / 60);
  const remSec = sec % 60;
  const timeText = min > 0 ? (remSec > 0 ? `${min}분 ${remSec}초` : `${min}분`) : `${remSec}초`;

  return {
    success: true,
    id,
    seconds: sec,
    message: `보스, ${timeText} 뒤에 "${msg}" 알림을 설정했습니다.`
  };
}

function getActiveReminders() {
  return activeReminders.map(r => ({
    id: r.id,
    message: r.message,
    remainingSeconds: Math.max(0, Math.round((r.dueAt - Date.now()) / 1000))
  }));
}

function popDueNotifications() {
  if (dueNotifications.length === 0) return [];
  return dueNotifications.splice(0, dueNotifications.length);
}

module.exports = {
  listDesktopFiles,
  listOpenWindows,
  focusOrCloseWindow,
  readClipboard,
  writeClipboard,
  createSmartDocument,
  takeScreenshot,
  mediaControl,
  fetchLiveWebInfo,
  addReminder,
  getActiveReminders,
  popDueNotifications
};
