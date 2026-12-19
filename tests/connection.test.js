import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { call } from '../bridge.js';
import plugin, { gateway } from '../plugin/index.js';

test('normalizes gateway URLs and rejects unsafe credential destinations', () => {
  assert.equal(gateway('https://example.org/proxy/'), 'https://example.org/proxy/v1');
  assert.equal(gateway('http://127.0.0.1:3425/v1/'), 'http://127.0.0.1:3425/v1');
  for (const url of ['http://example.org', 'https://user@example.org', 'https://example.org?token=x']) {
    assert.throws(() => gateway(url));
  }
});

test('service and plugin pair the active credential with a gateway across reloads', async t => {
  const root = await mkdtemp(join(tmpdir(), 'magpie-test-'));
  const dir = join(root, 'guest-data', 'magpie-connector');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  t.after(() => rm(root, { recursive: true, force: true }));
  const listen = async server => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    return `http://127.0.0.1:${server.address().port}`;
  };
  let status = 200, hits = [], opts = {}, key, current;
  const keyValue = 'synthetic-credential';
  const url = await listen(createServer(async (req, res) => {
    const send = data => res.end(JSON.stringify(data));
    if (req.url === '/service/call') {
      let body = '';
      for await (const part of req) body += part;
      const { method, input } = JSON.parse(body);
      if (method === 'opencodePlugin.setOptions') opts = input.options;
      return send({ result: { options: opts } });
    }
    hits.push(req.url);
    if (req.headers.authorization !== `Bearer ${keyValue}`) res.statusCode = 401;
    else if (req.url === '/v1/models') res.statusCode = status;
    else if (req.url === '/v1/magpie/limit') return send({ quotas: false });
    else if (req.url === '/v1/magpie/quotas') res.statusCode = 403;
    else return send({ calls: 3, cost: 1 });
    send({ data: [{ id: 'codex/demo' }] });
  }));
  const reserve = createServer().listen(0, '127.0.0.1');
  await once(reserve, 'listening');
  const port = reserve.address().port;
  reserve.close();
  const proc = spawn(process.execPath, ['service.js'], { env: {
    ...process.env, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: 'fixture',
    OPENCHAMBER_SERVICE_DATA_DIR: dir, OPENCHAMBER_HOST_CALLBACK_URL: url,
  } });
  t.after(() => proc.kill());
  const post = async (path, data = {}, token = 'fixture') => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST', body: JSON.stringify(data), headers: { authorization: `Bearer ${token}` },
    });
    return res.status === 200 ? res.json() : res.status;
  };
  for (let i = 0; i < 80; i++) {
    if (await post('/health').then(r => r.ok).catch(() => false)) break;
    await delay(25);
  }
  assert.equal(await post('/status', {}, 'wrong'), 401);
  assert.deepEqual(await post('/status'), { starting: true });
  const ctx = {
    options: opts,
    integration: { transform() {}, connect: { key: input => { key = input.key; } },
      connection: { active: () => key && { type: 'credential', id: 'demo' }, resolve: () => ({ type: 'key', key }) } },
    model: { list: () => ({ data: [] }) },
    provider: { transform(fn) { current = () => fn({ add: item => item }); }, reload() {} },
    event: { subscribe: () => [] },
  };
  let close = await plugin.setup(ctx);
  t.after(() => close());
  const state = await post('/connect', { url, key: keyValue });
  assert.equal(state.connected, true);
  assert.equal(state.limits.quotas, false);
  assert.deepEqual(hits, ['/v1/models', '/v1/magpie/limit']);
  assert.ok(!JSON.stringify(state).includes(keyValue));
  assert.ok(!(await readFile(join(dir, 'gateway.json'), 'utf8')).includes(keyValue));
  assert.match((await post('/connect', { url, key: 'invalid' })).error, /401/);
  assert.equal(key, keyValue);
  assert.match((await post('/usage')).usage.windows.today.valueLabel, /3 calls/);
  const quota = credential => post('/quota', { v: 1, method: 'usage.read',
    input: { credentials: { 'magpie-connector': { type: 'api', key: credential } } } });
  assert.equal((await quota(key)).data.ok, true);
  const before = hits.length;
  assert.equal((await quota('another-key')).data.configured, false);
  assert.equal(hits.length, before);
  await post('/edit', { id: 'codex/demo', name: 'Custom', context: 100000 });
  await post('/edit', { id: '*', hidden: true });
  assert.equal(current().models.length, 0);
  close();
  close = await plugin.setup(ctx);
  assert.equal((await call(dir, '/status', {})).models[0].hidden, true);
  await post('/edit', { id: '*', hidden: false });
  assert.equal(current().models[0].name, 'Custom');
  assert.equal(current().models[0].limit.context, 100000);
  status = 503;
  assert.equal((await post('/refresh')).models.length, 1);
  status = 401;
  assert.equal((await post('/refresh')).connected, false);
  assert.equal(current().models.length, 0);
});
