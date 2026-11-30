// 古诗装置面板：白话 → 逐词挑选古语 → 成文 → 送到画面。
// 引擎与词表原样取自寄怀（public/poem-device/），这里只负责界面。
import { uid } from './uid.js';

const EXAMPLES = ['今天我很累，只想一个人安静地待着。', '我想你，但不想回家。', '风吹过窗户，我想起了小时候。', '夜深了，城市的灯还亮着。'];
const AUX = /^(了|着|过)$/u;
const PARTICLES = new Set(['呢', '吗', '吧', '啊', '嘛', '呗', '哟', '呀']);
const STORE = 'artforge-poem-user-lexicon';

export async function mountPoemDevice(root, { onInsert }) {
  root.innerHTML = `
    <div class="poem-device">
      <div class="pd-head"><b>古诗装置</b><span>白话入海，古语浮现。字可换，意不移。</span></div>
      <label class="pd-label" for="pd-input">写下白话</label>
      <textarea id="pd-input" rows="3" maxlength="1200" placeholder="用平常的话说一句，装置会为每个词找出古语的候选，由你来挑。"></textarea>
      <div class="pd-examples">${EXAMPLES.map(e => `<button type="button" class="chip">${e}</button>`).join('')}</div>
      <div class="pd-row"><button type="button" class="btn primary" id="pd-run">换字</button><span class="pd-status" id="pd-status">词表载入中…</span></div>
      <div class="pd-result">
        <label class="pd-label" for="pd-out">成文（可直接改字）</label>
        <textarea id="pd-out" rows="4" placeholder="选完字，这里会是你的句子。"></textarea>
        <div class="pd-row end"><button type="button" class="btn" id="pd-copy">复制</button><button type="button" data-foil="light" data-tilt class="btn primary" id="pd-insert" disabled>放到画面上</button></div>
      </div>
      <details class="pd-abstract">
        <summary>抽象词 · 点一下接到成文里</summary>
        <div class="pd-abstract-list" id="pd-abstract-list"></div>
      </details>
      <div class="pd-map" id="pd-map" hidden></div>
      <div class="pd-detail" id="pd-detail" hidden>
        <div class="pd-detail-head"><span class="pd-source" id="pd-source"></span>
          <div class="pd-actions"><button type="button" class="btn small" id="pd-keep">保留原字</button><button type="button" class="btn small" id="pd-delete">删去此字</button></div></div>
        <div class="pd-cards" id="pd-cards"></div>
        <div class="pd-custom"><input id="pd-custom" maxlength="12" placeholder="有更好的字？自己写一个"><button type="button" class="btn small" id="pd-use">用这个词</button><button type="button" class="btn small" id="pd-remember">用并记住</button></div>
      </div>
    </div>`;
  // 引擎原样放在 public/poem-device/，按运行时地址加载，不经打包器改写。
  // 子路径部署（GitHub Pages /artforge/）下也必须走 BASE_URL，不能写死成根路径。
  const BASE = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : import.meta.env.BASE_URL + '/';
  const $ = id => root.querySelector('#' + id);
  const input = $('pd-input'), map = $('pd-map'), detail = $('pd-detail'), cards = $('pd-cards'), out = $('pd-out'), status = $('pd-status');

  let analyzeText, composeTokens;
  try {
    ({ analyzeText, composeTokens } = await import(/* @vite-ignore */ `${BASE}poem-device/search.js`));
  } catch (error) {
    console.error(error);
    status.textContent = '词表引擎未能载入，请刷新重试';
    return null;
  }

  let lexicon = [], translation = null, activeId = null;
  const loadUser = () => { try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch { return []; } };
  const saveUser = list => localStorage.setItem(STORE, JSON.stringify(list));
  try {
    const [a, b, c] = await Promise.all([
      fetch(`${BASE}poem-device/data/lexicon.json`).then(r => { if (!r.ok) throw new Error('lexicon ' + r.status); return r.json(); }),
      fetch(`${BASE}poem-device/data/lexicon-wiktionary.json`).then(r => { if (!r.ok) throw new Error('wiktionary ' + r.status); return r.json(); }),
      fetch(`${BASE}poem-device/data/abstract.json`).then(r => r.ok ? r.json() : Promise.reject(new Error('abstract ' + r.status))).catch(() => []),
    ]);
    lexicon = [...a, ...b.entries];
    // 词条不许重名，重名会让引擎拒绝整张词表：补充词库只收没被占用过的别名。
    const known = new Set(lexicon.flatMap(e => e.aliases));
    const addEntry = entry => {
      const aliases = entry.aliases.filter(x => !known.has(x));
      if (!aliases.length) return;
      aliases.forEach(x => known.add(x));
      lexicon.push({ ...entry, aliases });
    };
    c.forEach(addEntry);
    for (const entry of loadUser()) addEntry(entry);
    status.textContent = `${lexicon.length} 组词义对应 · 只在本机运行`;
  } catch (error) {
    status.textContent = '词表未能载入，可直接在下面写文字';
    console.error(error);
    return null;
  }

  const chosen = token => token.candidates.find(c => c.id === token.selectedId);
  const liveTokens = () => translation ? translation.tokens.filter(t => !t.deleted) : [];

  function renderMap() {
    if (!translation) { map.hidden = true; detail.hidden = true; return; }
    map.hidden = false;
    map.replaceChildren(...translation.tokens.map(token => {
      if (token.type === 'punctuation') { const s = document.createElement('span'); s.className = 'pd-punc'; s.textContent = token.source; return s; }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `pd-token${token.id === activeId ? ' active' : ''}${chosen(token) ? ' replaced' : ''}${token.type === 'unmatched' ? ' unmatched' : ''}${token.deleted ? ' deleted' : ''}`;
      const sel = chosen(token);
      b.innerHTML = `<span>${escapeHtml(token.source)}</span><small>${token.deleted ? '已删 · 点此恢复' : sel ? sel.text : token.candidates.length ? `${token.candidates.length} 种字词` : AUX.test(token.source) ? '助词' : PARTICLES.has(token.source) ? '语气' : '保留 / 自写'}</small>`;
      b.addEventListener('click', () => { activeId = token.id; renderMap(); renderDetail(); });
      return b;
    }));
  }

  function renderDetail() {
    const token = translation.tokens.find(t => t.id === activeId && t.type !== 'punctuation');
    detail.hidden = !token;
    if (!token) { syncOut(); return; }
    $('pd-source').textContent = token.source;
    $('pd-keep').classList.toggle('on', !token.selectedId && !token.deleted);
    $('pd-delete').textContent = token.deleted ? '恢复此字' : '删去此字';
    $('pd-delete').classList.toggle('on', Boolean(token.deleted));
    cards.replaceChildren(...token.candidates.map(candidate => {
      const selected = token.selectedId === candidate.id;
      const card = document.createElement('article');
      card.className = 'pd-card' + (selected ? ' is-selected' : '');
      card.innerHTML = `<button type="button" class="pd-choice"><div class="pd-card-top"><strong>${escapeHtml(candidate.text)}</strong><span>${selected ? '已选用' : candidate.text === token.source ? '同形 · 可保留' : '选用 ↗'}</span></div>
        <p class="pd-meaning">${escapeHtml(candidate.meaning)}</p><p class="pd-usage">${escapeHtml(candidate.note || '请结合上下文选择，并自行调整句法。')}</p></button>`;
      if (candidate.dictionarySource) {
        const p = document.createElement('p'); p.className = 'pd-attr';
        const a = document.createElement('a'); a.textContent = `词义来源 · 维基词典「${candidate.dictionarySource.word}」 ↗`;
        a.href = candidate.dictionarySource.sourceUrl; a.target = '_blank'; a.rel = 'noopener noreferrer';
        p.append(a); card.append(p);
      }
      card.querySelector('button').addEventListener('click', () => { delete token.deleted; token.selectedId = candidate.id; renderMap(); renderDetail(); });
      return card;
    }));
    if (!token.candidates.length) {
      const empty = document.createElement('div');
      empty.className = 'pd-empty';
      const aux = AUX.test(token.source), particle = PARTICLES.has(token.source);
      empty.innerHTML = `<h4>${aux ? '这个助词，要连着句子看。' : particle ? '这个语气词，要连着整句看。' : '这个词，先留在原处。'}</h4><p>${aux ? '了、着、过可能表示完成、持续、经历或语气，不能一律删掉或硬换成矣。先保留原意，再在成文里调整。' : particle ? '吗、呢、吧、啊要由整句决定。古文可用乎、耶、欤、哉，但要移到句末重排，不能原位硬换。' : '本机词义表尚未收录，不能据此猜成另一层意思。可以保留，或在下方自写一个古语表达。'}</p>`;
      cards.append(empty);
    }
    $('pd-custom').value = '';
    syncOut();
  }

  function syncOut() {
    const text = translation ? composeTokens(translation.tokens).trim() : '';
    if (text && !out.dataset.edited) out.value = text;
    $('pd-insert').disabled = !out.value.trim();
  }

  const ABSTRACT_WORDS = ['太虚', '流光', '孤绝', '残响', '霓虹', '钢铁之林', '寂静', '废墟', '星尘', '暗涌', '空城', '余烬', '虚无', '长夜', '微光', '回声', '旧忆', '荒原', '沉溺', '失重', '无声', '明灭', '寒星', '冷月'];
  const abstractBox = $('pd-abstract-list');
  abstractBox.replaceChildren(...ABSTRACT_WORDS.map(word => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pd-word'; b.textContent = word;
    b.addEventListener('click', () => {
      const t = out.value;
      const sep = t && !/[\s，。！？]$/.test(t) ? '，' : '';
      out.value = t + sep + word;
      out.dataset.edited = '1';
      $('pd-insert').disabled = !out.value.trim();
    });
    return b;
  }));
  const escapeHtml = s => s.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  root.querySelector('.pd-examples').addEventListener('click', e => { if (e.target.classList.contains('chip')) { input.value = e.target.textContent; run(); } });
  $('pd-run').addEventListener('click', run);
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run(); });
  function run() {
    const q = input.value.trim();
    if (!q) { status.textContent = '先写下你的白话。'; return; }
    translation = analyzeText(q, lexicon, translation);
    activeId = translation.tokens.find(t => t.type === 'word')?.id || translation.tokens.find(t => t.type === 'unmatched')?.id;
    out.dataset.edited = '';
    status.textContent = translation.matchedCount ? `${translation.matchedCount} 个片段有古语可选 · ${translation.unmatchedCount} 个待收录` : '这些片段暂未收录对应词';
    renderMap(); renderDetail();
    // 手机上面板矮，换完字把成文带进视野；桌面保留词块可见。
    if (matchMedia('(max-width: 640px)').matches) root.querySelector('.pd-result')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  $('pd-keep').addEventListener('click', () => { const t = translation.tokens.find(t => t.id === activeId); if (t) { delete t.deleted; t.selectedId = null; renderMap(); renderDetail(); } });
  $('pd-delete').addEventListener('click', () => { const t = translation.tokens.find(t => t.id === activeId); if (t) { if (t.deleted) delete t.deleted; else t.deleted = true; renderMap(); renderDetail(); } });
  const applyCustom = remember => {
    const t = translation.tokens.find(t => t.id === activeId), text = $('pd-custom').value.trim();
    if (!t || !/^\p{Script=Han}{1,6}$/u.test(text)) { status.textContent = '词库只收一至六个汉字。'; return; }
    const candidate = { id: `custom-${uid()}`, text, meaning: `自行替换「${t.source}」`, note: '自写表达，不附会古籍出处。', custom: true, evidence: [] };
    t.candidates = t.candidates.filter(c => !c.custom).concat(candidate);
    delete t.deleted; t.selectedId = candidate.id;
    if (remember && !lexicon.some(e => e.aliases.includes(t.source))) {
      const entry = { id: `user-${uid()}`, aliases: [t.source], candidates: [{ text, meaning: '你为本机补充的对应；请按语境判断。', note: '本机自建词条，不附会古籍出处。', attestations: [] }] };
      lexicon.push(entry); saveUser(loadUser().concat(entry));
    }
    renderMap(); renderDetail();
  };
  $('pd-use').addEventListener('click', () => applyCustom(false));
  $('pd-remember').addEventListener('click', () => applyCustom(true));
  out.addEventListener('input', () => { out.dataset.edited = '1'; syncOut(); });
  $('pd-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(out.value); status.textContent = '已复制'; } catch { status.textContent = '复制失败，请手动选择复制'; } });
  $('pd-insert').addEventListener('click', () => { if (out.value.trim()) onInsert(out.value.trim()); });
  return { getText: () => out.value.trim() };
}
