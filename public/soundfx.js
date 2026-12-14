/**
 * J.A.R.V.I.S. Gentle Sound Engine (부드럽고 조용한 사운드)
 * 귀에 피로를 주는 고주파/톱니파를 배제하고, 부드러운 사인파(Sine Wave)로 미니멀하게 설계
 */
class JarvisSoundEngine {
  constructor() {
    this.ctx = null;
    this.isMuted = false;
    this.masterVolume = 0.04; // 매우 은은하고 조용한 볼륨
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  setMuted(muted) {
    this.isMuted = muted;
  }

  /**
   * 부드러운 사인파 톤 생성기
   */
  playTone(freq, duration = 0.15, maxGain = 0.03) {
    if (this.isMuted) return;
    this.init();
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine'; // 부드러운 음색
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(maxGain * this.masterVolume * 25, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.05);
    } catch (e) {
      // Audio context error ignore
    }
  }

  /**
   * 자비스 기상 차임 (은은하고 조용한 2화음 핑)
   */
  playWakeUpChime() {
    if (this.isMuted) return;
    this.playTone(523.25, 0.12, 0.03); // C5
    setTimeout(() => {
      this.playTone(659.25, 0.18, 0.04); // E5
    }, 90);
  }

  /**
   * 명령 완료 확인음 (매우 짧고 깔끔한 차임)
   */
  playSuccessChime() {
    if (this.isMuted) return;
    this.playTone(587.33, 0.10, 0.03); // D5
    setTimeout(() => {
      this.playTone(880.00, 0.14, 0.03); // A5
    }, 80);
  }
}

window.soundEngine = new JarvisSoundEngine();
