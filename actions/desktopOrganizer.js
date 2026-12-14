const fs = require('fs');
const path = require('path');
const os = require('os');

// 파일 카테고리 정의
const CATEGORIES = {
  '01_문서_Docs': ['.pdf', '.docx', '.doc', '.xlsx', '.xls', '.pptx', '.ppt', '.hwp', '.hwpx', '.txt', '.csv', '.rtf', '.md', '.pages', '.numbers', '.key'],
  '02_이미지_Images': ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.ico', '.psd', '.ai', '.raw', '.tif', '.tiff'],
  '03_미디어_Media': ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm', '.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.wma'],
  '04_압축파일_Archives': ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.tgz'],
  '05_설치프로그램_Installers': ['.exe', '.msi', '.iso', '.dmg', '.pkg', '.apk'],
  '06_개발소스_Code': ['.py', '.js', '.jsx', '.ts', '.tsx', '.html', '.css', '.json', '.java', '.c', '.cpp', '.cs', '.sql', '.sh', '.bat', '.ps1', '.yaml', '.yml'],
  '07_기타_Others': []
};

// 보호할 파일/확장자 (정리 대상에서 제외)
const PROTECTED_EXTENSIONS = ['.lnk', '.url'];
const PROTECTED_FILES = ['desktop.ini', '.ds_store', 'thumbs.db'];

/**
 * 실제 존재하는 바탕화면 경로 탐색 (일반 바탕화면 또는 OneDrive 동기화 바탕화면)
 */
function getDesktopPath() {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'Desktop'),
    path.join(home, 'OneDrive', 'Desktop'),
    path.join(home, 'OneDrive - Personal', 'Desktop'),
    path.join(home, '바탕 화면'),
    path.join(home, 'OneDrive', '바탕 화면')
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return path.join(home, 'Desktop');
}

/**
 * 충돌 방지를 위한 안전한 대상 파일 경로 생성
 */
function getSafeTargetPath(targetDir, fileName) {
  let targetPath = path.join(targetDir, fileName);
  if (!fs.existsSync(targetPath)) {
    return targetPath;
  }

  const ext = path.extname(fileName);
  const baseName = path.basename(fileName, ext);
  let counter = 1;

  while (fs.existsSync(targetPath)) {
    targetPath = path.join(targetDir, `${baseName} (${counter})${ext}`);
    counter++;
  }
  return targetPath;
}

/**
 * 바탕화면 정리 실행 함수
 */
function organizeDesktop(options = {}) {
  const desktopPath = options.targetPath || getDesktopPath();
  const result = {
    desktopPath,
    totalMoved: 0,
    categoryCounts: {},
    movedFiles: [],
    errors: [],
    message: ''
  };

  if (!fs.existsSync(desktopPath)) {
    result.message = `바탕화면 경로를 찾을 수 없습니다: ${desktopPath}`;
    return result;
  }

  // 카테고리 폴더 이름 목록 (기존 생성된 카테고리 폴더는 이동 대상에서 제외)
  const categoryFolderNames = Object.keys(CATEGORIES);

  // 대상 폴더들 준비 (필요 시 자동 생성)
  const categoryDirs = {};
  for (const catName of categoryFolderNames) {
    categoryDirs[catName] = path.join(desktopPath, catName);
  }

  // 바탕화면의 모든 파일 및 디렉터리 목록 조회
  let items;
  try {
    items = fs.readdirSync(desktopPath);
  } catch (err) {
    result.errors.push(`바탕화면 읽기 실패: ${err.message}`);
    result.message = '바탕화면 접근 권한이 부족하거나 폴더를 열 수 없습니다.';
    return result;
  }

  for (const item of items) {
    const itemPath = path.join(desktopPath, item);

    // 숨김 파일 및 보호 파일 무시
    if (PROTECTED_FILES.includes(item.toLowerCase())) continue;

    let stat;
    try {
      stat = fs.lstatSync(itemPath);
    } catch (e) {
      continue;
    }

    // 디렉터리는 이동하지 않음 (사용자 폴더 및 카테고리 폴더 보존)
    if (stat.isDirectory()) continue;

    const ext = path.extname(item).toLowerCase();

    // 바로가기 아이콘(.lnk, .url)은 기본적으로 바탕화면에 보존
    if (PROTECTED_EXTENSIONS.includes(ext) && !options.includeShortcuts) {
      continue;
    }

    // 확장자에 맞는 카테고리 탐색
    let matchedCategory = '07_기타_Others';
    for (const [catName, extensions] of Object.entries(CATEGORIES)) {
      if (extensions.includes(ext)) {
        matchedCategory = catName;
        break;
      }
    }

    const targetDir = categoryDirs[matchedCategory];

    try {
      // 카테고리 폴더가 없으면 생성
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      const safeTargetPath = getSafeTargetPath(targetDir, item);
      fs.renameSync(itemPath, safeTargetPath);

      result.totalMoved++;
      result.categoryCounts[matchedCategory] = (result.categoryCounts[matchedCategory] || 0) + 1;
      result.movedFiles.push({
        name: item,
        category: matchedCategory,
        newPath: safeTargetPath
      });
    } catch (err) {
      result.errors.push(`${item} 이동 중 오류: ${err.message}`);
    }
  }

  if (result.totalMoved === 0) {
    result.message = '보스, 정리할 파일이 없습니다. 바탕화면이 이미 깔끔합니다.';
  } else {
    const summary = Object.entries(result.categoryCounts)
      .map(([cat, count]) => `${cat.split('_')[1] || cat} ${count}개`)
      .join(', ');
    result.message = `보스, 바탕화면 정리를 완료했습니다. 총 ${result.totalMoved}개의 파일(${summary})을 각 전용 보관함으로 안전하게 분류했습니다.`;
  }

  return result;
}

module.exports = {
  organizeDesktop,
  getDesktopPath,
  CATEGORIES
};
