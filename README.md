# tutorials — 서울발명가클럽 따라 만들기

아이가 화면 옆에 띄워 두고 혼자 따라 하는 튜토리얼 사이트.
공개 주소: https://seoulinventors.github.io/tutorials/ (GitHub Pages, `main` 의 `docs/`)

| slug | 원본 (정본) |
|:---|:---|
| `vibe-coding` | `SIC/LessonPlan/바이브코딩 기초 - Gemini Canvas 사용 앱 만들기/교육자료/튜토리얼/1-AI타이머와-나만의-앱/` |

앱 인벤터 튜토리얼은 따로 있다 — `seoulinventors/appinventor-tutorial` (목록에 바깥 링크 카드로만 둔다).

## 고치는 법
**`docs/` 는 사본이다. 원본(LessonPlan)을 고치고** 아래를 돌린 뒤 commit · push.

```sh
python3 sync.py   # 원본 → docs/<slug>/ 복사, 목록 docs/index.html 다시 만들기, noindex 검사
```

- 모든 html 에 `<meta name="robots" content="noindex">` — 없으면 sync 가 멈춘다 (프로젝트 사이트라 robots.txt 는 효과가 없다).
- 원본의 `test/` 는 올리지 않는다 (실제 카메라 사진 fixture).
- 튜토리얼을 더하면 `sync.py` 의 `SLUG` 와 `hub.py` 의 `LOCAL` 에 한 줄씩.
