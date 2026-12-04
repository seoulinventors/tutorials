#!/usr/bin/env python3
"""
Sync tutorial sources from LessonPlan (Google Drive) into docs/ for GitHub Pages.
LessonPlan 의 튜토리얼 원본을 docs/<slug>/ 로 복사한다. 원본이 정본, 여기는 사본이다.

원본:  <SIC>/LessonPlan/<교안>/교육자료/튜토리얼/<한글폴더>/
사이트: docs/<ascii-slug>/

한글 폴더명을 ASCII slug 로 바꾸는 이유 — 공유 링크가 퍼센트 인코딩으로 깨져 보이지 않게.
test/ 는 올리지 않는다 — 실제 카메라 사진 fixture 가 들어 있다.

사용법:  python3 sync.py
"""
import os, re, shutil, unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.join(HERE, "docs")
LESSON = os.path.expanduser(
    "~/Library/CloudStorage/GoogleDrive-shpark@doguin.com/내 드라이브/SIC/LessonPlan")

# (교안 폴더, 튜토리얼 폴더) → slug. 튜토리얼이 늘면 여기에 한 줄 더한다.
SLUG = {
    ("바이브코딩 기초 - Gemini Canvas 사용 앱 만들기", "1-AI타이머와-나만의-앱"): "vibe-coding",
}
SKIP_DIRS = {"test", "__pycache__", ".gstack"}
SKIP_FILES = {".DS_Store"}
NOINDEX = '<meta name="robots" content="noindex'


def nfc(s):
    return unicodedata.normalize("NFC", s)


def resolve(path):
    """macOS 는 한글 파일명을 NFD 로 저장한다. NFC 로 비교해 실제 경로를 찾는다."""
    cur = "/"
    for part in path.strip("/").split("/"):
        m = [e for e in os.listdir(cur) if nfc(e) == nfc(part)]
        if not m:
            raise SystemExit(f"경로를 찾지 못했다: {part} (in {cur})")
        cur = os.path.join(cur, m[0])
    return cur


def copy_tree(src, dst):
    """Copy src → dst (fresh), skipping test fixtures and Mac debris. 파일 수를 돌려준다."""
    shutil.rmtree(dst, ignore_errors=True)
    n = 0
    for root, dirs, files in os.walk(src):
        dirs[:] = [x for x in dirs if nfc(x) not in SKIP_DIRS]
        rel = os.path.relpath(root, src)
        out = dst if rel == "." else os.path.join(dst, nfc(rel))
        os.makedirs(out, exist_ok=True)
        for f in files:
            if nfc(f) not in SKIP_FILES:
                shutil.copy2(os.path.join(root, f), os.path.join(out, nfc(f)))
                n += 1
    return n


def main():
    os.makedirs(DOCS, exist_ok=True)
    for (lesson, folder), slug in SLUG.items():
        src = resolve(os.path.join(LESSON, lesson, "교육자료", "튜토리얼", folder))
        d = os.path.join(DOCS, slug)
        n = copy_tree(src, d)
        # 로고를 누르면 목록으로 — 아이가 되돌아갈 길
        idx = os.path.join(d, "index.html")
        t = open(idx, encoding="utf-8").read()
        t, k = re.subn(r'(<img class="logo" src="logo\.svg"[^>]*>)', r'<a href="../">\1</a>', t, count=1)
        assert k == 1, f"{slug}: 로고 img 를 못 찾았다"
        open(idx, "w", encoding="utf-8").write(t)
        print(f"  {folder} → docs/{slug}/  파일 {n}개")

    os.chdir(HERE)
    import hub
    print(f"  허브 docs/index.html — 카드 {hub.build()}개")

    # 공개 페이지는 전부 검색엔진 제외 — 하나라도 빠지면 멈춘다
    pages = [os.path.join(r, f) for r, _, fs in os.walk(DOCS) for f in fs if f.endswith(".html")]
    missing = [p for p in pages if NOINDEX not in open(p, encoding="utf-8").read()]
    assert not missing, f"noindex 없음: {missing}"
    assert not any("test" in r.split(os.sep) for r, _, _ in os.walk(DOCS)), "test/ 가 docs 에 들어갔다"
    print(f"  noindex 확인 {len(pages)}쪽. 완료.")


if __name__ == "__main__":
    main()
