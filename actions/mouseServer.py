"""
J.A.R.V.I.S. Air Mouse Core (v1.0)
초저지연(0.1ms) ctypes 기반 윈도우 마우스 커서 이동 및 클릭 서버
"""

import sys
import time
import ctypes

user32 = ctypes.windll.user32
VK_LWIN = 0x5B
VK_TAB = 0x09
KEYEVENTF_KEYUP = 0x0002

# 화면 해상도
sw = user32.GetSystemMetrics(0)
sh = user32.GetSystemMetrics(1)

# 지터(떨림) 보정을 위한 지수이동평균(EMA) 필터
curr_x = sw / 2.0
curr_y = sh / 2.0
SMOOTH = 0.35 # 부드러움과 반응성의 최적 비율

sys.stdout.write(f"MOUSE_READY {sw} {sh}\n")
sys.stdout.flush()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue

    parts = line.split()
    cmd = parts[0]

    if cmd == "M" and len(parts) >= 3:
        try:
            nx = float(parts[1])
            ny = float(parts[2])

            # 0.0 ~ 1.0 정규화 좌표를 화면 해상도로 매핑
            # 손 동작의 편안한 이동을 위해 중앙 80% 영역을 전체 화면에 매핑
            margin = 0.10
            mapped_x = (nx - margin) / (1.0 - 2 * margin)
            mapped_y = (ny - margin) / (1.0 - 2 * margin)

            mapped_x = max(0.0, min(1.0, mapped_x))
            mapped_y = max(0.0, min(1.0, mapped_y))

            target_x = mapped_x * sw
            target_y = mapped_y * sh

            # EMA 필터 적용
            curr_x = curr_x * (1.0 - SMOOTH) + target_x * SMOOTH
            curr_y = curr_y * (1.0 - SMOOTH) + target_y * SMOOTH

            px = max(0, min(sw - 1, int(curr_x)))
            py = max(0, min(sh - 1, int(curr_y)))

            user32.SetCursorPos(px, py)
        except Exception:
            pass

    elif cmd == "C":
        # 마우스 좌클릭
        user32.mouse_event(0x0002, 0, 0, 0, 0) # MOUSEEVENTF_LEFTDOWN
        user32.mouse_event(0x0004, 0, 0, 0, 0) # MOUSEEVENTF_LEFTUP
        sys.stdout.write("CLICKED\n")
        sys.stdout.flush()

    elif cmd == "D":
        # 더블 클릭
        user32.mouse_event(0x0002, 0, 0, 0, 0)
        user32.mouse_event(0x0004, 0, 0, 0, 0)
        user32.mouse_event(0x0002, 0, 0, 0, 0)
        user32.mouse_event(0x0004, 0, 0, 0, 0)
        sys.stdout.write("DOUBLE_CLICKED\n")
        sys.stdout.flush()

    elif cmd == "W":
        # 작업 보기 (열린 모든 화면 보기: Win + Tab)
        user32.keybd_event(VK_LWIN, 0, 0, 0)
        user32.keybd_event(VK_TAB, 0, 0, 0)
        time.sleep(0.04)
        user32.keybd_event(VK_TAB, 0, KEYEVENTF_KEYUP, 0)
        user32.keybd_event(VK_LWIN, 0, KEYEVENTF_KEYUP, 0)
        sys.stdout.write("TASK_VIEW\n")
        sys.stdout.flush()

    elif cmd == "Q":
        break
