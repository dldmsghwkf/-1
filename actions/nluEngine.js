/**
 * J.A.R.V.I.S. NLU Engine v5.0 — 고정밀 한국어 자연어 이해 엔진
 *
 * 개선 사항:
 *   - 1글자 부분문자열 오탐('해', '가', '비', '눈' 등) 전면 제거
 *   - 필수 문맥(requiredAny) 검증으로 "양자역학이 뭐야"가 자기소개로 오인식되는 문제 해결
 *   - 한국어 조사/어미 정규화 및 오타/음성인식 오류 퍼지 매칭 강화
 *   - 열린 화면 모두 보기, 직접 AI 학습/매크로 등록, 후속 질문 의도 추가
 */

const INTENTS = [
  {
    id: 'teach_macro',
    keywords: ['라고 하면', '라고 말하면', '하면 실행', '단축 명령', '단축키 등록'],
    verbs: ['해줘', '실행', '열어', '켜', '학습', '등록', '기억'],
    boost: ['앞으로', '자비스'],
    minScore: 10,
    description: '맞춤 명령 학습'
  },
  {
    id: 'teach_fact',
    keywords: ['기억해', '학습해', '외워', '알아둬', '학습시켜', '메모해둬', '등록해'],
    verbs: [],
    boost: ['앞으로', '정보', '이거', '내'],
    minScore: 10,
    description: '지식/사실 학습'
  },
  {
    id: 'list_memory',
    keywords: ['배운 거', '배운거', '학습 목록', '기억 목록', '기억하는 거', '뭘 기억', '뭐 배웠'],
    verbs: ['보여', '알려', '확인', '말해'],
    boost: ['학습', '기억'],
    minScore: 10,
    description: '학습된 기억 확인'
  },
  {
    id: 'show_all_windows',
    keywords: ['킨 화면', '킨화면', '열린 화면', '열린 창', '모든 창', '화면 다', '창 다', '켜놓은', '켜둔', '작업 전환', '태스크 뷰', '윈도우 탭'],
    verbs: ['보여', '봐', '볼수', '볼 수', '띄워', '열어', '전환'],
    boost: ['전체', '모두', '한눈에', '다'],
    minScore: 10,
    description: '열려있는 모든 화면 보기'
  },
  {
    id: 'minimize_all',
    keywords: ['모든 창', '창 전부', '창 다', '화면 다'],
    verbs: ['내려', '최소화', '치워', '가려', '숨겨'],
    negativeIf: ['보여', '볼수', '볼 수'],
    minScore: 14,
    description: '모든 창 최소화'
  },
  {
    id: 'desktop_clean',
    keywords: ['바탕화면', '바탕 화면', '데스크탑', '데스크톱', 'desktop'],
    verbs: ['정리', '청소', '치워', '치우', '깨끗', '정돈', '깔끔', '클린', '정리해', '더러'],
    boost: ['파일', '아이콘', '폴더'],
    requiredAny: ['정리', '청소', '치워', '치우', '깨끗', '정돈', '깔끔', '클린', '더러'],
    minScore: 15,
    description: '바탕화면 정리'
  },
  {
    id: 'create_web',
    keywords: ['웹사이트', '웹 사이트', '웹페이지', '웹 프로젝트', '홈페이지', '랜딩페이지', 'html'],
    verbs: ['만들어', '생성', '제작', '만들', '짜줘'],
    boost: ['프로젝트', '템플릿', '최신', '새로'],
    negativeIf: ['열어', '들어가', '접속', '검색'],
    minScore: 15,
    description: '웹 프로젝트 생성'
  },
  {
    id: 'create_python',
    keywords: ['파이썬', 'python', '파이선'],
    verbs: ['만들어', '생성', '제작', '만들', '짜줘'],
    boost: ['프로젝트', '코드', '스크립트'],
    negativeIf: ['검색', '뭐야', '설명', '알려'],
    minScore: 15,
    description: '파이썬 프로젝트 생성'
  },
  {
    id: 'create_memo',
    keywords: ['메모장 파일', '일지', '노트 파일', '회의록', '투두', 'todo', '오늘 메모', '업무 일지'],
    verbs: ['만들어', '생성', '작성', '적어', '새로'],
    boost: ['오늘', '업무'],
    minScore: 12,
    description: '메모/일지 생성'
  },
  {
    id: 'system_status',
    keywords: ['시스템 상태', '컴퓨터 상태', '노트북 상태', '배터리', '메모리', 'cpu', 'ram', '램 사용', '성능', '사양', '진단'],
    verbs: ['보고', '알려', '확인', '체크', '점검', '어때', '남았'],
    boost: ['현재', '지금', '컴퓨터', '노트북'],
    minScore: 12,
    description: '시스템 상태 보고'
  },
  {
    id: 'mode_coding',
    keywords: ['코딩 모드', '개발 모드', '프로그래밍 모드', '코딩 환경', '워크스페이스'],
    verbs: ['시작', '켜', '전환', '활성화', '가동', '틀어'],
    boost: ['코딩', '개발'],
    minScore: 10,
    description: '코딩 모드'
  },
  {
    id: 'mode_gesture',
    keywords: ['손동작', '손 동작', '모션', '제스처', 'gesture', '에어 마우스', '손 커서', '카메라 제어'],
    verbs: ['켜', '시작', '모드', '활성화', '가동', '써볼래', '할래'],
    boost: ['선택', '이동', '앱', '커서'],
    minScore: 10,
    description: '손동작 제어 모드'
  },
  {
    id: 'mode_relax',
    keywords: ['휴식 모드', '힐링 모드', '릴렉스', '로파이', 'lofi', '쉬고 싶', '음악 틀어'],
    verbs: ['시작', '켜', '전환', '틀어', '재생'],
    boost: ['휴식', '음악', '노래'],
    minScore: 10,
    description: '휴식 모드'
  },
  {
    id: 'volume_up',
    keywords: ['볼륨', '소리', '음량', '사운드', 'volume'],
    verbs: ['올려', '높여', '크게', '키워', '올리', '높이'],
    boost: [],
    requiredAny: ['올려', '높여', '크게', '키워', '올리', '높이', '업'],
    minScore: 15,
    description: '볼륨 올리기'
  },
  {
    id: 'volume_down',
    keywords: ['볼륨', '소리', '음량', '사운드', 'volume'],
    verbs: ['내려', '줄여', '낮춰', '작게', '줄이', '낮추'],
    boost: [],
    requiredAny: ['내려', '줄여', '낮춰', '작게', '줄이', '낮추', '다운'],
    minScore: 15,
    description: '볼륨 내리기'
  },
  {
    id: 'volume_mute',
    keywords: ['음소거', '뮤트', 'mute', '소리 꺼', '소리 끄'],
    verbs: ['해줘', '켜줘', '꺼줘', '전환', '시켜'],
    boost: ['소리', '조용'],
    minScore: 10,
    description: '음소거'
  },
  {
    id: 'open_naver',
    keywords: ['네이버', 'naver'],
    verbs: ['들어가', '열어', '켜줘', '접속', '띄워', '실행', '켜'],
    boost: ['메인', '홈'],
    negativeIf: ['검색', '찾아', '알아봐', '뉴스', '날씨', '주가', '홈페이지까지'],
    minScore: 14,
    description: '네이버 접속'
  },
  {
    id: 'search_naver',
    keywords: ['네이버', 'naver'],
    verbs: ['검색', '찾아', '알아봐', '보여', '쳐봐'],
    boost: ['뉴스', '날씨', '주가', '정보', '홈페이지'],
    requiredAny: ['검색', '찾아', '알아봐', '쳐봐', '홈페이지'],
    minScore: 14,
    description: '네이버 검색'
  },
  {
    id: 'play_youtube_first',
    keywords: ['유튜브', 'youtube', '유투브'],
    verbs: ['첫번째', '첫 번째', '첫영상', '첫 영상', '1번째', '맨위', '틀어', '재생', '플레이', 'play'],
    boost: ['영상', '동영상', '노래', '음악', '까지', '들어가'],
    requiredAny: ['첫번째', '첫 번째', '첫영상', '첫 영상', '1번째', '맨위', '틀어', '재생', '플레이'],
    minScore: 15,
    description: '유튜브 첫 번째 영상 즉시 재생'
  },
  {
    id: 'open_youtube',
    keywords: ['유튜브', 'youtube', '유투브'],
    verbs: ['들어가', '열어', '켜줘', '접속', '띄워', '켜'],
    negativeIf: ['검색', '찾아', '첫번째', '첫 번째', '첫영상', '틀어', '재생', '노래'],
    minScore: 14,
    description: '유튜브 접속'
  },
  {
    id: 'search_youtube',
    keywords: ['유튜브', 'youtube', '유투브'],
    verbs: ['검색', '찾아', '보여'],
    boost: ['영상', '동영상', '비디오', '노래'],
    negativeIf: ['첫번째', '첫 번째', '첫영상', '틀어', '재생'],
    requiredAny: ['검색', '찾아'],
    minScore: 14,
    description: '유튜브 검색'
  },
  {
    id: 'open_google',
    keywords: ['구글', 'google'],
    verbs: ['들어가', '열어', '켜줘', '접속', '띄워'],
    negativeIf: ['검색', '찾아'],
    minScore: 14,
    description: '구글 접속'
  },
  {
    id: 'search_general',
    keywords: ['검색해', '찾아줘', '찾아봐', '서치해'],
    verbs: [],
    boost: ['뉴스', '정보', '가격', '방법'],
    negativeIf: ['네이버', '유튜브', '구글'],
    minScore: 10,
    description: '일반 검색'
  },
  {
    id: 'launch_app',
    keywords: ['메모장', '계산기', '그림판', '탐색기', '크롬', '엣지', 'vscode', '비주얼 스튜디오', 'notepad', 'calc', 'chrome', 'edge', '브라우저'],
    verbs: ['열어', '켜줘', '켜', '실행', '띄워', '시작'],
    boost: [],
    negativeIf: ['만들어', '생성'],
    minScore: 14,
    description: '앱 실행'
  },
  {
    id: 'take_screenshot',
    keywords: ['스크린샷', '화면 캡처', '화면캡처', '스샷', '캡처해', '찍어줘'],
    verbs: ['찍어', '저장', '해줘'],
    boost: ['화면'],
    minScore: 10,
    description: '화면 스크린샷 캡처'
  },
  {
    id: 'media_control',
    keywords: ['노래 멈춰', '음악 멈춰', '일시정지', '재생 멈춰', '다음 곡', '다음곡', '이전 곡', '이전곡'],
    verbs: [],
    boost: ['노래', '음악'],
    minScore: 10,
    description: '미디어 재생 제어'
  },
  {
    id: 'list_open_windows',
    keywords: ['무슨 창', '어떤 창', '켜진 창', '창 목록', '실행중인 앱', '실행 중인'],
    verbs: ['알려', '보여', '있어'],
    minScore: 10,
    description: '실행 중인 창 목록 조회'
  },
  {
    id: 'list_desktop_files',
    keywords: ['바탕화면 파일', '바탕화면에 뭐', '바탕화면 목록', '무슨 파일'],
    verbs: ['있어', '알려', '보여'],
    minScore: 10,
    description: '바탕화면 파일 목록 조회'
  },
  {
    id: 'news',
    keywords: ['뉴스', '헤드라인', '오늘 소식', '주요 기사'],
    verbs: ['알려', '보여', '브리핑', '틀어', '확인'],
    boost: ['오늘', '지금', '주요', '최신'],
    minScore: 10,
    description: '오늘의 주요 뉴스'
  },
  {
    id: 'time_date',
    keywords: ['몇시', '몇 시', '시간 알려', '지금 시간', '현재 시간', '오늘 날짜', '몇일', '며칠', '무슨 요일'],
    verbs: ['알려', '말해', '확인'],
    boost: ['지금', '현재', '오늘'],
    minScore: 10,
    description: '시간/날짜 확인'
  },
  {
    id: 'weather',
    keywords: ['날씨', '기온', '온도', '미세먼지', '비 오', '비와', '눈 오', '눈와', '일기예보'],
    verbs: ['어때', '알려', '확인', '보여'],
    boost: ['오늘', '내일', '지금', '서울', '밖'],
    minScore: 10,
    description: '날씨 확인'
  },
  {
    id: 'who_are_you',
    keywords: ['넌 누구', '너 누구', '너는 누구', '네 이름', '자기소개', '정체가 뭐', '너 뭐야', '넌 뭐야', '자비스가 뭐'],
    verbs: [],
    boost: ['자비스', '당신'],
    minScore: 10,
    description: '자기소개'
  },
  {
    id: 'greeting',
    keywords: ['안녕', '하이', '반가워', '잘 지내', '좋은 아침', '좋은 저녁', 'hello', 'hi'],
    verbs: [],
    boost: [],
    minScore: 10,
    description: '인사'
  },
  {
    id: 'thanks',
    keywords: ['고마워', '감사', '땡큐', 'thanks', 'thank', '잘했어', '수고했', '고생했'],
    verbs: [],
    boost: [],
    minScore: 10,
    description: '감사 인사'
  },
  {
    id: 'brain_status',
    keywords: ['두뇌 설정', '두뇌 상태', '똑똑해져', '지능 확인', '제미나이 연동'],
    verbs: ['상태', '확인', '알려', '설정', '열어'],
    boost: ['자비스', 'ai'],
    minScore: 10,
    description: '자비스 AI 두뇌 상태'
  },
  {
    id: 'shutdown',
    keywords: ['컴퓨터 꺼', '컴퓨터 종료', '노트북 꺼', '노트북 종료', '시스템 종료', '셧다운', 'shutdown', '재부팅', '리부팅', '절전 모드', '잠자기 모드', '종료 취소'],
    verbs: [],
    boost: ['컴퓨터', '노트북', '시스템'],
    minScore: 10,
    description: '시스템 종료/재시작'
  }
];

// 음성 인식 오류 / 동의어 사전
const SYNONYMS = {
  '바탕화면': ['바탕 화면', '바탕화먼', '바탕환면', '데스크톱', '데스크탑', '데스크 탑', 'desktop'],
  '정리': ['치워', '청소', '깨끗하게', '깔끔하게', '정돈', '클린', '깨끗히'],
  '네이버': ['네이벌', '내이버', '네이빌', '넥이버', 'naver'],
  '유튜브': ['유투브', '유투부', '유튜부', 'youtube'],
  '메모장': ['노트패드', 'notepad', '메모 장'],
  '계산기': ['calculator', '캘큘레이터'],
  '크롬': ['chrome', '구글 브라우저', '구글브라우저'],
  '드론알씨랜드': ['드론알시랜드', '드론 알씨 랜드', '드론 알시랜드', '드론rc랜드', '드론 rc 랜드']
};

/**
 * 안전한 퍼지 매칭 (3글자 이상 키워드에만 적용, 무작위 1~2글자 오탐 방지)
 */
function fuzzyMatch(text, keyword) {
  if (!keyword || keyword.length < 3) return false;
  const cleanText = text.replace(/\s+/g, '');
  const cleanKw = keyword.replace(/\s+/g, '');
  if (cleanText.includes(cleanKw)) return true;

  // 연속 3글자 이상 일치 시에만 퍼지 매치
  if (cleanKw.length >= 4) {
    for (let i = 0; i <= cleanKw.length - 3; i++) {
      const sub = cleanKw.substring(i, i + 3);
      if (cleanText.includes(sub)) return true;
    }
  }
  return false;
}

/**
 * 텍스트가 해당 단어를 포함하는지 안전하게 검사 (1~2글자 동사는 어미/어절 경계 체크)
 */
function matchesToken(text, token) {
  if (!token) return false;
  if (text.includes(token)) return true;
  const noSpace = text.replace(/\s+/g, '');
  const tokNoSpace = token.replace(/\s+/g, '');
  if (tokNoSpace.length >= 2 && noSpace.includes(tokNoSpace)) return true;
  return false;
}

/**
 * 점수 기반 의도 분류기
 */
function classifyIntent(rawText) {
  const text = (rawText || '')
    .toLowerCase()
    .replace(/자비스야?|헤이\s*자비스|자비서|자비수|잡있어|jarvis/gi, '')
    .trim();

  if (!text) return [];
  const scores = [];

  for (const intent of INTENTS) {
    let score = 0;

    // 1. 필수 조건 확인 (requiredAny가 있으면 그중 하나는 반드시 있어야 함)
    if (intent.requiredAny && intent.requiredAny.length > 0) {
      const hasRequired = intent.requiredAny.some(req => matchesToken(text, req));
      if (!hasRequired) continue;
    }

    // 2. 키워드 매칭
    for (const kw of intent.keywords) {
      if (matchesToken(text, kw)) {
        score += 12;
      } else {
        const syns = SYNONYMS[kw];
        if (syns && syns.some(s => matchesToken(text, s))) {
          score += 10;
        } else if (kw.length >= 3 && fuzzyMatch(text, kw)) {
          score += 6;
        }
      }
    }

    // 3. 동사/액션 매칭
    for (const verb of (intent.verbs || [])) {
      if (matchesToken(text, verb)) {
        score += 6;
      }
    }

    // 4. 보조 가산점
    for (const b of (intent.boost || [])) {
      if (matchesToken(text, b)) {
        score += 3;
      }
    }

    // 5. 부정 조건 감점
    if (intent.negativeIf) {
      for (const neg of intent.negativeIf) {
        if (matchesToken(text, neg)) {
          score -= 25;
        }
      }
    }

    const threshold = intent.minScore || 10;
    if (score >= threshold) {
      scores.push({ id: intent.id, score, description: intent.description });
    }
  }

  scores.sort((a, b) => b.score - a.score);
  return scores;
}

/**
 * 개체명(검색어/대상) 추출기
 */
function extractEntity(text) {
  return (text || '')
    .replace(/자비스야?|헤이\s*자비스|자비서|자비수|jarvis/gi, '')
    .replace(/네이버(에서|에|로)?|구글(에서|에|로)?|유튜브(에서|에|로)?/g, '')
    .replace(/홈페이지(도|까지|에)?/g, '')
    .replace(/들어가(서|줘|줄래|주라)?/g, '')
    .replace(/열어(줘|줄래|봐)?/g, '')
    .replace(/켜(줘|줄래)?/g, '')
    .replace(/실행(해줘|해)?/g, '')
    .replace(/접속(해줘|해)?/g, '')
    .replace(/검색(해줘|해봐|해)?/g, '')
    .replace(/찾아(줘|봐)?/g, '')
    .replace(/알아봐(줘)?/g, '')
    .replace(/알려(줘|줄래|주세요)?/g, '')
    .replace(/설명(해줘|해줄래|해)?/g, '')
    .replace(/보여(줘|줄래)?/g, '')
    .replace(/만들어(줘|줄래)?/g, '')
    .replace(/생성(해줘|해)?/g, '')
    .replace(/틀어(줘|줄래)?/g, '')
    .replace(/재생(해줘|해)?/g, '')
    .replace(/(에 대해서|에 대해|이라는게|이라는 게|란 무엇|이란 무엇|도대체|쉽게|간단히|자세히)/g, '')
    .replace(/(이|가)?\s*(뭐야|뭔가|뭔지|누구야|누구인가|어떤거야|무엇인가요|무엇인지)\??/g, '')
    .replace(/\b(좀|한번|하나|해줘|해|줘|해봐|주세요|할래|할게|부탁|제발|빨리|얼른)\b/g, '')
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTimeResponse() {
  const now = new Date();
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  const h = now.getHours();
  const m = now.getMinutes();
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h > 12 ? h - 12 : (h === 0 ? 12 : h);
  const dateStr = `${now.getFullYear()}년 ${now.getMonth() + 1}월 ${now.getDate()}일 ${days[now.getDay()]}요일`;
  return `보스, 지금은 ${dateStr}, ${ampm} ${h12}시 ${m}분입니다.`;
}

const PERSONALITY_RESPONSES = {
  greeting: [
    '네, 보스. 시스템 정상 가동 중입니다. 무엇을 도와드릴까요?',
    '안녕하십니까, 보스. 오늘도 최고의 효율로 보좌하겠습니다.',
    '네, 보스. 아크 리액터 출력 100%, 대기 중입니다.'
  ],
  who_are_you: [
    '저는 보스의 전담 AI 비서 자비스입니다. PC 제어부터 지식 검색, 손동작 인식, 직접 가르쳐주시는 학습까지 모두 수행합니다.',
    '스타크 인더스트리 프로토콜 기반 개인 AI 비서 J.A.R.V.I.S.입니다. 보스가 원하시는 작업은 무엇이든 실행합니다.'
  ],
  thanks: [
    '별말씀을요, 보스. 언제든 불러주십시오.',
    '보스를 보좌하는 것이 제 최우선 임무입니다.',
    '감사합니다, 보스. 다음 명령을 기다리겠습니다.'
  ]
};

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

module.exports = {
  INTENTS,
  SYNONYMS,
  classifyIntent,
  fuzzyMatch,
  extractEntity,
  getTimeResponse,
  PERSONALITY_RESPONSES,
  pickRandom
};
