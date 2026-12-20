import { call, server } from './bridge.js';

const {
  OPENCHAMBER_SERVICE_DATA_DIR: dir, OPENCHAMBER_SERVICE_PORT: port,
  OPENCHAMBER_SERVICE_TOKEN: token,
} = process.env;
if (!dir || !token || !port) throw Error('Launch through OpenChamber');

server(() => token, async (path, body) => {
  if (path === '/quota') {
    if (body.v !== 1 || body.method !== 'usage.read') return { ok: false, error: { message: 'Invalid request' } };
    try {
      return { ok: true, data: await call(dir, '/usage', {}) };
    } catch {
      return { ok: false, error: { message: 'Magpie plugin unavailable. Check Plugin options.' } };
    }
  }
  if (!['/status', '/refresh', '/edit', '/overview', '/activity'].includes(path)) return { error: 'Unknown command' };
  try { return await call(dir, path, body); }
  catch { return { error: '插件尚未就绪，请检查扩展的 Plugin options 和内置 OpenCode。' }; }
}).listen(Number(port), '127.0.0.1');
