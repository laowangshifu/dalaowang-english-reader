/* ============================================================
   大老王英语阅读器 · 前端逻辑
   ============================================================ */

const $  = (sel, el) => (el || document).querySelector(sel);
const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));

const LS = {
  get(k, d) {
    try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); }
    catch (e) { return d; }
  },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

const NB = (typeof NativeBridge !== 'undefined') ? NativeBridge : null;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2000);
}

function fmtDate(ts) {
  const d = new Date(ts || Date.now());
  const p = n => (n < 10 ? '0' + n : '' + n);
  return (d.getMonth() + 1) + '-' + p(d.getDate());
}

/* ------------------------------------------------------------
   等级定义（顺序 = 从易到难，着色取第一个命中）
   ------------------------------------------------------------ */
const LEVELS = [
  { id: 'gz',    name: '高中',  color: '#16a34a' },
  { id: 'c4',    name: 'CET4',  color: '#2563eb' },
  { id: 'c6',    name: 'CET6',  color: '#7c3aed' },
  { id: 'ky',    name: '考研',  color: '#ea580c' },
  { id: 't4',    name: '专四',  color: '#ca8a04' },
  { id: 't8',    name: '专八',  color: '#9f1239' },
  { id: 'toefl', name: '托福',  color: '#db2777' },
  { id: 'ielts', name: '雅思',  color: '#0d9488' },
  { id: 'gre',   name: 'GRE',   color: '#dc2626' }
];
const LEVEL_MAP = {};
LEVELS.forEach((l, i) => { LEVEL_MAP[l.id] = l; l.order = i; });

/* ------------------------------------------------------------
   本地词典（dict.json）
   ------------------------------------------------------------ */
const Dict = {
  map: null,
  lem: null,
  ready: false,
  loading: false,
  total: 0,
  _p: null,

  load() {
    if (this._p) return this._p;
    this.loading = true;
    this._p = fetch('dict.json').then(r => r.json()).then(d => {
      const m = new Map();
      const words = d.words || [];
      for (let i = 0; i < words.length; i++) {
        const row = words[i];
        const w = row[0];
        const tags = row[3] ? String(row[3]).split(' ') : [];
        let lv = null;
        for (let k = 0; k < LEVELS.length; k++) {
          if (tags.indexOf(LEVELS[k].id) >= 0) { lv = LEVELS[k]; break; }
        }
        m.set(w, {
          w: w,
          p: row[1] || '',
          t: (row[2] || '').replace(/\\n/g, '\n'),
          tags: tags,
          lv: lv,
          ox: tags.indexOf('ox') >= 0
        });
      }
      this.map = m;
      this.lem = d.lem || {};
      this.total = m.size;
      this.ready = true;
      this.loading = false;
      return this;
    }).catch(e => {
      this.loading = false;
      console.error('dict load failed', e);
      return this;
    });
    return this._p;
  },

  candidates(w) {
    const out = [];
    const add = x => { if (x && x.length > 1 && out.indexOf(x) < 0) out.push(x); };
    if (w.endsWith("'s")) add(w.slice(0, -2));
    if (w.endsWith("s'")) add(w.slice(0, -1));
    if (w.endsWith('ies') && w.length > 4) add(w.slice(0, -3) + 'y');
    if (w.endsWith('ves') && w.length > 4) { add(w.slice(0, -3) + 'f'); add(w.slice(0, -3) + 'fe'); }
    if (w.endsWith('es') && w.length > 3) add(w.slice(0, -2));
    if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) add(w.slice(0, -1));
    if (w.endsWith('ied') && w.length > 4) add(w.slice(0, -3) + 'y');
    if (w.endsWith('ed') && w.length > 3) {
      add(w.slice(0, -2));
      add(w.slice(0, -1));
      if (w.length > 4 && w[w.length - 3] === w[w.length - 4]) add(w.slice(0, -3));
    }
    if (w.endsWith('ying') && w.length > 5) add(w.slice(0, -4) + 'ie');
    if (w.endsWith('ing') && w.length > 4) {
      add(w.slice(0, -3));
      add(w.slice(0, -3) + 'e');
      if (w.length > 5 && w[w.length - 4] === w[w.length - 5]) add(w.slice(0, -4));
    }
    if (w.endsWith('ily') && w.length > 4) add(w.slice(0, -3) + 'y');
    if (w.endsWith('ly') && w.length > 4) add(w.slice(0, -2));
    if (w.endsWith('est') && w.length > 4) add(w.slice(0, -3));
    if (w.endsWith('er') && w.length > 3) { add(w.slice(0, -2)); add(w.slice(0, -1)); }
    return out;
  },

  lookup(raw) {
    if (!this.ready || !this.map) return { w: (raw || '').toLowerCase(), nf: true, pending: true };
    let w = String(raw || '').toLowerCase().replace(/\u2019/g, "'");
    w = w.replace(/^[^a-z]+|[^a-z']+$/g, '');
    if (!w) return { w: raw, nf: true };
    const map = this.map;
    let e = map.get(w);
    if (e) return Object.assign({ base: e.w, q: w }, e);
    const lm = this.lem[w];
    if (lm) { e = map.get(lm); if (e) return Object.assign({ base: e.w, q: w, lemma: lm }, e); }
    const cands = this.candidates(w);
    for (let i = 0; i < cands.length; i++) {
      e = map.get(cands[i]);
      if (e) return Object.assign({ base: e.w, q: w, lemma: cands[i] }, e);
    }
    return { w: w, q: w, nf: true };
  }
};

/* ------------------------------------------------------------
   设置
   ------------------------------------------------------------ */
const Settings = {
  s: {
    theme: 'light',
    fontSize: 19,
    lineHeight: 1.75,
    colorLevel: true,
    myLevel: 'c4',
    ai: {
      provider: 'deepseek',
      url: 'https://api.deepseek.com/v1/chat/completions',
      model: 'deepseek-chat',
      key: ''
    }
  },

  load() {
    const st = LS.get('dlw_settings', null);
    if (st) {
      Object.assign(this.s, st);
      this.s.ai = Object.assign({
        provider: 'deepseek',
        url: 'https://api.deepseek.com/v1/chat/completions',
        model: 'deepseek-chat',
        key: ''
      }, st.ai || {});
    }
  },

  save() { LS.set('dlw_settings', this.s); },

  apply() {
    document.body.dataset.theme = this.s.theme;
    const root = document.documentElement.style;
    root.setProperty('--fs', this.s.fontSize + 'px');
    root.setProperty('--lh', String(this.s.lineHeight));
  },

  setTheme(t) {
    this.s.theme = t;
    this.apply(); this.save();
    this.syncControls();
  },

  setFontSize(v) {
    this.s.fontSize = Number(v) || 19;
    this.apply(); this.save();
    this.syncControls();
  },

  setLineHeight(v) {
    this.s.lineHeight = Number(v) || 1.75;
    this.apply(); this.save();
    this.syncControls();
  },

  setColorLevel(on) {
    this.s.colorLevel = !!on;
    this.save();
    this.syncControls();
    if (UI.currentView === 'reader') Reader.reRender();
  },

  setMyLevel(v) { this.s.myLevel = v; this.save(); },

  syncControls() {
    // 设置页
    $$('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.theme === this.s.theme));
    const fr = $('#fontSizeRange'); if (fr) fr.value = this.s.fontSize;
    const fv = $('#fontSizeVal'); if (fv) fv.textContent = this.s.fontSize + 'px';
    const lr = $('#lineHeightRange'); if (lr) lr.value = this.s.lineHeight;
    const lv = $('#lineHeightVal'); if (lv) lv.textContent = Number(this.s.lineHeight).toFixed(2);
    const ct = $('#colorLevelToggle'); if (ct) ct.checked = !!this.s.colorLevel;
    // 阅读设置弹窗（若打开）
    const mt = $('#mThemeSeg'); if (mt) $$('button', mt).forEach(b => b.classList.toggle('on', b.dataset.theme === this.s.theme));
    const mf = $('#mFontSize'); if (mf) mf.value = this.s.fontSize;
    const ml = $('#mLineHeight'); if (ml) ml.value = this.s.lineHeight;
    const mc = $('#mColorLevel'); if (mc) mc.checked = !!this.s.colorLevel;
  },

  onFontSize(v) { this.setFontSize(v); },
  onLineHeight(v) { this.setLineHeight(v); },
  onColorLevel(v) { this.setColorLevel(v); },

  fill() {
    this.syncControls();
    $$('#levelLegend').forEach(el => {
      el.innerHTML = LEVELS.map(l =>
        `<span><i style="background:${l.color}"></i>${l.name}</span>`).join('');
    });
    const ai = this.s.ai;
    const sel = $('#aiPreset'); if (sel) sel.value = ai.provider || 'custom';
    const u = $('#aiBaseUrl'); if (u) u.value = ai.url || '';
    const m = $('#aiModel'); if (m) m.value = ai.model || '';
    const k = $('#aiKey'); if (k) k.value = ai.key || '';
    this.fillDictInfo();
  },

  fillDictInfo() {
    const el = $('#dictInfo');
    if (!el) return;
    if (Dict.ready) {
      el.innerHTML = '词库已加载：<b>' + Dict.total + '</b> 个词条 · 9 类考试分级（高中 / CET4 / CET6 / 考研 / 专四 / 专八 / 托福 / 雅思 / GRE）<br>词形还原表：<b>' + Object.keys(Dict.lem).length + '</b> 条';
    } else if (Dict.loading) {
      el.textContent = '词库加载中…';
    } else {
      el.textContent = '词库尚未加载';
    }
  },

  onAiPreset(p) {
    const presets = {
      deepseek: ['https://api.deepseek.com/v1/chat/completions', 'deepseek-chat'],
      moonshot: ['https://api.moonshot.cn/v1/chat/completions', 'moonshot-v1-8k'],
      qwen:     ['https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', 'qwen-plus'],
      doubao:   ['https://ark.cn-beijing.volces.com/api/v3/chat/completions', 'doubao-lite-4k'],
      openai:   ['https://api.openai.com/v1/chat/completions', 'gpt-4o-mini']
    };
    if (p === 'custom') return;
    const v = presets[p];
    if (!v) return;
    $('#aiBaseUrl').value = v[0];
    $('#aiModel').value = v[1];
  },

  saveAi() {
    let url = ($('#aiBaseUrl').value || '').trim();
    let model = ($('#aiModel').value || '').trim();
    const key = ($('#aiKey').value || '').trim();
    if (!url) { toast('请填写接口地址'); return; }
    url = url.replace(/\/+$/, '');
    if (!/\/chat\/completions$/.test(url)) url += '/chat/completions';
    this.s.ai = { provider: $('#aiPreset').value, url: url, model: model || 'deepseek-chat', key: key };
    this.save();
    $('#aiBaseUrl').value = url;
    toast('AI 设置已保存');
  },

  testAi() {
    const el = $('#aiTestResult');
    if (el) el.textContent = '测试中…';
    AI.chat([{ role: 'user', content: '只回复两个字母：OK' }], 20).then(txt => {
      if (el) el.textContent = '连接成功：' + String(txt).slice(0, 40);
    }).catch(e => {
      if (el) el.textContent = '失败：' + e.message;
    });
  },

  clearVocab() {
    UI.confirm('确定清空全部生词本吗？此操作不可恢复。', () => {
      Vocab.items = [];
      Vocab.save();
      Vocab.render();
      toast('生词本已清空');
    });
  }
};

/* ------------------------------------------------------------
   AI 调用（走 NativeBridge.http）
   ------------------------------------------------------------ */
const AI = {
  seq: 0,
  pending: {},

  chat(messages, maxTokens) {
    const ai = Settings.s.ai;
    if (!ai || !ai.url || !ai.key) return Promise.reject(new Error('请先在设置里填写 AI 接口和 Key'));
    const body = JSON.stringify({
      model: (ai.model || 'deepseek-chat').trim(),
      messages: messages,
      temperature: 0.3,
      stream: false,
      max_tokens: maxTokens || 450
    });
    const headers = JSON.stringify({ Authorization: 'Bearer ' + ai.key.trim() });
    return new Promise((resolve, reject) => {
      const cbId = 'ai' + (++this.seq);
      this.pending[cbId] = { resolve: resolve, reject: reject };
      setTimeout(() => {
        if (this.pending[cbId]) {
          delete this.pending[cbId];
          reject(new Error('请求超时'));
        }
      }, 95000);
      try {
        NB.http(ai.url, headers, body, cbId);
      } catch (e) {
        delete this.pending[cbId];
        reject(e);
      }
    });
  },

  handle(cbId, status, body) {
    const p = this.pending[cbId];
    if (!p) return;
    delete this.pending[cbId];
    if (status < 200 || status >= 300) {
      let msg = body || '';
      try {
        const j = JSON.parse(body);
        msg = (j.error && (j.error.message || j.error)) || (j.message) || body;
      } catch (e) {}
      p.reject(new Error('HTTP ' + status + '：' + String(msg).slice(0, 180)));
      return;
    }
    try {
      const j = JSON.parse(body);
      let txt = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (Array.isArray(txt)) txt = txt.map(x => x.text || '').join('');
      if (!txt) throw new Error('返回格式异常');
      p.resolve(String(txt).trim());
    } catch (e) {
      p.reject(e);
    }
  }
};
window.__httpCb = function (id, status, body) { AI.handle(id, status, body); };

/* ------------------------------------------------------------
   生词本
   ------------------------------------------------------------ */
const Vocab = {
  items: [],
  filter: 'all',
  queue: [],
  qi: 0,
  revealed: false,
  INTERVALS: [1, 2, 4, 7, 15, 30, 60],
  DAY: 86400000,

  load() {
    this.items = LS.get('dlw_vocab', []) || [];
  },
  save() { LS.set('dlw_vocab', this.items); },
  has(w) { w = String(w || '').toLowerCase(); return this.items.some(x => x.w === w); },
  get(w) { w = String(w || '').toLowerCase(); return this.items.find(x => x.w === w); },

  add(item) {
    const w = String(item.w || '').toLowerCase();
    if (!w || this.has(w)) return false;
    this.items.unshift({
      w: w, p: item.p || '', t: item.t || '', lv: item.lv || '',
      sent: item.sent || '', book: item.book || '',
      ts: Date.now(), stage: 0, due: Date.now(), mastered: false, reps: 0
    });
    this.save();
    return true;
  },

  remove(w) {
    w = String(w || '').toLowerCase();
    this.items = this.items.filter(x => x.w !== w);
    this.save();
  },

  dueCount() {
    const now = Date.now();
    return this.items.filter(x => !x.mastered && x.due <= now).length;
  },

  updateSummary() {
    const due = this.dueCount();
    const el = $('#vocabSummary');
    if (el) el.textContent = '共 ' + this.items.length + ' 词 · 待复习 ' + due + ' · 已掌握 ' + this.items.filter(x => x.mastered).length;
  },

  render() {
    this.updateSummary();
    const list = $('#vocabList');
    const empty = $('#vocabEmpty');
    if (!list) return;
    const q = ($('#vocabSearch') && $('#vocabSearch').value || '').trim().toLowerCase();
    const now = Date.now();
    let arr = this.items.slice();
    if (this.filter === 'due') arr = arr.filter(x => !x.mastered && x.due <= now);
    else if (this.filter === 'new') arr = arr.filter(x => !x.reps);
    else if (this.filter === 'mastered') arr = arr.filter(x => x.mastered);
    if (q) arr = arr.filter(x => x.w.indexOf(q) >= 0 || (x.t || '').toLowerCase().indexOf(q) >= 0);

    if (this.items.length === 0) {
      list.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    const now2 = Date.now();
    list.innerHTML = arr.map(x => {
      const lv = LEVEL_MAP[x.lv];
      const levelTag = lv ? `<span class="tag lv-${lv.id}">${lv.name}</span>` : '';
      const due = !x.mastered && x.due <= now2;
      const statusTag = x.mastered ? '<span class="tag">已掌握</span>' : (due ? '<span class="tag ox">待复习</span>' : '<span class="tag">' + Math.max(1, Math.ceil((x.due - now2) / this.DAY)) + ' 天后复习</span>');
      const stageTag = x.stage ? `<span class="tag">记忆阶段 ${x.stage}</span>` : '';
      return `<div class="vocab-card ${x.mastered ? 'mastered' : ''}" data-w="${esc(x.w)}">
        <div class="vc-top">
          <span class="vc-word">${esc(x.w)}</span>
          <span class="vc-phon">${x.p ? '/' + esc(x.p) + '/' : ''}</span>
          <span class="vc-date">${fmtDate(x.ts)}</span>
        </div>
        <div class="vc-trans">${esc((x.t || '').split('\n')[0] || '')}</div>
        <div class="vc-sent">${esc(x.sent || '')}</div>
        <div class="vc-badges">${levelTag}${statusTag}${stageTag}</div>
        <div class="vc-detail">
          <div class="vc-full-sent">${esc(x.sent || '（无原句）')}</div>
          <div class="vc-full-trans" style="white-space:pre-wrap;font-size:14px;line-height:1.65">${esc(x.t || '')}</div>
          <div class="vc-btns" style="margin-top:10px">
            <button class="btn small" data-act="speak">🔊 发音</button>
            <button class="btn small" data-act="master">${x.mastered ? '取消已掌握' : '✓ 标记已掌握'}</button>
            <button class="btn small danger" data-act="del">删除</button>
          </div>
        </div>
      </div>`;
    }).join('');
    if (arr.length === 0) {
      list.innerHTML = '<div class="empty" style="padding:30px 10px"><p class="muted">没有符合筛选条件的生词</p></div>';
    }
  },

  bind() {
    const list = $('#vocabList');
    if (!list) return;
    list.addEventListener('click', e => {
      const card = e.target.closest('.vocab-card');
      if (!card) return;
      const w = card.dataset.w;
      const actBtn = e.target.closest('[data-act]');
      if (actBtn) {
        const act = actBtn.dataset.act;
        const it = this.get(w);
        if (!it) return;
        if (act === 'speak') { if (NB) NB.speak(it.w); }
        else if (act === 'master') {
          it.mastered = !it.mastered;
          if (it.mastered) { it.stage = 6; } else { it.stage = 0; it.due = Date.now(); }
          this.save(); this.render(); toast(it.mastered ? '已标记为掌握' : '已移回复习');
        } else if (act === 'del') {
          this.remove(w); this.render(); toast('已删除');
          if (Reader.bookId) Reader.reRender();
        }
        e.stopPropagation();
        return;
      }
      card.classList.toggle('expanded');
    });
    $$('#vocabFilter button').forEach(b => {
      b.addEventListener('click', () => {
        $$('#vocabFilter button').forEach(x => x.classList.remove('on'));
        b.classList.add('on');
        this.filter = b.dataset.f;
        this.render();
      });
    });
  },

  /* ------------------------- 复习 ------------------------- */
  startReview() {
    const now = Date.now();
    let queue = this.items.filter(x => !x.mastered && x.due <= now);
    if (queue.length === 0) queue = this.items.filter(x => !x.mastered).slice(0, 20);
    if (queue.length === 0) { toast('生词本里没有可复习的词'); return; }
    this.queue = queue;
    this.qi = 0;
    this.revealed = false;
    UI.openModal('复习', '<div id="reviewBox"></div>');
    this.renderReview();
  },

  renderReview() {
    const box = $('#reviewBox');
    if (!box) return;
    if (this.qi >= this.queue.length) {
      box.innerHTML = `<div class="review-card">
        <div style="font-size:46px">🎉</div>
        <h3 style="margin:10px 0 6px">本轮复习完成</h3>
        <p class="muted">共复习 ${this.queue.length} 个词</p>
        <div class="review-btns"><button class="btn primary" onclick="UI.closeModal()">完成</button></div>
      </div>`;
      Vocab.render();
      return;
    }
    const it = this.queue[this.qi];
    const sentHtml = it.sent ? this.markSentence(it.sent, it.w) : '';
    const ansHtml = this.revealed
      ? `<div class="review-answer">${it.p ? '<div class="lk-phon" style="margin-bottom:6px">/' + esc(it.p) + '/</div>' : ''}${esc(it.t || '（无释义）')}</div>
         <div class="review-btns">
           <button class="btn again" onclick="Vocab.grade('again')">不认识</button>
           <button class="btn hard" onclick="Vocab.grade('hard')">模糊</button>
           <button class="btn good" onclick="Vocab.grade('good')">认识</button>
         </div>`
      : `<div class="review-btns">
           <button class="btn primary" onclick="Vocab.reveal()">显示释义</button>
         </div>`;
    box.innerHTML = `<div class="review-card">
      <div class="review-progress">${this.qi + 1} / ${this.queue.length}</div>
      <div class="review-word">${esc(it.w)}</div>
      ${it.p ? `<div class="review-phon">/${esc(it.p)}/</div>` : ''}
      ${sentHtml ? `<div class="review-sent">${sentHtml}</div>` : ''}
      ${ansHtml}
    </div>`;
  },

  markSentence(sent, word) {
    const s = esc(sent);
    const re = new RegExp('(' + esc(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig');
    return s.replace(re, '<b>$1</b>');
  },

  reveal() {
    this.revealed = true;
    this.renderReview();
  },

  grade(g) {
    const it = this.queue[this.qi];
    const now = Date.now();
    if (g === 'good') {
      it.stage = Math.min(6, (it.stage || 0) + 1);
      it.due = now + this.INTERVALS[it.stage] * this.DAY;
    } else if (g === 'hard') {
      it.due = now + 1 * this.DAY;
    } else {
      it.stage = 0;
      it.due = now + 10 * 60000; // 10 分钟后再来
    }
    it.reps = (it.reps || 0) + 1;
    it.last = now;
    this.save();
    this.qi++;
    this.revealed = false;
    this.renderReview();
  },

  /* ------------------------- 导出 ------------------------- */
  openExport() {
    if (this.items.length === 0) { toast('生词本为空'); return; }
    UI.openModal('导出 / 分享', `
      <p class="muted">生词本带原句，可直接导入 Anki 或 Excel。</p>
      <div class="row-gap">
        <button class="btn primary" onclick="UI.closeModal();Vocab.exportAnki()">导出 Anki TSV</button>
        <button class="btn" onclick="UI.closeModal();Vocab.exportCsv()">导出 CSV</button>
      </div>`);
  },

  exportAnki() {
    if (this.items.length === 0) { toast('生词本为空'); return; }
    const lines = this.items.map(x => {
      const t = (x.t || '').replace(/\n/g, '<br>').replace(/\t/g, ' ');
      const s = (x.sent || '').replace(/\t/g, ' ');
      return [x.w, (x.p ? '/' + x.p + '/' : '') + '<br>' + t, s].join('\t');
    });
    if (NB) NB.exportText('大老王生词本_Anki.tsv', lines.join('\n'));
    else toast('导出完成');
  },

  exportCsv() {
    if (this.items.length === 0) { toast('生词本为空'); return; }
    const q = s => '"' + String(s || '').replace(/"/g, '""') + '"';
    const rows = ['单词,音标,释义,例句,书籍,加入时间,记忆阶段'];
    this.items.forEach(x => {
      rows.push([q(x.w), q(x.p), q(x.t), q(x.sent), q(x.book), q(new Date(x.ts).toLocaleString()), x.stage || 0].join(','));
    });
    const csv = '\ufeff' + rows.join('\r\n');
    if (NB) NB.exportText('大老王生词本.csv', csv);
  }
};

/* ------------------------------------------------------------
   句子提取 / 查词面板
   ------------------------------------------------------------ */
function getSentence(span) {
  if (!span) return '';
  let block = span.closest('p, li, h1, h2, h3, h4, blockquote, td, div');
  if (!block) return '';
  const raw = block.textContent || '';
  if (raw.length > 2000) {
    // 超大块，只取邻近区域
  }
  let idx = 0;
  const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (span.contains(n)) break;
    idx += n.nodeValue.length;
  }
  const before = raw.slice(0, idx);
  const reEnd = /[.!?…][”"'’)\]]?(?:\s+|$)/g;
  let m, lastEnd = 0;
  while ((m = reEnd.exec(before))) lastEnd = m.index + m[0].length;
  let s = lastEnd;
  let e = raw.length;
  const re2 = /[.!?…]+[”"'’)\]]?(?:\s+|$)/g;
  re2.lastIndex = idx;
  const m2 = re2.exec(raw);
  if (m2) e = m2.index + m2[0].length;
  if (e - s > 420) e = Math.min(raw.length, s + 420);
  let out = raw.slice(s, e).replace(/\s+/g, ' ').trim();
  if (out.length < 4) out = raw.replace(/\s+/g, ' ').trim().slice(0, 300);
  return out;
}

function highlightSentence(sent, word) {
  const s = esc(sent);
  const re = new RegExp('(' + esc(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\w*)', 'ig');
  return s.replace(re, '<mark>$1</mark>');
}

function formatTransHTML(t) {
  if (!t) return '<span class="muted">（暂无释义）</span>';
  return String(t).split('\n').map(line => {
    const m = line.match(/^([a-zA-Z]+\.(?:\s*&\s*[a-zA-Z]+\.|\s*[a-zA-Z]+\.)*)\s*/);
    if (m) {
      return '<div style="margin:4px 0"><span class="pos">' + esc(m[1]) + '</span>' + esc(line.slice(m[0].length)) + '</div>';
    }
    return '<div style="margin:4px 0">' + esc(line) + '</div>';
  }).join('');
}

const Lookup = {
  cur: null,
  curSpan: null,
  curSent: '',
  aiBusy: false,

  open(raw, span) {
    if (!Dict.ready) {
      Dict.load().then(() => { this.open(raw, span); });
      return;
    }
    if (this.curSpan) this.curSpan.classList.remove('active-word');
    this.curSpan = span || null;
    if (span) span.classList.add('active-word');
    const e = Dict.lookup(raw);
    this.cur = e;
    this.curSent = span ? getSentence(span) : '';
    this.aiBusy = false;
    this.render();
    const panel = $('#lookupPanel');
    panel.classList.add('open');
    syncBack();
  },

  close() {
    $('#lookupPanel').classList.remove('open');
    if (this.curSpan) { this.curSpan.classList.remove('active-word'); this.curSpan = null; }
    syncBack();
  },

  render() {
    const e = this.cur;
    const box = $('#lookupContent');
    if (!e || !box) return;
    const saved = Vocab.has(e.w);
    const tagsHTML = (e.tags || []).map(t => {
      if (t === 'ox') return '<span class="tag ox">牛津核心</span>';
      const l = LEVEL_MAP[t];
      return l ? `<span class="tag lv-${l.id}">${l.name}</span>` : '';
    }).join('');
    const sentHTML = this.curSent
      ? `<div class="lk-sent">${highlightSentence(this.curSent, e.w)}</div>` : '';
    let transHTML;
    if (e.nf) {
      transHTML = '<div class="lk-nf">词库未收录这个词' + (e.pending ? '（词库加载中）' : '') + '。可以用 AI 讲解，或尝试原形。</div>';
    } else {
      transHTML = '<div class="lk-trans">' + formatTransHTML(e.t) + '</div>';
    }
    const baseLine = (e.lemma && e.lemma !== e.w) ? `<div class="lk-nf">原形：${esc(e.lemma)}</div>` : '';
    box.innerHTML = `
      <div class="lk-top">
        <div style="flex:1;min-width:0">
          <div class="lk-word">${esc(e.w || e.q)}</div>
          ${e.p ? `<div class="lk-phon">/${esc(e.p)}/</div>` : ''}
        </div>
        <button class="icon-btn" title="发音" onclick="Lookup.speak()">🔊</button>
      </div>
      <div class="lk-tags">${tagsHTML}</div>
      ${baseLine}
      ${transHTML}
      ${sentHTML}
      <div class="lk-actions">
        <button class="btn ${saved ? 'saved' : ''}" id="lkStar" onclick="Lookup.toggleStar()">${saved ? '★ 已加入生词本' : '☆ 加入生词本'}</button>
        <button class="btn" onclick="Lookup.aiExplain()">✨ AI 精讲</button>
        ${this.curSent ? '<button class="btn" onclick="Lookup.aiTranslateSentence()">🌐 译此句</button>' : ''}
      </div>
      <div class="lk-ai" id="lkAi"></div>
    `;
  },

  speak() {
    if (this.cur && NB) NB.speak(this.cur.w || this.cur.q);
  },

  toggleStar() {
    const e = this.cur;
    if (!e) return;
    const w = (e.w || e.q || '').toLowerCase();
    if (Vocab.has(w)) {
      Vocab.remove(w);
      toast('已移出生词本');
      if (this.curSpan) this.curSpan.classList.remove('saved');
    } else {
      Vocab.add({
        w: w,
        p: e.p || '',
        t: e.t || '',
        lv: e.lv ? e.lv.id : '',
        sent: this.curSent || '',
        book: Reader.meta ? Reader.meta.title : ''
      });
      toast('已加入生词本');
      if (this.curSpan) this.curSpan.classList.add('saved');
    }
    this.render();
    Vocab.updateSummary();
  },

  setAi(html, busy) {
    const el = $('#lkAi');
    if (el) el.innerHTML = html;
    const btns = $$('#lookupContent .lk-actions .btn');
    btns.forEach(b => { if (b.id !== 'lkStar') b.disabled = !!busy; });
  },

  aiExplain() {
    if (this.aiBusy) return;
    const e = this.cur;
    if (!e) return;
    this.aiBusy = true;
    this.setAi('<span class="ai-label">AI 正在讲解…</span>', true);
    const word = e.w || e.q;
    const sent = this.curSent ? `\n它在句子里的语境是："${this.curSent}"` : '';
    const prompt = `你是英语阅读老师。请用中文简洁讲解单词 "${word}"${sent}。\n要求：1. 词性和核心含义；2. 在本句中的具体意思；3. 必要的词根/搭配；4. 控制 120 字以内，直接给结论。`;
    AI.chat([{ role: 'user', content: prompt }], 400).then(txt => {
      this.aiBusy = false;
      this.setAi('<span class="ai-label">✨ AI 精讲</span>' + esc(txt), false);
    }).catch(err => {
      this.aiBusy = false;
      this.setAi('<span class="ai-label">AI 讲解失败</span>' + esc(err.message), false);
    });
  },

  aiTranslateSentence() {
    if (this.aiBusy) return;
    if (!this.curSent) return;
    this.aiBusy = true;
    this.setAi('<span class="ai-label">AI 正在翻译…</span>', true);
    const prompt = `请把下面这句英文翻译成自然流畅的中文，只输出译文：\n${this.curSent}`;
    AI.chat([{ role: 'user', content: prompt }], 300).then(txt => {
      this.aiBusy = false;
      this.setAi('<span class="ai-label">🌐 整句翻译</span>' + esc(txt), false);
    }).catch(err => {
      this.aiBusy = false;
      this.setAi('<span class="ai-label">翻译失败</span>' + esc(err.message), false);
    });
  }
};

/* ------------------------------------------------------------
   阅读器
   ------------------------------------------------------------ */
const SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, CODE: 1 };
const WORD_RE = /[A-Za-z]+(?:['\u2019][A-Za-z]+)*/g;

function wrapWords(root, colorize) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !/[A-Za-z]/.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
      let p = node.parentNode;
      while (p && p !== root) {
        if (SKIP_TAGS[p.tagName]) return NodeFilter.FILTER_REJECT;
        p = p.parentNode;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (let k = 0; k < nodes.length; k++) {
    const node = nodes[k];
    const text = node.nodeValue;
    WORD_RE.lastIndex = 0;
    let m, last = 0, frag = null;
    while ((m = WORD_RE.exec(text))) {
      if (!frag) frag = document.createDocumentFragment();
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const span = document.createElement('span');
      span.className = 'w';
      span.dataset.w = m[0];
      span.textContent = m[0];
      if (colorize && Dict.ready) {
        const e = Dict.lookup(m[0]);
        if (e && e.lv) span.classList.add('lv-' + e.lv.id);
        if (Vocab.has(m[0].toLowerCase())) span.classList.add('saved');
      }
      frag.appendChild(span);
      last = m.index + m[0].length;
    }
    if (frag) {
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    }
  }
}

const Reader = {
  bookId: null,
  meta: null,
  idx: 0,
  rawHtml: '',
  page: 0,
  totalPages: 1,
  pageWidth: 0,
  _saveT: null,

  async open(id) {
    if (!NB) return;
    const metaStr = NB.getBookMeta(id);
    if (!metaStr) { toast('书籍文件不存在'); return; }
    let meta;
    try { meta = JSON.parse(metaStr); } catch (e) { toast('书籍数据损坏'); return; }
    this.meta = meta;
    this.bookId = id;
    UI.switchView('reader');
    $('#readerBook').textContent = meta.title || '';
    $('#tocBookTitle').textContent = meta.title || '目录';
    this.renderToc();
    this.renderBookmarks();

    const prog = LS.get('dlw_prog_' + id, null);
    let idx = 0, ratio = 0;
    if (prog) {
      idx = Math.min(Math.max(0, prog.ch || 0), Math.max(0, (meta.chapterCount || 1) - 1));
      ratio = prog.ratio || 0;
    }
    this.toggleToc(false);
    this.loadChapter(idx, true, ratio);
  },

  renderToc() {
    const titles = (this.meta && this.meta.chapterTitles) || [];
    $('#tocList').innerHTML = titles.map((t, i) =>
      `<div class="toc-item" data-i="${i}" onclick="Reader.jumpTo(${i})">${i + 1}. ${esc(t || ('第 ' + (i + 1) + ' 章'))}</div>`
    ).join('');
  },

  highlightToc() {
    $$('#tocList .toc-item').forEach(el => {
      const on = Number(el.dataset.i) === this.idx;
      el.classList.toggle('on', on);
      if (on && el.scrollIntoView) {
        try { el.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      }
    });
  },

  toggleToc(force) {
    const p = $('#tocPanel');
    if (window.innerWidth >= 1000) return;
    if (typeof force === 'boolean') p.classList.toggle('open', force);
    else p.classList.toggle('open');
  },

  jumpTo(i) {
    this.toggleToc(false);
    this.loadChapter(i, false, 0);
  },

  loadChapter(idx, restore, ratio) {
    if (!this.meta || idx < 0 || idx >= (this.meta.chapterCount || 0)) return;
    this.idx = idx;
    const html = NB.getChapter(this.bookId, idx);
    this.rawHtml = html || '';
    const body = $('#readerBody');
    body.innerHTML = this.rawHtml || '<p class="muted">（本章无内容）</p>';
    wrapWords(body, Settings.s.colorLevel);
    const titles = this.meta.chapterTitles || [];
    $('#readerChapter').textContent = (idx + 1) + ' / ' + this.meta.chapterCount + ' · ' + (titles[idx] || '');
    this.highlightToc();
    this.page = 0;
    this.totalPages = 1;
    this.layoutPages();
    if (restore && ratio) {
      const r = Math.min(1, Math.max(0, ratio));
      this.goPage(Math.round((this.totalPages - 1) * r), false);
    } else {
      this.goPage(0, false);
    }
    Lookup.close();
  },

  // 横向分页：CSS 多列，一列 = 一页（列宽 W-2P，列间距 2P，页起点 x = 页号 * W）
  layoutPages() {
    const sc = $('#readerScroll'), body = $('#readerBody');
    if (!sc || !body) return;
    const W = sc.clientWidth;
    const H = sc.clientHeight;
    if (!W || !H) return;
    const pad = window.innerWidth >= 1000 ? 44 : (window.innerWidth >= 768 ? 34 : 18);
    body.style.height = H + 'px';
    body.style.width = (W - 2 * pad) + 'px';
    body.style.margin = '0 0 0 ' + pad + 'px';
    body.style.columnWidth = (W - 2 * pad) + 'px';
    body.style.columnGap = (2 * pad) + 'px';
    const sw = body.scrollWidth || (W - 2 * pad);
    const pages = Math.max(1, Math.round((sw + 2 * pad) / W));
    this.pageWidth = W;
    this.totalPages = pages;
    if (this.page > pages - 1) this.page = pages - 1;
  },

  currentRatio() {
    const max = Math.max(0, (this.totalPages || 1) - 1);
    return max > 0 ? Math.min(1, Math.max(0, (this.page || 0) / max)) : 0;
  },

  goPage(p, animate) {
    const sc = $('#readerScroll');
    if (!sc) return;
    const maxPage = Math.max(0, (this.totalPages || 1) - 1);
    this.page = Math.min(maxPage, Math.max(0, p | 0));
    const x = this.page * (this.pageWidth || sc.clientWidth || 0);
    try { sc.scrollTo({ left: x, behavior: animate ? 'smooth' : 'auto' }); } catch (e) { sc.scrollLeft = x; }
    this.updatePageUI();
    this.updateProgress();
    this.saveProgress();
  },

  updatePageUI() {
    const ind = $('#pageIndicator');
    if (ind) ind.textContent = (this.page + 1) + ' / ' + Math.max(1, this.totalPages);
    const total = (this.meta && this.meta.chapterCount) || 1;
    const bp = $('#btnPrev'), bn = $('#btnNext');
    if (bp) bp.disabled = this.page <= 0 && this.idx <= 0;
    if (bn) bn.disabled = this.page >= this.totalPages - 1 && this.idx >= total - 1;
  },

  nextPage() {
    if (this.page < (this.totalPages || 1) - 1) { this.goPage(this.page + 1, true); return; }
    if (this.meta && this.idx < this.meta.chapterCount - 1) { this.loadChapter(this.idx + 1, false, 0); return; }
    toast('已是最后一页');
  },

  prevPage() {
    if (this.page > 0) { this.goPage(this.page - 1, true); return; }
    if (this.meta && this.idx > 0) { this.loadChapter(this.idx - 1, true, 1); return; }
    toast('已是第一页');
  },

  reRender() {
    if (!this.rawHtml && this.rawHtml !== '') return;
    const ratio = this.currentRatio();
    const body = $('#readerBody');
    body.innerHTML = this.rawHtml || '';
    wrapWords(body, Settings.s.colorLevel);
    this.layoutPages();
    this.goPage(Math.round(((this.totalPages || 1) - 1) * ratio), false);
  },

  // 书内链接：同章锚点滚动；跨章则定位到含该锚点/原文件的章节
  followLink(href) {
    if (!href) return;
    const raw = String(href).trim();
    if (/^javascript:/i.test(raw)) return;
    if (/^(https?:)?\/\//i.test(raw) || /^mailto:/i.test(raw)) {
      if (NB && NB.openExternal) NB.openExternal(raw);
      else toast('外部链接：' + raw);
      return;
    }
    let file = raw, frag = '';
    const hi = raw.indexOf('#');
    if (hi >= 0) { file = raw.slice(0, hi); frag = raw.slice(hi + 1); }
    try { frag = decodeURIComponent(frag); } catch (e) {}
    if (frag) {
      const el = this.findAnchor($('#readerBody'), frag);
      if (el) { this.scrollToAnchor(el); return; }
    }
    if (!file) return;
    let idx = -1;
    if (NB && NB.findLinkTarget) {
      try { idx = NB.findLinkTarget(this.bookId, file, frag || ''); } catch (e) { idx = -1; }
    }
    const n = (this.meta && this.meta.chapterCount) || 0;
    if (idx >= 0 && idx < n) {
      this.loadChapter(idx, false, 0);
      if (frag) {
        const el2 = this.findAnchor($('#readerBody'), frag);
        if (el2) { this.scrollToAnchor(el2); return; }
      }
      toast('已跳转到链接章节');
      return;
    }
    toast('未找到链接位置');
  },

  findAnchor(root, frag) {
    if (!root) return null;
    const els = root.querySelectorAll('[id]');
    for (let i = 0; i < els.length; i++) if (els[i].id === frag) return els[i];
    const as = root.querySelectorAll('a[name]');
    for (let i = 0; i < as.length; i++) if (as[i].getAttribute('name') === frag) return as[i];
    return null;
  },

  scrollToAnchor(el) {
    const sc = $('#readerScroll'), body = $('#readerBody');
    if (!sc || !body) return;
    const W = this.pageWidth || sc.clientWidth || 0;
    try { sc.scrollLeft = 0; } catch (e) {}
    let p = 0;
    if (W > 0) {
      const bl = body.getBoundingClientRect().left;
      const r = el.getBoundingClientRect();
      p = Math.max(0, Math.floor((r.left - bl + 4) / W));
    }
    this.goPage(Math.min(p, (this.totalPages || 1) - 1), true);
    el.classList.add('anchor-hit');
    setTimeout(() => el.classList.remove('anchor-hit'), 1800);
  },

  // 上下滑之外的章节级入口（保留，供内部调用）
  prevChapter() { if (this.idx > 0) this.loadChapter(this.idx - 1, false, 0); },
  nextChapter() { if (this.meta && this.idx < this.meta.chapterCount - 1) this.loadChapter(this.idx + 1, false, 0); },

  updateProgress() {
    const ratio = this.currentRatio();
    const total = (this.meta && this.meta.chapterCount) || 1;
    const pct = ((this.idx + ratio) / total) * 100;
    const bar = $('#readerProgressBar');
    if (bar) bar.style.width = Math.min(100, Math.max(0, pct)) + '%';
  },

  saveProgress() {
    if (!this.bookId) return;
    LS.set('dlw_prog_' + this.bookId, { ch: this.idx, ratio: this.currentRatio(), ts: Date.now() });
  },

  // ---------------- 书签（下滑添加，存 localStorage，目录面板可跳转/删除） ----------------
  bmKey() { return 'dlw_bms_' + this.bookId; },

  getBookmarks() {
    const v = LS.get(this.bmKey(), []);
    return Array.isArray(v) ? v : [];
  },

  addBookmark() {
    if (!this.bookId || !this.meta) return;
    const ratio = this.currentRatio();
    const list = this.getBookmarks();
    if (list.some(b => b && b.ch === this.idx && Math.abs((b.ratio || 0) - ratio) < 0.01)) {
      toast('此处已有书签');
      return;
    }
    let text = '';
    try {
      const body = $('#readerBody');
      const all = (body.innerText || body.textContent || '').replace(/\s+/g, ' ').trim();
      const start = Math.floor(all.length * ratio);
      text = all.slice(start, start + 36);
    } catch (e) {}
    list.push({ ch: this.idx, ratio: ratio, text: text || ('第 ' + (this.idx + 1) + ' 章'), ts: Date.now() });
    LS.set(this.bmKey(), list);
    this.renderBookmarks();
    toast('已加书签');
  },

  removeBookmark(i) {
    const list = this.getBookmarks();
    if (i < 0 || i >= list.length) return;
    list.splice(i, 1);
    LS.set(this.bmKey(), list);
    this.renderBookmarks();
    toast('已删除书签');
  },

  jumpBookmark(i) {
    const b = this.getBookmarks()[i];
    if (!b) return;
    this.toggleToc(false);
    this.loadChapter(b.ch || 0, true, b.ratio || 0);
  },

  renderBookmarks() {
    const el = $('#bmList');
    if (!el) return;
    const list = this.getBookmarks();
    if (!list.length) {
      el.innerHTML = '<div class="bm-empty">阅读时下滑屏幕即可加书签</div>';
      return;
    }
    el.innerHTML = list.map((b, i) =>
      `<div class="bm-item" onclick="Reader.jumpBookmark(${i})">` +
      `<span class="bm-text">${esc(b.text || '书签')}</span>` +
      `<span class="bm-ch">第${(b.ch || 0) + 1}章</span>` +
      `<button class="icon-btn bm-del" onclick="event.stopPropagation();Reader.removeBookmark(${i})">✕</button>` +
      `</div>`
    ).join('');
  },

  // 上滑：退出这本书回到书架
  swipeUpExit() {
    if (UI.currentView !== 'reader') return;
    const title = (this.meta && this.meta.title) || '';
    UI.switchView('shelf');
    syncBack();
    toast(title ? ('已退出《' + title + '》') : '已退出本书');
  },

  // 下滑：当前位置加书签
  swipeDownBookmark() {
    if (UI.currentView !== 'reader') return;
    this.addBookmark();
  },

  openSettings() {
    const s = Settings.s;
    UI.openModal('阅读设置', `
      <div class="setting-row">
        <label>主题</label>
        <div class="seg" id="mThemeSeg">
          <button data-theme="light" class="${s.theme === 'light' ? 'on' : ''}">浅色</button>
          <button data-theme="sepia" class="${s.theme === 'sepia' ? 'on' : ''}">护眼</button>
          <button data-theme="dark" class="${s.theme === 'dark' ? 'on' : ''}">夜间</button>
        </div>
      </div>
      <div class="setting-row">
        <label>字号</label>
        <input type="range" id="mFontSize" min="15" max="30" step="1" value="${s.fontSize}" oninput="Settings.setFontSize(this.value)">
      </div>
      <div class="setting-row">
        <label>行距</label>
        <input type="range" id="mLineHeight" min="1.4" max="2.2" step="0.05" value="${s.lineHeight}" oninput="Settings.setLineHeight(this.value)">
      </div>
      <div class="setting-row">
        <label>透析着色</label>
        <label class="switch"><input type="checkbox" id="mColorLevel" ${s.colorLevel ? 'checked' : ''} onchange="Settings.setColorLevel(this.checked)"><i></i></label>
      </div>
      <div class="legend">${LEVELS.map(l => `<span><i style="background:${l.color}"></i>${l.name}</span>`).join('')}</div>
      <div class="legend" style="margin-top:10px">手势：左右滑翻页 · 上滑退出本书 · 下滑加书签</div>
    `);
  }
};

/* ------------------------------------------------------------
   单词透析
   ------------------------------------------------------------ */
const Dialysis = {
  result: null,
  activeLevel: '__due__',

  populate() {
    const sel = $('#dialysisBook');
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = App.books.map(b =>
      `<option value="${esc(b.id)}">${esc(b.title)}（${b.chapterCount} 章）</option>`).join('');
    if (cur && App.books.some(b => b.id === cur)) sel.value = cur;
    const lv = $('#dialysisLevel');
    if (lv && lv.options.length === 0) {
      lv.innerHTML = LEVELS.map(l => `<option value="${l.id}">${l.name}</option>`).join('');
      lv.value = Settings.s.myLevel || 'c4';
      lv.onchange = () => { Settings.setMyLevel(lv.value); if (this.result) this.render(); };
    }
  },

  run() {
    if (!NB) return;
    const bookId = $('#dialysisBook').value;
    if (!bookId) { toast('请先导入书籍'); return; }
    if (!Dict.ready) { toast('词库加载中，请稍候'); return; }
    UI.showLoading('正在透析全书词汇…');
    setTimeout(() => {
      try {
        const text = NB.getBookText(bookId);
        const freq = new Map();
        const re = /[A-Za-z]+(?:['\u2019][A-Za-z]+)*/g;
        let m, total = 0;
        while ((m = re.exec(text))) {
          const lw = m[0].toLowerCase().replace(/\u2019/g, "'");
          if (lw.length < 2 && lw !== 'a' && lw !== 'i') continue;
          total++;
          freq.set(lw, (freq.get(lw) || 0) + 1);
        }
        const groups = {};
        LEVELS.forEach(l => { groups[l.id] = []; });
        groups.unknown = [];
        let dueCount = 0, dueTokens = 0;
        const myOrder = (LEVEL_MAP[Settings.s.myLevel] || LEVEL_MAP.c4).order;
        freq.forEach((count, word) => {
          const e = Dict.lookup(word);
          let lvId = (e && !e.nf && e.lv) ? e.lv.id : 'unknown';
          const isKnown = lvId !== 'unknown' && LEVEL_MAP[lvId].order <= myOrder;
          const rec = { w: word, c: count, e: e, lv: lvId, due: !isKnown };
          if (isKnown) groups[lvId].push(rec);
          else { groups[lvId].push(rec); dueCount++; dueTokens += count; }
          rec.dueFlag = !isKnown;
        });
        // due 视图：把超出水平的词统一收集
        const dueList = [];
        Object.keys(groups).forEach(k => {
          groups[k].forEach(r => { if (r.due) dueList.push(r); });
        });
        groups.__due__ = dueList;
        Object.keys(groups).forEach(k => groups[k].sort((a, b) => b.c - a.c));
        this.result = {
          bookId: bookId,
          total: total,
          unique: freq.size,
          dueCount: dueCount,
          dueTokens: dueTokens,
          groups: groups,
          myOrder: myOrder
        };
        this.activeLevel = '__due__';
        this.render();
      } catch (err) {
        toast('透析失败：' + err.message);
      }
      UI.hideLoading();
    }, 60);
  },

  levelMeta(key) {
    if (key === '__due__') return { id: '__due__', name: '生词', color: '#f59e0b' };
    if (key === 'unknown') return { id: 'unknown', name: '未收录', color: '#94a3b8' };
    return LEVEL_MAP[key];
  },

  render() {
    const r = this.result;
    const box = $('#dialysisResult');
    if (!r || !box) return;
    const dueRate = r.unique ? Math.round(r.dueCount / r.unique * 100) : 0;
    const tokenRate = r.total ? ((r.dueTokens / r.total) * 100).toFixed(1) : '0';
    const bars = [];
    bars.push({ key: '__due__', count: r.dueCount, color: '#f59e0b' });
    LEVELS.forEach(l => bars.push({ key: l.id, count: (r.groups[l.id] || []).length, color: l.color }));
    bars.push({ key: 'unknown', count: (r.groups.unknown || []).length, color: '#94a3b8' });
    const maxCount = Math.max.apply(null, bars.map(b => b.count).concat([1]));

    const rows = bars.map(b => {
      const meta = this.levelMeta(b.key);
      const pct = (b.count / r.unique * 100).toFixed(1);
      return `<div class="level-row ${this.activeLevel === b.key ? 'on' : ''}" data-level="${b.key}">
        <span class="lname"><i class="dot" style="background:${b.color}"></i>${meta.name}</span>
        <span class="bar"><i style="width:${(b.count / maxCount * 100).toFixed(1)}%;background:${b.color}"></i></span>
        <span class="lcount">${b.count} · ${pct}%</span>
      </div>`;
    }).join('');

    const list = r.groups[this.activeLevel] || [];
    const listHtml = list.length ? list.slice(0, 400).map(rec => {
      const tr = rec.e && !rec.e.nf ? (rec.e.t || '').split('\n')[0] : '未收录';
      return `<div class="word-row" data-w="${esc(rec.w)}">
        <span class="ww">${esc(rec.w)}</span>
        <span class="wc">×${rec.c}</span>
        <span class="wt">${esc(tr)}</span>
      </div>`;
    }).join('') : '<div class="empty" style="padding:22px"><p class="muted">这一级别没有词</p></div>';

    const curMeta = this.levelMeta(this.activeLevel);
    box.innerHTML = `
      <div class="stat-grid">
        <div class="stat-card"><div class="num">${r.total}</div><div class="lbl">全书总词数</div></div>
        <div class="stat-card"><div class="num">${r.unique}</div><div class="lbl">不同单词数</div></div>
        <div class="stat-card"><div class="num">${r.dueCount}</div><div class="lbl">超出我的水平的词</div></div>
        <div class="stat-card"><div class="num">${dueRate}%</div><div class="lbl">词量生词率（按词频 ${tokenRate}%）</div></div>
      </div>
      <div class="card">
        <h3>词汇等级分布 <small>点击某一级别查看词表</small></h3>
        <div class="level-bars">${rows}</div>
        <h3>${curMeta.name}词表 <small>${list.length} 个 · 按出现次数排序，点击可加入生词本</small></h3>
        <div class="word-list">${listHtml}</div>
      </div>`;
  },

  bind() {
    const box = $('#dialysisResult');
    if (!box) return;
    box.addEventListener('click', e => {
      const lr = e.target.closest('.level-row');
      if (lr) {
        this.activeLevel = lr.dataset.level;
        this.render();
        return;
      }
      const wr = e.target.closest('.word-row');
      if (wr) {
        this.showWord(wr.dataset.w);
      }
    });
  },

  showWord(word) {
    const e = Dict.lookup(word);
    const saved = Vocab.has(word);
    const tagsHTML = ((e.tags) || []).map(t => {
      if (t === 'ox') return '<span class="tag ox">牛津核心</span>';
      const l = LEVEL_MAP[t];
      return l ? `<span class="tag lv-${l.id}">${l.name}</span>` : '';
    }).join('');
    UI.openModal('单词详情', `
      <div class="lk-top">
        <div style="flex:1;min-width:0">
          <div class="lk-word">${esc(e.w || word)}</div>
          ${e.p ? `<div class="lk-phon">/${esc(e.p)}/</div>` : ''}
        </div>
        <button class="icon-btn" onclick="NativeBridge.speak('${esc(word)}')">🔊</button>
      </div>
      <div class="lk-tags">${tagsHTML}</div>
      <div class="lk-trans">${e.nf ? '<span class="muted">词库未收录</span>' : formatTransHTML(e.t)}</div>
      <div class="row-gap">
        <button class="btn ${saved ? 'saved' : 'primary'}" id="dwAdd" onclick="Dialysis.addWord('${esc(word)}')" ${saved ? 'disabled' : ''}>${saved ? '★ 已在生词本' : '☆ 加入生词本'}</button>
      </div>
    `);
  },

  addWord(word) {
    const e = Dict.lookup(word);
    Vocab.add({
      w: word, p: e.p || '', t: e.t || '', lv: e.lv ? e.lv.id : '',
      sent: '', book: (App.books.find(b => b.id === (this.result && this.result.bookId)) || {}).title || ''
    });
    toast('已加入生词本');
    UI.closeModal();
    this.render();
  }
};

/* ------------------------------------------------------------
   书架 / 应用入口
   ------------------------------------------------------------ */
const App = {
  books: [],
  covers: {},

  refresh() {
    try {
      this.books = JSON.parse((NB && NB.listBooks()) || '[]');
    } catch (e) {
      this.books = [];
    }
    this.renderShelf();
    if (this.books.length === 0 && !LS.get('dlw_seeded', false) && NB) {
      LS.set('dlw_seeded', true);
      UI.showLoading('正在准备示例书…');
      NB.seedSamples();
    }
  },

  progressOf(b) {
    const p = LS.get('dlw_prog_' + b.id, null);
    if (!p) return 0;
    const total = Math.max(1, b.chapterCount || 1);
    return Math.min(100, Math.round(((p.ch || 0) + (p.ratio || 0)) / total * 100));
  },

  renderShelf() {
    const grid = $('#shelfGrid');
    const empty = $('#shelfEmpty');
    const summary = $('#shelfSummary');
    if (!grid) return;

    summary.innerHTML = `
      <div class="summary-chip"><b>${this.books.length}</b>本书</div>
      <div class="summary-chip"><b>${Vocab.items.length}</b>生词</div>
      <div class="summary-chip"><b>${Vocab.dueCount()}</b>待复习</div>
      <div class="summary-chip"><b>${Dict.ready ? Dict.total : '…'}</b>词条词库</div>`;

    if (this.books.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    grid.innerHTML = this.books.map(b => {
      const pct = this.progressOf(b);
      const isTxt = /\.txt$/i.test(b.title || '');
      let cover;
      if (b.hasCover) {
        if (!(b.id in this.covers)) {
          try { this.covers[b.id] = NB.getCover(b.id) || ''; } catch (e) { this.covers[b.id] = ''; }
        }
        const src = this.covers[b.id];
        cover = src ? `<img src="${src}" alt="">` : `<div class="ph">${esc(b.title)}</div>`;
      } else {
        cover = `<div class="ph">${esc(b.title)}</div>`;
      }
      return `<div class="book-card" data-id="${esc(b.id)}">
        <div class="book-cover">
          <span class="fmt">${isTxt ? 'TXT' : 'EPUB'}</span>
          ${cover}
          <div class="progress"><i style="width:${pct}%"></i></div>
          <button class="del" data-del="${esc(b.id)}" title="删除">✕</button>
        </div>
        <div class="book-info">
          <div class="book-title">${esc(b.title)}</div>
          <div class="book-author">${esc(b.author || '未知作者')}</div>
          <div class="book-meta">${b.chapterCount} 章 · 已读 ${pct}%</div>
        </div>
      </div>`;
    }).join('');
  },

  bind() {
    const grid = $('#shelfGrid');
    grid.addEventListener('click', e => {
      const del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        const id = del.dataset.del;
        const b = this.books.find(x => x.id === id);
        UI.confirm('删除《' + (b ? b.title : '') + '》？阅读进度也会一起清掉。', () => {
          if (NB) NB.deleteBook(id);
          LS.set('dlw_prog_' + id, null);
          localStorage.removeItem('dlw_prog_' + id);
          delete this.covers[id];
          this.refresh();
          toast('已删除');
        });
        return;
      }
      const card = e.target.closest('.book-card');
      if (card) Reader.open(card.dataset.id);
    });
  },

  importBook() {
    if (NB) NB.importBook();
    else toast('仅 App 内可用');
  }
};

/* ------------------------------------------------------------
   UI 辅助
   ------------------------------------------------------------ */
const UI = {
  currentView: 'shelf',

  switchView(name) {
    this.currentView = name;
    document.body.dataset.view = name;
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
    $$('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
    if (name === 'shelf') App.renderShelf();
    if (name === 'vocab') Vocab.render();
    if (name === 'dialysis') Dialysis.populate();
    if (name === 'settings') Settings.fill();
    syncBack();
  },

  bind() {
    $$('#tabbar button').forEach(b => {
      b.addEventListener('click', () => this.switchView(b.dataset.tab));
    });

    // 主题按钮（设置页 + 弹窗通用）
    document.addEventListener('click', e => {
      const t = e.target.closest('[data-theme]');
      if (t && t.tagName === 'BUTTON') {
        Settings.setTheme(t.dataset.theme);
      }
    });

    // 阅读手势：左右滑翻页 / 上滑退出本书 / 下滑加书签
    const sc = $('#readerScroll');
    if (sc) {
      let t0 = null;
      sc.addEventListener('touchstart', e => {
        if (!e.touches || e.touches.length !== 1) { t0 = null; return; }
        const t = e.touches[0];
        t0 = { x: t.clientX, y: t.clientY, time: Date.now() };
      }, { passive: true });
      sc.addEventListener('touchend', e => {
        if (!t0) return;
        const t = e.changedTouches && e.changedTouches[0];
        const s0 = t0;
        t0 = null;
        if (!t || UI.currentView !== 'reader') return;
        const dx = t.clientX - s0.x, dy = t.clientY - s0.y;
        const dt = Date.now() - s0.time;
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (ax > 45 && ax > ay * 1.2 && dt < 900) {
          if (dx < 0) Reader.nextPage(); else Reader.prevPage();
        } else if (ay > 70 && ay > ax * 1.2 && dt < 800) {
          if (dy < 0) Reader.swipeUpExit();
          else Reader.swipeDownBookmark();
        }
      }, { passive: true });
      sc.addEventListener('touchcancel', () => { t0 = null; }, { passive: true });
    }

    // 窗口尺寸变化（横竖屏 / 分屏 / 大屏平板）：重新分页并停留原进度
    let _rzT = null;
    window.addEventListener('resize', () => {
      clearTimeout(_rzT);
      _rzT = setTimeout(() => {
        if (UI.currentView === 'reader' && Reader.meta) {
          const ratio = Reader.currentRatio();
          Reader.layoutPages();
          Reader.goPage(Math.round(((Reader.totalPages || 1) - 1) * ratio), false);
        }
      }, 180);
    });

    // 正文点词（先处理书内链接：目录/脚注等，全部由 JS 接管，禁止 WebView 直接跳转）
    const body = $('#readerBody');
    if (body) body.addEventListener('click', e => {
      const a = e.target.closest('a');
      if (a) {
        const href = a.getAttribute('href');
        e.preventDefault();
        if (href) Reader.followLink(href);
        return;
      }
      const sp = e.target.closest('.w');
      if (!sp) return;
      Lookup.open(sp.dataset.w, sp);
    });
  },

  openModal(title, html) {
    $('#modalTitle').textContent = title || '';
    $('#modalBody').innerHTML = html || '';
    $('#modal').classList.remove('hidden');
    syncBack();
  },

  closeModal() {
    $('#modal').classList.add('hidden');
    syncBack();
  },

  confirm(msg, onOk) {
    this.openModal('提示', `
      <p style="font-size:15px;line-height:1.6;margin:0 0 16px">${esc(msg)}</p>
      <div class="row-gap" style="justify-content:flex-end">
        <button class="btn" onclick="UI.closeModal()">取消</button>
        <button class="btn primary" id="confirmOk">确定</button>
      </div>`);
    const ok = $('#confirmOk');
    if (ok) ok.onclick = () => { UI.closeModal(); onOk && onOk(); };
  },

  showLoading(text) {
    $('#loadingText').textContent = text || '处理中…';
    $('#loading').classList.remove('hidden');
  },

  hideLoading() {
    $('#loading').classList.add('hidden');
  }
};

/* ------------------------------------------------------------
   全局回调（原生调用）
   ------------------------------------------------------------ */
window.__onImportResult = function (res) {
  UI.hideLoading();
  if (res && res.id) {
    toast('导入成功：' + (res.title || ''));
    App.refresh();
  } else if (res) {
    toast('导入失败：' + res);
  }
};

window.__onSamplesReady = function () {
  UI.hideLoading();
  App.refresh();
};

// 同步告知原生层：当前是否有页内状态可回退（原生据此决定拦截还是直接退出 App）
function syncBack() {
  if (!NB || !NB.setBackHandled) return;
  let handled = false;
  try {
    handled = !$('#modal').classList.contains('hidden')
      || (window.innerWidth < 1000 && !!Lookup.cur && $('#lookupPanel').classList.contains('open'))
      || UI.currentView !== 'shelf';
  } catch (e) {}
  try { NB.setBackHandled(!!handled); } catch (e) {}
}

window.__onBack = function () {
  let handled = true;
  if (!$('#modal').classList.contains('hidden')) { UI.closeModal(); }
  else if (window.innerWidth < 1000 && Lookup.cur && $('#lookupPanel').classList.contains('open')) { Lookup.close(); }
  else if (UI.currentView === 'reader') { UI.switchView('shelf'); }
  else if (UI.currentView !== 'shelf') { UI.switchView('shelf'); }
  else handled = false;
  syncBack();
  return handled;
};

/* ------------------------------------------------------------
   启动
   ------------------------------------------------------------ */
window.addEventListener('load', function () {
  Settings.load();
  Settings.apply();
  Vocab.load();
  Settings.fill();
  Vocab.bind();
  Dialysis.bind();
  App.bind();
  UI.bind();
  App.refresh();
  syncBack();
  Dict.load().then(() => {
    Settings.fillDictInfo();
    if (UI.currentView === 'shelf') App.renderShelf();
    // 词库就绪后，如果已经在阅读页，重新着色
    if (UI.currentView === 'reader' && Reader.meta) Reader.reRender();
  });
});