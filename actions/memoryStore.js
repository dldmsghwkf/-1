/**
 * J.A.R.V.I.S. AI Memory & Learning Store (v5.0)
 *
 * 보스가 직접 가르쳐주는 지식(Facts), 맞춤 명령(Macros), 교정(Corrections)을
 * 영구 저장하고, 최근 대화 맥락(History)을 기억하여 제미나이급 연속 대화를 지원합니다.
 */

const fs = require('fs');
const path = require('path');

const MEMORY_FILE = path.join(__dirname, '..', 'brain_memory.json');

const DEFAULT_MEMORY = {
  facts: [
    {
      id: 'default_identity',
      topic: '보스와 자비스',
      content: '보스는 이 노트북의 주인이자 스타크 인더스트리의 수장이며, 자비스는 보스를 보좌하는 전담 개인 AI 비서입니다.',
      keywords: ['보스', '자비스', '주인', '정체'],
      createdAt: new Date().toISOString()
    }
  ],
  macros: [],
  corrections: []
};

// 대화 세션 히스토리 (최근 12턴 유지)
const conversationState = {
  history: [], // { role: 'user' | 'model', text: string, action?: string, entity?: string, timestamp: number }
  lastTopic: '',
  lastUrl: '',
  lastUnrecognized: ''
};

function loadMemory() {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf-8'));
      return {
        facts: Array.isArray(parsed.facts) ? parsed.facts : [],
        macros: Array.isArray(parsed.macros) ? parsed.macros : [],
        corrections: Array.isArray(parsed.corrections) ? parsed.corrections : []
      };
    }
  } catch (e) {
    console.warn('[Memory] 로드 실패:', e.message);
  }
  return JSON.parse(JSON.stringify(DEFAULT_MEMORY));
}

function saveMemory(mem) {
  try {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(mem, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('[Memory] 저장 실패:', e.message);
    return false;
  }
}

/**
 * 한국어 간단 토큰화 및 2-gram 유사도 계산
 */
function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^\w가-힣\s]/g, ' ')
    .split(/\s+/)
    .map(w => w.replace(/(은|는|이|가|을|를|에|에서|으로|로|도|만|의|야|이야|예요|에요|해줘|알려줘|뭐야)$/, ''))
    .filter(w => w.length >= 1);
}

function bigramSimilarity(a, b) {
  const s1 = (a || '').replace(/\s+/g, '').toLowerCase();
  const s2 = (b || '').replace(/\s+/g, '').toLowerCase();
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return s1 === s2 ? 1 : 0;

  const set1 = new Set();
  for (let i = 0; i < s1.length - 1; i++) set1.add(s1.slice(i, i + 2));
  let overlap = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    if (set1.has(s2.slice(i, i + 2))) overlap++;
  }
  return (2 * overlap) / ((s1.length - 1) + (s2.length - 1));
}

/**
 * ─── 지식 학습 (Fact) ───────────────────────────────────
 */
function addFact(topic, content) {
  const mem = loadMemory();
  const cleanTopic = (topic || content).trim().slice(0, 40);
  const cleanContent = (content || '').trim();
  if (!cleanContent) return null;

  const keywords = Array.from(new Set([...tokenize(cleanTopic), ...tokenize(cleanContent)]));
  const entry = {
    id: 'fact_' + Date.now(),
    topic: cleanTopic,
    content: cleanContent,
    keywords,
    createdAt: new Date().toISOString()
  };

  // 동일 주제가 이미 있으면 업데이트
  const existingIdx = mem.facts.findIndex(f => f.topic === cleanTopic);
  if (existingIdx >= 0) {
    mem.facts[existingIdx] = { ...mem.facts[existingIdx], ...entry, id: mem.facts[existingIdx].id };
  } else {
    mem.facts.push(entry);
  }
  saveMemory(mem);
  return entry;
}

/**
 * ─── 맞춤 명령 매크로 학습 (Macro) ─────────────────────────
 * 예: trigger="작업 시작", actions=["메모장 열어줘", "네이버 들어가줘"]
 */
function addMacro(trigger, actions, description = '') {
  const mem = loadMemory();
  const cleanTrigger = (trigger || '').trim().toLowerCase();
  const actionList = Array.isArray(actions)
    ? actions.map(a => a.trim()).filter(Boolean)
    : String(actions || '').split(/[,;|]|그리고/).map(a => a.trim()).filter(Boolean);

  if (!cleanTrigger || actionList.length === 0) return null;

  const entry = {
    id: 'macro_' + Date.now(),
    trigger: cleanTrigger,
    actions: actionList,
    description: description || `${cleanTrigger} -> ${actionList.join(' + ')}`,
    createdAt: new Date().toISOString()
  };

  const existingIdx = mem.macros.findIndex(m => m.trigger === cleanTrigger);
  if (existingIdx >= 0) {
    mem.macros[existingIdx] = { ...mem.macros[existingIdx], ...entry, id: mem.macros[existingIdx].id };
  } else {
    mem.macros.push(entry);
  }
  saveMemory(mem);
  return entry;
}

function deleteMemoryItem(id) {
  const mem = loadMemory();
  const before = mem.facts.length + mem.macros.length + mem.corrections.length;
  mem.facts = mem.facts.filter(f => f.id !== id);
  mem.macros = mem.macros.filter(m => m.id !== id);
  mem.corrections = mem.corrections.filter(c => c.id !== id);
  const after = mem.facts.length + mem.macros.length + mem.corrections.length;
  saveMemory(mem);
  return before !== after;
}

/**
 * 학습된 맞춤 명령 매칭
 */
function findMatchingMacro(input) {
  const mem = loadMemory();
  const clean = (input || '').trim().toLowerCase().replace(/자비스야?|해줘|해|줘/g, '').trim();
  if (!clean || mem.macros.length === 0) return null;

  let best = null;
  let bestScore = 0;

  for (const m of mem.macros) {
    const trig = m.trigger.toLowerCase();
    if (clean === trig || input.toLowerCase().includes(trig)) {
      return m;
    }
    const sim = bigramSimilarity(clean, trig);
    if (sim > 0.68 && sim > bestScore) {
      bestScore = sim;
      best = m;
    }
  }
  return best;
}

/**
 * 학습된 지식에서 관련 내용 검색
 */
function findRelevantFacts(query, limit = 3) {
  const mem = loadMemory();
  const qTokens = tokenize(query);
  if (qTokens.length === 0 || mem.facts.length === 0) return [];

  const scored = mem.facts.map(fact => {
    let score = 0;
    const factText = `${fact.topic} ${fact.content}`.toLowerCase();
    for (const tok of qTokens) {
      if (tok.length >= 2 && factText.includes(tok)) {
        score += 3;
      }
      if (fact.keywords && fact.keywords.includes(tok)) {
        score += 2;
      }
    }
    score += bigramSimilarity(query, fact.topic) * 5;
    return { fact, score };
  });

  return scored
    .filter(item => item.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(item => item.fact);
}

/**
 * 대화 맥락(History) 관리
 */
function pushHistory(role, text, meta = {}) {
  conversationState.history.push({
    role,
    text,
    action: meta.action || '',
    entity: meta.entity || '',
    timestamp: Date.now()
  });
  if (conversationState.history.length > 14) {
    conversationState.history = conversationState.history.slice(-14);
  }
  if (meta.topic) conversationState.lastTopic = meta.topic;
  if (meta.url) conversationState.lastUrl = meta.url;
}

function getConversationContext() {
  return conversationState;
}

function clearHistory() {
  conversationState.history = [];
  conversationState.lastTopic = '';
  conversationState.lastUrl = '';
}

module.exports = {
  loadMemory,
  saveMemory,
  addFact,
  addMacro,
  deleteMemoryItem,
  findMatchingMacro,
  findRelevantFacts,
  pushHistory,
  getConversationContext,
  clearHistory,
  bigramSimilarity,
  tokenize
};
