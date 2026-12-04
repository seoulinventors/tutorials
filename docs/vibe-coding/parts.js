/**
 * parts.js — SIC tutorial interactive parts (copy box, autosave fields, checkboxes, plan form, reset).
 * 서울발명가클럽 튜토리얼 부품: 복사 상자 · 자동 저장 칸 · 체크박스 · 기획서 폼 · 내 기록 지우기.
 *
 * 문서는 이름표만 붙인다. 이 파일이 페이지를 열 때 이름표를 찾아 기능을 붙인다.
 *   <html data-store="vibe1">                       저장 이름 접두어 (튜토리얼마다 다르게)
 *   <div class="copy">글 … {{plan:p1}} …</div>       [복사] 버튼. {{plan:p1}} 자리에 기획서가 들어간다
 *   <form class="plan" data-plan="p1" data-heading="[한 장 기획서]">
 *     <textarea data-save="p1-title" data-label="1. 제목" data-example="…"></textarea> …
 *   <textarea data-save="id">  <input type="checkbox" data-save="id">   쓰는 즉시 저장
 *   <button data-reset>                              이 튜토리얼 기록만 지운다
 *
 * 스킬 단계의 엔진이 이 파일을 그대로 가져간다 — 이 문서 전용 내용을 넣지 않는다.
 * The engine will reuse this file unchanged, so keep it free of tutorial-specific content.
 */
(function (root) {
  'use strict';

  /**
   * Build the text of a filled form: heading line, then one "label: value" line per row.
   * 폼 글 만들기 — 제목 줄 다음에 칸마다 「라벨: 값」 한 줄.
   * @param {string} heading  e.g. "[한 장 기획서]"
   * @param {Array<[string,string]>} rows  [label, value] pairs in display order
   * @returns {string}
   */
  function formText(heading, rows) {
    const lines = rows.map(([label, value]) => {
      // 여러 줄로 쓴 값도 한 칸 안에 머물도록 줄바꿈을 공백으로 편다
      const v = String(value || '').replace(/\s*\n\s*/g, ' ').trim();
      return v ? `${label}: ${v}` : `${label}:`;
    });
    return [heading, ...lines].join('\n');
  }

  /**
   * Replace {{kind:id}} placeholders using get(kind, id); unknown keys stay as they are.
   * 틀 채우기 — get 이 null 을 돌려주는 자리는 그대로 둔다 (오타를 눈으로 찾을 수 있게).
   * @param {string} tpl
   * @param {(kind:string, id:string) => (string|null)} get
   * @returns {string}
   */
  function fillTemplate(tpl, get) {
    return fillSegments(tpl, get).map(s => s.text).join('');
  }

  /**
   * Split a filled template into segments, marking the parts that came from placeholders.
   * 틀을 조각으로 나눈다 — 채워 넣은 자리는 filled: true (화면에서 「내가 쓴 글」로 칠하려고).
   * @param {string} tpl
   * @param {(kind:string, id:string) => (string|null)} get
   * @returns {Array<{text:string, filled:boolean}>}
   */
  function fillSegments(tpl, get) {
    const out = [];
    const push = (text, filled) => {
      if (!text) return;
      const last = out[out.length - 1];
      if (last && last.filled === filled && !filled) last.text += text; else out.push({ text, filled });
    };
    let at = 0;
    tpl.replace(/\{\{(\w+):([\w-]+)\}\}/g, (m, kind, id, i) => {
      push(tpl.slice(at, i), false);
      const v = get(kind, id);
      push(v == null ? m : v, v != null);
      at = i + m.length;
      return m;
    });
    push(tpl.slice(at), false);
    return out;
  }

  /**
   * Remove every key starting with prefix; returns how many were removed.
   * 접두어로 시작하는 키만 지운다 — 같은 사이트의 다른 튜토리얼 기록은 남긴다.
   * @param {Storage} storage
   * @param {string} prefix  e.g. "vibe1:"
   * @returns {number}
   */
  function resetKeys(storage, prefix) {
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    keys.forEach(k => storage.removeItem(k));
    return keys.length;
  }

  /**
   * setItem that reports failure (quota full, storage blocked) instead of throwing.
   * 저장 실패를 예외 대신 false 로 알린다. 실패해도 앞서 저장한 값은 그대로 남는다.
   * @returns {boolean}
   */
  function safeSet(storage, key, value) {
    try { storage.setItem(key, value); return true; } catch (e) { return false; }
  }

  // ── 여기부터 브라우저 전용 ─────────────────────────────────────
  const Parts = { formText, fillTemplate, fillSegments, resetKeys, safeSet };

  if (typeof document !== 'undefined') {
    const prefix = () => (document.documentElement.dataset.store || 'tutorial') + ':';
    const store = (() => { try { return window.localStorage; } catch (e) { return null; } })();

    // 저장이 막히면 화면 위 노란 띠로 한 번 알린다 (글을 잃었다고 착각하지 않게)
    let warned = false;
    function warnFull() {
      if (warned) return;
      warned = true;
      const bar = document.createElement('div');
      bar.className = 'parts-alert';
      bar.textContent = '저장 공간이 꽉 찼어요. 선생님께 알려 주세요!';
      document.body.prepend(bar);
    }

    /** Save a value under this tutorial's prefix. 이 튜토리얼 이름으로 저장. */
    Parts.save = (id, v) => {
      const ok = !!store && safeSet(store, prefix() + id, v);
      if (!ok) warnFull();
      return ok;
    };
    /** Load a saved value (null if none). 저장된 값 읽기. */
    Parts.load = id => (store ? store.getItem(prefix() + id) : null);

    // 기획서 폼 → 글. 화면 순서대로 칸을 읽는다
    function planOf(id) {
      const form = document.querySelector(`form.plan[data-plan="${id}"]`);
      if (!form) return null;
      const rows = [...form.querySelectorAll('[data-label]')].map(el => [el.dataset.label, el.value]);
      return formText(form.dataset.heading || '', rows);
    }
    const getter = (kind, id) => (kind === 'plan' ? planOf(id) : null);

    // 복사 상자들: 처음 글을 틀로 기억하고, 기획서가 바뀌면 보이는 글도 바꾼다.
    // 채워 넣은 기획서는 노란 칸과 같은 색으로 칠한다 — 아이가 「내가 고친 게 들어갔다」를 바로 보게
    const copies = [];
    function renderCopies() {
      copies.forEach(c => {
        c.body.replaceChildren(...fillSegments(c.tpl, getter).map(s => {
          if (!s.filled) return document.createTextNode(s.text);
          const m = document.createElement('mark');
          m.className = 'filled';
          m.textContent = s.text;
          return m;
        }));
      });
    }

    function initCopy(box) {
      const tpl = box.textContent.replace(/^\n+|\s+$/g, '');
      box.textContent = '';
      const body = document.createElement('div');
      body.className = 'copy-body';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.textContent = '복사';
      box.append(btn, body);
      copies.push({ tpl, body });

      btn.addEventListener('click', async () => {
        const text = fillTemplate(tpl, getter);
        try {
          await navigator.clipboard.writeText(text);
          flash(btn, '복사됐어요!');
        } catch (e) {
          // 복사가 막히면 글을 선택해 두고 직접 ⌘C 하게 한다
          const r = document.createRange();
          r.selectNodeContents(body);
          const s = getSelection(); s.removeAllRanges(); s.addRange(r);
          flash(btn, '⌘C 를 눌러요', 3000);
        }
      });
    }

    function flash(btn, msg, ms = 1500) {
      btn.textContent = msg;
      btn.classList.add('done');
      clearTimeout(btn._t);
      btn._t = setTimeout(() => { btn.textContent = '복사'; btn.classList.remove('done'); }, ms);
    }

    function initField(el) {
      const id = el.dataset.save;
      const saved = Parts.load(id);
      if (el.type === 'checkbox') {
        el.checked = saved === '1';
        el.addEventListener('change', () => Parts.save(id, el.checked ? '1' : ''));
        return;
      }
      // 저장된 글이 없을 때만 예시를 채워 둔다 (아이가 지운 칸은 비운 채로 둔다)
      el.value = saved != null ? saved : (el.dataset.example || '');
      el.addEventListener('input', () => { Parts.save(id, el.value); renderCopies(); });
    }

    // 두 번 눌러야 지워진다 — 브라우저 확인창(confirm) 대신 버튼 글자로 묻는다
    function initReset(btn) {
      const label = btn.textContent;
      btn.addEventListener('click', () => {
        if (!btn.classList.contains('armed')) {
          btn.classList.add('armed');
          btn.textContent = '정말 지울까요? 한 번 더 누르면 지워져요';
          btn._t = setTimeout(() => { btn.classList.remove('armed'); btn.textContent = label; }, 4000);
          return;
        }
        clearTimeout(btn._t);
        if (store) resetKeys(store, prefix());
        location.reload();
      });
    }

    function init() {
      document.querySelectorAll('.copy').forEach(initCopy);
      document.querySelectorAll('[data-save]').forEach(initField);
      document.querySelectorAll('[data-reset]').forEach(initReset);
      renderCopies();
    }
    Parts.refresh = renderCopies;   // 다른 부품(스캐너 등)이 바뀐 뒤 부를 수 있게
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = Parts;
  else root.Parts = Parts;
})(typeof window !== 'undefined' ? window : globalThis);
