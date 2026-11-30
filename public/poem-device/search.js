// 白话片段 → 供人挑选的古语词义。没有情绪检索、语义模型或自动整句改写。
const INDEXES = new WeakMap();
const WORD = /^[\p{L}\p{N}\p{M}]+$/u;
const SEPARATOR = /^[\p{P}\s]+$/u;
const HAN_PHRASE = /^\p{Script=Han}{1,6}$/u;
const AUTHOR_NOTE = '释义与说明为本项目编写，非字典引文。';
const NO_EVIDENCE = '无收录用例：当前语料尚未核验此义项，不代表古籍未见。';

function requiredText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label}须为非空字符串`);
  return value;
}

// attestations 是词表作者逐义项选择的定位线索，不是从全文搜到同字便当作佐证。
// 不归一化、拼接、补字或借用其他网站的 URL；失配即不收录。
function collectEvidence(candidate, corpus) {
  const found = [];
  for (const ref of candidate.attestations ?? []) {
    if (!ref || typeof ref.quote !== 'string' || !ref.quote.includes(candidate.text)
      || ref.quote.length <= candidate.text.length || (!ref.poemId && !ref.title)) continue;
    const sources = ref.poemId ? corpus.ids.get(ref.poemId) : corpus.titles.get(ref.title);
    for (const poem of sources ?? []) {
      if ((ref.title && ref.title !== poem.title) || (ref.author && ref.author !== poem.author)) continue;
      if (!poem.paragraphs.some((paragraph) => typeof paragraph === 'string' && paragraph.includes(ref.quote))) continue;
      if (found.some((item) => item.poem.id === poem.id && item.quote === ref.quote)) continue;
      found.push({ poem, quote: ref.quote });
    }
  }
  return found.sort((a, b) => Number(b.poem.kind === '文') - Number(a.poem.kind === '文'))
    .slice(0, 3).map(({ poem, quote }) => Object.freeze({
      poemId: poem.id, title: poem.title, author: poem.author, quote, sourceUrl: poem.sourceUrl,
    }));
}

export function createLexicon(rawEntries, poems = []) {
  if (!Array.isArray(rawEntries) || !Array.isArray(poems)) throw new TypeError('词表与语料须为数组');
  const corpus = { ids: new Map(), titles: new Map() };
  for (const poem of poems) {
    if (!poem || typeof poem.id !== 'string' || typeof poem.title !== 'string'
      || typeof poem.author !== 'string' || typeof poem.sourceUrl !== 'string'
      || !poem.sourceUrl || !Array.isArray(poem.paragraphs)) continue;
    for (const [map, key] of [[corpus.ids, poem.id], [corpus.titles, poem.title]]) {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(poem);
    }
  }
  const ids = new Set();
  const candidateIds = new Set();
  const aliases = new Set();
  const entries = rawEntries.map((entry) => {
    const id = requiredText(entry?.id, '词条 id');
    if (ids.has(id)) throw new TypeError(`重复词条 id：${id}`);
    ids.add(id);
    if (!Array.isArray(entry.aliases) || !entry.aliases.length
      || !Array.isArray(entry.candidates) || !entry.candidates.length) {
      throw new TypeError(`词条 ${id} 缺少 aliases 或 candidates`);
    }
    const surfaces = [...new Set(entry.aliases)].map((alias) => {
      requiredText(alias, '白话词');
      if (!WORD.test(alias)) throw new TypeError(`白话词不得包含标点或空白：${alias}`);
      if (aliases.has(alias)) throw new TypeError(`重复白话词：${alias}；请将歧义候选放在同一词条`);
      aliases.add(alias);
      return alias;
    });
    const candidates = entry.candidates.map((candidate, index) => {
      const text = requiredText(candidate?.text, '候选词');
      if (!HAN_PHRASE.test(text)) throw new TypeError(`候选须为一至六字的词或短语：${text}`);
      const meaning = requiredText(candidate.meaning, '候选释义');
      if (candidate.note != null && typeof candidate.note !== 'string') throw new TypeError('候选说明须为字符串');
      if (candidate.attestations != null && !Array.isArray(candidate.attestations)) throw new TypeError('用例线索须为数组');
      const candidateId = candidate.id == null ? `${id}:${index}` : requiredText(candidate.id, '候选 id');
      if (candidateIds.has(candidateId)) throw new TypeError(`重复候选 id：${candidateId}`);
      candidateIds.add(candidateId);
      const evidence = Object.freeze(collectEvidence(candidate, corpus));
      let dictionarySource;
      if (candidate.dictionarySource) {
        const source = candidate.dictionarySource;
        const word = requiredText(source.word, '词典词目');
        const url = new URL(source.sourceUrl);
        if (url.protocol !== 'https:' || url.hostname !== 'zh.wiktionary.org'
          || decodeURIComponent(url.pathname) !== `/wiki/${word}` || url.search || url.hash
          || source.license !== 'CC-BY-SA-4.0'
          || source.licenseUrl !== 'https://creativecommons.org/licenses/by-sa/4.0/') throw new TypeError('词典署名或许可无效');
        dictionarySource = Object.freeze({ word, sourceUrl: url.href, license: source.license, licenseUrl: source.licenseUrl });
      }
      const attribution = dictionarySource ? '释义改编自中文维基词典，经 Kaikki 提取，按 CC BY-SA 4.0 共享；用法限制经人工整理。' : AUTHOR_NOTE;
      const note = [candidate.note, attribution, evidence.length || !corpus.ids.size ? '' : NO_EVIDENCE].filter(Boolean).join(' ');
      return Object.freeze({ id: candidateId, text, meaning, note, evidence, ...(dictionarySource ? { dictionarySource } : {}) });
    });
    return Object.freeze({ id, aliases: Object.freeze(surfaces), candidates: Object.freeze(candidates) });
  });
  const index = new Map();
  for (const entry of entries) {
    for (const alias of entry.aliases) {
      const first = String.fromCodePoint(alias.codePointAt(0));
      if (!index.has(first)) index.set(first, []);
      index.get(first).push({ alias, candidates: entry.candidates });
    }
  }
  for (const matches of index.values()) matches.sort((a, b) => b.alias.length - a.alias.length);
  Object.freeze(entries);
  INDEXES.set(entries, index);
  return entries;
}

// 只拆语法白名单；不能凭单字词表拆开「工厂」「感情」等完整词。
function grammaticalParts(segment) {
  const pair = segment.match(/^(我们|你们|他们|她们|我|你|他|她|它|您)(不是|没有|不能|不敢|不想|还是|想|要|愿|累|怕|爱|去|来|看|听|说|走|能|会|在|是|不|有|没)$/u)
    ?? segment.match(/^(只|不|也|还|就|都|很|更|最)(没有|不是|不能|不会|不想|想|要|愿|累|怕|爱|去|来|看|听|说|走|不|有|没)$/u)
    ?? segment.match(/^(想)(你|他|她|它|您)$/u)
    ?? segment.match(/^(想|要|愿)(去|来|看|听|说|走|吃|喝|睡|坐|站|哭|笑|做|写|读|买|卖)$/u)
    ?? segment.match(/^(起|待|看|听|说|走|来|去|吃|喝|睡|坐|站|哭|笑|吹|忘|陪|做|写|读|买|卖)(了|着|过|的)$/u)
    ?? segment.match(/^(中|内|外|上|下|前|后|里|旁)(的)$/u)
    ?? segment.match(/^(终究)(是)$/u);
  return pair ? pair.slice(1).flatMap(grammaticalParts) : [segment];
}

function wordSpans(query) {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    // 无原生分词器时宁可少匹配：只认完整连续片段，绝不退化为逐字猜测。
    return [...query.matchAll(/[\p{P}\s]+|[^\p{P}\s]+/gu)].map((match) => ({
      source: match[0], start: match.index, end: match.index + match[0].length,
    }));
  }
  const spans = [];
  for (const item of new Intl.Segmenter('zh-CN', { granularity: 'word' }).segment(query)) {
    let start = item.index;
    for (const source of grammaticalParts(item.segment)) {
      spans.push({ source, start, end: start + source.length });
      start += source.length;
    }
  }
  return spans;
}

export function analyzeText(query, lexicon = [], previous = null) {
  if (typeof query !== 'string') throw new TypeError('query 须为字符串');
  const entries = INDEXES.has(lexicon) ? lexicon : createLexicon(lexicon);
  const index = INDEXES.get(entries);
  const preserved = previous?.query === query ? previous.tokens.filter(token =>
    token.type !== 'punctuation' && query.slice(token.start, token.end) === token.source
    && (token.deleted || token.candidates.some(candidate => candidate.custom || candidate.id === token.selectedId))) : [];
  const boundaries = [...new Set(preserved.flatMap(token => [token.start, token.end]))].sort((a, b) => a - b);
  const priorByStart = new Map(preserved.map(token => [token.start, token]));
  const spans = wordSpans(query).flatMap(span => {
    const cuts = [span.start, ...boundaries.filter(value => value > span.start && value < span.end), span.end];
    return cuts.slice(0, -1).map((start, i) => ({ start, end: cuts[i + 1] }));
  });
  const ends = new Map(spans.map((span, i) => [span.end, i]));
  const tokens = [];
  let matchedCount = 0;
  let unmatchedCount = 0;
  for (let i = 0; i < spans.length; i += 1) {
    const span = spans[i];
    const prior = priorByStart.get(span.start);
    const first = String.fromCodePoint(query.codePointAt(span.start));
    // 新增长词不能吞掉用户已选或自写片段，未操作的部分仍可重新分词。
    const match = (index.get(first) ?? []).find(({ alias }) => prior ? alias === prior.source
      : query.startsWith(alias, span.start) && ends.has(span.start + alias.length)
        && !boundaries.some(value => value > span.start && value < span.start + alias.length));
    const end = prior?.end ?? (match ? span.start + match.alias.length : span.end);
    const source = query.slice(span.start, end);
    const type = match ? 'word' : prior?.type ?? (SEPARATOR.test(source) ? 'punctuation' : 'unmatched');
    const candidates = match ? structuredClone(match.candidates) : [];
    for (const candidate of prior?.candidates ?? []) {
      if ((candidate.custom || candidate.id === prior.selectedId) && !candidates.some(item => item.id === candidate.id)) {
        candidates.push(structuredClone(candidate));
      }
    }
    const selectedId = candidates.some(candidate => candidate.id === prior?.selectedId) ? prior.selectedId : null;
    const token = { id: `t-${span.start}-${end}`, start: span.start, end, source, type, candidates, selectedId };
    if (prior?.deleted) token.deleted = true;
    tokens.push(token);
    if (type === 'word') matchedCount += 1;
    if (type === 'unmatched') unmatchedCount += 1;
    i = ends.get(end);
  }
  return { query, tokens, matchedCount, unmatchedCount, entryCount: entries.length };
}

export function composeTokens(tokens) {
  return tokens.map((token) => {
    if (token.deleted) return '';
    if (token.type === 'punctuation' || token.selectedId == null) return token.source;
    const chosen = token.candidates.find((candidate) => candidate.id === token.selectedId);
    if (token.type === 'unmatched' && !chosen?.custom) return token.source;
    return chosen && typeof chosen.text === 'string' && chosen.text.length ? chosen.text : token.source;
  }).join('');
}
