/**
 * J.A.R.V.I.S. Core Frontend Engine (v2.0)
 * - "자비스" 호출어(Wake-word) 감지 후 "말씀하세요" 음성 출력
 * - 자비스 발화가 끝난 직후 정확한 타이밍에 사용자 명령 음성 인식
 * - 저소음 & 미니멀 사운드 설계 (불필요한 비프음 제거, 볼륨 최적화)
 * - 박수 2회 감지기 무소음 튜닝
 */

// 시스템 상태 정의
const STATES = {
  IDLE: 'IDLE',                       // 호출어("자비스") 및 박수 대기 상태
  PROMPTING: 'PROMPTING',             // "말씀하세요" 발화 중
  LISTENING_CMD: 'LISTENING_CMD',     // 사용자 명령 수신 중 (마이크 열림)
  EXECUTING: 'EXECUTING'              // 명령 실행 및 답변 발화 중
};

let currentState = STATES.IDLE;

// 오디오 & 음성 엔진 상태
let audioContext = null;
let analyser = null;
let microphone = null;
let isListeningMic = false;

let wakeRecognition = null;   // "자비스" 상시 대기용 STT
let cmdRecognition = null;    // 명령 입력 전용 고정밀 STT
let isWakeRecActive = false;
let isCmdRecActive = false;

// 박수 감지 파라미터 (소음 방지 튜닝)
let clapThreshold = 0.45;     // 기본 민감도 (너무 민감하지 않게)
let clap1Time = 0;
let clapCooldown = false;
let prevVolume = 0;

// UI 요소
const led1 = document.getElementById('led-1');
const led2 = document.getElementById('led-2');
const micMeterBar = document.getElementById('mic-meter-bar');
const jarvisStatus = document.getElementById('jarvis-status');
const jarvisSub = document.getElementById('jarvis-sub');
const commandInput = document.getElementById('command-input');
const sendBtn = document.getElementById('send-btn');
const terminalLogs = document.getElementById('terminal-logs');
const sensitivitySlider = document.getElementById('sensitivity-slider');
const sensitivityVal = document.getElementById('sensitivity-val');
const reactorContainer = document.getElementById('reactor-container');
const visualizerCanvas = document.getElementById('audio-visualizer');
const canvasCtx = visualizerCanvas.getContext('2d');
const muteSoundBtn = document.getElementById('mute-sound-btn');
const continuousChatBtn = document.getElementById('continuous-chat-btn');
const stopSpeakBtn = document.getElementById('stop-speak-btn');
let continuousChatMode = false;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatRichMessage(msg) {
  return escapeHtml(msg)
    .replace(/\*\*(.+?)\*\*/g, '<strong style="color:var(--gold);">$1</strong>')
    .replace(/\n/g, '<br>');
}

/**
 * 터미널 로그 출력 함수 (리치 배지 + 깔끔한 포맷팅)
 */
function logToTerminal(sender, message, meta = {}) {
  const line = document.createElement('div');
  line.className = `terminal-line ${sender.toLowerCase()}`;
  const time = new Date().toLocaleTimeString();

  let badges = '';
  if (meta.model) {
    badges += `<span style="display:inline-block; font-size:0.65rem; padding:1px 6px; margin-left:6px; border-radius:4px; background:rgba(255,183,3,0.18); color:var(--gold); border:1px solid rgba(255,183,3,0.35);">🧠 ${escapeHtml(meta.model)}</span>`;
  }
  if (Array.isArray(meta.toolsUsed) && meta.toolsUsed.length > 0) {
    badges += `<span style="display:inline-block; font-size:0.65rem; padding:1px 6px; margin-left:4px; border-radius:4px; background:rgba(0,240,255,0.12); color:var(--cyan); border:1px solid rgba(0,240,255,0.3);">⚡ ${escapeHtml(meta.toolsUsed.join(', '))}</span>`;
  }

  line.innerHTML = `<div style="margin-bottom:2px;"><strong>[${time}] ${escapeHtml(sender)}</strong>${badges}</div><div style="line-height:1.45;">${formatRichMessage(message)}</div>`;
  terminalLogs.appendChild(line);
  terminalLogs.scrollTop = terminalLogs.scrollHeight;
}

/**
 * 부드럽고 차분한 자비스 음성 피드백 (TTS)
 * @param {string} text - 읽을 텍스트
 * @param {function} onEndCallback - 발화 종료 시 실행될 콜백
 */
function speakJarvis(text, onEndCallback = null) {
  if (!('speechSynthesis' in window)) {
    if (onEndCallback) onEndCallback();
    return;
  }

  window.speechSynthesis.cancel(); // 이전 발화 즉시 중단

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'ko-KR';
  utterance.rate = 1.0;   // 차분하고 명확한 속도
  utterance.pitch = 0.95; // 신뢰감 있는 낮은 톤
  utterance.volume = 0.85;

  // 한국어 음성 탐색
  const voices = window.speechSynthesis.getVoices();
  const koreanVoice = voices.find(v => v.lang.includes('ko') || v.lang.includes('KO'));
  if (koreanVoice) {
    utterance.voice = koreanVoice;
  }

  let hasEnded = false;
  const finish = () => {
    if (hasEnded) return;
    hasEnded = true;
    if (onEndCallback) onEndCallback();
  };

  utterance.onend = finish;
  utterance.onerror = finish;

  // 발화 중 멈춤 방지용 안전 타이머
  const estimatedDuration = Math.max(1200, (text.length / 4.5) * 1000);
  setTimeout(finish, estimatedDuration + 1500);

  window.speechSynthesis.speak(utterance);
}

/**
 * 1. 호출어("자비스") 상시 감지 STT 초기화
 */
let wakePauseTimer = null;

function initWakeWordRecognition() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) return;

  wakeRecognition = new SpeechRec();
  wakeRecognition.lang = 'ko-KR';
  wakeRecognition.continuous = true;
  wakeRecognition.interimResults = true;

  wakeRecognition.onstart = () => {
    isWakeRecActive = true;
  };

  const WAKE_REGEX = /(자비스야?|헤이\s*자비스|자비서|자비수|잡있어|차비스|샤비스|jarvis)/i;

  wakeRecognition.onresult = (event) => {
    if (currentState !== STATES.IDLE) return;

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result[0].transcript.trim().toLowerCase();

      if (!WAKE_REGEX.test(transcript)) continue;

      const cleaned = transcript.replace(/(자비스야?|헤이\s*자비스|자비서|자비수|잡있어|차비스|샤비스|jarvis)/gi, '').trim();

      // 중간 인식(interim) 중에는 문장이 끝날 때까지 컷오프하지 않고 잠깐 대기!
      if (!result.isFinal) {
        if (wakePauseTimer) clearTimeout(wakePauseTimer);
        if (cleaned.length === 0) {
          // "자비스"만 부르고 말을 멈췄을 때 550ms 후 "말씀하세요" 실행
          wakePauseTimer = setTimeout(() => {
            if (currentState === STATES.IDLE) {
              logToTerminal('Boss', `(호출) "${transcript}"`);
              triggerWakeUpFlow('wake_word');
            }
          }, 550);
        }
        continue;
      }

      // 최종 확정 결과(isFinal)
      if (wakePauseTimer) {
        clearTimeout(wakePauseTimer);
        wakePauseTimer = null;
      }

      logToTerminal('Boss', `(음성) "${transcript}"`);
      if (cleaned.length >= 2) {
        // "자비스 오늘 바탕화면 정리해줘" 처럼 한 문장으로 말한 경우 전체 문장 실행
        handleCommand(cleaned);
      } else {
        triggerWakeUpFlow('wake_word');
      }
      return;
    }
  };

  wakeRecognition.onerror = (e) => {
    isWakeRecActive = false;
  };

  wakeRecognition.onend = () => {
    isWakeRecActive = false;
    if (currentState === STATES.IDLE) {
      setTimeout(() => startWakeWordListening(), 300);
    }
  };
}

/**
 * 호출어 대기 시작
 */
function startWakeWordListening() {
  if (currentState !== STATES.IDLE) return;
  if (wakeRecognition && !isWakeRecActive) {
    try {
      wakeRecognition.start();
    } catch (e) {
      // already active
    }
  }
}

/**
 * 호출어 대기 중단
 */
function stopWakeWordListening() {
  if (wakeRecognition && isWakeRecActive) {
    try {
      wakeRecognition.abort();
    } catch (e) {}
    isWakeRecActive = false;
  }
}

/**
 * 2. 명령 전용 고정밀 STT 초기화
 */
function initCommandRecognition() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) return;

  cmdRecognition = new SpeechRec();
  cmdRecognition.lang = 'ko-KR';
  cmdRecognition.continuous = false;
  cmdRecognition.interimResults = false;
  cmdRecognition.maxAlternatives = 1;

  cmdRecognition.onstart = () => {
    isCmdRecActive = true;
    reactorContainer.classList.add('active');
    jarvisStatus.innerHTML = `<span style="color: #ff3366; animation: blink 1s infinite;">●</span> 말씀하세요... (듣는 중)`;
    jarvisSub.textContent = "원하시는 명령을 편안하게 말씀하세요 (예: 바탕화면 정리해줘)";
  };

  cmdRecognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript.trim();
    logToTerminal('Boss', `(음성) "${transcript}"`);
    handleCommand(transcript);
  };

  cmdRecognition.onerror = (event) => {
    console.warn('명령 인식 오류:', event.error);
    if (currentState === STATES.LISTENING_CMD) {
      resetToIdle("명령을 듣지 못했습니다. '자비스'라고 불러주세요.");
    }
  };

  cmdRecognition.onend = () => {
    isCmdRecActive = false;
    reactorContainer.classList.remove('active');
    if (currentState === STATES.LISTENING_CMD) {
      resetToIdle();
    }
  };
}

/**
 * 자비스 기상 플로우 (핵심: "말씀하세요" 발화가 완전히 끝난 뒤 마이크 열림)
 */
function triggerWakeUpFlow(triggerType = 'wake_word') {
  if (currentState !== STATES.IDLE) return;

  currentState = STATES.PROMPTING;
  stopWakeWordListening();

  // 은은한 기상 차임
  window.soundEngine.playWakeUpChime();
  reactorContainer.classList.add('active');

  jarvisStatus.textContent = "네, 말씀하세요";
  jarvisSub.textContent = "자비스가 응답 중입니다...";

  // "말씀하세요" 발화 완료 후 명령 수신 모드로 전환
  speakJarvis("말씀하세요", () => {
    // 발화가 끝난 직후 마이크 STT 활성화
    currentState = STATES.LISTENING_CMD;
    startCommandListening();
  });
}

/**
 * 명령 인식 시작
 */
function startCommandListening() {
  if (cmdRecognition && !isCmdRecActive) {
    try {
      cmdRecognition.start();
    } catch (e) {
      // restart fallback
    }
  }
}

/**
 * 대기(IDLE) 상태로 안전 복귀
 */
function resetToIdle(subMsg = null) {
  currentState = STATES.IDLE;
  reactorContainer.classList.remove('active');
  jarvisStatus.textContent = "J.A.R.V.I.S. 대기 중";
  jarvisSub.textContent = subMsg || "'자비스'라고 부르거나 손뼉을 두 번 치세요.";
  startWakeWordListening();
}

/**
 * 마이크 & 음향 분석 초기화
 */
async function initMicrophone() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioContext = new AudioCtx();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.25;

    microphone = audioContext.createMediaStreamSource(stream);
    microphone.connect(analyser);

    isListeningMic = true;
    logToTerminal('SYS', '음향 감지 센서 가동: 노트북 마이크 연결 완료.');
    window.soundEngine.init();

    // 호출어 인식기 활성화
    startWakeWordListening();

    // 오디오 분석 루프 시작
    analyzeAudioLoop();
  } catch (err) {
    logToTerminal('SYS', `마이크 접근 오류: ${err.message}`);
    jarvisStatus.textContent = "마이크 권한 필요";
    jarvisSub.textContent = "화면 상단 주소창에서 마이크 권한을 허용한 후 새로고침하세요.";
  }
}

/**
 * 실시간 오디오 분석 및 박수 감지 (무소음 튜닝)
 */
function analyzeAudioLoop() {
  requestAnimationFrame(analyzeAudioLoop);

  if (!isListeningMic || !analyser) return;

  const dataArray = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(dataArray);

  // 음량 RMS 계산
  let sum = 0;
  for (let i = 0; i < dataArray.length; i++) {
    sum += dataArray[i];
  }
  const avgVolume = sum / dataArray.length / 255;

  // 음량 미터기 바 갱신
  micMeterBar.style.width = `${Math.min(100, Math.round(avgVolume * 220))}%`;

  // 캔버스 비주얼라이저 그리기
  drawVisualizer(dataArray);

  // 박수 감지 알고리즘 (IDLE 상태일 때만 동작, 시끄러운 중간 비프음 완전 제거)
  if (currentState === STATES.IDLE) {
    const volumeDelta = avgVolume - prevVolume;
    const isSharpPeak = avgVolume > clapThreshold && volumeDelta > 0.14;

    if (isSharpPeak && !clapCooldown) {
      const now = performance.now();

      if (clap1Time === 0) {
        // 1번째 박수 감지 (소리 없이 조용히 LED 점등만 수행)
        clap1Time = now;
        led1.classList.add('active-1');

        setTimeout(() => {
          if (clap1Time === now) {
            clap1Time = 0;
            led1.classList.remove('active-1');
          }
        }, 750);

      } else {
        // 2번째 박수 여부 체크 (140ms ~ 750ms 사이)
        const diff = now - clap1Time;
        if (diff >= 140 && diff <= 750) {
          clap1Time = 0;
          led2.classList.add('active-2');

          clapCooldown = true;
          setTimeout(() => {
            led1.classList.remove('active-1');
            led2.classList.remove('active-2');
            clapCooldown = false;
          }, 1200);

          logToTerminal('SYS', '⚡ 박수 2회 감지!');
          triggerWakeUpFlow('clap');
        }
      }
    }
  }

  prevVolume = avgVolume;
}

/**
 * 캔버스 오디오 비주얼라이저
 */
function drawVisualizer(dataArray) {
  const width = visualizerCanvas.width;
  const height = visualizerCanvas.height;

  canvasCtx.clearRect(0, 0, width, height);
  const barWidth = (width / dataArray.length) * 2.2;
  let x = 0;

  for (let i = 0; i < dataArray.length; i += 2) {
    const barHeight = (dataArray[i] / 255) * height;

    const grad = canvasCtx.createLinearGradient(0, height, 0, 0);
    grad.addColorStop(0, 'rgba(0, 240, 255, 0.15)');
    grad.addColorStop(0.7, '#00f0ff');
    grad.addColorStop(1, '#ffb703');

    canvasCtx.fillStyle = grad;
    canvasCtx.fillRect(x, height - barHeight, barWidth - 1, barHeight);
    x += barWidth;
  }
}

/**
 * 명령 처리 백엔드 호출
 */
async function handleCommand(commandText) {
  if (!commandText || !commandText.trim()) {
    resetToIdle();
    return;
  }

  currentState = STATES.EXECUTING;
  stopWakeWordListening();
  if (cmdRecognition && isCmdRecActive) {
    try { cmdRecognition.stop(); } catch (e) {}
  }

  jarvisStatus.textContent = "명령 실행 중...";
  jarvisSub.textContent = `"${commandText}" 작업 처리 중...`;

  try {
    const res = await fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: commandText })
    });

    const data = await res.json();
    logToTerminal('JARVIS', data.message, { model: data.model, toolsUsed: data.toolsUsed });

    // 완료 차임 및 답변 발화
    window.soundEngine.playSuccessChime();
    jarvisStatus.textContent = data.message.length > 60 ? data.message.slice(0, 60) + '...' : data.message;

    // 답변 발화가 끝나면 연속 대화 모드 여부에 따라 후속 마이크 오픈 또는 IDLE 복귀
    speakJarvis(data.message, () => {
      if (continuousChatMode && cmdRecognition) {
        currentState = STATES.LISTENING_CMD;
        startCommandListening();
      } else {
        resetToIdle();
      }
    });

    if (data.action === 'desktop_clean' && data.data) {
      showDesktopSummaryModal(data.data);
    }
    if (data.action === 'system_status' && data.data) {
      updateTelemetryUI(data.data);
    }
    if (data.action === 'mode_gesture') {
      const gBtn = document.getElementById('gesture-vision-btn');
      if (gBtn && gBtn.textContent.includes('끔')) {
        gBtn.click();
      }
    }

  } catch (err) {
    logToTerminal('SYS', `명령 실행 오류: ${err.message}`);
    speakJarvis("보스, 통신 오류가 발생했습니다.", () => {
      resetToIdle();
    });
  }
}

/**
 * 텔레메트리 UI 갱신
 */
function updateTelemetryUI(info) {
  if (info.usedMemPercent) {
    document.getElementById('ram-val').textContent = `${info.usedMemPercent} (${info.freeMemGB} 가용)`;
  }
  if (info.uptime) {
    document.getElementById('uptime-val').textContent = info.uptime;
  }
  if (info.battery && info.battery.percent !== null) {
    document.getElementById('battery-val').textContent = `${info.battery.percent}% ${info.battery.isCharging ? '⚡(충전 중)' : ''}`;
  }
}

/**
 * 바탕화면 정리 결과 모달 표시
 */
function showDesktopSummaryModal(res) {
  const modal = document.getElementById('summary-modal');
  const details = document.getElementById('modal-details');

  let html = `<p><strong>정리된 총 파일 수:</strong> ${res.totalMoved}개</p>`;
  html += '<ul style="margin-left: 20px; margin-bottom: 15px; color: #94a3b8;">';
  for (const [cat, count] of Object.entries(res.categoryCounts || {})) {
    html += `<li><strong>${cat}:</strong> ${count}개 파일</li>`;
  }
  html += '</ul>';
  html += `<p style="font-size: 0.8rem; color: #64748b;">위치: ${res.desktopPath}</p>`;

  details.innerHTML = html;
  modal.style.display = 'flex';
}

/**
 * 이벤트 리스너 등록
 */
document.addEventListener('DOMContentLoaded', () => {
  initWakeWordRecognition();
  initCommandRecognition();

  // 음성합성 음성 준비
  if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = () => {};
  }

  // 캔버스 크기 맞춤
  visualizerCanvas.width = visualizerCanvas.offsetWidth || 300;
  visualizerCanvas.height = visualizerCanvas.offsetHeight || 60;

  // 첫 클릭 또는 로드 시 마이크 활성화
  document.body.addEventListener('click', () => {
    if (!audioContext) {
      initMicrophone();
    } else if (audioContext.state === 'suspended') {
      audioContext.resume();
    }
  }, { once: true });

  // 화면 자동 마이크 시작 시도
  initMicrophone().catch(() => {});

  // 아크 리액터 클릭 시 즉시 "말씀하세요" 플로우 기동
  reactorContainer.addEventListener('click', () => {
    if (!audioContext) initMicrophone();
    triggerWakeUpFlow('click');
  });

  // 텍스트 명령 전송
  sendBtn.addEventListener('click', () => {
    const cmd = commandInput.value.trim();
    if (cmd) {
      logToTerminal('Boss', cmd);
      handleCommand(cmd);
      commandInput.value = '';
    }
  });

  commandInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendBtn.click();
  });

  // 효과음 음소거 토글 버튼
  if (muteSoundBtn) {
    muteSoundBtn.addEventListener('click', () => {
      const isMuted = !window.soundEngine.isMuted;
      window.soundEngine.setMuted(isMuted);
      muteSoundBtn.textContent = isMuted ? '🔇 효과음 끔' : '🔔 효과음 켬';
      muteSoundBtn.style.color = isMuted ? '#ef4444' : 'var(--cyan)';
    });
  }

  // AI 두뇌 & 학습 센터 모달
  const aiBrainBtn = document.getElementById('ai-brain-btn');
  const brainModal = document.getElementById('brain-modal');
  const brainStatusPill = document.getElementById('brain-status-pill');
  const geminiKeyInput = document.getElementById('gemini-key-input');
  const saveBrainBtn = document.getElementById('save-brain-btn');
  const testBrainBtn = document.getElementById('test-brain-btn');
  const brainTestResult = document.getElementById('brain-test-result');
  const learnFactTopic = document.getElementById('learn-fact-topic');
  const learnFactContent = document.getElementById('learn-fact-content');
  const addFactBtn = document.getElementById('add-fact-btn');
  const learnMacroTrigger = document.getElementById('learn-macro-trigger');
  const learnMacroActions = document.getElementById('learn-macro-actions');
  const addMacroBtn = document.getElementById('add-macro-btn');
  const learnedMemoryList = document.getElementById('learned-memory-list');
  const memoryCountBadge = document.getElementById('memory-count-badge');

  async function refreshBrainStatusUI() {
    try {
      const res = await fetch('/api/brain-config');
      const data = await res.json();
      if (aiBrainBtn) {
        aiBrainBtn.textContent = data.hasGeminiKey ? '🧠 Gemini 초지능 활성' : '🧠 AI 두뇌 & 학습';
      }
      if (brainStatusPill) {
        brainStatusPill.textContent = data.hasGeminiKey ? '🟢 Gemini 초지능 활성화됨' : '🟡 자율 지능 v5.0';
        brainStatusPill.style.color = data.hasGeminiKey ? '#10b981' : 'var(--cyan)';
        brainStatusPill.style.borderColor = data.hasGeminiKey ? '#10b981' : 'var(--cyan)';
      }
      if (geminiKeyInput && data.hasGeminiKey) {
        geminiKeyInput.placeholder = '●●●●●●●● (제미나이 키 등록 완료 - 변경 시 새로 입력)';
      }
    } catch (e) {}
  }

  async function refreshMemoryList() {
    if (!learnedMemoryList) return;
    try {
      const res = await fetch('/api/memory');
      const mem = await res.json();
      const total = (mem.facts?.length || 0) + (mem.macros?.length || 0);
      if (memoryCountBadge) memoryCountBadge.textContent = `${total}건`;

      learnedMemoryList.innerHTML = '';
      if (total === 0) {
        learnedMemoryList.innerHTML = '<div style="color: #64748b;">아직 학습된 기억이나 맞춤 명령이 없습니다. 위에서 자비스에게 가르쳐 보세요!</div>';
        return;
      }

      (mem.macros || []).forEach(m => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; background:rgba(255,183,3,0.08); border:1px solid rgba(255,183,3,0.2); padding:5px 8px; border-radius:5px;';
        row.innerHTML = `<span>⚡ <strong>"${m.trigger}"</strong> ➔ ${m.actions.join(' + ')}</span><button data-del-id="${m.id}" style="background:none; border:none; color:#ef4444; cursor:pointer; font-size:0.75rem;">삭제</button>`;
        learnedMemoryList.appendChild(row);
      });

      (mem.facts || []).forEach(f => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; background:rgba(0,240,255,0.06); border:1px solid rgba(0,240,255,0.18); padding:5px 8px; border-radius:5px;';
        row.innerHTML = `<span>📘 <strong>[${f.topic}]</strong> ${f.content}</span><button data-del-id="${f.id}" style="background:none; border:none; color:#ef4444; cursor:pointer; font-size:0.75rem;">삭제</button>`;
        learnedMemoryList.appendChild(row);
      });

      learnedMemoryList.querySelectorAll('[data-del-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-del-id');
          await fetch('/api/memory/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id })
          });
          refreshMemoryList();
        });
      });
    } catch (e) {}
  }

  refreshBrainStatusUI();

  if (aiBrainBtn && brainModal) {
    aiBrainBtn.addEventListener('click', () => {
      brainModal.style.display = 'flex';
      if (brainTestResult) brainTestResult.textContent = '';
      refreshBrainStatusUI();
      refreshMemoryList();
    });
  }

  if (testBrainBtn && geminiKeyInput) {
    testBrainBtn.addEventListener('click', async () => {
      if (brainTestResult) {
        brainTestResult.textContent = '연결 확인 중...';
        brainTestResult.style.color = 'var(--cyan)';
      }
      try {
        const res = await fetch('/api/brain-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ geminiApiKey: geminiKeyInput.value.trim() })
        });
        const data = await res.json();
        if (brainTestResult) {
          brainTestResult.textContent = data.ok ? `✅ 연결 성공 (${data.model})` : `❌ ${data.message}`;
          brainTestResult.style.color = data.ok ? '#10b981' : '#ef4444';
        }
      } catch (e) {
        if (brainTestResult) brainTestResult.textContent = '❌ 네트워크 오류';
      }
    });
  }

  if (saveBrainBtn && geminiKeyInput) {
    saveBrainBtn.addEventListener('click', async () => {
      const keyVal = geminiKeyInput.value.trim();
      try {
        const res = await fetch('/api/brain-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ geminiApiKey: keyVal })
        });
        const data = await res.json();
        logToTerminal('SYS', data.message);
        speakJarvis(data.message);
        geminiKeyInput.value = '';
        refreshBrainStatusUI();
      } catch (e) {
        alert('설정 저장 중 오류가 발생했습니다.');
      }
    });
  }

  if (addFactBtn) {
    addFactBtn.addEventListener('click', async () => {
      const topic = learnFactTopic.value.trim();
      const content = learnFactContent.value.trim();
      if (!content) return alert('기억할 내용을 입력해 주세요.');
      const res = await fetch('/api/memory/fact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: topic || content.slice(0, 15), content })
      });
      const data = await res.json();
      if (data.success) {
        learnFactTopic.value = '';
        learnFactContent.value = '';
        logToTerminal('JARVIS', data.message);
        refreshMemoryList();
      }
    });
  }

  if (addMacroBtn) {
    addMacroBtn.addEventListener('click', async () => {
      const trigger = learnMacroTrigger.value.trim();
      const actions = learnMacroActions.value.trim();
      if (!trigger || !actions) return alert('호출 문구와 실행할 일을 모두 입력해 주세요.');
      const res = await fetch('/api/memory/macro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger, actions })
      });
      const data = await res.json();
      if (data.success) {
        learnMacroTrigger.value = '';
        learnMacroActions.value = '';
        logToTerminal('JARVIS', data.message);
        refreshMemoryList();
      }
    });
  }

  // 민감도 슬라이더
  sensitivitySlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    clapThreshold = 0.85 - (val / 100) * 0.70;
    sensitivityVal.textContent = `${val}%`;
  });

  // 퀵 액션 버튼들
  document.querySelectorAll('.action-card-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const action = btn.getAttribute('data-action');
      logToTerminal('Boss', `[버튼] ${btn.querySelector('.action-title').textContent}`);

      if (action === 'clean_desktop') handleCommand('바탕화면 정리해줘');
      else if (action === 'open_naver') handleCommand('네이버 들어가줘');
      else if (action === 'youtube_first') handleCommand('유튜브 첫번째 영상 틀어줘');
      else if (action === 'create_web') handleCommand('최신 웹 프로젝트 만들어줘');
      else if (action === 'create_memo') handleCommand('오늘 메모장 만들어줘');
      else if (action === 'coding_mode') handleCommand('코딩 모드 켜줘');
      else if (action === 'system_diag') handleCommand('시스템 상태 보고해줘');
      else if (action === 'relax_mode') handleCommand('휴식 모드 켜줘');
      else if (action === 'take_screenshot') handleCommand('화면 스크린샷 캡처해줘');
      else if (action === 'show_windows') handleCommand('내가 킨 화면들 다 보여줘');
    });
  });

  // 스타크 모션 비전 (손동작 카메라 제어)
  const gestureVisionBtn = document.getElementById('gesture-vision-btn');
  const visionHudBox = document.getElementById('vision-hud-box');
  const visionVideo = document.getElementById('vision-video');
  const visionCanvas = document.getElementById('vision-canvas');
  const visionGestureBadge = document.getElementById('vision-gesture-badge');

  if (gestureVisionBtn && window.gestureVision) {
    let isVisionActive = false;

    // 제스처 감지 콜백
    window.gestureVision.onGestureDetected = async (gesture) => {
      if (visionGestureBadge) {
        visionGestureBadge.textContent = `${gesture.icon} ${gesture.label}`;
        visionGestureBadge.style.background = 'rgba(255, 183, 3, 0.25)';
        visionGestureBadge.style.color = 'var(--gold)';
        visionGestureBadge.style.borderColor = 'var(--gold)';
        setTimeout(() => {
          visionGestureBadge.textContent = '손동작 대기 중';
          visionGestureBadge.style.background = 'rgba(0, 240, 255, 0.15)';
          visionGestureBadge.style.color = 'var(--cyan)';
          visionGestureBadge.style.borderColor = 'var(--cyan)';
        }, 1500);
      }

      logToTerminal('MOTION', `${gesture.icon} ${gesture.label}`);
      window.soundEngine.playSuccessChime();

      if (gesture.action !== 'mouse_click') {
        try {
          await fetch('/api/gesture-action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: gesture.action })
          });
        } catch (e) {
          console.warn('제스처 API 호출 실패:', e.message);
        }
      }
    };

    const starkAirCursor = document.getElementById('stark-air-cursor');

    // 실시간 손 위치 추적에 따른 홀로그램 커서 렌더링
    window.gestureVision.onTrackingUpdate = (tracking) => {
      if (!starkAirCursor) return;
      if (tracking) {
        starkAirCursor.style.display = 'block';
        starkAirCursor.style.left = `${tracking.x * window.innerWidth}px`;
        starkAirCursor.style.top = `${tracking.y * window.innerHeight}px`;

        if (tracking.dwellProgress > 0) {
          starkAirCursor.classList.add('dwell');
        } else {
          starkAirCursor.classList.remove('dwell');
        }
      } else {
        starkAirCursor.style.display = 'none';
      }
    };

    // 토글 버튼 이벤트
    gestureVisionBtn.addEventListener('click', async () => {
      if (!isVisionActive) {
        const ok = await window.gestureVision.start(visionVideo, visionCanvas);
        if (ok) {
          isVisionActive = true;
          visionHudBox.style.display = 'block';
          gestureVisionBtn.textContent = '🖐️ 손동작 제어 켬';
          gestureVisionBtn.style.background = 'rgba(0, 240, 255, 0.25)';
          gestureVisionBtn.style.color = '#fff';
          gestureVisionBtn.style.borderColor = 'var(--cyan)';
          logToTerminal('SYS', '스타크 모션 비전 센서 온라인: 노트북 카메라 손동작 추적 가동.');
          speakJarvis('보스, 모션 비전 센서가 가동되었습니다. 카메라 앞에서 손동작으로 앱을 이동하거나 선택하십시오.');
        } else {
          alert('웹캠 접근 권한을 허용해 주셔야 손동작 제어가 가능합니다.');
        }
      } else {
        window.gestureVision.stop();
        isVisionActive = false;
        if (starkAirCursor) starkAirCursor.style.display = 'none';
        visionHudBox.style.display = 'none';
        gestureVisionBtn.textContent = '🖐️ 손동작 제어 끔';
        gestureVisionBtn.style.background = 'rgba(0, 240, 255, 0.12)';
        gestureVisionBtn.style.color = 'var(--cyan)';
        gestureVisionBtn.style.borderColor = 'var(--border-color)';
        logToTerminal('SYS', '스타크 모션 비전 센서 오프라인.');
      }
    });

    // 항상 위 플로팅 미니창 (Picture-in-Picture)
    const visionPipBtn = document.getElementById('vision-pip-btn');
    if (visionPipBtn) {
      visionPipBtn.addEventListener('click', async () => {
        if (window.pipWindow) {
          window.pipWindow.close();
          window.pipWindow = null;
          visionPipBtn.textContent = '📌 항상 위 미니창';
          return;
        }

        if ('documentPictureInPicture' in window) {
          try {
            const pip = await window.documentPictureInPicture.requestWindow({
              width: 380,
              height: 270
            });
            window.pipWindow = pip;

            // 스타일 복사
            document.querySelectorAll('link[rel="stylesheet"], style').forEach((s) => {
              pip.document.head.appendChild(s.cloneNode(true));
            });

            pip.document.body.style.background = '#030712';
            pip.document.body.style.margin = '0';
            pip.document.body.style.padding = '8px';
            pip.document.body.appendChild(visionHudBox);
            visionHudBox.style.display = 'block';

            visionPipBtn.textContent = '✖ 미니창 닫기';
            visionPipBtn.style.background = 'rgba(255, 183, 3, 0.2)';
            visionPipBtn.style.color = 'var(--gold)';

            pip.addEventListener('pagehide', () => {
              const mount = document.getElementById('vision-hud-mount');
              if (mount && visionHudBox) {
                mount.appendChild(visionHudBox);
              }
              window.pipWindow = null;
              visionPipBtn.textContent = '📌 항상 위 미니창';
              visionPipBtn.style.background = 'rgba(0,240,255,0.1)';
              visionPipBtn.style.color = 'var(--cyan)';
            });
          } catch (err) {
            alert('항상 위 미니창 모드를 지원하지 않거나 팝업이 차단되었습니다.');
          }
        } else {
          alert('현재 브라우저에서 Picture-in-Picture 항상 위 창을 지원하지 않습니다.');
        }
      });
    }

    // 클릭 모드 토글 (오클릭 방지)
    const visionClickModeBtn = document.getElementById('vision-click-mode-btn');
    if (visionClickModeBtn) {
      visionClickModeBtn.addEventListener('click', () => {
        if (window.gestureVision.clickMode === 'pinch') {
          window.gestureVision.clickMode = 'none';
          visionClickModeBtn.textContent = '🚫 클릭 끔 (이동만)';
          visionClickModeBtn.style.background = 'rgba(239, 68, 68, 0.15)';
          visionClickModeBtn.style.color = '#ef4444';
          visionClickModeBtn.style.borderColor = '#ef4444';
          logToTerminal('SYS', '클릭 모드 꺼짐: 커서 이동만 동작하며 클릭되지 않습니다.');
        } else {
          window.gestureVision.clickMode = 'pinch';
          visionClickModeBtn.textContent = '🤏 클릭 켬';
          visionClickModeBtn.style.background = 'rgba(255, 183, 3, 0.15)';
          visionClickModeBtn.style.color = 'var(--gold)';
          visionClickModeBtn.style.borderColor = 'var(--gold)';
          logToTerminal('SYS', '정밀 핀치 클릭 켬: 엄지와 검지를 맞대면 클릭합니다.');
        }
      });
    }
  }

  // 연속 대화 모드 & 말 멈추기 버튼
  if (continuousChatBtn) {
    continuousChatBtn.addEventListener('click', () => {
      continuousChatMode = !continuousChatMode;
      continuousChatBtn.textContent = continuousChatMode ? '🎙️ 연속 대화 켬' : '🎙️ 연속 대화 끔';
      continuousChatBtn.style.background = continuousChatMode ? 'rgba(16,185,129,0.28)' : 'rgba(16,185,129,0.12)';
      continuousChatBtn.style.color = continuousChatMode ? '#fff' : '#10b981';
      logToTerminal('SYS', continuousChatMode ? '연속 대화 모드 활성화: 답변이 끝나면 자동으로 다음 명령을 듣습니다.' : '연속 대화 모드 꺼짐.');
    });
  }

  if (stopSpeakBtn) {
    stopSpeakBtn.addEventListener('click', () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      resetToIdle();
    });
  }

  // 시스템 초기 상태 로드 및 15초마다 실시간 텔레메트리 갱신
  const pollSystemStatus = () => {
    fetch('/api/system-status')
      .then(r => r.json())
      .then(data => updateTelemetryUI(data))
      .catch(() => {});
  };
  pollSystemStatus();
  setInterval(pollSystemStatus, 15000);

  // 실시간 타이머 / 리마인더 알림 폴링 (3초 간격)
  const reminderValEl = document.getElementById('reminder-val');
  setInterval(async () => {
    try {
      const res = await fetch('/api/notifications');
      const data = await res.json();
      if (reminderValEl && Array.isArray(data.activeReminders)) {
        const cnt = data.activeReminders.length;
        reminderValEl.textContent = cnt > 0 ? `예약 ${cnt}건 (${data.activeReminders[0].remainingSeconds}초 후)` : '대기 0건';
      }
      if (Array.isArray(data.notifications) && data.notifications.length > 0) {
        for (const n of data.notifications) {
          window.soundEngine.playWakeUpChime();
          logToTerminal('JARVIS', n.message, { toolsUsed: ['reminder'] });
          speakJarvis(n.message);
        }
      }
    } catch (e) {}
  }, 3000);

  logToTerminal('JARVIS', "자비스 Pro v6.0이 준비되었습니다. '자비스'라고 부르시거나 손뼉을 2번 치세요.");
});
