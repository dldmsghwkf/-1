/**
 * J.A.R.V.I.S. Mouse Bridge (v1.0)
 * Node.js와 초저지연 ctypes 마우스 서버(Python) 간의 고속 IPC 통신 파이프
 */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const PYTHON_PATHS = [
  'C:\\Users\\jyung\\AppData\\Roaming\\uv\\python\\cpython-3.14.6-windows-x86_64-none\\python.exe',
  'python.exe',
  'python'
];

class MouseBridge {
  constructor() {
    this.process = null;
    this.isReady = false;
    this.screenWidth = 1920;
    this.screenHeight = 1080;
    this.scriptPath = path.join(__dirname, 'mouseServer.py');
    this.init();
  }

  getPythonExe() {
    for (const p of PYTHON_PATHS) {
      if (fs.existsSync(p)) return p;
    }
    return 'python';
  }

  init() {
    if (this.process) return;

    const pythonExe = this.getPythonExe();
    try {
      this.process = spawn(pythonExe, [this.scriptPath], {
        stdio: ['pipe', 'pipe', 'pipe']
      });

      this.process.stdout.on('data', (data) => {
        const text = data.toString().trim();
        if (text.startsWith('MOUSE_READY')) {
          const parts = text.split(' ');
          this.screenWidth = parseInt(parts[1], 10) || 1920;
          this.screenHeight = parseInt(parts[2], 10) || 1080;
          this.isReady = true;
          console.log(`[MouseBridge] 마우스 서버 온라인: 해상도 ${this.screenWidth}x${this.screenHeight}`);
        }
      });

      this.process.stderr.on('data', (data) => {
        console.warn('[MouseBridge Stderr]:', data.toString());
      });

      this.process.on('close', (code) => {
        console.log('[MouseBridge] 마우스 서버 종료 (code:', code, ')');
        this.isReady = false;
        this.process = null;
      });

      this.process.on('error', (err) => {
        console.warn('[MouseBridge] 실행 오류:', err.message);
        this.isReady = false;
        this.process = null;
      });
    } catch (e) {
      console.warn('[MouseBridge] 프로세스 시작 실패:', e.message);
    }
  }

  /**
   * 커서 이동 (0.0 ~ 1.0 정규화 좌표)
   */
  move(normX, normY) {
    if (!this.process || !this.isReady) {
      this.init();
      return;
    }
    const x = Math.max(0, Math.min(1, parseFloat(normX) || 0));
    const y = Math.max(0, Math.min(1, parseFloat(normY) || 0));
    try {
      this.process.stdin.write(`M ${x.toFixed(4)} ${y.toFixed(4)}\n`);
    } catch (e) {}
  }

  /**
   * 좌클릭
   */
  click() {
    if (!this.process || !this.isReady) {
      this.init();
      return;
    }
    try {
      this.process.stdin.write('C\n');
    } catch (e) {}
  }

  /**
   * 더블 클릭
   */
  doubleClick() {
    if (!this.process || !this.isReady) {
      this.init();
      return;
    }
    try {
      this.process.stdin.write('D\n');
    } catch (e) {}
  }

  /**
   * 작업 보기 (열린 모든 화면 보기: Win+Tab)
   */
  taskView() {
    if (!this.process || !this.isReady) {
      this.init();
      return false;
    }
    try {
      this.process.stdin.write('W\n');
      return true;
    } catch (e) {
      return false;
    }
  }

  stop() {
    if (this.process) {
      try {
        this.process.stdin.write('Q\n');
        this.process.kill();
      } catch (e) {}
      this.process = null;
      this.isReady = false;
    }
  }
}

const mouseBridge = new MouseBridge();

module.exports = mouseBridge;
