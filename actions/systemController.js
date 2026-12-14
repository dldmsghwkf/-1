const os = require('os');
const { exec, spawn } = require('child_process');

/**
 * 시스템 상태 진단 (CPU, RAM, Uptime, 배터리)
 */
async function getSystemStatus() {
  const totalMemGB = (os.totalmem() / 1024 / 1024 / 1024).toFixed(1);
  const freeMemGB = (os.freemem() / 1024 / 1024 / 1024).toFixed(1);
  const usedMemPercent = Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100);
  const uptimeHours = Math.floor(os.uptime() / 3600);
  const uptimeMins = Math.floor((os.uptime() % 3600) / 60);

  let batteryInfo = { percent: null, isCharging: false };
  try {
    batteryInfo = await getBatteryInfo();
  } catch (e) {
    // 배터리 없는 데스크탑이거나 권한 이슈 시 무시
  }

  let batteryText = '';
  if (batteryInfo.percent !== null) {
    batteryText = `, 배터리는 ${batteryInfo.percent}% 남았습니다`;
  }

  const voiceReport = `보스, 현재 시스템 상태를 보고합니다. 메모리 사용량은 ${usedMemPercent}퍼센트이며, 시스템 가동 시간은 ${uptimeHours}시간 ${uptimeMins}분입니다${batteryText}. 모든 시스템 정상 가동 중입니다.`;

  return {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    cpuModel: os.cpus()[0]?.model || 'Unknown CPU',
    cpuCores: os.cpus().length,
    totalMemGB: `${totalMemGB} GB`,
    freeMemGB: `${freeMemGB} GB`,
    usedMemPercent: `${usedMemPercent}%`,
    uptime: `${uptimeHours}시간 ${uptimeMins}분`,
    battery: batteryInfo,
    voiceReport
  };
}

/**
 * 윈도우 배터리 정보 조회
 */
function getBatteryInfo() {
  return new Promise((resolve) => {
    const cmd = `powershell -NoProfile -Command "Get-CimInstance -ClassName Win32_Battery | Select-Object -Property EstimatedChargeRemaining, BatteryStatus | ConvertTo-Json"`;
    exec(cmd, { timeout: 3000 }, (error, stdout) => {
      if (error || !stdout.trim()) {
        return resolve({ percent: null, isCharging: false });
      }
      try {
        const data = JSON.parse(stdout);
        const item = Array.isArray(data) ? data[0] : data;
        const percent = item.EstimatedChargeRemaining || null;
        // BatteryStatus: 2 = Unknown/AC, 3 = Fully Charged, 6 = Charging
        const isCharging = item.BatteryStatus === 2 || item.BatteryStatus === 6;
        resolve({ percent, isCharging });
      } catch {
        resolve({ percent: null, isCharging: false });
      }
    });
  });
}

/**
 * 앱 실행기
 */
function launchApp(appName) {
  const lower = appName.toLowerCase();
  let cmd = '';
  let appTitle = appName;

  if (lower.includes('메모장') || lower === 'notepad') {
    cmd = 'notepad.exe';
    appTitle = '메모장';
  } else if (lower.includes('계산기') || lower === 'calc' || lower === 'calculator') {
    cmd = 'calc.exe';
    appTitle = '계산기';
  } else if (lower.includes('그림판') || lower === 'mspaint') {
    cmd = 'mspaint.exe';
    appTitle = '그림판';
  } else if (lower.includes('탐색기') || lower === 'explorer') {
    cmd = 'explorer.exe';
    appTitle = '파일 탐색기';
  } else if (lower.includes('코드') || lower.includes('vscode') || lower === 'code') {
    cmd = 'code';
    appTitle = 'VS Code';
  } else if (lower.includes('크롬') || lower === 'chrome') {
    cmd = 'start chrome';
    appTitle = 'Chrome 브라우저';
  } else if (lower.includes('엣지') || lower === 'edge') {
    cmd = 'start msedge';
    appTitle = 'Edge 브라우저';
  } else {
    cmd = `start ${appName}`;
  }

  exec(cmd, (err) => {
    // Ignore non-fatal launch errors
  });

  return {
    success: true,
    message: `보스, ${appTitle}을(를) 실행했습니다.`
  };
}

/**
 * 워크스페이스 모드 전환
 */
function activateMode(modeName) {
  const mode = modeName.toLowerCase();

  if (mode.includes('코딩') || mode.includes('개발') || mode === 'coding') {
    exec('code');
    exec('start https://github.com');
    return {
      success: true,
      mode: '코딩 모드',
      message: '보스, 코딩 모드를 활성화했습니다. VS Code와 개발 워크스페이스를 준비했습니다. 훌륭한 코드를 작성해 보십시오.'
    };
  }

  if (mode.includes('휴식') || mode.includes('힐링') || mode === 'relax') {
    exec('start https://www.youtube.com/results?search_query=lofi+hip+hop+radio');
    return {
      success: true,
      mode: '휴식 모드',
      message: '보스, 휴식 모드를 가동합니다. 편안한 로파이 음악을 준비했습니다. 잠시 머리를 식히십시오.'
    };
  }

  if (mode.includes('유튜브') || mode.includes('아이언맨')) {
    exec('start https://www.youtube.com/results?search_query=iron+man+theme+song');
    return {
      success: true,
      mode: '아이언맨 테마',
      message: '보스, 아이언맨 오리지널 사운드트랙을 재생합니다. 아크 리액터 출력 100% 가동!'
    };
  }

  return {
    success: false,
    message: `보스, "${modeName}" 모드를 찾지 못했습니다.`
  };
}

const https = require('https');

/**
 * 기업/브랜드/매장 공식 웹사이트 및 홈페이지 탐색
 */
async function findOfficialSite(query) {
  return new Promise((resolve) => {
    // 1. 알려진 주요 사이트 매핑 (즉각 응답)
    const knownSites = {
      '드론알씨랜드': 'https://dronercland.modoo.at/',
      '드론알시랜드': 'https://dronercland.modoo.at/',
      '드론알씨': 'https://dronercland.modoo.at/',
      '쿠팡': 'https://www.coupang.com/',
      '다나와': 'https://www.danawa.com/',
      '네이버': 'https://www.naver.com/',
      '유튜브': 'https://www.youtube.com/',
      '깃허브': 'https://github.com/',
      '넷플릭스': 'https://www.netflix.com/'
    };

    const clean = query.replace(/\s+/g, '').toLowerCase();
    for (const [key, url] of Object.entries(knownSites)) {
      if (clean.includes(key)) {
        return resolve(url);
      }
    }

    // 2. 네이버 검색결과에서 공식 홈페이지(모두 사이트 또는 링크) 실시간 탐색
    const searchUrl = 'https://search.naver.com/search.naver?query=' + encodeURIComponent(query);
    const req = https.get(searchUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      timeout: 2500
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        // modoo.at 형태의 홈페이지
        const modooMatch = data.match(/https?:\/\/[a-zA-Z0-9_\-]+\.modoo\.at/);
        if (modooMatch) {
          return resolve(modooMatch[0]);
        }

        // 웹사이트 섹션 link_tit 탐색
        const siteLinkMatch = data.match(/class=["'][^"']*link_tit[^"']*["'][^>]*href=["'](https?:\/\/[^"']+)["']/i) ||
                              data.match(/href=["'](https?:\/\/[^"']+)["'][^>]*class=["'][^"']*link_tit[^"']*["']/i);
        if (siteLinkMatch && !siteLinkMatch[1].includes('naver.com')) {
          return resolve(siteLinkMatch[1]);
        }

        resolve(null);
      });
    });

    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

/**
 * 웹사이트 직접 열기
 */
function openWebsite(url, siteName = '웹사이트') {
  exec(`start "" "${url}"`);
  return {
    success: true,
    message: `보스, ${siteName}에 접속했습니다.`
  };
}

/**
 * 웹 검색 및 공식 홈페이지 동시 접속 (기본: 네이버)
 */
async function searchWeb(rawQuery, platform = 'naver', openHomepage = true) {
  let cleanQuery = rawQuery
    .replace(/네이버(에서|에|로)?/g, '')
    .replace(/구글(에서|에|로)?/g, '')
    .replace(/유튜브(에서|에|로)?/g, '')
    .replace(/홈페이지(도|까지)?/g, '')
    .replace(/들어가(줘)?|열어(줘)?|켜(줘)?|가(줘)?|접속(해줘)?|검색해?(줘)?|찾아(줘)?/g, '')
    .trim();

  const query = cleanQuery || rawQuery;
  let searchUrl = '';
  let title = '네이버';

  // 플랫폼 결정: 사용자가 명시적으로 '구글'이나 '유튜브'를 부르지 않는 한 기본은 항상 '네이버'
  if (platform === 'youtube' || rawQuery.includes('유튜브')) {
    title = '유튜브';
    searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  } else if (platform === 'google' || rawQuery.includes('구글')) {
    title = '구글';
    searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
  } else {
    title = '네이버';
    searchUrl = `https://search.naver.com/search.naver?query=${encodeURIComponent(query)}`;
  }

  // 1. 네이버(또는 지정 포털) 검색 결과 창 열기
  exec(`start "" "${searchUrl}"`);

  // 2. 공식 홈페이지 탐색 및 동시 오픈
  let officialUrl = null;
  if (openHomepage && (title === '네이버' || platform === 'naver')) {
    try {
      officialUrl = await findOfficialSite(query);
    } catch (e) {
      officialUrl = null;
    }
  }

  if (officialUrl) {
    // 0.4초 간격으로 공식 홈페이지 탭 추가 오픈
    setTimeout(() => {
      exec(`start "" "${officialUrl}"`);
    }, 400);

    return {
      success: true,
      message: `보스, 네이버에서 "${query}" 검색 결과를 띄우고, 공식 홈페이지도 함께 열었습니다.`
    };
  }

  return {
    success: true,
    message: `보스, ${title}에서 "${query}" 검색 결과를 띄웠습니다.`
  };
}

/**
 * 시스템 볼륨 제어 (PowerShell 키 전송)
 */
function adjustVolume(action) {
  let keycode = 175; // Volume Up
  let text = '볼륨을 올렸습니다.';

  if (action === 'down' || action.includes('내려') || action.includes('줄여')) {
    keycode = 174; // Volume Down
    text = '볼륨을 낮췄습니다.';
  } else if (action === 'mute' || action.includes('음소거') || action.includes('뮤트')) {
    keycode = 173; // Mute
    text = '음소거를 전환했습니다.';
  }

  const psScript = `powershell -NoProfile -Command "(New-Object -ComObject WScript.Shell).SendKeys([char]${keycode})"`;
  exec(psScript);

  return {
    success: true,
    message: `보스, ${text}`
  };
}

/**
 * 유튜브 첫 번째 영상 즉시 탐색 및 재생
 */
async function playFirstYouTubeVideo(rawQuery = '') {
  let clean = rawQuery
    .replace(/자비스야?|헤이\s*자비스|jarvis/gi, '')
    .replace(/유튜브(에서|에|로)?/gi, '')
    .replace(/들어가(면|서|줘)?/g, '')
    .replace(/첫\s*번째|첫번째|첫\s*영상|첫영상|1번째|맨\s*위|맨\s*처음/g, '')
    .replace(/영상(까지)?|동영상(까지)?|노래(까지)?|음악(까지)?/g, '')
    .replace(/틀어(달라면|줘|줄래|주라)?|재생(해줘|해)?|켜(줘|줄래)?|킬수\s*있게(해줘)?|보여(줘)?|달라면|해달라면/g, '')
    .replace(/좀|한번|하나|해줘|해|줘|해봐|주세요/g, '')
    .trim();

  const searchQuery = clean || '인기 동영상';
  console.log(`[YouTube] 첫 번째 영상 검색: "${searchQuery}"`);

  let videoId = null;
  try {
    const searchUrl = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(searchQuery);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });
    clearTimeout(timeout);

    if (res.ok) {
      const html = await res.text();
      const idx = html.indexOf('/watch?v=');
      if (idx !== -1) {
        videoId = html.substring(idx + 9, idx + 20);
      }
    }
  } catch (e) {
    console.warn('[YouTube] 영상 검색 타임아웃 또는 실패:', e.message);
  }

  if (videoId) {
    const playUrl = `https://www.youtube.com/watch?v=${videoId}&autoplay=1`;
    exec(`start "" "${playUrl}"`);
    return {
      success: true,
      action: 'play_youtube',
      videoId,
      url: playUrl,
      message: clean
        ? `보스, 유튜브에서 "${clean}" 첫 번째 영상을 즉시 재생합니다.`
        : `보스, 유튜브 첫 번째 인기 영상을 즉시 재생합니다.`
    };
  }

  // 폴백: 검색 결과 페이지 오픈
  const fallbackUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;
  exec(`start "" "${fallbackUrl}"`);
  return {
    success: true,
    action: 'search_youtube',
    url: fallbackUrl,
    message: `보스, 유튜브에서 "${searchQuery}" 검색 결과를 띄웠습니다.`
  };
}

module.exports = {
  getSystemStatus,
  launchApp,
  activateMode,
  searchWeb,
  openWebsite,
  adjustVolume,
  playFirstYouTubeVideo
};
