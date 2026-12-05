import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
const prefix = 'quotepilot-shell-v';
const scope = 'https://example.test/quotepilot/';

function setup({ network = async () => { throw new Error('offline'); }, entries = [] } = {}) {
  const handlers = {};
  const removed = [];
  const matches = [];
  const caches = {
    keys: async () => [prefix + '0', 'unrelated-cache'],
    delete: async (key) => removed.push(key),
    open: async (name) => {
      assert.ok(name.startsWith(prefix));
      return {
        match: async (key) => { matches.push(key); return new Map(entries).get(key); },
        put: async () => {}
      };
    }
  };
  const self = {
    registration: {scope},
    addEventListener(name, fn) { handlers[name] = fn; },
    clients: {claim: async () => {}}
  };
  runInNewContext(script, { self, caches, fetch: network, Response });
  return { handlers, removed, matches };
}

test('activation removes only this app’s older versions on the shared origin', async () => {
  const { handlers, removed } = setup();
  let work;
  handlers.activate({ waitUntil: (p) => { work = p; } });
  await work;
  assert.deepEqual(removed, [prefix + '0']);
});

test('ignores sibling apps and serves only its own offline fallback', async () => {
  const { handlers, matches } = setup({ entries: [['./index.html', 'my app shell']] });
  let response;
  const respondWith = (r) => { response = r; };
  handlers.fetch({ request:{method:'GET', url:'https://example.test/sibling/'}, respondWith });
  assert.equal(response, undefined);
  assert.deepEqual(matches, []);
  const request = {method:'GET', url: scope + 'unavailable', mode:'navigate'};
  handlers.fetch({ request, respondWith });
  assert.equal(await response, 'my app shell');
  assert.deepEqual(matches, [request, './index.html']);
});
