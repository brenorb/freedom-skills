// Node 24. Run with @napplet/sdk 0.39.1 available in a temporary workspace.
// Pass the repository root as argv[2] if running a copy outside the repo.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const root = process.argv[2] || process.cwd();
const read = path => readFileSync(join(root, path), 'utf8');
const guide = read('skills/napplet-sdk/SKILL.md').split('## Resource —')[1];
const example = guide.split('```ts\n')[1].split('```')[0];
const sdk = import.meta.resolve('@napplet/sdk');
const source = stripTypeScriptTypes(example.replace("'@napplet/sdk'", JSON.stringify(sdk)));
const { showImage, resource } = await import(
  'data:text/javascript,' + encodeURIComponent(source + '\nexport { showImage, resource };')
);

test('ten headers agree with the README and preserve import provenance', () => {
  const skills = readdirSync(join(root, 'skills')).filter(name => name.startsWith('napplet-'));
  assert.equal(skills.length, 10);
  const readme = read('README.md');
  for (const name of skills) {
    const text = read('skills/' + name + '/SKILL.md');
    for (const [key, value] of Object.entries({
      upstream_cli: '0.16.0', upstream_sdk: '0.39.1',
      upstream_sha: '6c4dafd20142cade5a51ae049beecfef7c8f7c2e',
      version: name === 'napplet-sdk' ? '0.39.1' : '0.2.2',
    })) {
      assert.ok(text.includes(key + ': "' + value + '"'));
      assert.ok(readme.includes(value));
    }
  }
});

test('delayed host response, replacement, disposal and policy rejection', async () => {
  const img = { src: '', removeAttribute() { this.src = ''; } };
  let pending;
  const host = {
    bytes() { pending = Promise.withResolvers(); return pending.promise; },
    bytesMany(urls) { return Promise.resolve(urls.map(url => new Blob([url]))); },
  };
  globalThis.window = { napplet: { resource: host } };
  const url = 'data:text/plain;base64,YQ==';
  const batch = await resource.bytesMany([url, 'https://example.org/icon.png']);
  assert.equal(batch.length, 2);
  const first = showImage(img, url);
  assert.equal(img.src, '');
  pending.resolve(new Blob(['fixture']));
  await first.loaded;
  const live = img.src;
  assert.equal(await (await fetch(live)).text(), 'fixture');
  first.dispose();
  first.dispose();
  assert.equal(img.src, '');
  await assert.rejects(fetch(live));
  const stale = showImage(img, url);
  stale.dispose();
  img.src = 'replacement';
  pending.resolve(new Blob(['late']));
  await stale.loaded;
  assert.equal(img.src, 'replacement');
  const blocked = showImage(img, url);
  pending.reject(new Error('host denied'));
  await assert.rejects(blocked.loaded, /host denied/);
  assert.equal(img.src, 'replacement');
});
