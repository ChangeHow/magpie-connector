import { isDeepStrictEqual } from 'node:util';
import { basename, dirname, isAbsolute } from 'node:path';
import { binding, listen, load, save } from '../bridge.js';
import { readUsage, readLimits } from '../usage.js';
import { id, inventory } from './models.js';

export function gateway(value) {
  const url = new URL(value.trim());
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw Error();
  if (url.username || url.password || url.search || url.hash) throw Error();
  const base = url.href.replace(/\/+$/, '');
  return base.endsWith('/v1') ? base : `${base}/v1`;
}

const info = { id, name: 'Magpie Connector', activation: 'auto', integrationID: id,
  package: '@opencode/ai/providers/openai/responses' };

export default {
  id,
  async setup(ctx) {
    const dir = ctx.options?.dataDir;
    if (!dir || !isAbsolute(dir) || basename(dir) !== id || basename(dirname(dir)) !== 'guest-data') return;
    const controller = new AbortController();
    const { signal } = controller;
    let config = await load(dir, 'gateway.json') ?? {};
    let prefs = await load(dir, 'models.json') ?? {};
    let current = { info, models: [] };
    let routes = new Set(), models = [], sourceConnection, limits, warning;
    await ctx.integration.transform(editor => {
      editor.method.update({ integrationID: id, method: { type: 'key', label: 'Magpie gateway key' } });
      editor.update(id, item => { item.name = info.name; });
    });
    await ctx.provider.transform(editor => editor.add(current));

    async function active() {
      const connection = await ctx.integration.connection.active(id);
      const credential = connection && await ctx.integration.connection.resolve(connection);
      if (credential?.type === 'key') return { connection, key: credential.key };
      return {};
    }

    async function publish() {
      const catalog = routes.size ? (await ctx.model.list()).data : [];
      models = inventory(routes, catalog);
      const enabled = [];
      for (const model of models) {
        const override = prefs[model.id];
        if (override?.hidden) continue;
        const limit = { ...model.limit };
        if (override?.context && override.context <= limit.context && override.context >= limit.output) {
          limit.context = override.context;
          if (limit.input) limit.input = Math.min(limit.input, limit.context);
        }
        enabled.push({ ...model, name: override?.name || model.name, limit });
      }
      const next = sourceConnection
        ? { info: { ...info, settings: { baseURL: config.url } }, models: enabled, sourceConnection }
        : { info, models: [] };
      if (signal.aborted || isDeepStrictEqual(current, next)) return;
      current = next;
      await ctx.provider.reload();
    }

    async function clear(message) {
      routes.clear();
      limits = sourceConnection = undefined;
      warning = message;
      await publish();
    }

    async function refresh(input) {
      let url = config.url;
      let { key, connection } = await active();
      if (input) {
        try { url = gateway(input.url); } catch { return { error: '请填写 HTTPS 网关地址，本机可使用 HTTP。' }; }
        key = input.key?.trim();
        if (!key || /[\s\x00-\x1f]/.test(key)) return { error: '请输入有效的 API Key。' };
      } else if (!key || !url || binding(url, key) !== config.binding) {
        return clear(url ? '凭据已变更，请重新连接。' : '');
      }
      let next;
      try {
        const response = await fetch(`${url}/models`, {
          headers: { authorization: `Bearer ${key}` }, redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        });
        if ([401, 403].includes(response.status)) {
          const error = `网关拒绝访问（${response.status}），请检查 Key 和模型权限。`;
          if (input) return { error };
          return clear(error);
        }
        if (!response.ok) throw Error();
        const { data } = await response.json();
        next = new Set(data.map(m => m.id).filter(s => typeof s === 'string' &&
          /^codex\/[\w.-]+$/.test(s) && !s.includes(key)));
      } catch {
        if (input) return { error: '无法获取模型，请检查网关地址和网络。' };
        warning = '刷新失败，保留上次获取的模型。';
        return;
      }
      if (signal.aborted) return;
      if (input) {
        if ((await active()).key !== key) {
          await clear('正在更换连接。');
          await ctx.integration.connect.key({ integrationID: id, key });
        }
        const saved = await active();
        if (saved.key !== key) return { error: '请在 Providers 选择新保存的 Key，再重新连接。' };
        connection = saved.connection;
        config = { url, binding: binding(url, key) };
        await save(dir, 'gateway.json', config);
      }
      routes = next;
      sourceConnection = connection;
      warning = '';
      await publish();
      limits = await readLimits(url, key);
    }

    async function edit(input) {
      const targets = models.filter(m => input.id === '*' || m.id === input.id);
      const next = { ...prefs };
      for (const model of targets) {
        const value = { ...next[model.id] };
        if (typeof input.hidden === 'boolean') value.hidden = input.hidden;
        else {
          const { name, context } = input;
          if (typeof name !== 'string' || name.length > 64 || (context != null &&
            (!Number.isSafeInteger(context) || context < model.limit.output || context > model.limit.context))) {
            return { error: '请检查名称和上下文上限。' };
          }
          value.name = name.trim();
          value.context = context;
        }
        next[model.id] = value;
      }
      await save(dir, 'models.json', next);
      prefs = next;
      await publish();
    }

    async function handle(path, input) {
      if (path === '/usage') {
        const { key } = await active();
        return readUsage(config.url, key && config.url && binding(config.url, key) === config.binding ? key : null);
      }
      if (path === '/catalog') return publish();
      if (path === '/credential') {
        const { key } = await active();
        if (key && config.url && binding(config.url, key) === config.binding && sourceConnection) return;
        return refresh();
      }
      const result = path === '/connect' ? await refresh(input) :
        path === '/refresh' ? await refresh() : path === '/edit' ? await edit(input) : null;
      if (result?.error) return result;
      const { key } = await active();
      const connected = Boolean(sourceConnection && key && binding(config.url, key) === config.binding);
      return { connected, url: config.url, warning, limits: connected ? limits : null,
        suffix: connected && key.length > 8 ? key.slice(-4) : '',
        models: connected ? models.map(({ id, name, limit }) => ({ id, name, limit,
          alias: prefs[id]?.name, context: prefs[id]?.context, hidden: prefs[id]?.hidden,
        })) : [] };
    }

    let queue = Promise.resolve();
    function run(path, input) {
      const task = queue.then(() => !signal.aborted && handle(path, input));
      queue = task.catch(() => { if (!signal.aborted) console.warn('Magpie sync failed'); });
      return task;
    }
    const close = await listen(dir, run);
    const update = () => run('/refresh');
    const timer = setInterval(update, 600000);
    void (async () => {
      for await (const event of ctx.event.subscribe({ signal })) {
        if (event.type === 'model.updated' && routes.size) void run('/catalog');
        if (event.type.startsWith('credential.') && event.data?.integrationID === id) void run('/credential');
      }
    })().catch(() => {});
    void update();
    return () => { controller.abort(); clearInterval(timer); close(); };
  },
};
