/**
 * scanner.js — paper sketch scanner for SIC tutorials (webcam → corner crop + perspective flatten → clean-up → copy).
 * 서울발명가클럽 튜토리얼 부품: 손그림 스케치 스캐너.
 *
 * 문서에는 이름표 하나만 둔다:  <div data-scanner="p1-sketch"></div>
 *   1 카메라 켜기 → 찍기(3초 뒤 — 아이 손이 종이를 들고 있으므로)
 *   2 네 모서리 점을 종이 귀퉁이로 → 펴기  (원근 보정 + 자르기를 한 번에)
 *   3 자동 보정 (그늘 제거 · 바탕 하양 · 선 진하게 · 색 유지)
 *   4 그림 복사 → Gemini 에 ⌘V  /  막히면 내려받기
 * 결과는 parts.js 의 Parts.save(id) 로 브라우저에 저장된다 (JPEG, 긴 변 1600px 이하).
 * 외부 라이브러리 없이 동작한다 (OpenCV.js 는 8MB 라 교실 노트북에 무겁다).
 * Reused unchanged by the future tutorial engine; keep tutorial-specific text out.
 */
(function (root) {
  'use strict';

  // ── 계산 (브라우저 없이 node 로 테스트한다) ───────────────────

  /**
   * Sort four points into [top-left, top-right, bottom-right, bottom-left].
   * 아이가 점을 엇갈리게 놓아도(꼬인 사각형) 펴기 전에 순서를 바로잡는다.
   * @param {{x:number,y:number}[]} pts  four points, any order
   * @returns {{x:number,y:number}[]}
   */
  function orderCorners(pts) {
    const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
    const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
    // 화면 좌표(y 아래로)에서 각도 오름차순 = 시계 방향
    const s = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    let k = 0;
    s.forEach((p, i) => { if (p.x + p.y < s[k].x + s[k].y) k = i; });  // x+y 가 가장 작은 점 = 왼쪽 위
    return [...s.slice(k), ...s.slice(0, k)];
  }

  /**
   * Projective transform (3x3, h33 = 1) mapping src[i] → dst[i] for four point pairs.
   * 네 점 쌍으로 원근 변환 행렬을 구한다 (8×8 연립방정식, 부분 피벗 가우스 소거).
   * @returns {number[]} 9 numbers, row-major
   */
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i], u = dst[i].x, v = dst[i].y;
      A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -x * v, -y * v]); b.push(v);
    }
    const n = 8;
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = c + 1; r < n; r++) {
        const f = A[r][c] / A[c][c];
        for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
        b[r] -= f * b[c];
      }
    }
    const h = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = b[r];
      for (let k = r + 1; k < n; k++) s -= A[r][k] * h[k];
      h[r] = s / A[r][r];
    }
    return [...h, 1];
  }

  /** Apply a homography to (x, y). 원근 변환 적용. */
  function apply(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  /**
   * Output size for a flattened quad: average opposite sides, longest side ≤ maxSide.
   * 펼친 종이 크기 — 마주 보는 변 길이의 평균으로 비율을 잡고 긴 변을 maxSide 이하로.
   * @param {{x,y}[]} c  ordered [tl,tr,br,bl]
   */
  function outSize(c, maxSide = 1600) {
    const w = (dist(c[0], c[1]) + dist(c[3], c[2])) / 2;
    const h = (dist(c[0], c[3]) + dist(c[1], c[2])) / 2;
    const s = Math.min(1, maxSide / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
  }

  /**
   * Perspective-correct the quad `corners` of `src` into an outW×outH image (inverse mapping, bilinear).
   * 비스듬한 종이를 직사각형으로 편다. 사각형 바깥(사람 · 책상 · 벽)은 결과에 들어오지 않는다.
   * @param {{width,height,data}} src  ImageData-like
   * @param {{x,y}[]} corners  [tl,tr,br,bl] in src pixels
   * @returns {{width,height,data:Uint8ClampedArray}}
   */
  function warp(src, corners, outW, outH) {
    const rect = [{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }];
    const H = homography(rect, corners);   // 결과 픽셀 → 원본 좌표 (역사상: 빈틈이 안 생긴다)
    const W = src.width, Hs = src.height, sd = src.data;
    const out = new Uint8ClampedArray(outW * outH * 4);
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w = H[6] * px + H[7] * py + H[8];
        let sx = (H[0] * px + H[1] * py + H[2]) / w - 0.5;
        let sy = (H[3] * px + H[4] * py + H[5]) / w - 0.5;
        sx = Math.min(Math.max(sx, 0), W - 1); sy = Math.min(Math.max(sy, 0), Hs - 1);
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        const x1 = Math.min(x0 + 1, W - 1), y1 = Math.min(y0 + 1, Hs - 1);
        const fx = sx - x0, fy = sy - y0;
        const i00 = (y0 * W + x0) * 4, i10 = (y0 * W + x1) * 4, i01 = (y1 * W + x0) * 4, i11 = (y1 * W + x1) * 4;
        const o = (y * outW + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const top = sd[i00 + ch] * (1 - fx) + sd[i10 + ch] * fx;
          const bot = sd[i01 + ch] * (1 - fx) + sd[i11 + ch] * fx;
          out[o + ch] = top * (1 - fy) + bot * fy;
        }
        out[o + 3] = 255;
      }
    }
    return { width: outW, height: outH, data: out };
  }

  // 보정 값 — 실제 맥북 카메라 사진(2026-12-04, 천장 조명 아래 손으로 든 종이)으로 맞췄다
  const TUNE = {
    cells: 12,     // 조명 지도 칸 수(긴 변 기준). 칸이 칠한 면보다 넓어야 색연필 칠이 「종이」로 오해받지 않는다
    pct: 0.9,      // 칸마다 밝기 상위 10% 를 종이 밝기로 (선 · 칠은 아래 90% 에 묻힌다)
    white: 0.88,   // 종이의 88% 이상 밝으면 하양 — 종이 결 · 카메라 잡티가 회색 점으로 남지 않게
    black: 0.2,    // 종이의 20% 이하는 검정
    gamma: 1.25,   // 1 보다 크면 연필 선이 조금 진해진다
    wb: [0.8, 1.25],   // 채널별 화이트밸런스 gain 범위 (조에트롭 스튜디오와 같은 bounded 방식 — 색 틀어짐만 살짝)
  };

  // 정렬된 값의 p 분위수 (히스토그램 256칸)
  function histPct(hist, total, p) {
    const target = p * total;
    for (let v = 0, acc = 0; v < hist.length; v++) { acc += hist[v]; if (acc >= target) return v; }
    return hist.length - 1;
  }

  /**
   * Remove uneven lighting and whiten the paper while keeping stroke colours.
   * 그늘 제거 · 바탕 하양 · 선 진하게 · 색 유지.
   *   1 조명 지도: 밝기를 큰 칸(긴 변의 1/12)으로 나눠 칸마다 상위 10% 밝기 → 3×3 최댓값 → 3×3 평균 두 번 → 쌍선형 확대.
   *     칸이 크고 지도가 매끄러워서 칠한 면 · 굵은 선을 따라 출렁이지 않는다 (예전 방식의 얼룩이 여기서 생겼다).
   *   2 세 채널을 같은 지도로 나눈다 → 색 비율이 그대로라 칠한 색이 하얗게 빠지지 않는다.
   *   3 채널별 화이트밸런스(gain 범위 제한) → 4 부드러운 계조(black~white 를 0~1 로, 감마).
   * @param {{width,height,data}} im
   * @returns {{width,height,data:Uint8ClampedArray}}
   */
  function enhance(im) {
    const W = im.width, H = im.height, d = im.data, N = W * H;
    const B = Math.max(8, Math.ceil(Math.max(W, H) / TUNE.cells));
    const gw = Math.ceil(W / B), gh = Math.ceil(H / B);
    const lum = i => (d[i] + d[i + 1] + d[i + 2]) / 3;

    // 1 칸마다 밝기 히스토그램 → 상위 10% 경계
    const hist = new Uint32Array(gw * gh * 256), cnt = new Uint32Array(gw * gh);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const gi = Math.floor(y / B) * gw + Math.floor(x / B);
      hist[gi * 256 + Math.round(lum((y * W + x) * 4))]++; cnt[gi]++;
    }
    let g = new Float32Array(gw * gh);
    for (let gi = 0; gi < g.length; gi++) g[gi] = Math.max(1, histPct(hist.subarray(gi * 256, gi * 256 + 256), cnt[gi], TUNE.pct));
    const filt = (src, fn) => {   // 3×3 이웃 연산 (가장자리는 안쪽 값으로)
      const r = new Float32Array(src.length);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        const vals = [];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          vals.push(src[Math.min(Math.max(y + dy, 0), gh - 1) * gw + Math.min(Math.max(x + dx, 0), gw - 1)]);
        }
        r[y * gw + x] = fn(vals);
      }
      return r;
    };
    const avg = v => v.reduce((a, b) => a + b, 0) / v.length;
    g = filt(filt(filt(g, v => Math.max(...v)), avg), avg);

    // 2 같은 지도로 세 채널을 나눈다 (종이 = 1.0 근처)
    const n = new Float32Array(N * 3), chHist = [0, 1, 2].map(() => new Uint32Array(256));
    for (let y = 0; y < H; y++) {
      const gy = Math.min(Math.max((y + 0.5) / B - 0.5, 0), gh - 1);
      const y0 = Math.floor(gy), y1 = Math.min(y0 + 1, gh - 1), fy = gy - y0;
      for (let x = 0; x < W; x++) {
        const gx = Math.min(Math.max((x + 0.5) / B - 0.5, 0), gw - 1);
        const x0 = Math.floor(gx), x1 = Math.min(x0 + 1, gw - 1), fx = gx - x0;
        const bg = (g[y0 * gw + x0] * (1 - fx) + g[y0 * gw + x1] * fx) * (1 - fy) +
                   (g[y1 * gw + x0] * (1 - fx) + g[y1 * gw + x1] * fx) * fy;
        const p = y * W + x;
        for (let ch = 0; ch < 3; ch++) {
          const v = d[p * 4 + ch] / bg;
          n[p * 3 + ch] = v;
          chHist[ch][Math.min(255, Math.round(v * 200))]++;   // 0~1.275 를 256칸에
        }
      }
    }

    // 3 채널별 화이트밸런스: 상위 10% 경계를 하양으로, gain 은 범위 안에서만
    const gain = chHist.map(h => {
      const pv = histPct(h, N, TUNE.pct) / 200;
      return pv > 0 ? Math.min(TUNE.wb[1], Math.max(TUNE.wb[0], 1 / pv)) : 1;
    });

    // 4 계조
    const out = new Uint8ClampedArray(d.length), span = TUNE.white - TUNE.black;
    for (let p = 0; p < N; p++) {
      for (let ch = 0; ch < 3; ch++) {
        const t = Math.min(1, Math.max(0, (n[p * 3 + ch] * gain[ch] - TUNE.black) / span));
        out[p * 4 + ch] = 255 * Math.pow(t, TUNE.gamma);
      }
      out[p * 4 + 3] = 255;
    }
    return { width: W, height: H, data: out };
  }

  /**
   * Kid-friendly message for a getUserMedia error.  카메라 오류를 아이 말로.
   * @param {{name?:string}} err
   * @returns {string}
   */
  function cameraMessage(err) {
    const n = (err && err.name) || '';
    if (/NotAllowed|Security|PermissionDenied/.test(n))
      return '카메라가 막혀 있어요. 주소창 왼쪽 아이콘을 눌러 카메라를 「허용」으로 바꾼 뒤 다시 눌러요.';
    if (/NotReadable|Abort|TrackStart/.test(n))
      return '다른 창이 카메라를 쓰고 있어요. 그 창(Photo Booth, 다른 탭)을 닫고 다시 눌러요.';
    if (/NotFound|Overconstrained|DevicesNotFound/.test(n))
      return '카메라를 찾지 못했어요. 선생님께 알려 주세요.';
    if (n === 'NoMediaDevices')
      return '이 주소에서는 카메라를 쓸 수 없어요. 선생님이 알려 준 튜토리얼 주소로 다시 열어요.';
    return '카메라를 켜지 못했어요. 페이지를 새로고침한 뒤 다시 눌러요.';
  }

  /**
   * Copy an image to the clipboard; 'copied' on success, 'fallback' when blocked or unsupported.
   * 그림 복사 — 실패를 숨기지 않고 'fallback' 으로 알려 [내려받기] 안내를 띄우게 한다.
   * @param {Blob|Promise<Blob>} blob
   * @param {Clipboard|undefined} clipboard
   * @param {typeof ClipboardItem|undefined} Item
   * @param {string} [type='image/png']
   * @returns {Promise<'copied'|'fallback'>}
   */
  async function copyImage(blob, clipboard, Item, type = 'image/png') {
    if (!clipboard || !clipboard.write || !Item) return 'fallback';
    try { await clipboard.write([new Item({ [type]: blob })]); return 'copied'; }
    catch (e) { return 'fallback'; }
  }

  const Scanner = { orderCorners, homography, apply, outSize, warp, enhance, cameraMessage, copyImage, TUNE };

  // ── 화면 (브라우저 전용) ─────────────────────────────────────
  if (typeof document !== 'undefined') {
    let liveStream = null;   // 카메라는 한 번에 하나만 — 다른 스캐너를 켜면 앞의 것을 끈다
    const stopLive = () => { if (liveStream) liveStream.getTracks().forEach(t => t.stop()); liveStream = null; };

    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

    function initScanner(box) {
      const id = box.dataset.scanner;
      box.classList.add('scan');
      const stage = el('div', 'scan-stage');
      const msg = el('p', 'scan-msg');
      const btns = el('div', 'scan-btns');
      box.append(stage, msg, btns);

      let frame = null;      // 찍은 원본 (ImageData) — 모서리 고치기에 쓴다. 새로고침하면 사라진다
      let corners = null;    // 원본 좌표의 네 점
      let resultURL = (window.Parts && Parts.load(id)) || null;

      const button = (label, fn, main) => { const b = el('button', main ? 'scan-btn main' : 'scan-btn', label); b.type = 'button'; b.onclick = fn; return b; };
      const setButtons = list => { btns.replaceChildren(...list); };
      const say = t => { msg.textContent = t || ''; };

      function showIdle() {
        stage.replaceChildren(el('div', 'scan-empty', '종이에 그린 화면 스케치를 여기에 담아요'));
        say('');
        setButtons([button('카메라 켜기', startCamera, true)]);
      }

      async function startCamera() {
        stopLive();
        say('카메라를 켜는 중이에요...');
        let stream;
        try {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw { name: 'NoMediaDevices' };
          stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        } catch (e) { say(Scanner.cameraMessage(e)); return; }
        // 권한 창이 떠 있는 동안 두 번 누르면 카메라가 둘 온다 — 먼저 온 것은 끄고 마지막 것만 쓴다
        stopLive(); liveStream = stream;
        const video = el('video', 'scan-video');
        video.playsInline = true; video.muted = true; video.srcObject = stream;
        await video.play().catch(() => {});
        if (liveStream !== stream) return;  // 그사이 더 새로 켠 카메라가 화면을 맡았다
        stage.replaceChildren(video);
        say('양손으로 종이를 들고 화면에 종이가 다 들어오게 비춰요. 좌우가 반대로 보이지 않아요.');
        setButtons([button('찍기 (3초 뒤)', () => countdown(video), true), button('끄기', () => { stopLive(); resultURL ? showResult() : showIdle(); })]);
      }

      function countdown(video) {
        setButtons([]);
        const num = el('div', 'scan-count', '3');
        stage.append(num);
        let n = 3;
        const t = setInterval(() => {
          n--;
          if (n > 0) { num.textContent = String(n); return; }
          clearInterval(t);
          const c = el('canvas');
          c.width = video.videoWidth; c.height = video.videoHeight;
          c.getContext('2d').drawImage(video, 0, 0);
          frame = c.getContext('2d').getImageData(0, 0, c.width, c.height);
          stopLive();
          const ix = c.width * 0.1, iy = c.height * 0.1;
          corners = [{ x: ix, y: iy }, { x: c.width - ix, y: iy }, { x: c.width - ix, y: c.height - iy }, { x: ix, y: c.height - iy }];
          showAdjust();
        }, 1000);
      }

      function showAdjust() {
        const wrap = el('div', 'scan-adjust');
        const c = el('canvas', 'scan-frame');
        c.width = frame.width; c.height = frame.height;
        c.getContext('2d').putImageData(frame, 0, 0);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'scan-poly');
        svg.setAttribute('viewBox', `0 0 ${frame.width} ${frame.height}`);
        svg.setAttribute('preserveAspectRatio', 'none');
        const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        svg.append(poly);
        wrap.append(c, svg);
        const dots = corners.map((p, i) => {
          const d = el('div', 'scan-dot'); d.setAttribute('aria-label', '모서리 ' + (i + 1)); wrap.append(d); return d;
        });
        const draw = () => {
          poly.setAttribute('points', corners.map(p => `${p.x},${p.y}`).join(' '));
          dots.forEach((d, i) => { d.style.left = (corners[i].x / frame.width * 100) + '%'; d.style.top = (corners[i].y / frame.height * 100) + '%'; });
        };
        // 점 끌기 — 화면 좌표를 원본 좌표로 바꿔 저장한다
        dots.forEach((d, i) => {
          d.addEventListener('pointerdown', e => {
            d.setPointerCapture(e.pointerId);
            const move = ev => {
              const r = c.getBoundingClientRect();
              corners[i] = {
                x: Math.min(Math.max((ev.clientX - r.left) / r.width * frame.width, 0), frame.width),
                y: Math.min(Math.max((ev.clientY - r.top) / r.height * frame.height, 0), frame.height),
              };
              draw();
            };
            const up = () => { d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); };
            d.addEventListener('pointermove', move); d.addEventListener('pointerup', up);
          });
        });
        stage.replaceChildren(wrap);
        draw();
        say('초록 점 네 개를 종이의 네 귀퉁이로 끌어다 놓고 [펴기]를 눌러요. 점 밖은 잘려 나가요.');
        setButtons([button('펴기', flatten, true), button('다시 찍기', startCamera)]);
      }

      function flatten() {
        say('펴는 중이에요...');
        setTimeout(() => {   // 글자가 먼저 보이도록 한 박자 쉬고 계산한다
          const q = Scanner.orderCorners(corners);
          const { w, h } = Scanner.outSize(q, 1600);
          const im = Scanner.enhance(Scanner.warp(frame, q, w, h));
          const c = el('canvas'); c.width = w; c.height = h;
          c.getContext('2d').putImageData(new ImageData(im.data, w, h), 0, 0);
          resultURL = c.toDataURL('image/jpeg', 0.85);
          if (window.Parts) Parts.save(id, resultURL);
          showResult();
        }, 30);
      }

      function showResult() {
        const img = el('img', 'scan-result');
        img.src = resultURL; img.alt = '펴고 보정한 스케치';
        stage.replaceChildren(img);
        say('종이 바깥이 보이면 [모서리 고치기]를 눌러요. 괜찮으면 [그림 복사]를 누르고 Gemini 입력창에서 ⌘V 로 붙여요.');
        const list = [button('그림 복사', copy, true), button('내려받기', download)];
        if (frame) list.push(button('모서리 고치기', showAdjust));
        list.push(button('다시 찍기', startCamera));
        setButtons(list);
      }

      async function copy() {
        // 클릭 직후 바로 write 해야 해서, PNG 변환은 Promise 로 넘긴다 (Chrome 이 기다려 준다)
        const png = new Promise(res => {
          const im = new Image();
          im.onload = () => { const c = el('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); c.toBlob(res, 'image/png'); };
          im.src = resultURL;
        });
        const r = await Scanner.copyImage(png, navigator.clipboard, window.ClipboardItem);
        say(r === 'copied'
          ? '복사됐어요! Gemini 입력창을 누르고 ⌘V 를 눌러요.'
          : '복사가 안 돼요. [내려받기]를 눌러 저장한 뒤, Gemini 입력창 왼쪽 + 에서 파일 업로드로 올려요.');
      }

      function download() {
        const a = el('a'); a.href = resultURL; a.download = '스케치-' + id + '.jpg';
        document.body.append(a); a.click(); a.remove();
      }

      resultURL ? showResult() : showIdle();
    }

    const init = () => document.querySelectorAll('[data-scanner]').forEach(initScanner);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = Scanner;
  else root.Scanner = Scanner;
})(typeof window !== 'undefined' ? window : globalThis);
