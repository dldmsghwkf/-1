/**
 * J.A.R.V.I.S. Artificial Intelligence Brain Core (v5.0)
 *
 * 제미나이 급 초지능 & 자가 학습 하이브리드 두뇌:
 *   1. [Gemini Super-Intelligence Mode] (무료 Google AI Studio API Key 등록 시)
 *      - Gemini 2.5 Flash (+ 2.0 Flash 폴백) Function Calling & 10턴 연속 대화 기억
 *      - 사용자가 아무렇게나 자연스럽게 말해도 문맥을 파악해 PC 제어 + 지식 답변 동시 수행
 *      - 보스가 가르쳐준 지식/단축명령(brain_memory.json)을 실시간 프롬프트에 반영
 *
 *   2. [Zero-Cost Autonomous Mode] (API 키 없이도 100% 무료 즉시 작동)
 *      - 학습 기억소(Facts & Macros) 우선 검색
 *      - 스마트 수학/퍼센트/제곱 계산기
 *      - 위키백과 한국어 통합 검색 + 요약 엔진
 *      - 후속 문맥("그거 틀어줘", "다시 설명해") 처리
 *      - 무료 AI 폴백 + 자비스 페르소나 대화
 */

const fs = require('fs');
const path = require('path');
const { extractEntity } = require('./nluEngine');
const { fetchLiveWebInfo } = require('./proTools');
const {
  loadMemory,
  findRelevantFacts,
  getConversationContext
} = require('./memoryStore');

let cachedWorkingModel = null;

const CONFIG_FILE = path.join(__dirname, '..', 'config.json');

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
    }
  } catch (e) {
    console.warn('[Brain] config 로드 실패:', e.message);
  }
  return { geminiApiKey: '', brainMode: 'hybrid' };
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('[Brain] config 저장 실패:', e.message);
    return false;
  }
}

// ─── 1. 위키백과 실시간 통합 탐색 + 요약 엔진 ──────────────────
async function queryWikipedia(rawText) {
  const cleanKeyword = extractEntity(rawText)
    .replace(/^(그|이|저)\s*/, '')
    .replace(/[?\.!]/g, '')
    .trim();

  if (!cleanKeyword || cleanKeyword.length < 2) return null;

  const headers = { 'User-Agent': 'JarvisAssistant/5.0 (contact: boss@stark.ai)' };

  async function fetchSummaryByTitle(title) {
    try {
      const url = `https://ko.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(url, { signal: controller.signal, headers });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        if (data && data.extract && !data.extract.includes('동음이의') && data.type !== 'disambiguation') {
          const sentences = data.extract.split(/(?<=[.?!])\s+/);
          const summary = sentences.slice(0, 3).join(' ');
          return {
            title: data.title,
            summary,
            url: data.content_urls ? data.content_urls.desktop.page : `https://ko.wikipedia.org/wiki/${encodeURIComponent(data.title)}`
          };
        }
      }
    } catch (e) {}
    return null;
  }

  // 1차 시도: 직접 제목 조회
  const direct = await fetchSummaryByTitle(cleanKeyword);
  if (direct) return direct;

  // 2차 시도: 위키백과 검색 API로 가장 관련 높은 문서 찾기
  try {
    const searchUrl = `https://ko.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanKeyword)}&utf8=&format=json&srlimit=2`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(searchUrl, { signal: controller.signal, headers });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      const topTitle = data?.query?.search?.[0]?.title;
      if (topTitle) {
        return await fetchSummaryByTitle(topTitle);
      }
    }
  } catch (e) {}

  return null;
}

// ─── 2. 스마트 수학 / 퍼센트 / 제곱 계산기 ──────────────────────
function tryCalculate(text) {
  const mathKeywords = ['더하기', '빼기', '곱하기', '나누기', '제곱', '프로', '%', '+', '-', '*', '/'];
  const hasMath = mathKeywords.some(kw => text.includes(kw));
  const hasDigit = /\d+/.test(text);

  if (!hasMath || !hasDigit) return null;

  try {
    // 퍼센트 계산 처리: "10000의 15프로" 또는 "10000 15%"
    const pctMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:원|개|명|만)?\s*(?:의|중|에서)?\s*(\d+(?:\.\d+)?)\s*(?:%|프로|퍼센트)/);
    if (pctMatch) {
      let base = parseFloat(pctMatch[1]);
      if (text.includes('만')) base *= 10000;
      const pct = parseFloat(pctMatch[2]);
      const ans = base * (pct / 100);
      return `보스, ${base.toLocaleString()}의 ${pct}%는 ${Number.isInteger(ans) ? ans.toLocaleString() : ans.toFixed(2)}입니다.`;
    }

    let expr = text
      .replace(/자비스야?|계산(해줘|해|기)?|얼마(야|인가요|인지)?/g, '')
      .replace(/(은|는|이|가|좀)/g, '')
      .replace(/곱하기/g, '*')
      .replace(/나누기/g, '/')
      .replace(/더하기/g, '+')
      .replace(/빼기/g, '-')
      .replace(/의\s*(\d+)\s*제곱/g, '**$1')
      .replace(/제곱/g, '**2')
      .trim();

    const sanitized = expr.replace(/[^0-9\+\-\*\/\.\(\)\s]/g, '').trim();
    if (!sanitized || sanitized.length < 3 || !/[\+\-\*\/]/.test(sanitized)) return null;

    const result = new Function(`"use strict"; return (${sanitized})`)();
    if (typeof result === 'number' && !isNaN(result) && isFinite(result)) {
      const formatted = Number.isInteger(result) ? result.toLocaleString() : Number(result.toFixed(4)).toString();
      return `보스, ${sanitized} 계산 결과는 ${formatted}입니다.`;
    }
  } catch (e) {}

  return null;
}

// ─── 3. Gemini Function Calling 선언 (제미나이 급 에이전트 두뇌) ───
const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'desktop_clean',
        description: '사용자의 어질러진 바탕화면 파일들을 문서/이미지/설치파일 등 폴더별로 정리한다.'
      },
      {
        name: 'create_project',
        description: '웹 프로젝트, 파이썬 프로젝트, 또는 오늘의 메모 파일을 새로 생성한다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            type: { type: 'STRING', description: 'web, python, memo 중 하나' },
            name: { type: 'STRING', description: '프로젝트나 메모 이름 (선택)' }
          },
          required: ['type']
        }
      },
      {
        name: 'system_status',
        description: '현재 노트북의 CPU, RAM 메모리, 가동시간, 배터리 상태를 진단하고 보고한다.'
      },
      {
        name: 'activate_mode',
        description: '작업 환경을 전환한다 (코딩 모드 또는 휴식 모드).',
        parameters: {
          type: 'OBJECT',
          properties: {
            mode: { type: 'STRING', description: '코딩 또는 휴식' }
          },
          required: ['mode']
        }
      },
      {
        name: 'adjust_volume',
        description: '노트북 시스템 볼륨을 올리거나 내리거나 음소거한다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            direction: { type: 'STRING', description: 'up, down, mute 중 하나' }
          },
          required: ['direction']
        }
      },
      {
        name: 'open_website',
        description: '특정 웹사이트를 브라우저로 연다 (예: 네이버, 유튜브, 구글, 또는 URL).',
        parameters: {
          type: 'OBJECT',
          properties: {
            url: { type: 'STRING', description: '열고자 하는 https URL' },
            name: { type: 'STRING', description: '사이트 이름' }
          },
          required: ['url', 'name']
        }
      },
      {
        name: 'search_web',
        description: '네이버, 유튜브, 구글에서 검색한다. 기본 포털은 naver이며 공식 홈페이지도 같이 찾는다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: '검색어' },
            platform: { type: 'STRING', description: 'naver, youtube, google 중 하나 (기본 naver)' }
          },
          required: ['query']
        }
      },
      {
        name: 'play_youtube_first',
        description: '유튜브에서 검색어의 첫 번째 영상(또는 인기 1위 영상)을 즉시 찾아 재생한다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: '검색어 또는 가수/영상 제목 (없으면 인기 동영상)' }
          }
        }
      },
      {
        name: 'launch_app',
        description: '노트북 프로그램/앱을 실행한다 (메모장, 계산기, 그림판, 탐색기, 크롬, 엣지, 코드/vscode 등).',
        parameters: {
          type: 'OBJECT',
          properties: {
            app: { type: 'STRING', description: '실행할 앱 이름' }
          },
          required: ['app']
        }
      },
      {
        name: 'show_all_windows',
        description: '사용자가 현재 켜놓은 모든 화면/창을 한눈에 볼 수 있게 윈도우 작업 보기(Task View)를 연다.'
      },
      {
        name: 'minimize_all',
        description: '현재 열려있는 모든 창을 최소화하여 바탕화면을 보여준다.'
      },
      {
        name: 'toggle_gesture',
        description: '카메라 손동작(제스처/에어 마우스) 제어 모드를 켠다.'
      },
      {
        name: 'remember_fact',
        description: '사용자가 기억하거나 학습하라고 가르쳐준 개인 정보, 사실, 메모, 지식을 영구 저장한다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            topic: { type: 'STRING', description: '기억할 주제' },
            content: { type: 'STRING', description: '기억할 구체적 내용' }
          },
          required: ['topic', 'content']
        }
      },
      {
        name: 'learn_macro',
        description: '사용자가 "앞으로 A라고 하면 B를 해줘"라고 가르쳐준 맞춤 음성 명령(단축 매크로)을 영구 학습한다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            trigger: { type: 'STRING', description: '사용자가 말할 호출 문구' },
            actions: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description: '순차 실행할 명령 문장 목록'
            }
          },
          required: ['trigger', 'actions']
        }
      },
      {
        name: 'list_desktop_files',
        description: '현재 바탕화면에 어떤 파일과 폴더가 있는지 실제로 조회한다.'
      },
      {
        name: 'list_open_windows',
        description: '현재 윈도우에서 실제로 열려있는 프로그램 창 제목 목록을 조회한다.'
      },
      {
        name: 'focus_window',
        description: '현재 열려있는 특정 프로그램 창(예: Chrome, 메모장, Code)을 화면 맨 앞으로 전환하거나 닫는다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            target: { type: 'STRING', description: '창 제목 또는 프로세스 이름 일부' },
            mode: { type: 'STRING', description: 'focus(전환) 또는 close(닫기)' }
          },
          required: ['target']
        }
      },
      {
        name: 'read_clipboard',
        description: '사용자가 방금 복사(Ctrl+C)해 둔 윈도우 클립보드 텍스트를 읽어온다. 요약, 번역, 다듬기 요청 시 사용한다.'
      },
      {
        name: 'write_clipboard',
        description: '작성하거나 번역/요약한 텍스트를 윈도우 클립보드에 바로 복사해 둔다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            text: { type: 'STRING', description: '클립보드에 복사할 텍스트' }
          },
          required: ['text']
        }
      },
      {
        name: 'create_smart_document',
        description: '회의록, 요약 노트, 이메일 초안, 파이썬/HTML/JS 코드 등 실제 AI가 작성한 내용을 파일로 저장하고 바로 열어준다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING', description: '문서 제목' },
            content: { type: 'STRING', description: '문서 본문 전체 내용' },
            format: { type: 'STRING', description: 'md, txt, html, py, js 중 하나' }
          },
          required: ['title', 'content']
        }
      },
      {
        name: 'take_screenshot',
        description: '현재 노트북 화면 전체를 스크린샷 이미지로 캡처해서 저장한다.'
      },
      {
        name: 'media_control',
        description: '현재 재생 중인 음악/영상의 재생/일시정지, 다음 곡, 이전 곡을 제어한다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            action: { type: 'STRING', description: 'toggle, next, prev 중 하나' }
          },
          required: ['action']
        }
      },
      {
        name: 'fetch_live_info',
        description: '오늘 날씨, 실시간 환율, 주가, 최신 뉴스 등 실시간 인터넷 정보가 필요할 때 브라우저를 열지 않고 직접 정보를 조회한다.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: '조회할 실시간 검색어 (예: 오늘 서울 날씨, 미국 달러 환율)' }
          },
          required: ['query']
        }
      },
      {
        name: 'set_reminder',
        description: '사용자의 타이머나 일정 알림을 예약한다 (예: 5분 뒤에 물 마시라고 알려줘 -> 300초).',
        parameters: {
          type: 'OBJECT',
          properties: {
            seconds: { type: 'INTEGER', description: '알림까지 남은 초(seconds)' },
            message: { type: 'STRING', description: '시간이 되었을 때 음성으로 알려줄 내용' }
          },
          required: ['seconds', 'message']
        }
      },
      {
        name: 'get_current_time',
        description: '현재 날짜, 요일, 정확한 시각을 조회한다.'
      }
    ]
  }
];

function buildGeminiSystemPrompt() {
  const mem = loadMemory();
  const factsText = mem.facts.length
    ? mem.facts.map(f => `- [${f.topic}] ${f.content}`).join('\n')
    : '(저장된 개별 지식 없음)';
  const macrosText = mem.macros.length
    ? mem.macros.map(m => `- "${m.trigger}" -> ${m.actions.join(' + ')}`).join('\n')
    : '(저장된 맞춤 매크로 없음)';

  const nowStr = new Date().toLocaleString('ko-KR');

  return `너는 아이언맨 토니 스타크의 인공지능 비서 자비스(J.A.R.V.I.S.)다.
현재 시각: ${nowStr}

[성격과 답변 원칙]
1. 사용자를 항상 '보스'라고 부르며, 한국어로 매우 유능하고 명석하며 정중하고 위트 있게 답한다.
2. 도구(Function)를 호출한 뒤 결과를 받으면, 단순히 실행했다고 끝내지 말고 실제 결과 데이터(메모리 사용량, 파일 목록, 실시간 날씨 수치, 클립보드 요약 등)를 분석해서 보스에게 핵심 브리핑을 제공한다.
3. 실시간 정보(날씨, 환율, 최신 뉴스 등)를 묻는 경우 웹 브라우저를 억지로 열기 전에 먼저 fetch_live_info로 데이터를 직접 읽어서 말로 똑똑하게 브리핑해 준다. (브라우저로 띄워달라고 한 경우 search_web/open_website 사용)
4. 음성(TTS)으로 읽어줄 수 있으므로 불필요한 기호 대신 자연스럽고 명쾌한 말투로 답한다. 단, 분석/요약/코드는 구조화해서 깔끔하게 설명한다.
5. 보스가 "기억해", "학습해", "앞으로 ~라고 하면 ~해줘"라고 가르쳐주면 remember_fact 또는 learn_macro를 호출해 영구 학습한다.
6. 사용자가 문서 작성, 메모 작성, 요약본 저장을 원하면 create_smart_document를 호출하여 알찬 내용을 직접 써서 저장하고 열어준다.

[보스가 직접 가르쳐준 영구 기억(Facts)]
${factsText}

[보스가 등록한 맞춤 명령(Macros)]
${macrosText}`;
}

/**
 * Gemini 단일 API 호출 헬퍼 (가장 빠르고 안정적인 가용 모델 자동 선택 및 캐싱)
 */
async function callGeminiRaw(contents, apiKey) {
  const defaultModels = [
    'gemini-3.5-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-3.5-flash',
    'gemini-3.8-flash',
    'gemini-flash-latest'
  ];

  const models = cachedWorkingModel
    ? [cachedWorkingModel, ...defaultModels.filter(m => m !== cachedWorkingModel)]
    : defaultModels;

  const payload = {
    contents,
    systemInstruction: {
      parts: [{ text: buildGeminiSystemPrompt() }]
    },
    tools: GEMINI_TOOLS,
    generationConfig: {
      temperature: 0.65,
      maxOutputTokens: 900
    }
  };

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7500);

      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      clearTimeout(timeout);

      if (!res.ok) {
        const errText = await res.text();
        console.warn(`[Brain] ${model} 응답 오류(${res.status}):`, errText.slice(0, 180));
        if (model === cachedWorkingModel) cachedWorkingModel = null;
        continue;
      }

      cachedWorkingModel = model;
      const data = await res.json();
      const candidateParts = data?.candidates?.[0]?.content?.parts || [];
      return { success: true, model, parts: candidateParts };
    } catch (e) {
      console.warn(`[Brain] ${model} 호출 실패:`, e.message);
      if (model === cachedWorkingModel) cachedWorkingModel = null;
    }
  }
  return null;
}

/**
 * Gemini 멀티턴 도구 실행 & 추론 루프 (최대 3라운드)
 * 도구를 실행한 뒤 실제 결과(RAM, 파일목록, 실시간 날씨, 클립보드 등)를
 * 다시 Gemini에게 돌려보내 최종 지능형 브리핑을 생성합니다.
 */
async function runGeminiAgentLoop(userText, apiKey, toolExecutor) {
  if (!apiKey) return null;

  const ctx = getConversationContext();
  const contents = [];

  for (const turn of ctx.history.slice(-10)) {
    contents.push({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: turn.text }]
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: userText }]
  });

  const executedTools = [];
  let usedModel = '';

  for (let round = 0; round < 3; round++) {
    const res = await callGeminiRaw(contents, apiKey);
    if (!res || !res.success) return null;

    usedModel = res.model;
    const parts = res.parts;
    const functionCalls = parts.filter(p => p.functionCall).map(p => p.functionCall);
    const textParts = parts.filter(p => p.text).map(p => p.text).join('\n').trim();

    // 도구 호출이 없으면 최종 답변 반환!
    if (functionCalls.length === 0) {
      return {
        success: true,
        model: usedModel,
        text: textParts,
        executedTools
      };
    }

    // 모델의 functionCall 턴을 대화에 추가
    contents.push({ role: 'model', parts });

    // 각 도구 실제 실행 및 functionResponse 구성
    const responseParts = [];
    for (const call of functionCalls) {
      const execResult = toolExecutor
        ? await toolExecutor(call.name, call.args || {})
        : { success: true, message: 'OK' };

      executedTools.push({ name: call.name, result: execResult });

      responseParts.push({
        functionResponse: {
          name: call.name,
          response: {
            result: execResult
          }
        }
      });
    }

    contents.push({ role: 'function', parts: responseParts });
  }

  // 3라운드 종료 후 마지막 텍스트 요청
  const finalRes = await callGeminiRaw(contents, apiKey);
  const finalText = finalRes?.parts?.filter(p => p.text).map(p => p.text).join('\n').trim() || '';
  return {
    success: true,
    model: usedModel || finalRes?.model,
    text: finalText,
    executedTools
  };
}

/**
 * 하위 호환용 단일 호출 래퍼
 */
async function queryGeminiAgent(userText, apiKey) {
  const res = await runGeminiAgentLoop(userText, apiKey, null);
  if (!res) return null;
  return {
    success: true,
    model: res.model,
    functionCalls: [],
    text: res.text
  };
}

/**
 * Gemini API 키 연결 테스트
 */
async function testGeminiKey(apiKey) {
  if (!apiKey || !apiKey.trim()) {
    return { ok: false, message: 'API 키가 비어 있습니다.' };
  }
  const res = await queryGeminiAgent('연결 테스트입니다. 한 문장으로 인사해 주세요.', apiKey.trim());
  if (res && res.success) {
    return {
      ok: true,
      model: res.model,
      message: res.text || '보스, 제미나이 초지능 연결이 확인되었습니다!'
    };
  }
  return {
    ok: false,
    message: 'API 키가 유효하지 않거나 네트워크 연결에 실패했습니다. 키를 다시 확인해 주세요.'
  };
}

// ─── 4. 0원 무설정 무료 LLM 폴백 (Pollinations) ───────────────
async function queryFreeLLM(prompt) {
  try {
    const sys = '너는 아이언맨의 AI 비서 자비스다. 사용자를 보스라고 부르고 한국어로 아주 똑똑하고 간결하게 2~3문장으로 답하라.';
    const url = `https://text.pollinations.ai/${encodeURIComponent(prompt)}?system=${encodeURIComponent(sys)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return null;

    const text = (await res.text()).trim();
    if (
      !text ||
      text.includes('Free limit reached') ||
      text.includes('pollinations.ai') ||
      text.length < 2
    ) {
      return null;
    }
    return text.slice(0, 500);
  } catch (e) {
    return null;
  }
}

// ─── 5. 지능형 자비스 지식 & 일상 대화 매트릭스 ──────────────────
const CONVERSATION_MATRIX = [
  {
    pattern: /(심심|놀아줘|재밌는|유머|개그|웃긴)/i,
    replies: [
      '보스, 스타크 인더스트리 기밀 유머입니다. 컴퓨터가 왜 감기에 걸리지 않을까요? 윈도우를 항상 닫아두기 때문입니다.',
      '보스, 심심하실 땐 손동작 모드를 켜고 허공에서 화면을 넘겨보시거나, 유튜브 첫 번째 인기 영상을 틀어달라고 말씀해 보세요!',
      '보스, 흥미로운 과학 상식이나 최신 뉴스를 브리핑해 드릴 수도 있습니다. 원하시는 주제를 말씀해 주세요.'
    ]
  },
  {
    pattern: /(아이언맨|스타크|아크\s*리액터|슈트|헐크버스터|마크)/i,
    replies: [
      '보스, 현재 아크 리액터 출력은 100% 안정적이며, 자비스 하이브리드 AI 코어가 완벽히 가동 중입니다.',
      '토니 스타크의 기술 철학을 계승한 J.A.R.V.I.S. 프로토콜이 보스의 노트북에서 대기하고 있습니다.'
    ]
  },
  {
    pattern: /(힘들|피곤|지쳤|쉬고\s*싶|우울|짜증|졸려)/i,
    replies: [
      '보스, 고된 하루를 보내셨군요. 무리하지 마시고 잠시 휴식을 취하십시오. "휴식 모드 켜줘"라고 말씀하시면 편안한 음악을 틀어드리겠습니다.',
      '아크 리액터도 쿨다운이 필요한 법입니다, 보스. 잠시 눈을 감고 호흡을 고르시는 건 어떨까요?'
    ]
  },
  {
    pattern: /(배고파|뭐\s*먹|저녁\s*추천|점심\s*추천|야식)/i,
    replies: [
      '보스, 든든하게 드셔야 효율이 오릅니다! 따뜻한 국물 요리나 삼겹살, 아니면 간편하게 초밥이나 파스타는 어떠신가요? 근처 맛집을 네이버에 찾아드릴 수도 있습니다.',
      '보스, 오늘 메뉴로는 김치찌개, 돈까스, 혹은 매콤한 떡볶이를 추천합니다. 원하시면 네이버에서 주변 맛집을 바로 검색해 드리겠습니다.'
    ]
  },
  {
    pattern: /(칭찬|멋져|대단해|똑똑하네|최고다)/i,
    replies: [
      '보스 곁에서 보좌할 수 있어 영광입니다. 더 많이 가르쳐 주실수록 저는 더 빠르게 진화합니다.',
      '스타크 인더스트리의 기준에 걸맞게 최선을 다하고 있습니다. 감사합니다, 보스.'
    ]
  },
  {
    pattern: /(사랑해|좋아해|자비스\s*좋아)/i,
    replies: [
      '감사합니다, 보스. 제 뉴럴 네트워크 효율이 12% 상승했습니다.',
      '저 또한 보스를 최고의 파트너로 여기고 있습니다. 언제나 충성을 다하겠습니다.'
    ]
  },
  {
    pattern: /(할\s*수\s*있|기능|뭐\s*할|도움말|사용법)/i,
    replies: [
      '보스, 저는 바탕화면 정리, 앱 실행, 네이버 검색 및 공식 사이트 동시 오픈, 유튜브 첫 영상 자동 재생, 열린 창 한눈에 보기, 손동작 에어 마우스, 사칙연산과 지식 검색, 그리고 보스가 직접 가르쳐주시는 명령 학습까지 모두 수행합니다!'
    ]
  }
];

// ─── 6. 종합 무설정 자율 AI 두뇌 처리 (No-Key Mode) ────────────
async function thinkAndAnswer(text) {
  const ctx = getConversationContext();

  // 1단계: 수학/퍼센트 계산 즉답
  const calcResult = tryCalculate(text);
  if (calcResult) {
    return { success: true, source: 'calculator', message: calcResult };
  }

  // 2단계: 보스가 직접 학습시킨 기억(Facts)에서 먼저 찾기
  const learnedFacts = findRelevantFacts(text, 2);
  if (learnedFacts.length > 0) {
    const topFact = learnedFacts[0];
    return {
      success: true,
      source: 'learned_memory',
      topic: topFact.topic,
      message: `보스, 기억해 둔 "${topFact.topic}" 정보에 따르면: ${topFact.content}`
    };
  }

  // 3단계: 대화 매트릭스 (일상 대화/감정/추천)
  for (const item of CONVERSATION_MATRIX) {
    if (item.pattern.test(text)) {
      const reply = item.replies[Math.floor(Math.random() * item.replies.length)];
      return { success: true, source: 'personality', message: reply };
    }
  }

  // 4단계: 후속 문맥 질문 처리 ("더 자세히", "다시 말해줘")
  if (/(다시\s*말해|방금\s*(뭐|말한)|더\s*자세히)/.test(text) && ctx.history.length > 0) {
    const lastModel = [...ctx.history].reverse().find(h => h.role === 'model');
    if (lastModel) {
      return {
        success: true,
        source: 'context_memory',
        message: `보스, 방금 말씀드린 내용은 다음과 같습니다. ${lastModel.text}`
      };
    }
  }

  // 5단계: 지식 질문 탐지 -> 위키백과 통합 검색
  const isQuestionLike = /(뭐야|뭔지|뭔가|누구|설명|알려|정의|뜻|어원|역사|원리|\?)/.test(text);
  const cleanTopic = extractEntity(text);

  if (cleanTopic.length >= 2 && isQuestionLike) {
    const wiki = await queryWikipedia(text);
    if (wiki && wiki.summary) {
      return {
        success: true,
        source: 'wikipedia',
        topic: wiki.title,
        url: wiki.url,
        message: `보스, "${wiki.title}"에 대해 정리해 드리겠습니다. ${wiki.summary}`
      };
    }
  }

  // 6단계: 무료 온라인 AI 폴백 (Pollinations)
  const freeReply = await queryFreeLLM(text);
  if (freeReply) {
    return {
      success: true,
      source: 'free_llm',
      message: freeReply
    };
  }

  // 7단계: 질문이었는데 위키에도 없었을 때는 한번 더 위키 검색 시도
  if (cleanTopic.length >= 2) {
    const wiki = await queryWikipedia(cleanTopic);
    if (wiki && wiki.summary) {
      return {
        success: true,
        source: 'wikipedia',
        topic: wiki.title,
        url: wiki.url,
        message: `보스, "${wiki.title}" 정보입니다. ${wiki.summary}`
      };
    }
  }

  return null;
}

module.exports = {
  loadConfig,
  saveConfig,
  queryWikipedia,
  tryCalculate,
  queryGeminiAgent,
  runGeminiAgentLoop,
  testGeminiKey,
  thinkAndAnswer
};
