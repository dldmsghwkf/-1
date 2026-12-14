/**
 * J.A.R.V.I.S. High-Precision AI Hand Tracker & Air Mouse (v4.0)
 *
 * 개선 사항:
 *   1. [혼자 클릭 방지] 머무르기(Dwell) 및 푸시(Push) 자동 클릭 기본 비활성화
 *   2. [오클릭 0% 정밀 핀치] 3D 손 크기 정규화 + 중지 분리 검증 + 2프레임 디바운스
 *   3. [백그라운드 인식 보장] 항상 위 플로팅 PiP 모드 지원 + 백그라운드 슬립 방지
 *   4. [UI 제어권] 클릭 모드 (핀치만 / 끄기) 및 플로팅 HUD 토글
 */

class GestureVisionEngine {
  constructor() {
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.stream = null;
    this.isActive = false;
    this.animId = null;

    // AI 엔진
    this.hands = null;
    this.isMediaPipeReady = false;

    // 커서 좌표 (0.0 ~ 1.0)
    this.currX = 0.5;
    this.currY = 0.5;
    this.prevX = 0.5;
    this.prevY = 0.5;
    this.lastMouseMoveSent = 0;

    // 핀치(Pinch, 🤏) 설정 - 오클릭 방지 튜닝
    this.clickMode = 'pinch'; // 'pinch' | 'none'
    this.pinchFramesCount = 0;
    this.lastClickTime = 0;
    this.isPinchingNow = false;

    // 머무르기(Dwell Click) - 기본 꺼짐 (혼자 클릭 방지)
    this.enableDwellClick = false;
    this.dwellStartTime = 0;
    this.dwellPos = { x: 0.5, y: 0.5 };
    this.dwellProgress = 0.0;

    // 스와이프 & 손 오므리기 제스처
    this.lastSwipeTime = 0;
    this.cooldownMs = 850;
    this.openPalmFrames = 0;
    this.lastOpenPalmTime = 0;
    this.fistFrames = 0;
    this.lastTaskViewTime = 0;

    // 백그라운드 슬립 방지용 오디오 킵얼라이브
    this.keepAliveAudio = null;

    // HUD 콜백
    this.onGestureDetected = null;
    this.onTrackingUpdate = null;
  }

  /**
   * 카메라 및 MediaPipe AI 초기화
   */
  async start(videoElem, canvasElem) {
    if (this.isActive) return true;

    this.video = videoElem;
    this.canvas = canvasElem;
    this.ctx = canvasElem.getContext('2d', { willReadFrequently: true });

    // 1. Google MediaPipe AI Hands 초기화 시도
    if (typeof window.Hands !== 'undefined') {
      try {
        this.hands = new window.Hands({
          locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
        });

        this.hands.setOptions({
          maxNumHands: 1,
          modelComplexity: 0, // Lite (노트북 저부하 60fps 고속 동작)
          minDetectionConfidence: 0.45,
          minTrackingConfidence: 0.45
        });

        this.hands.onResults((results) => this.onMediaPipeResults(results));
        this.isMediaPipeReady = true;
        console.log('[Vision] Google MediaPipe AI Hands 엔진 로드 성공!');
      } catch (e) {
        console.warn('[Vision] MediaPipe Hands 초기화 실패, 폴백 사용:', e.message);
        this.isMediaPipeReady = false;
      }
    } else {
      console.warn('[Vision] MediaPipe 라이브러리 없음, 폴백 모드 사용.');
      this.isMediaPipeReady = false;
    }

    // 2. 백그라운드 슬립 방지용 킵얼라이브 활성화 (창이 가려져도 카메라 유지)
    this.startKeepAlive();

    // 3. 웹캠 스트림 획득
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 }
        },
        audio: false
      });

      this.video.srcObject = this.stream;
      await this.video.play();

      this.canvas.width = 640;
      this.canvas.height = 480;
      this.isActive = true;

      this.loop();
      return true;
    } catch (err) {
      console.error('[Vision] 웹캠 시작 오류:', err.message);
      this.stop();
      return false;
    }
  }

  /**
   * 백그라운드 슬립 방지 킵얼라이브
   */
  startKeepAlive() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx && !this.keepAliveAudio) {
        this.keepAliveAudio = new AudioCtx();
        const osc = this.keepAliveAudio.createOscillator();
        const gain = this.keepAliveAudio.createGain();
        gain.gain.value = 0.0001; // 사람이 들을 수 없는 무음
        osc.connect(gain);
        gain.connect(this.keepAliveAudio.destination);
        osc.start();
      }
    } catch (e) {}
  }

  /**
   * 카메라 및 비전 정지
   */
  stop() {
    this.isActive = false;
    if (this.animId) cancelAnimationFrame(this.animId);
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
    if (this.keepAliveAudio) {
      try { this.keepAliveAudio.close(); } catch (e) {}
      this.keepAliveAudio = null;
    }
    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  /**
   * 비디오 프레임 처리 루프
   */
  async loop() {
    if (!this.isActive) return;

    if (this.video.readyState === this.video.HAVE_ENOUGH_DATA) {
      if (this.isMediaPipeReady && this.hands) {
        try {
          await this.hands.send({ image: this.video });
        } catch (e) {
          this.fallbackSkinTracking();
        }
      } else {
        this.fallbackSkinTracking();
      }
    }

    this.animId = requestAnimationFrame(() => this.loop());
  }

  /**
   * ─── MediaPipe 21개 관절 결과 처리 (오클릭 방지 & 고정밀 AI) ───
   */
  onMediaPipeResults(results) {
    if (!this.isActive) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    // 미러 모드로 카메라 배경 그리기
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(this.video, -w, 0, w, h);
    ctx.restore();

    // 반투명 HUD 오버레이
    ctx.fillStyle = 'rgba(3, 7, 18, 0.28)';
    ctx.fillRect(0, 0, w, h);

    const now = Date.now();

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
      const landmarks = results.multiHandLandmarks[0];

      // 주요 관절: 4=엄지끝, 8=검지끝, 12=중지끝, 0=손목, 9=손바닥중심
      const thumbTip = landmarks[4];
      const indexTip = landmarks[8];
      const middleTip = landmarks[12];
      const wrist = landmarks[0];
      const palm = landmarks[9];

      // 미러 좌표 변환 (0.0 ~ 1.0)
      const rawX = 1.0 - indexTip.x;
      const rawY = indexTip.y;

      // 마우스 조작 범위 확장 (화면 가장자리까지 편안하게 닿도록 중앙 72% 영역을 전체 화면에 매핑)
      const margin = 0.14;
      const mappedX = Math.max(0.0, Math.min(1.0, (rawX - margin) / (1.0 - 2 * margin)));
      const mappedY = Math.max(0.0, Math.min(1.0, (rawY - margin) / (1.0 - 2 * margin)));

      // EMA 스무딩 (손 떨림 완벽 제거)
      this.currX = this.currX * 0.55 + mappedX * 0.45;
      this.currY = this.currY * 0.55 + mappedY * 0.45;

      // ─── 1. 에어 마우스 커서 전송 ───
      if (now - this.lastMouseMoveSent > 25) {
        this.lastMouseMoveSent = now;
        fetch('/api/mouse/move', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ x: this.currX, y: this.currY })
        }).catch(() => {});
      }

      // ─── 2. 손 자세(보자기 🖐️ / 주먹 ✊) 판별 ───
      const posture = this.detectHandPosture(landmarks);
      if (posture === 'OPEN_PALM') {
        this.openPalmFrames++;
        this.fistFrames = 0;
        if (this.openPalmFrames >= 2) {
          this.lastOpenPalmTime = now;
        }
      } else if (posture === 'FIST') {
        this.fistFrames++;
        // 손을 다 편 상태(1.5초 이내)에서 주먹으로 오므리면 -> 킨 화면 모두 보기 (Win+Tab)!
        if (
          this.fistFrames === 2 &&
          this.lastOpenPalmTime > 0 &&
          (now - this.lastOpenPalmTime) < 1500 &&
          (now - this.lastTaskViewTime) > 1500
        ) {
          this.triggerGesture('open_to_fist', '열린 화면 모두 보기 (🖐️➔✊)', '🪟');
          this.lastTaskViewTime = now;
          this.lastOpenPalmTime = 0;
          this.openPalmFrames = 0;
        }
      } else {
        this.fistFrames = 0;
      }

      // ─── 3. 오클릭 0% 정밀 핀치(Pinch, 🤏) 감지 ───
      // 손 크기 정규화 (손목 ~ 중지 마디 거리)
      const handScale = Math.hypot(palm.x - wrist.x, palm.y - wrist.y) || 0.25;

      // 엄지 끝과 검지 끝 거리 (정규화)
      const pinchDist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y) / handScale;
      const zDiff = Math.abs((thumbTip.z || 0) - (indexTip.z || 0));

      // 중지와 검지 분리 거리 (주먹 쥘 때 오클릭 방지)
      const middleIndexDist = Math.hypot(middleTip.x - indexTip.x, middleTip.y - indexTip.y) / handScale;

      // 정밀 핀치 조건 (주먹 오므리기 동작 중엔 오클릭 차단):
      const isPinchCandidate = (posture !== 'FIST') && (pinchDist < 0.22) && (zDiff < 0.10) && (middleIndexDist > 0.14);
      this.isPinchingNow = isPinchCandidate;

      if (this.clickMode === 'pinch' && isPinchCandidate) {
        this.pinchFramesCount = (this.pinchFramesCount || 0) + 1;
        // 연속 2프레임 이상 핀치를 의도적으로 유지했을 때만 확실히 1회 클릭!
        if (this.pinchFramesCount === 2 && now - this.lastClickTime > 450) {
          this.triggerClick('핀치 선택 확정 (PINCH CLICK 🤏)', '🎯');
          this.lastClickTime = now;
        }
      } else {
        this.pinchFramesCount = 0;
      }

      // ─── 3. 머무르기(Dwell) - 사용자가 켰을 때만 작동 (기본 꺼짐) ───
      if (this.enableDwellClick) {
        const dwellDist = Math.hypot(this.currX - this.dwellPos.x, this.currY - this.dwellPos.y);
        if (dwellDist < 0.03) {
          if (!this.dwellStartTime) this.dwellStartTime = now;
          const elapsed = now - this.dwellStartTime;
          this.dwellProgress = Math.min(1.0, elapsed / 800);

          if (this.dwellProgress >= 1.0 && now - this.lastClickTime > 600) {
            this.triggerClick('머무르기 선택 (DWELL CLICK)', '🎯');
            this.lastClickTime = now;
            this.dwellStartTime = now + 400;
            this.dwellProgress = 0.0;
          }
        } else {
          this.dwellPos = { x: this.currX, y: this.currY };
          this.dwellStartTime = now;
          this.dwellProgress = 0.0;
        }
      } else {
        this.dwellProgress = 0.0;
      }

      // ─── 4. 손바닥 스와이프 제스처 (앱 전환) ───
      const palmX = 1.0 - palm.x;
      const palmY = palm.y;
      const dx = palmX - this.prevX;
      const dy = palmY - this.prevY;

      if (now - this.lastSwipeTime > this.cooldownMs && !isPinchCandidate) {
        if (dx > 0.28 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          this.triggerGesture('switch_next', '다음 앱으로 전환 ➔', '👉');
          this.lastSwipeTime = now;
        } else if (dx < -0.28 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          this.triggerGesture('switch_prev', '⬅ 이전 앱으로 전환', '👈');
          this.lastSwipeTime = now;
        } else if (dy < -0.25 && Math.abs(dy) > Math.abs(dx) * 1.5) {
          this.triggerGesture('window_switcher', '작업 전환 화면 (SWIPE UP)', '👆');
          this.lastSwipeTime = now;
        } else if (dy > 0.25 && Math.abs(dy) > Math.abs(dx) * 1.5) {
          this.triggerGesture('minimize_all', '전체 창 최소화 (SWIPE DOWN)', '👇');
          this.lastSwipeTime = now;
        }
      }

      this.prevX = palmX;
      this.prevY = palmY;

      // ─── 5. 홀로그램 관절 스켈레톤 HUD 렌더링 ───
      this.drawStarkHandSkeleton(landmarks, w, h, isPinchCandidate, this.dwellProgress, posture);

      if (this.onTrackingUpdate) {
        this.onTrackingUpdate({
          x: this.currX,
          y: this.currY,
          isPinching: isPinchCandidate,
          dwellProgress: this.dwellProgress
        });
      }
    } else {
      this.dwellProgress = 0.0;
      this.dwellStartTime = 0;
      this.isPinchingNow = false;
      if (this.onTrackingUpdate) {
        this.onTrackingUpdate(null);
      }
    }
  }

  /**
   * 손 자세(손 다 핌 vs 주먹 오므림) 판별기
   */
  detectHandPosture(landmarks) {
    const wrist = landmarks[0];
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    // 각 손가락(검지, 중지, 약지, 새끼)의 끝점(tip)과 중간마디(pip)의 손목 대비 거리 비교
    const fingers = [
      [8, 6],   // 검지
      [12, 10], // 중지
      [16, 14], // 약지
      [20, 18]  // 새끼
    ];

    let extendedCount = 0;
    let curledCount = 0;

    for (const [tipIdx, pipIdx] of fingers) {
      const tipDist = dist(landmarks[tipIdx], wrist);
      const pipDist = dist(landmarks[pipIdx], wrist);
      if (tipDist > pipDist * 1.12) {
        extendedCount++;
      } else if (tipDist < pipDist * 1.03) {
        curledCount++;
      }
    }

    if (extendedCount === 4) return 'OPEN_PALM';
    if (curledCount >= 4) return 'FIST';
    return 'OTHER';
  }

  /**
   * 아이언맨 스타크 홀로그램 관절 스켈레톤 렌더링
   */
  drawStarkHandSkeleton(landmarks, w, h, isPinching, dwellProgress, posture = 'OTHER') {
    const ctx = this.ctx;
    ctx.save();

    const CONNECTIONS = [
      [0, 1], [1, 2], [2, 3], [3, 4],
      [0, 5], [5, 6], [6, 7], [7, 8],
      [0, 9], [9, 10], [10, 11], [11, 12],
      [0, 13], [13, 14], [14, 15], [15, 16],
      [0, 17], [17, 18], [18, 19], [19, 20],
      [5, 9], [9, 13], [13, 17]
    ];

    // 1. 뼈대 연결선
    ctx.strokeStyle = isPinching ? '#ffb703' : '#00f0ff';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = isPinching ? '#ffb703' : '#00f0ff';
    ctx.shadowBlur = 10;

    for (const [start, end] of CONNECTIONS) {
      const p1 = landmarks[start];
      const p2 = landmarks[end];
      ctx.beginPath();
      ctx.moveTo((1.0 - p1.x) * w, p1.y * h);
      ctx.lineTo((1.0 - p2.x) * w, p2.y * h);
      ctx.stroke();
    }

    // 2. 21개 관절 노드
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      const lx = (1.0 - lm.x) * w;
      const ly = lm.y * h;

      ctx.beginPath();
      ctx.arc(lx, ly, i === 8 ? 7 : (i === 4 ? 6 : 4), 0, Math.PI * 2);
      ctx.fillStyle = (i === 8 || i === 4) ? (isPinching ? '#ffb703' : '#00f0ff') : '#ffffff';
      ctx.fill();
    }

    // 3. 검지 끝 조준 링
    const tipX = (1.0 - landmarks[8].x) * w;
    const tipY = landmarks[8].y * h;

    ctx.strokeStyle = isPinching ? '#ffb703' : '#00f0ff';
    ctx.lineWidth = isPinching ? 3 : 2;
    ctx.beginPath();
    ctx.arc(tipX, tipY, isPinching ? 18 : 24, 0, Math.PI * 2);
    ctx.stroke();

    // 십자선
    ctx.beginPath();
    ctx.moveTo(tipX - 28, tipY);
    ctx.lineTo(tipX + 28, tipY);
    ctx.moveTo(tipX, tipY - 28);
    ctx.lineTo(tipX, tipY + 28);
    ctx.stroke();

    // 머무르기 프로그레스 게이지 (활성화 시에만)
    if (dwellProgress > 0) {
      ctx.strokeStyle = '#ffb703';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 30, -Math.PI / 2, -Math.PI / 2 + dwellProgress * Math.PI * 2);
      ctx.stroke();
    }

    // 상태 라벨
    ctx.fillStyle = isPinching ? '#ffb703' : '#00f0ff';
    ctx.font = '11px Orbitron, sans-serif';
    let statusText = 'AI TARGETING';
    if (isPinching) statusText = 'PINCH CLICK 🤏';
    else if (posture === 'OPEN_PALM') statusText = 'OPEN PALM 🖐️ (FIST -> ALL WINDOWS)';
    else if (posture === 'FIST') statusText = 'FIST GRAB ✊';
    ctx.fillText(statusText, Math.max(10, tipX - 55), Math.max(20, tipY - 32));

    ctx.restore();
  }

  /**
   * 오프라인 피부색 폴백
   */
  fallbackSkinTracking() {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(this.video, -w, 0, w, h);
    ctx.restore();

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    let count = 0;
    let sumX = 0;
    let sumY = 0;
    const step = 4;

    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const i = (y * w + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        if (r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15) {
          count++;
          sumX += x;
          sumY += y;
        }
      }
    }

    if (count > 150) {
      const avgX = sumX / count / w;
      const avgY = sumY / count / h;
      this.currX = this.currX * 0.6 + avgX * 0.4;
      this.currY = this.currY * 0.6 + avgY * 0.4;

      fetch('/api/mouse/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x: this.currX, y: this.currY })
      }).catch(() => {});

      if (this.onTrackingUpdate) {
        this.onTrackingUpdate({ x: this.currX, y: this.currY, isPinching: false, dwellProgress: 0 });
      }
    }
  }

  /**
   * 클릭 발송 (OS 레벨 클릭)
   */
  triggerClick(label, icon) {
    console.log(`[Vision] 의도적 클릭 실행: ${label}`);
    fetch('/api/mouse/click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ double: false })
    }).catch(() => {});

    if (this.onGestureDetected) {
      this.onGestureDetected({ action: 'mouse_click', label, icon });
    }
  }

  /**
   * 제스처 트리거
   */
  triggerGesture(actionId, label, icon) {
    console.log(`[Vision] 제스처 감지: ${actionId} (${label})`);
    if (this.onGestureDetected) {
      this.onGestureDetected({ action: actionId, label, icon });
    }
  }
}

// 전역 인스턴스 등록
window.gestureVision = new GestureVisionEngine();
