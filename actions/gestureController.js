/**
 * J.A.R.V.I.S. Gesture Controller (v1.0)
 * 스타크 모션 비전 - 손동작 기반 윈도우 앱 선택 및 이동 제어
 */

const { exec } = require('child_process');
const mouseBridge = require('./mouseBridge');

// 명령 실행 헬퍼
function runPs(cmd) {
  return new Promise((resolve) => {
    exec(`powershell -NoProfile -Command "${cmd}"`, (err, stdout, stderr) => {
      resolve(!err);
    });
  });
}

/**
 * 제스처 액션 실행기
 */
async function executeGestureAction(action, param = '') {
  console.log(`[Gesture] 액션 요청: ${action} (${param})`);

  switch (action) {
    // 1. 다음 앱 / 창 전환 (오른쪽 스와이프)
    case 'switch_next':
    case 'swipe_right': {
      // Alt+Tab
      await runPs(`(New-Object -ComObject WScript.Shell).SendKeys('%{TAB}')`);
      return { success: true, action, message: '보스, 다음 앱으로 전환했습니다.' };
    }

    // 2. 이전 앱 / 창 전환 (왼쪽 스와이프)
    case 'switch_prev':
    case 'swipe_left': {
      // Shift+Alt+Tab
      await runPs(`(New-Object -ComObject WScript.Shell).SendKeys('+%{TAB}')`);
      return { success: true, action, message: '보스, 이전 앱으로 전환했습니다.' };
    }

    // 3. 앱 선택 확정 / 클릭 (앞으로 밀기 / 핀치 / 주먹)
    case 'select_app':
    case 'click':
    case 'enter': {
      await runPs(`(New-Object -ComObject WScript.Shell).SendKeys('{ENTER}')`);
      return { success: true, action, message: '보스, 앱을 선택 확정했습니다.' };
    }

    // 4. 모든 창 보기 / 작업 전환기 (위로 스와이프 / 손 폈다 오므리기)
    case 'window_switcher':
    case 'open_to_fist':
    case 'task_view':
    case 'swipe_up': {
      const ok = mouseBridge.taskView();
      if (!ok) {
        await runPs(`(New-Object -ComObject Shell.Application).WindowSwitcher()`);
      }
      return { success: true, action, message: '보스, 현재 열어두신 모든 화면을 한눈에 띄웠습니다.' };
    }

    // 5. 모든 창 최소화 / 바탕화면 보기 (아래로 스와이프)
    case 'minimize_all':
    case 'swipe_down': {
      await runPs(`(New-Object -ComObject Shell.Application).MinimizeAll()`);
      return { success: true, action, message: '보스, 모든 창을 최소화했습니다.' };
    }

    // 6. 창 복원
    case 'restore_all': {
      await runPs(`(New-Object -ComObject Shell.Application).UndoMinimizeAll()`);
      return { success: true, action, message: '보스, 창을 원래대로 복원했습니다.' };
    }

    // 7. 창 좌/우 분할 스냅 (Win + Left / Right)
    case 'snap_left': {
      await runPs(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{LEFT}')`);
      return { success: true, action, message: '보스, 창을 왼쪽으로 이동시켰습니다.' };
    }
    case 'snap_right': {
      await runPs(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{RIGHT}')`);
      return { success: true, action, message: '보스, 창을 오른쪽으로 이동시켰습니다.' };
    }

    // 8. 특정 앱 직접 선택 실행 (제스처로 콕 찍었을 때)
    case 'launch_app': {
      if (param) {
        exec(`start "" "${param}"`);
        return { success: true, action, message: `보스, ${param}을(를) 실행했습니다.` };
      }
      return { success: false, message: '실행할 앱 이름이 지정되지 않았습니다.' };
    }

    default:
      return { success: false, message: `알 수 없는 제스처 액션: ${action}` };
  }
}

module.exports = {
  executeGestureAction
};
