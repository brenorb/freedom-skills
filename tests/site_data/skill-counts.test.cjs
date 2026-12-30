const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = resolve(__dirname, '../..');
const sharedScript = readFileSync(resolve(root, 'site/site.js'), 'utf8');
const skillScript = readFileSync(resolve(root, 'site/skill-page.js'), 'utf8');
const entryScript = readFileSync(resolve(root, 'site/entry-page.js'), 'utf8');
const catalog = JSON.parse(readFileSync(resolve(root, 'site/content/skills.json'), 'utf8'));

function element() {
  const attributes = {};
  return {
    textContent: '', innerHTML: '', style: {},
    setAttribute(key, value) { attributes[key] = value; },
    getAttribute(key) { return attributes[key] ?? null; },
    classList: { add() {}, remove() {} },
  };
}

function display(html, count, search, entries, hash = '') {
  const pattern = /<span data-skill-count>(.*?)<\/span>/gs;
  const counters = [...html.matchAll(pattern)].map(element);
  const skillRoot = element(), entryRoot = element();
  const results = element(), status = element(), finderEvents = {};
  const finder = entries && { value: '', closest() { return null; },
    addEventListener(name, handler) { finderEvents[name] = handler; } };
  const document = {
    title: '', documentElement: element(), body: { appendChild() {} },
    querySelectorAll(selector) { return selector === '[data-skill-count]' ? counters : []; },
    querySelector() { return element(); },
    getElementById(id) {
      if (id === 'skill-root' && search !== undefined) return skillRoot;
      if (id === 'entry-root' && entries) return entryRoot;
      if (id === 'hook-key-redactor' && search === undefined) return element();
      return { q: finder, results, 'q-status': status }[id] || null;
    },
    addEventListener() {}, createElement: element,
  };
  const window = {
    matchMedia() { return { matches: false, addEventListener() {} }; },
    FREEDOM_SKILLS: count === undefined ? undefined : {
      ...entries,
      categories: [{ id: 'tools', name: 'Tools' }],
      skills: Array.from({ length: count }, (_, i) => ({
        slug: 'skill-' + i, name: 'Skill ' + i, category: 'tools',
        tagline: 'A skill', summary: 'An example skill', example_prompt: 'Do a task',
        tool: 'tool', upstream: 'https://example.com/tool',
      })),
    },
  };
  const location = { search, hash, replace(url) { this.redirect = url; } };
  const context = vm.createContext({ window, document, location, URLSearchParams, setTimeout, clearTimeout });
  vm.runInContext(sharedScript, context, { filename: 'site.js' });
  if (search !== undefined) vm.runInContext(entries ? entryScript : skillScript, context);
  let i = 0;
  return { document, skillRoot, entryRoot, counters, location, html: html.replace(pattern, () => counters[i++].textContent),
    find(query) { finder.value = query; finderEvents.input(); return { results, status }; } };
}

for (const count of [2, 19, 38]) {
  test(`home and about display the loaded catalog total (${count})`, () => {
    for (const page of ['index.html', 'about.html']) {
      const result = display(readFileSync(resolve(root, 'site', page), 'utf8'), count);
      assert.ok(result.counters.length >= 2, `${page} should use shared count elements`);
      assert.ok(result.counters.every(counter => counter.textContent === count));
      assert.ok(result.html.includes(`Install all ${count} skills`));
    }
  });

  test(`picker title and copy display the catalog total (${count})`, () => {
    for (const search of ['', '?s=unknown']) {
      const result = display('', count, search);
      assert.equal(result.document.title, `All ${count} skills — Freedom Skills`);
      assert.ok(result.skillRoot.innerHTML.includes(`Every one of the ${count} has its own page`));
    }
  });

  test(`skill breadcrumb and install label display the catalog total (${count})`, () => {
    const result = display('', count, '?s=skill-0');
    assert.ok(result.skillRoot.innerHTML.includes(`01 of ${count}</p>`));
    assert.ok(result.skillRoot.innerHTML.includes(`All ${count} skills</p>`));
  });
}

test('missing catalog keeps readable copy without a stale total', () => {
  const result = display(readFileSync(resolve(root, 'site/about.html'), 'utf8'));
  const text = result.html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
  assert.ok(text.includes('Install all skills'));
  assert.ok(result.counters.every(counter => counter.textContent === ''));
});

const entries = { hooks: catalog.hooks, connectors: catalog.connectors };

test('home finder links hook and connector results to their detail views', () => {
  const { find } = display('', 3, undefined, entries);
  const { results, status } = find('bip39 oh my pi');
  assert.equal(results.hidden, false);
  assert.match(status.textContent, /^1 result matches/);
  assert.match(results.innerHTML, /href="entry\.html\?hook=key-redactor"/);
  assert.match(results.innerHTML, /href="https:\/\/github\.com\/brenorb\/freedom-skills\/blob\/main\/hooks\/key-redactor\/README\.md">Setup guide/);
  assert.match(find('white noise').results.innerHTML, /href="entry\.html\?connector=whitenoise"/);
  assert.equal(find('').results.hidden, true);
});

test('Old Key Redactor bookmarks redirect once and preserve query parameters and fragments', () => {
  const alias = display('', 3, '?hook=crypto-privacy&source=docs', entries, '#formats-h');
  assert.equal(alias.location.redirect, 'entry.html?hook=key-redactor&source=docs#formats-h');
  assert.equal(display('', 3, undefined, entries, '#hook-crypto-privacy').location.redirect, '#hook-key-redactor');
  assert.equal(display('', 3, '?hook=key-redactor', entries).location.redirect, undefined);
  assert.equal(display('', 3, '?hook=unknown', entries).location.redirect, undefined);
  assert.equal(display('', 3, '?connector=crypto-privacy', entries).location.redirect, undefined);
  assert.equal(catalog.hooks.filter(hook => hook.name === 'Key Redactor').length, 1);
  assert.ok(!catalog.hooks.some(hook => hook.slug === 'crypto-privacy'));
});

test('The legacy CLI and library paths still use Key Redactor', async () => {
  const { execFileSync } = require('node:child_process');
  const legacy = await import('../../hooks/crypto-privacy/lib/session.mjs');
  const current = await import('../../hooks/key-redactor/lib/session.mjs');
  assert.equal(legacy.PrivacySession, current.PrivacySession);
  const { testAddress } = await import('../../hooks/key-redactor/test/vectors.mjs');
  const cli = resolve(root, 'hooks/crypto-privacy/crypto-privacy.mjs');
  const output = execFileSync(process.execPath, [cli, 'report', '--mode', 'redact'], { input: testAddress, encoding: 'utf8' });
  assert.match(output, /^CPRV_[0-9a-f]{32}_END$/);
});

test('Key Redactor lists client integrations and Rampart keeps command-based setup', () => {
  const key = display('', 3, '?hook=key-redactor', entries);
  const rampart = display('', 3, '?hook=rampart-pre-send', entries);
  assert.equal(key.document.title, 'Key Redactor — Freedom Skills');
  assert.match(key.entryRoot.innerHTML, /01 of 2/);
  assert.match(rampart.entryRoot.innerHTML, /02 of 2/);
  const compatibility = /id="compat-h">Works with<\/h2><p>([^<]+)/;
  assert.match(key.entryRoot.innerHTML.match(compatibility)[1], /Codex CLI.*Claude Code.*Oh My Pi/);
  assert.match(rampart.entryRoot.innerHTML.match(compatibility)[1], /Agent harnesses that run request and response commands/);
  assert.match(key.entryRoot.innerHTML, /Codex CLI uses a local HTTP gateway/);
  assert.match(key.entryRoot.innerHTML, /Claude Code uses a native plugin/);
  assert.match(key.entryRoot.innerHTML, /Oh My Pi uses a native extension/);
  assert.match(key.entryRoot.innerHTML, /Codex CLI, Claude Code, and Oh My Pi/);
  assert.match(key.entryRoot.innerHTML, /hooks\/key-redactor\/README\.md/);
  assert.match(rampart.entryRoot.innerHTML, /hooks\/rampart-pre-send\/README\.md/);
});

test('Key Redactor links the font and its original announcement in supported formats', () => {
  const html = display('', 3, '?hook=key-redactor', entries).entryRoot.innerHTML;
  assert.ok(html.includes('These rules follow the <a href="https://hushmono.lwn.lol/">Hush Mono font</a> by ' +
    '<a href="https://x.com/ALewin/status/2135940049128817101">Alex Lewin</a>.'));
});

test('Format descriptions escape markup and link only HTTPS references', () => {
  const text = '<i>Example</i> [<b>source</b>](https://example.org/?a=1&b=2) [other](javascript:alert)';
  const hooks = [{ ...entries.hooks[0], slug: 'sample', coverage: [{ title: 'Example', text }] }];
  const html = display('', 1, '?hook=sample', { hooks }).entryRoot.innerHTML;
  assert.ok(html.includes('&lt;i&gt;Example&lt;/i&gt; <a href="https://example.org/?a=1&amp;b=2">&lt;b&gt;source&lt;/b&gt;</a> [other](javascript:alert)'));
});

test('Only Key Redactor shows a mode comparison and a copyable report command', () => {
  const html = display('', 3, '?hook=key-redactor', entries).entryRoot.innerHTML;
  assert.match(html, /href="#modes-h">Compare modes/);
  assert.ok(html.indexOf('id="modes-h"') < html.indexOf('id="example-h"'));
  const table = html.match(/<table class="entry-modes" aria-labelledby="modes-h">(.+?)<\/table>/)[1];
  assert.match(table, /Model sees/);
  assert.match(table, /Configured tool receives/);
  assert.deepEqual([...table.matchAll(/scope="row"><code>([^<]+)/g)].map(match => match[1]),
    ['watch-only', 'redact', 'filter', 'trusted']);
  assert.match(table, /watch-only<\/code><span>Recommended/);
  assert.equal(table.match(/Recommended/g).length, 1);
  assert.match(html, /href="#report-h">Sanitize a log/);
  const command = 'node hooks/key-redactor/key-redactor.mjs report --mode redact &lt; wallet.log &gt; support.log';
  assert.ok(html.includes('<code>' + command + '</code>'));
  assert.ok(html.includes('data-copy="' + command + '"'));
  for (const query of ['?hook=rampart-pre-send', '?connector=' + catalog.connectors[0].slug]) {
    assert.doesNotMatch(display('', 3, query, entries).entryRoot.innerHTML, /modes-h|report-h/);
  }
});

test('Key Redactor shows a mixed address and private key example that matches both modes', async () => {
  const { PrivacySession } = await import('../../hooks/key-redactor/lib/session.mjs');
  const { testAddress, base58check, hexSecret } = await import('../../hooks/key-redactor/test/vectors.mjs');
  const { entryRoot } = display('', 3, '?hook=key-redactor', entries);
  assert.match(entryRoot.innerHTML, /id="example-h">Worked example/);
  for (const stage of ['A local file contains an address and a private key', 'The model receives placeholders', 'The tool receives only the original address', 'The model sees the filtered result']) {
    assert.ok(entryRoot.innerHTML.includes(stage));
  }
  assert.match(entryRoot.innerHTML, /id="formats-h">Supported formats/);
  for (const format of ['BIP352', 'BIP39', 'BOLT12', 'ncryptsec', 'Blech32m', 'ArkNote', 'cashuB', 'Fedimint v1 and v2']) {
    assert.ok(entryRoot.innerHTML.includes(format));
  }
  assert.match(entryRoot.innerHTML, /hooks\/key-redactor\/README\.md#tested-formats/);

  const key = catalog.hooks.find(hook => hook.slug === 'key-redactor');
  const [user, model, proposed, local, result] = key.example.steps.map(step => step.code);
  const wif = base58check(Buffer.from('ef' + hexSecret + '01', 'hex'));
  assert.ok(user.includes(wif));
  const [addressMarker, repeated, keyMarker] = model.match(/CPRV_[0-9a-f]{32}_END/g);
  assert.equal(addressMarker, repeated);
  assert.notEqual(addressMarker, keyMarker);
  assert.deepEqual(JSON.parse(proposed), { address: addressMarker, private_key: keyMarker });
  assert.deepEqual(JSON.parse(local), { address: testAddress, private_key: keyMarker });
  for (const mode of ['watch-only', 'redact']) {
    const session = new PrivacySession({ mode });
    const masked = session.redact(user);
    const actual = text => text.replaceAll(addressMarker, session.redact(testAddress)).replaceAll(keyMarker, session.redact(wif));
    assert.equal(masked, actual(model));
    assert.ok(!masked.includes(wif) && !masked.includes(testAddress));
    assert.deepEqual(session.restore(JSON.parse(actual(proposed))), JSON.parse(actual(mode === 'watch-only' ? local : proposed)));
    assert.equal(session.redact(JSON.stringify({ isvalid: true, address: testAddress })), actual(result));
  }
});

test('Rampart displays its own supported formats, defaults, and reply-restoration example', () => {
  const { entryRoot } = display('', 3, '?hook=rampart-pre-send', entries);
  assert.match(entryRoot.innerHTML, /id="example-h">Worked example/);
  assert.match(entryRoot.innerHTML, /id="formats-h">Supported formats/);
  assert.match(entryRoot.innerHTML, /The post-send hook uses the shared local session to restore the address/);
  assert.match(entryRoot.innerHTML, /City, state, and ZIP or postal code remain visible by default/);
  assert.match(entryRoot.innerHTML, /English, Spanish, French, German, Italian, Portuguese, and Dutch/);
  assert.match(entryRoot.innerHTML, /nationaldesignstudio\/rampart\/blob\/master\/WHITEPAPER\.md#24-defense-in-depth/);
  const rampart = catalog.hooks.find(hook => hook.slug === 'rampart-pre-send');
  const [original, outbound, reply, restored] = rampart.example.steps.map(step => step.code);
  assert.equal(outbound, original.replaceAll('alice@example.com', '[EMAIL_1]'));
  assert.equal(restored, reply.replaceAll('[EMAIL_1]', 'alice@example.com'));
});

test('connector detail view shows a copyable setup prompt', () => {
  const { document, entryRoot } = display('', 3, '?connector=whitenoise', entries);
  assert.equal(document.title, 'White Noise — Freedom Skills');
  const index = entries.connectors.findIndex(connector => connector.slug === 'whitenoise');
  assert.ok(index >= 0);
  assert.ok(entryRoot.innerHTML.includes(String(index + 1).padStart(2, '0') + ' of ' + entries.connectors.length));
  assert.match(entryRoot.innerHTML, /<pre><code>Connect an agent runtime/);
  assert.match(entryRoot.innerHTML, /data-copy="Connect an agent runtime[\s\S]*?Copy prompt/);
  assert.match(entryRoot.innerHTML, /connectors\/whitenoise\/PROMPT\.md/);
  assert.equal(display('', 3, '?hook=%', entries).entryRoot.innerHTML, '');
});

test('SimpleX connector detail exposes the Hermes setup prompt and its catalog position', () => {
  const index = entries.connectors.findIndex(connector => connector.slug === 'simplex-chat');
  assert.ok(index >= 0);
  const { document, entryRoot } = display('', 3, '?connector=simplex-chat', entries);
  assert.equal(document.title, 'SimpleX Chat — Freedom Skills');
  assert.ok(entryRoot.innerHTML.includes(String(index + 1).padStart(2, '0') + ' of ' + entries.connectors.length));
  assert.match(entryRoot.innerHTML, /data-copy="Connect my existing Hermes Agent[\s\S]*?Copy prompt/);
  assert.match(entryRoot.innerHTML, /connectors\/simplex-chat\/PROMPT\.md/);
  assert.deepEqual(entries.connectors[index].works_with, ['Hermes']);
});
