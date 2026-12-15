import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectUrls, runWithInput, DEFAULT_URLS } from '../src/main.js';

test('collectUrls accepts array, string, startUrls and url shapes', () => {
  assert.deepEqual(collectUrls({ urls: ['https://a.com', 'b.com'] }), ['https://a.com', 'b.com']);
  assert.deepEqual(collectUrls({ urls: 'https://a.com\nhttps://b.com, https://c.com' }),
    ['https://a.com', 'https://b.com', 'https://c.com']);
  assert.deepEqual(collectUrls({ startUrls: [{ url: 'https://a.com' }, 'https://b.com'] }),
    ['https://a.com', 'https://b.com']);
  assert.deepEqual(collectUrls({ url: 'https://a.com' }), ['https://a.com']);
  assert.deepEqual(collectUrls({ helloWorld: 123 }), []);
  assert.deepEqual(collectUrls({}), []);
  assert.deepEqual(collectUrls({ urls: [null, '', 42] }), []);
});

test('runWithInput never returns an empty result set for placeholder input', async () => {
  const pushed = [];
  // ALLOW_PRIVATE_HOSTS is not needed: example.com is public, but avoid
  // network dependence by checking the fallback URL is attempted and a
  // row (success or error) is always produced and pushed.
  const results = await runWithInput({ helloWorld: 123 }, async (r) => { pushed.push(r); });
  assert.equal(results.length, DEFAULT_URLS.length);
  assert.equal(pushed.length, results.length);
  assert.equal(results[0].inputUrl, DEFAULT_URLS[0]);
  assert.ok(['success', 'error', 'skipped-robots'].includes(results[0].status));
});

test('runWithInput throws when every dataset save fails', async () => {
  await assert.rejects(
    runWithInput({ urls: ['https://example.com'] }, async () => { throw new Error('dataset down'); }),
    /No results could be saved/
  );
});
