const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const { organizeDesktop } = require('./actions/desktopOrganizer');
const { getSystemStatus, launchApp, activateMode, searchWeb, openWebsite, adjustVolume, playFirstYouTubeVideo } = require('./actions/systemController');
const { createProject } = require('./actions/projectGenerator');
const { classifyIntent, extractEntity, getTimeResponse, PERSONALITY_RESPONSES, pickRandom } = require('./actions/nluEngine');
const { thinkAndAnswer, queryGeminiAgent, runGeminiAgentLoop, testGeminiKey, loadConfig, saveConfig } = require('./actions/aiBrain');
const { executeGestureAction } = require('./actions/gestureController');
const mouseBridge = require('./actions/mouseBridge');
const {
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
} = require('./actions/proTools');
const {
  loadMemory,
  addFact,
  addMacro,
  deleteMemoryItem,
  findMatchingMacro,
  pushHistory,
  getConversationContext,
  clearHistory
} = require('./actions/memoryStore');

const PORT = process.env.PORT || 3333;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg'
};

/**
 * Gemini 도구 호출(Function Call) 실제 PC 제어 실행기
 */
async function executeToolCall(name, args = {}) {
  switch (name) {
    case 'desktop_clean': {
      const res = organizeDesktop();
      return { action: 'desktop_clean', success: true, message: res.message, data: res };
    }
    case 'create_project': {
      const res = createProject(args.type || 'web', args.name || '');
      return { action: 'create_project', success: true, message: res.message, data: res };
    }
    case 'system_status': {
      const status = await getSystemStatus();
      return { action: 'system_status', success: true, message: status.voiceReport, data: status };
    }
    case 'activate_mode': {
      const res = activateMode(args.mode || '코딩');
      return { action: 'activate_mode', success: true, message: res.message };
    }
    case 'adjust_volume': {
      const res = adjustVolume(args.direction || 'up');
      return { action: 'volume', success: true, message: res.message };
    }
    case 'open_website': {
      const res = openWebsite(args.url || 'https://www.naver.com/', args.name || '웹사이트');
      return { action: 'open_website', success: true, message: res.message };
    }
    case 'search_web': {
      const res = await searchWeb(args.query || '', args.platform || 'naver', true);
      return { action: 'search', success: true, message: res.message };
    }
    case 'play_youtube_first': {
      const res = await playFirstYouTubeVideo(args.query || '');
      return { action: 'play_youtube', success: true, message: res.message, data: res };
    }
    case 'launch_app': {
      const res = launchApp(args.app || 'notepad');
      return { action: 'launch_app', success: true, message: res.message };
    }
    case 'show_all_windows': {
      const res = await executeGestureAction('window_switcher');
      return { action: 'show_all_windows', success: true, message: res.message };
    }
    case 'minimize_all': {
      const res = await executeGestureAction('minimize_all');
      return { action: 'minimize_all', success: true, message: res.message };
    }
    case 'toggle_gesture': {
      return {
        action: 'mode_gesture',
        success: true,
        message: '보스, 손동작 제어 센서를 활성화합니다. 손가락을 쫙 폈다 오므리면 열린 모든 화면을 보실 수 있습니다.'
      };
    }
    case 'remember_fact': {
      const entry = addFact(args.topic || '학습 정보', args.content || '');
      return {
        action: 'teach_fact',
        success: !!entry,
        message: entry ? `보스, "${entry.topic}" 내용을 영구 기억했습니다.` : '기억할 내용을 파악하지 못했습니다.',
        data: entry
      };
    }
    case 'learn_macro': {
      const entry = addMacro(args.trigger || '', args.actions || []);
      return {
        action: 'teach_macro',
        success: !!entry,
        message: entry ? `보스, 앞으로 "${entry.trigger}"라고 말씀하시면 즉시 실행하겠습니다.` : '단축 명령 등록에 실패했습니다.',
        data: entry
      };
    }
    case 'get_current_time': {
      return { action: 'time_date', success: true, message: getTimeResponse() };
    }
    case 'list_desktop_files': {
      const res = listDesktopFiles();
      return { action: 'list_desktop_files', success: res.success, data: res, message: `바탕화면에 폴더 ${res.totalFolders || 0}개, 파일 ${res.totalFiles || 0}개가 있습니다.` };
    }
    case 'list_open_windows': {
      const res = await listOpenWindows();
      const names = (res.windows || []).map(w => `${w.process}(${w.title})`).join(', ');
      return { action: 'list_open_windows', success: true, data: res, message: names ? `현재 열린 창: ${names}` : '현재 열려있는 일반 창이 없습니다.' };
    }
    case 'focus_window': {
      const res = await focusOrCloseWindow(args.target, args.mode || 'focus');
      return { action: 'focus_window', success: res.success, message: res.message };
    }
    case 'read_clipboard': {
      const res = await readClipboard();
      return { action: 'read_clipboard', success: res.success, text: res.text, message: res.success ? `클립보드 내용(${res.text.length}자)을 읽었습니다.` : res.message };
    }
    case 'write_clipboard': {
      const res = await writeClipboard(args.text || '');
      return { action: 'write_clipboard', success: res.success, message: res.success ? '클립보드에 복사해 두었습니다.' : '클립보드 복사에 실패했습니다.' };
    }
    case 'create_smart_document': {
      const res = createSmartDocument(args.title, args.content, args.format || 'md');
      return { action: 'create_smart_document', success: res.success, filePath: res.filePath, message: res.message };
    }
    case 'take_screenshot': {
      const res = await takeScreenshot();
      return { action: 'take_screenshot', success: res.success, filePath: res.filePath, message: res.message };
    }
    case 'media_control': {
      const res = await mediaControl(args.action || 'toggle');
      return { action: 'media_control', success: res.success, message: res.message };
    }
    case 'fetch_live_info': {
      const res = await fetchLiveWebInfo(args.query || '');
      return { action: 'fetch_live_info', success: res.success, query: res.query, url: res.url, snippet: res.snippet };
    }
    case 'set_reminder': {
      const res = addReminder(args.seconds, args.message);
      return { action: 'set_reminder', success: res.success, data: res, message: res.message };
    }
    default:
      return { action: 'unknown', success: false, message: '' };
  }
}

/**
 * 다중 명령 분해기 (Multi-Action Chaining)
 */
function splitMultiCommands(rawText) {
  // 매크로/지식 학습 문장은 분해하지 않고 통째로 유지
  if (/(?:라고\s*(?:하면|말하면|기억|학습|외워)|기억해|학습해|외워둬|알아둬)/.test(rawText)) {
    return [rawText];
  }
  const norm = rawText
    .replace(/(?:그리고|그\s*다음에|한\s*다음에|다음에|또한)/g, ' | ')
    .replace(/([가-힣0-9a-zA-Z]+)(?:하고|한\s*뒤에|한\s*후에|한뒤|한후)\s+/g, (m, p1) => `${p1} | `)
    .replace(/(정리하|정리|치우|열|켜|끄|만들|검색하|실행하|보|듣)고\s+/g, (m, p1) => `${p1} | `);
  const parts = norm.split('|').map(s => s.trim()).filter(s => s.length >= 2);
  return parts.length > 1 ? parts : [rawText];
}

/**
 * 자연어 맞춤 매크로 학습 파싱
 * 예: "앞으로 '작업 시작'이라고 하면 메모장 열고 네이버 들어가줘"
 */
function parseTeachMacro(rawText) {
  const cleaned = rawText
    .replace(/자비스야?|헤이\s*자비스|jarvis/gi, '')
    .replace(/앞으로\s*/g, '')
    .trim();

  const match = cleaned.match(/^['"]?(.+?)['"]?\s*(?:이?라고\s*(?:하면|말하면)|하면)\s+(.+)$/);
  if (!match) return null;

  const trigger = match[1].trim();
  const actionPart = match[2]
    .replace(/(?:학습해줘|기억해줘|등록해줘)$/g, '')
    .trim();

  if (trigger.length < 2 || actionPart.length < 2) return null;
  const actions = splitMultiCommands(actionPart);
  return { trigger, actions };
}

/**
 * 자연어 지식 학습 파싱
 * 예: "기억해: 내 차 번호는 1234야", "내 생일은 5월 10일이라고 학습해줘"
 */
function parseTeachFact(rawText) {
  let cleaned = rawText
    .replace(/자비스야?|헤이\s*자비스|jarvis/gi, '')
    .replace(/앞으로\s*/g, '')
    .trim();

  // 패턴 1: "기억해: ...", "학습해 ..."
  const prefixMatch = cleaned.match(/^(?:기억해(?:줘)?|학습해(?:줘)?|외워(?:줘)?|알아둬|메모해둬)[:\s]+(.+)$/);
  if (prefixMatch) {
    const content = prefixMatch[1].trim();
    const topicMatch = content.match(/^(.+?)(?:은|는|이|가)\s+/);
    return { topic: topicMatch ? topicMatch[1].trim() : content.slice(0, 20), content };
  }

  // 패턴 2: "...라고 기억해줘 / 학습해줘"
  const suffixMatch = cleaned.match(/^(.+?)(?:이?라고|라고)?\s*(?:기억해(?:줘)?|학습해(?:줘)?|외워(?:줘)?|알아둬|메모해둬|학습시켜(?:줘)?)$/);
  if (suffixMatch) {
    const content = suffixMatch[1].trim();
    const topicMatch = content.match(/^(.+?)(?:은|는|이|가)\s+/);
    return { topic: topicMatch ? topicMatch[1].trim() : content.slice(0, 20), content };
  }

  return null;
}

/**
 * 단일 명령 처리 엔진 (0원 무설정 모드용 정밀 처리)
 */
async function processSingleCommand(rawText, depth = 0) {
  if (!rawText || !rawText.trim()) {
    return { success: false, message: '보스, 명령을 듣지 못했습니다. 다시 말씀해 주세요.' };
  }

  let text = rawText.trim().toLowerCase();
  text = text.replace(/자비스야?|헤이\s*자비스|자비서|자비수|잡있어|jarvis/gi, '').trim();
  if (!text) {
    return { success: true, action: 'greeting', message: '네, 보스. 무엇을 도와드릴까요?' };
  }

  console.log(`[NLU] 처리할 명령: "${text}"`);

  // 0. 보스가 직접 학습시킨 맞춤 매크로가 있는지 최우선 확인
  if (depth === 0) {
    const matchedMacro = findMatchingMacro(text);
    if (matchedMacro) {
      console.log(`[Memory] 학습된 매크로 실행: "${matchedMacro.trigger}" ->`, matchedMacro.actions);
      const subResults = [];
      for (const act of matchedMacro.actions) {
        subResults.push(await processSingleCommand(act, depth + 1));
      }
      const msgs = subResults.map(r => r.message).filter(Boolean);
      return {
        action: 'macro_executed',
        success: true,
        message: `보스, 학습해 둔 "${matchedMacro.trigger}" 명령을 실행했습니다. ${msgs.join(' ')}`,
        data: subResults
      };
    }
  }

  // 1. 매크로/지식 직접 학습 패턴 체크
  const macroDef = parseTeachMacro(rawText);
  if (macroDef) {
    const saved = addMacro(macroDef.trigger, macroDef.actions);
    if (saved) {
      return {
        action: 'teach_macro',
        success: true,
        message: `보스, 학습 완료했습니다! 앞으로 "${saved.trigger}"라고 말씀하시면 "${saved.actions.join(', ')}" 작업을 바로 실행하겠습니다.`,
        data: saved
      };
    }
  }

  const factDef = parseTeachFact(rawText);
  if (factDef) {
    const saved = addFact(factDef.topic, factDef.content);
    if (saved) {
      return {
        action: 'teach_fact',
        success: true,
        message: `보스, "${saved.topic}"에 대한 내용을 영구 기억했습니다.`,
        data: saved
      };
    }
  }

  // 2. NLU 의도 분류
  const intents = classifyIntent(text);
  const top = intents[0];
  const entity = extractEntity(text);
  console.log(`[NLU] 1순위 의도:`, top ? `${top.id}(${top.score})` : '없음');

  // 3. 학습 목록 보기
  if (top && top.id === 'list_memory') {
    const mem = loadMemory();
    return {
      action: 'list_memory',
      success: true,
      message: `보스, 현재 제가 학습해 둔 지식은 ${mem.facts.length}건, 맞춤 단축 명령은 ${mem.macros.length}개입니다. 상단의 AI 두뇌 및 학습 센터에서 자세히 확인하실 수 있습니다.`,
      data: mem
    };
  }

  // 4. AI 두뇌 상태
  if (top && top.id === 'brain_status') {
    const cfg = loadConfig();
    const mem = loadMemory();
    const hasKey = !!cfg.geminiApiKey;
    return {
      action: 'brain_status',
      success: true,
      message: hasKey
        ? `보스, 현재 Google Gemini 초지능 엔진과 ${mem.facts.length + mem.macros.length}개의 맞춤형 학습 기억이 모두 가동 중입니다.`
        : `보스, 현재 하이브리드 자율 지능 v5.0(학습 기억 ${mem.facts.length + mem.macros.length}건)으로 작동 중입니다. 상단의 AI 두뇌 설정에서 0원 무료 Gemini API 키를 한 번만 등록하시면 저와 똑같은 제미나이 급 초지능으로 즉시 진화합니다.`
    };
  }

  // 5. 뉴스 브리핑
  if (top && top.id === 'news') {
    await searchWeb('오늘 주요 뉴스', 'naver', false);
    return { action: 'news', success: true, message: '보스, 네이버 실시간 주요 뉴스 헤드라인을 띄웠습니다.' };
  }

  // 6. 프로 기능 빠른 로컬 처리 (스크린샷, 미디어 제어, 창/파일 목록, 타이머, 열린 화면 보기)
  if (top && top.id === 'show_all_windows') {
    return await executeToolCall('show_all_windows');
  }
  if (top && top.id === 'minimize_all') {
    return await executeToolCall('minimize_all');
  }
  if (top && top.id === 'take_screenshot') {
    return await executeToolCall('take_screenshot');
  }
  if (top && top.id === 'media_control') {
    const dir = text.includes('다음') ? 'next' : (text.includes('이전') ? 'prev' : 'toggle');
    return await executeToolCall('media_control', { action: dir });
  }
  if (top && top.id === 'list_open_windows') {
    return await executeToolCall('list_open_windows');
  }
  if (top && top.id === 'list_desktop_files') {
    const res = listDesktopFiles();
    const sample = (res.files || []).slice(0, 6).map(f => f.name).join(', ');
    return {
      action: 'list_desktop_files',
      success: true,
      data: res,
      message: `보스, 바탕화면에 폴더 ${res.totalFolders}개와 파일 ${res.totalFiles}개가 있습니다. 주요 파일: ${sample || '없음'}`
    };
  }
  // 로컬 타이머 파싱: "10초 뒤에 ~", "5분 타이머"
  const timerMatch = text.match(/(\d+)\s*(초|분|시간)\s*(?:뒤에|후에|후|뒤|타이머|알람|알림)?\s*(.*)/);
  if (timerMatch && /(뒤에|후에|타이머|알람|알림|깨워|알려)/.test(text)) {
    const num = parseInt(timerMatch[1], 10);
    const unit = timerMatch[2];
    const mult = unit === '시간' ? 3600 : (unit === '분' ? 60 : 1);
    const msg = (timerMatch[3] || '').replace(/(라고|알려줘|해줘|맞춰줘|설정해줘)/g, '').trim() || '설정하신 타이머 시간입니다!';
    return await executeToolCall('set_reminder', { seconds: num * mult, message: msg });
  }

  // 7. 명확한 시스템 제어 액션 실행
  const systemActionIds = [
    'desktop_clean', 'create_web', 'create_python', 'create_memo',
    'system_status', 'mode_coding', 'mode_relax', 'mode_gesture',
    'volume_up', 'volume_down', 'volume_mute',
    'open_naver', 'search_naver', 'play_youtube_first', 'open_youtube', 'search_youtube', 'open_google',
    'launch_app', 'shutdown', 'time_date'
  ];

  if (top && top.score >= 12 && systemActionIds.includes(top.id)) {
    switch (top.id) {
      case 'play_youtube_first': {
        const res = await playFirstYouTubeVideo(rawText);
        return { action: 'play_youtube', success: true, message: res.message, data: res };
      }
      case 'desktop_clean':
        return await executeToolCall('desktop_clean');
      case 'create_web':
        return await executeToolCall('create_project', { type: 'web', name: entity });
      case 'create_python':
        return await executeToolCall('create_project', { type: 'python', name: entity });
      case 'create_memo':
        return await executeToolCall('create_project', { type: 'memo', name: entity });
      case 'system_status':
        return await executeToolCall('system_status');
      case 'mode_coding':
        return await executeToolCall('activate_mode', { mode: '코딩' });
      case 'mode_relax':
        return await executeToolCall('activate_mode', { mode: '휴식' });
      case 'mode_gesture':
        return await executeToolCall('toggle_gesture');
      case 'volume_up':
        return await executeToolCall('adjust_volume', { direction: 'up' });
      case 'volume_down':
        return await executeToolCall('adjust_volume', { direction: 'down' });
      case 'volume_mute':
        return await executeToolCall('adjust_volume', { direction: 'mute' });
      case 'open_naver':
        return await executeToolCall('open_website', { url: 'https://www.naver.com/', name: '네이버' });
      case 'search_naver':
        return await executeToolCall('search_web', { query: entity || text, platform: 'naver' });
      case 'open_youtube':
        return await executeToolCall('open_website', { url: 'https://www.youtube.com/', name: '유튜브' });
      case 'search_youtube':
        return await executeToolCall('search_web', { query: entity || text, platform: 'youtube' });
      case 'open_google':
        return await executeToolCall('open_website', { url: 'https://www.google.com/', name: '구글' });
      case 'launch_app': {
        const appMap = {
          '메모장': '메모장', 'notepad': '메모장',
          '계산기': '계산기', 'calc': '계산기',
          '그림판': '그림판',
          '탐색기': '탐색기',
          '크롬': '크롬', 'chrome': '크롬',
          '엣지': '엣지', 'edge': '엣지',
          '비주얼 스튜디오': '코드', 'vscode': '코드',
          '브라우저': '크롬'
        };
        let appName = '';
        for (const [kw, name] of Object.entries(appMap)) {
          if (text.includes(kw)) { appName = name; break; }
        }
        return await executeToolCall('launch_app', { app: appName || entity || 'notepad' });
      }
      case 'time_date':
        return await executeToolCall('get_current_time');
      case 'shutdown': {
        if (text.includes('취소')) {
          exec('shutdown /a', () => {});
          return { action: 'shutdown', success: true, message: '보스, 예약된 시스템 종료를 취소했습니다.' };
        }
        if (text.includes('재부팅') || text.includes('리부팅') || text.includes('restart')) {
          exec('shutdown /r /t 10', () => {});
          return { action: 'shutdown', success: true, message: '보스, 10초 후 시스템을 재부팅합니다.' };
        }
        if (text.includes('절전') || text.includes('잠자기')) {
          exec('rundll32.exe powrprof.dll,SetSuspendState 0,1,0', () => {});
          return { action: 'shutdown', success: true, message: '보스, 절전 모드로 전환합니다.' };
        }
        exec('shutdown /s /t 30', () => {});
        return { action: 'shutdown', success: true, message: '보스, 30초 후 시스템을 종료합니다. 취소하려면 "종료 취소"라고 말씀하세요.' };
      }
    }
  }

  // 8. 후속 문맥 연결 ("그거 유튜브로 틀어줘", "그거 네이버 검색해줘")
  const ctx = getConversationContext();
  if (/(그거|방금\s*거|그것)/.test(text) && ctx.lastTopic) {
    if (/(유튜브|영상|노래|틀어)/.test(text)) {
      return await executeToolCall('play_youtube_first', { query: ctx.lastTopic });
    }
    if (/(검색|네이버|찾아)/.test(text)) {
      return await executeToolCall('search_web', { query: ctx.lastTopic, platform: 'naver' });
    }
  }

  // 9. 명시적 일반 검색 / 날씨 요청
  if (top && top.id === 'weather') {
    await searchWeb('오늘 날씨', 'naver', false);
    return { action: 'search', success: true, message: '보스, 네이버에서 현재 날씨 예보를 띄웠습니다.' };
  }
  if (top && top.id === 'search_general' && entity.length >= 2) {
    return await executeToolCall('search_web', { query: entity, platform: 'naver' });
  }

  // 10. 지능형 AI 두뇌 탐색 (계산기, 학습 기억, 일상 대화, 위키백과, 무료 LLM)
  const brainResult = await thinkAndAnswer(rawText);
  if (brainResult && brainResult.success && brainResult.message) {
    return {
      action: brainResult.source || 'ai_brain',
      success: true,
      topic: brainResult.topic || entity,
      url: brainResult.url || '',
      message: brainResult.message,
      data: brainResult
    };
  }

  // 11. 인사/자기소개/감사
  if (top && top.id === 'greeting') {
    return { action: 'greeting', success: true, message: pickRandom(PERSONALITY_RESPONSES.greeting) };
  }
  if (top && top.id === 'who_are_you') {
    return { action: 'intro', success: true, message: pickRandom(PERSONALITY_RESPONSES.who_are_you) };
  }
  if (top && top.id === 'thanks') {
    return { action: 'thanks', success: true, message: pickRandom(PERSONALITY_RESPONSES.thanks) };
  }

  // 12. 스마트 폴백 (무조건 웹창 띄우지 않고 정중히 안내 + 학습 방법 제안)
  return {
    success: true,
    action: 'clarify',
    message: `보스, "${rawText}" 말씀의 뜻을 정확히 파악하지 못했습니다. 웹에서 검색해 드릴까요, 아니면 상단 [AI 두뇌 및 학습 센터]에서 새로운 명령으로 저에게 가르쳐 주시겠습니까?`
  };
}

/**
 * ─── 자비스 지능형 명령 처리 종합 엔트리 (v5.0) ──────────────
 */
async function processJarvisCommand(rawText) {
  if (!rawText || !rawText.trim()) {
    return { success: false, message: '보스, 명령을 듣지 못했습니다. 다시 말씀해 주세요.' };
  }

  const cfg = loadConfig();
  let finalResult = null;

  // [1순위] 보스가 직접 등록한 맞춤 단축 명령 매크로는 Gemini보다 먼저 즉시 실행
  const cleanedForMacro = rawText.trim().toLowerCase().replace(/자비스야?|헤이\s*자비스|jarvis/gi, '').trim();
  const matchedMacro = findMatchingMacro(cleanedForMacro);

  // [2순위] Gemini API 키가 등록되어 있으면 멀티턴 제미나이 에이전트 루프 실행 (도구 결과 읽고 추론!)
  if (!matchedMacro && cfg.geminiApiKey) {
    const geminiRes = await runGeminiAgentLoop(rawText, cfg.geminiApiKey, executeToolCall);
    if (geminiRes && geminiRes.success) {
      const toolResults = (geminiRes.executedTools || []).map(t => t.result);
      const combinedMsg = geminiRes.text
        || toolResults.map(t => t.message).filter(Boolean).join(' ')
        || '보스, 요청하신 작업을 완료했습니다.';

      const primaryTool = toolResults[0] || {};
      finalResult = {
        action: primaryTool.action || 'gemini',
        success: true,
        model: geminiRes.model,
        toolsUsed: (geminiRes.executedTools || []).map(t => t.name),
        message: combinedMsg,
        data: primaryTool.data || toolResults
      };
    }
  }

  // [3순위] 무설정 하이브리드 자율 두뇌 (매크로 + 다중 명령 체이닝 + NLU + AI Brain)
  if (!finalResult) {
    const subCommands = splitMultiCommands(rawText);
    if (subCommands.length <= 1) {
      finalResult = await processSingleCommand(rawText);
    } else {
      console.log(`[Multi-Action] 감지된 하위 명령 ${subCommands.length}개:`, subCommands);
      const results = [];
      for (const cmd of subCommands) {
        const res = await processSingleCommand(cmd);
        results.push({ cmd, res });
      }
      const messages = results.map(r => r.res.message).filter(Boolean);
      finalResult = {
        action: 'multi_action',
        success: true,
        message: `보스, 요청하신 ${subCommands.length}가지 작업을 순차적으로 완료했습니다. ${messages.join(' 또한, ')}`,
        data: results
      };
    }
  }

  // 대화 맥락 저장 (연속 대화용)
  pushHistory('user', rawText, { topic: finalResult?.topic });
  if (finalResult && finalResult.message) {
    pushHistory('model', finalResult.message, {
      action: finalResult.action,
      topic: finalResult.topic,
      url: finalResult.url
    });
  }

  return finalResult;
}

/**
 * ─── HTTP 서버 ─────────────────────────────────────────
 */
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    return res.end();
  }

  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname;

  if (pathname.startsWith('/api/')) {
    const sendJson = (data, statusCode = 200) => {
      res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };

    const getRequestBody = () => new Promise((resolve) => {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try { resolve(body ? JSON.parse(body) : {}); }
        catch { resolve({}); }
      });
    });

    if (pathname === '/api/command' && req.method === 'POST') {
      const body = await getRequestBody();
      const result = await processJarvisCommand(body.command || '');
      return sendJson(result);
    }

    if (pathname === '/api/clean-desktop' && req.method === 'POST') {
      const body = await getRequestBody();
      return sendJson(organizeDesktop(body));
    }

    if (pathname === '/api/system-status' && req.method === 'GET') {
      return sendJson(await getSystemStatus());
    }

    if (pathname === '/api/create-project' && req.method === 'POST') {
      const body = await getRequestBody();
      return sendJson(createProject(body.type || 'web', body.name));
    }

    if (pathname === '/api/launch-app' && req.method === 'POST') {
      const body = await getRequestBody();
      return sendJson(launchApp(body.app || 'notepad'));
    }

    if (pathname === '/api/gesture-action' && req.method === 'POST') {
      const body = await getRequestBody();
      const resData = await executeGestureAction(body.action || '', body.param || '');
      return sendJson(resData);
    }

    if (pathname === '/api/mouse/move' && req.method === 'POST') {
      const body = await getRequestBody();
      if (typeof body.x === 'number' && typeof body.y === 'number') {
        mouseBridge.move(body.x, body.y);
      }
      return sendJson({ ok: true });
    }

    if (pathname === '/api/mouse/click' && req.method === 'POST') {
      const body = await getRequestBody();
      if (body.double) mouseBridge.doubleClick();
      else mouseBridge.click();
      return sendJson({ ok: true, clicked: true });
    }

    // AI 두뇌 설정 조회
    if (pathname === '/api/brain-config' && req.method === 'GET') {
      const cfg = loadConfig();
      const mem = loadMemory();
      return sendJson({
        hasGeminiKey: !!cfg.geminiApiKey,
        brainMode: cfg.brainMode || 'hybrid',
        factCount: mem.facts.length,
        macroCount: mem.macros.length
      });
    }

    // AI 두뇌 설정 저장
    if (pathname === '/api/brain-config' && req.method === 'POST') {
      const body = await getRequestBody();
      const cfg = loadConfig();
      if (typeof body.geminiApiKey === 'string') {
        cfg.geminiApiKey = body.geminiApiKey.trim();
      }
      if (body.brainMode) {
        cfg.brainMode = body.brainMode;
      }
      saveConfig(cfg);
      return sendJson({
        success: true,
        hasGeminiKey: !!cfg.geminiApiKey,
        message: cfg.geminiApiKey
          ? '보스, Google Gemini 초지능 엔진이 성공적으로 등록되었습니다. 이제 제미나이 급으로 대화하고 명령을 수행합니다.'
          : '보스, 기본 완전 무료 자율 지능 모드로 설정되었습니다.'
      });
    }

    // Gemini 키 연결 테스트
    if (pathname === '/api/brain-test' && req.method === 'POST') {
      const body = await getRequestBody();
      const cfg = loadConfig();
      const keyToTest = (body.geminiApiKey || '').trim() || cfg.geminiApiKey;
      const result = await testGeminiKey(keyToTest);
      return sendJson(result);
    }

    // AI 학습 메모리 조회
    if (pathname === '/api/memory' && req.method === 'GET') {
      return sendJson(loadMemory());
    }

    // 지식(Fact) 직접 학습
    if (pathname === '/api/memory/fact' && req.method === 'POST') {
      const body = await getRequestBody();
      const entry = addFact(body.topic, body.content);
      if (!entry) return sendJson({ success: false, message: '주제와 내용을 입력해 주세요.' }, 400);
      return sendJson({ success: true, entry, message: `보스, "${entry.topic}" 지식을 학습했습니다.` });
    }

    // 맞춤 명령(Macro) 직접 학습
    if (pathname === '/api/memory/macro' && req.method === 'POST') {
      const body = await getRequestBody();
      const entry = addMacro(body.trigger, body.actions);
      if (!entry) return sendJson({ success: false, message: '호출어와 실행할 명령을 입력해 주세요.' }, 400);
      return sendJson({ success: true, entry, message: `보스, "${entry.trigger}" 단축 명령을 학습했습니다.` });
    }

    // 학습 항목 삭제
    if (pathname === '/api/memory/delete' && req.method === 'POST') {
      const body = await getRequestBody();
      const removed = deleteMemoryItem(body.id);
      return sendJson({ success: removed });
    }

    // 대화 맥락 초기화
    if (pathname === '/api/memory/clear-history' && req.method === 'POST') {
      clearHistory();
      return sendJson({ success: true });
    }

    // 실시간 알림 / 타이머 폴링
    if (pathname === '/api/notifications' && req.method === 'GET') {
      return sendJson({
        notifications: popDueNotifications(),
        activeReminders: getActiveReminders()
      });
    }

    // 현재 열린 창 목록 조회
    if (pathname === '/api/windows' && req.method === 'GET') {
      return sendJson(await listOpenWindows());
    }

    // 화면 즉시 캡처
    if (pathname === '/api/screenshot' && req.method === 'POST') {
      return sendJson(await takeScreenshot());
    }

    return sendJson({ error: 'Endpoint not found' }, 404);
  }

  // 정적 파일 서빙
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
      } else {
        res.writeHead(500);
        res.end(`Server Error: ${err.code}`);
      }
    } else {
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    }
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log('========================================================');
    console.log(`  J.A.R.V.I.S. Gemini-Class Hybrid AI v5.0: http://localhost:${PORT}`);
    console.log('  Gemini Agent + Local Training Memory + Stark Vision Ready.');
    console.log('========================================================');
  });
}

module.exports = {
  processJarvisCommand,
  splitMultiCommands,
  processSingleCommand
};
