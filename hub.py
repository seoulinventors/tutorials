"""
Build docs/index.html — the hub page listing every tutorial. sync.py 가 마지막에 부른다.
허브(목록) 페이지를 만든다. 튜토리얼 카드는 각 index.html 의 제목·설명·단계 수를 읽어 만든다.
앱 인벤터 튜토리얼은 다른 저장소(appinventor-tutorial)에 있어 바깥 링크 카드로만 둔다.
"""
import html, os, re

# 사이트 안 튜토리얼 (slug, 카드 머리말). 순서 = 화면 순서
LOCAL = [("vibe-coding", "vibe coding")]
# 다른 사이트에 있는 튜토리얼 묶음
EXTERNAL = [dict(
    href="https://seoulinventors.github.io/appinventor-tutorial/",
    num="app inventor", title="앱 인벤터 따라 만들기",
    lead="블록 두 개짜리 첫 앱부터 AI 챗봇까지, 앱 여섯 개를 혼자 만들어 봐요.",
    facts=["6개", "MIT App Inventor"])]

# shortcut: 서체·로고를 vibe-coding/ 에서 빌려 쓴다, 튜토리얼이 둘 이상 되면 docs/assets/ 로 뺄 것
A = "vibe-coding/"


def read_meta(slug):
    t = open(os.path.join("docs", slug, "index.html"), encoding="utf-8").read()
    one = lambda s: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s)).strip()
    return dict(
        href=f"{slug}/",
        title=one(re.search(r"<h1>(.*?)</h1>", t, re.S).group(1)),
        lead=one(re.search(r'<p class="lead">(.*?)</p>', t, re.S).group(1)),
        facts=[str(len(re.findall(r'class="step"', t))) + "단계"] +
              [one(f) for f in re.findall(r"<li>(.*?)</li>",
                                          re.search(r'<ul class="facts">(.*?)</ul>', t, re.S).group(1), re.S)[:2]])


CSS = f"""
:root{{--g:#00a954;--y:#fabe00;--bg:#eaeadd;--ink:#000}}
*{{box-sizing:border-box}}
@font-face{{font-family:NS;src:url("{A}fonts/NanumSquareR.ttf");font-weight:400}}
@font-face{{font-family:NS;src:url("{A}fonts/NanumSquareB.ttf");font-weight:700}}
@font-face{{font-family:NSAC;src:url("{A}fonts/NanumSquareAcEB.ttf");font-weight:800}}
@font-face{{font-family:PD;src:url("{A}fonts/PalanquinDark-600.woff2") format("woff2");font-weight:600}}
body{{margin:0;background:var(--bg);color:var(--ink);font-family:NS,system-ui,sans-serif;
     font-size:17px;line-height:1.65;-webkit-text-size-adjust:100%}}
.wrap{{max-width:1000px;margin:0 auto;padding:40px 24px 80px}}
.logo{{height:34px;display:block;margin-bottom:34px}}
.eyebrow{{font-family:PD,sans-serif;font-size:15px;letter-spacing:.06em;color:#7a7a68;
         text-transform:lowercase;margin:0 0 6px}}
h1{{font-family:NSAC,sans-serif;font-size:46px;line-height:1.15;margin:0 0 14px}}
.lead{{font-size:19px;max-width:660px;margin:0}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:18px;margin-top:40px}}
a.card{{display:block;text-decoration:none;color:inherit;background:#fff;
       border:2px solid var(--ink);border-radius:20px;padding:22px 22px 18px;
       transition:transform .12s,box-shadow .12s}}
a.card:hover{{transform:translate(-2px,-2px);box-shadow:5px 5px 0 var(--ink)}}
.num{{font-family:PD,sans-serif;font-size:14px;color:var(--g);text-transform:lowercase;margin:0}}
.card h3{{font-family:NSAC,sans-serif;font-size:25px;margin:2px 0 8px}}
.card p{{font-size:15px;margin:0 0 14px;color:#333}}
.pills{{list-style:none;display:flex;flex-wrap:wrap;gap:6px;padding:0;margin:0}}
.pills li{{font-size:12.5px;border:1.5px solid var(--ink);border-radius:999px;padding:2px 10px;background:var(--bg)}}
.pills li:first-child{{background:var(--y)}}
footer{{margin-top:64px;padding-top:22px;border-top:2px solid var(--ink);
       display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:baseline}}
footer p{{margin:0;font-size:14px;color:#5a5a4c}}
footer .slogan{{font-family:PD,sans-serif;font-style:italic;font-weight:600;color:var(--g);
               text-transform:lowercase;font-size:15px}}
@media(max-width:560px){{h1{{font-size:34px}}.wrap{{padding:28px 18px 60px}}}}
"""


def card(m, num, external=False):
    pills = "".join(f"<li>{html.escape(f)}</li>" for f in m["facts"])
    tgt = ' target="_blank" rel="noopener"' if external else ""
    return f"""    <a class="card" href="{m['href']}"{tgt}>
      <p class="num">{html.escape(num)}</p>
      <h3>{html.escape(m['title'])}</h3>
      <p>{html.escape(m['lead'])}</p>
      <ul class="pills">{pills}</ul>
    </a>"""


def build(out="docs/index.html"):
    cards = [card(read_meta(s), num) for s, num in LOCAL]
    cards += [card(m, m["num"], external=True) for m in EXTERNAL]
    doc = f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>따라 만들기 — 서울발명가클럽</title>
<style>{CSS}</style>
</head>
<body>
<div class="wrap">
  <img class="logo" src="{A}logo.svg" alt="서울발명가클럽">
  <p class="eyebrow">tutorials</p>
  <h1>따라 만들기</h1>
  <p class="lead">문서를 화면 옆에 띄워 두고 한 단계씩 따라오면 돼요.</p>
  <div class="grid">
{chr(10).join(cards)}
  </div>
  <footer>
    <p>서울발명가클럽 · Young Inventor</p>
    <p class="slogan">make it happen, make it real</p>
  </footer>
</div>
</body>
</html>
"""
    open(out, "w", encoding="utf-8").write(doc)
    return len(cards)
