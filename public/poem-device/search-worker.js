import { analyzeText, createLexicon } from './search.js';

let lexicon = null;
let rawLexicon = [];
let poems = [];

function activate(entries) {
  const next = createLexicon(entries, poems);
  lexicon = next;
  rawLexicon = entries;
  const words = [...new Set(next.flatMap((entry) => entry.candidates.map(({ text }) => text)))];
  self.postMessage({ type: 'ready', count: next.length, words });
  return next.length;
}

self.addEventListener('message', ({ data }) => {
  try {
    if (data?.type === 'init') {
      // 重新初始化失败时不继续使用上一份词表。
      lexicon = null;
      if (!Array.isArray(data.poems) || !Array.isArray(data.lexicon)) {
        throw new TypeError('init 须提供 poems 与 lexicon 数组');
      }
      poems = data.poems;
      activate(data.lexicon);
    } else if (data?.type === 'search') {
      if (lexicon === null) throw new Error('词表尚未初始化');
      self.postMessage({ type: 'result', id: data.id, result: analyzeText(data.query, lexicon, data.previous) });
    } else if (data?.type === 'add') {
      if (lexicon === null) throw new Error('词表尚未初始化');
      const count = activate([...rawLexicon, data.entry]);
      self.postMessage({ type: 'result', id: data.id, result: { count } });
    } else if (data?.type === 'remove') {
      if (lexicon === null) throw new Error('词表尚未初始化');
      const count = activate(rawLexicon.filter(entry => entry.id !== data.entryId));
      self.postMessage({ type: 'result', id: data.id, result: { count } });
    }
  } catch (error) {
    self.postMessage({ type: 'error', id: data?.id, message: error.message });
  }
});
