const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { buildSync } = require('esbuild');
const { fixture, flush, createDocument } = require('./ui-fixture.cjs');

// The same shape in both languages: keys, array lengths and function arity.
function shape(value) {
  if (typeof value === 'function') return `function/${value.length}`;
  if (Array.isArray(value)) return value.map(shape);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, shape(value[key])]));
  return typeof value;
}
function strings(value, at = 'STRINGS') {
  if (typeof value === 'string') return [[at, value]];
  if (Array.isArray(value)) return value.flatMap((item, index) => strings(item, `${at}[${index}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => strings(item, `${at}.${key}`));
  return [];
}

test('the strings table has the same keys in English and Chinese, with no empty text', async () => {
  const { STRINGS } = await import('../src/i18n.js');
  assert.deepEqual(Object.keys(STRINGS).sort(), ['en', 'zh']);
  assert.deepEqual(shape(STRINGS.zh), shape(STRINGS.en));
  for (const [at, text] of [...strings(STRINGS.en, 'en'), ...strings(STRINGS.zh, 'zh')]) assert.ok(text.trim(), `${at} is empty`);
});

test('setLanguage switches labels, formatting and backend messages, and English stays the source text', async () => {
  const { setLanguage, language, onLanguage, t, locale, translateMessage } = await import('../src/i18n.js');
  const seen = [];
  const off = onLanguage(value => seen.push(value));
  try {
    setLanguage('zh');
    assert.equal(language(), 'zh');
    assert.equal(t().generate, '生成');
    assert.equal(t().ratings[0], '重来');
    assert.equal(t().states.relearning, '重学中');
    assert.equal(t().cardsRemaining(2), '还剩 2 张卡片');
    assert.equal(locale(), 'zh-CN');
    assert.equal(translateMessage('Deck not found.'), '找不到这个牌组。');
    assert.equal(translateMessage('Deck name must not be blank.'), '牌组名称不能为空。');
    assert.equal(translateMessage('Worker did not return a result (timeout). Check Background agents for details.'), '后台任务没有返回结果（timeout）。详情见后台任务。');
    assert.equal(translateMessage('Something only the host says.'), 'Something only the host says.');
    setLanguage('fr'); // anything unsupported is English
    assert.equal(language(), 'en');
    assert.equal(t().generate, 'Generate');
    assert.equal(t().ratings[0], 'Again');
    assert.equal(locale(), undefined);
    assert.equal(translateMessage('Deck not found.'), 'Deck not found.');
    setLanguage('en');
    assert.deepEqual(seen, ['zh', 'en'], 'listeners hear real changes only');
  } finally { off(); setLanguage('en'); }
});

const source = buildSync({ entryPoints: [path.join(__dirname, '../src/main.js')], bundle: true, platform: 'browser', format: 'esm', write: false }).outputFiles[0].text;
const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');

test('the library opens in ctx.language and re-renders in place when the language changes', async () => {
  const document = createDocument();
  const { activate } = await import(moduleUrl);
  const h = fixture(document), languageListeners = new Set();
  let refreshes = 0;
  h.ctx.language = 'zh';
  h.ctx.onLanguageChange = listener => { languageListeners.add(listener); return () => languageListeners.delete(listener); };
  h.ctx.refreshActions = () => { refreshes++; };
  activate(h.ctx); h.mount(); await flush();
  const labels = () => [...h.app.querySelectorAll('button')].map(button => button.getAttribute('aria-label') || button.textContent);
  const action = h.registrations.find(item => item.id === 'open');
  try {
    assert.ok(labels().includes('生成'));
    assert.ok(labels().includes('新建牌组'));
    assert.ok(labels().includes('复习'), 'deck rows are labelled too');
    assert.ok(h.app.textContent.includes('间隔重复'));
    assert.equal(action.name, '闪卡');
    for (const listener of languageListeners) listener('en');
    await flush();
    assert.ok(labels().includes('Generate'));
    assert.ok(labels().includes('Create deck'));
    assert.ok(labels().includes('Review'));
    assert.equal(labels().some(label => /[一-鿿]/.test(label)), false, 'no Chinese button is left behind');
    assert.ok(h.app.textContent.includes('Spaced repetition'));
    assert.equal(action.name, 'Flashcards');
    assert.equal(refreshes, 1, 'the host re-reads the action and view names');
  } finally { h.dispose(); }
});
