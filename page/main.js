import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountButton } from '@openchamber/sdk/ui';
import { createElement, ChevronRight, Eye, EyeOff, KeyRound, SlidersHorizontal, RefreshCw } from 'lucide';

const host = connectHost();
const $ = id => document.getElementById(id);
const form = $('connect');
const main = document.querySelector('main');
let state, editing = false, busy = false, mounted = false;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function action(parent, label, onClick) {
  mountButton(parent, { label, variant: 'outline', size: 'xs', onClick });
}

async function request(path, body = {}) {
  const result = await host.serviceRequest({ method: 'POST', path, body: JSON.stringify(body) });
  if (result.status !== 200) throw Error();
  return JSON.parse(result.body);
}

async function update(path, body) {
  if (busy) return;
  busy = true;
  main.inert = true;
  main.setAttribute('aria-busy', 'true');
  $('message').textContent = path === '/connect' ? '正在验证 Key 并获取模型…' : '正在同步…';
  try {
    let next = await request(path, body);
    if (next.starting) {
      $('message').textContent = '首次启用插件…';
      for (let i = 0; i < 10; i++) {
        await new Promise(resolve => setTimeout(resolve, 600));
        next = await request('/status');
        if (!next.error && !next.starting) break;
      }
    }
    if (next.error || next.starting) {
      $('message').textContent = next.error || '插件尚未就绪，请重试。';
      return;
    }
    if (path !== '/edit') {
      $('details').open = false;
      $('usage').replaceChildren();
      form.elements.key.value = '';
    }
    state = next;
    editing = !state.connected;
    render();
  } catch {
    $('message').textContent = '连接服务失败，请检查扩展权限和 OpenCode 状态后重试。';
  } finally {
    main.inert = false;
    main.setAttribute('aria-busy', 'false');
    busy = false;
  }
}

function render() {
  const { connected, suffix, url, warning, limits, models } = state;
  $('state').textContent = connected ? (warning ? '刷新失败' : '● 已连接') : '未连接';
  $('state').className = connected && !warning ? 'ok' : '';
  $('message').textContent = warning || '';
  form.hidden = !editing;
  form.elements.url.value = url || 'http://127.0.0.1:3425/v1';
  form.elements.key.value = '';
  $('models').hidden = $('account').hidden = editing;
  $('actions').replaceChildren();
  if (!connected) return;
  if (!editing) action($('actions'), '刷新', () => update('/refresh'));
  action($('actions'), editing ? '取消' : '更换连接', () => { editing = !editing; render(); });
  $('key').textContent = `Gateway Key · •••• ${suffix}`;
  $('validity').textContent = warning ? '上次验证通过' : 'Key 有效';
  $('gateway').textContent = url;
  $('routes').textContent = limits?.models.join('、') || '未提供';
  $('accounts').textContent = limits?.accountsRestricted == null ? '未知' : limits.accountsRestricted ? '仅指定账户' : '不限账户';
  $('budget').textContent = limits?.limited == null ? '未知' : limits.limited ? '已设上限' : '未设上限';
  setQuotaAccess(limits?.quotas);
  $('count').textContent = `${models.filter(m => !m.hidden).length} / ${models.length}`;
  $('list').replaceChildren(...models.map(row));
  if (!models.length) $('list').textContent = '此 Key 没有可用的 Codex 模型。';
}

function setQuotaAccess(allowed) {
  const details = $('details');
  details.hidden = allowed === false;
  $('unavailable').hidden = !details.hidden;
  if (details.hidden) {
    details.open = false;
    $('usage').replaceChildren();
  }
  $('permission').textContent = details.open ? '收起' : '展开查看';
}

function icon(name, title, click) {
  const button = node('button', null, 'icon');
  button.title = title;
  button.setAttribute('aria-label', title);
  button.append(createElement(name));
  button.onclick = click;
  return button;
}

function row(model) {
  const { id, name, limit, hidden, alias, context } = model;
  const item = node('div', null, 'item');
  const line = node('div', null, 'line');
  const tools = node('div', null, 'tools');
  const label = node('span', alias || name || id, hidden ? 'label dim' : 'label');
  label.title = id;
  const compact = n => n >= 1000 ? `${n / 1000}K` : n;
  tools.append(node('small', `${compact(context || limit.context)} ctx · ${compact(limit.output)} out`),
    icon(SlidersHorizontal, '模型设置', () => {
      const open = item.querySelector('form');
      if (open) return open.remove();
      const editor = node('form');
      editor.innerHTML = `<label>显示名称<input maxlength="64" name="alias"></label>
        <label>上下文上限（tokens）<input type="number" name="context"></label>
        <footer><button type="button">恢复默认</button><button type="submit">应用</button></footer>`;
      const field = editor.elements.context;
      Object.assign(field, { min: limit.output, max: limit.context, placeholder: limit.context, value: context ?? '' });
      Object.assign(editor.elements.alias, { placeholder: name || id, value: alias || '' });
      editor.querySelector('button').onclick = () => update('/edit', { id, name: '', context: null });
      editor.onsubmit = e => {
        e.preventDefault();
        update('/edit', { id, name: editor.elements.alias.value, context: field.value ? Number(field.value) : null });
      };
      item.append(editor);
    }),
    icon(hidden ? EyeOff : Eye, hidden ? '显示' : '隐藏', () => update('/edit', { id, hidden: !hidden })));
  line.append(label, tools);
  item.append(line);
  return item;
}

async function usage() {
  const box = node('div');
  $('usage').replaceChildren(box);
  box.textContent = '正在读取…';
  try {
    const data = await request('/usage');
    if (!box.isConnected) return;
    box.replaceChildren();
    const notices = (data.planLabel || data.error || '').split(/ · |; /);
    if (notices.includes('Quota access denied')) {
      state.limits = { ...state.limits, quotas: false };
      setQuotaAccess(false);
      return;
    }
    const messages = {
      'Cached quota': '当前显示缓存额度', 'Quota unavailable': '暂时无法读取额度',
      'No Codex account': '未找到 Codex 订阅', 'Codex quota unavailable': '暂时无法读取 Codex 额度',
      'Today usage unavailable': '暂时无法读取今日用量', 'Not configured': '请重新连接网关',
    };
    for (const notice of notices) {
      if (!notice) continue;
      if (messages[notice]) box.append(node('small', messages[notice]));
      else box.append(node('strong', data.ok ? `Codex · ${notice}` : '暂时无法读取用量'));
    }
    const titles = { weekly: '周额度', '5h': '5 小时额度', credits_balance: '余额' };
    const { today, tokens, ...windows } = data.usage?.windows || {};
    for (const [id, w] of Object.entries(windows)) {
      const remaining = w.usedPercent == null ? null : 100 - w.usedPercent;
      const line = node('div', null, 'line');
      line.append(node('span', titles[id] || id), node('strong', w.valueLabel || (remaining == null ? '未知' : `剩余 ${+remaining.toFixed(1)}%`)));
      box.append(line);
      if (remaining != null) box.append(Object.assign(node('progress'), { max: 100, value: remaining }));
      if (w.resetAt) box.append(node('small', `${new Date(w.resetAt).toLocaleString('zh-CN', { month:'long', day:'numeric', hour:'2-digit', minute:'2-digit' })} 重置`));
    }
    if (today) {
      const stats = node('div', null, 'stats');
      const [cost, calls, unpriced] = today.valueLabel.split(' · ');
      stats.append(node('small', '此 Key 今日'), node('strong', calls.replace(' calls', ' 次请求')),
        node('strong', cost.replace('~', '约 ')));
      if (tokens) stats.append(node('small', tokens.valueLabel.replace('↑', '输入').replace('↓', '输出')));
      if (unpriced) stats.append(node('small', unpriced.replace(' unpriced', ' 次未计价')));
      box.append(stats);
    }
  } catch { box.textContent = '暂时无法获取用量。'; }
  (box.querySelector('.stats') || box).append(icon(RefreshCw, '刷新用量', usage));
}

host.onReady(ctx => {
  applyHostReady(ctx, document.documentElement);
  if (mounted) return;
  mounted = true;
  $('keyIcon').append(createElement(KeyRound));
  document.querySelector('summary').prepend(createElement(ChevronRight));
  action($('actions'), '重试', () => update('/status'));
  action($('bulk'), '全部隐藏', () => update('/edit', { id: '*', hidden: true }));
  action($('bulk'), '全部显示', () => update('/edit', { id: '*', hidden: false }));
  $('details').ontoggle = () => {
    const details = $('details');
    $('permission').textContent = details.open ? '收起' : '展开查看';
    if (!details.hidden && details.open && !$('usage').childElementCount) void usage();
  };
  form.onsubmit = e => {
    e.preventDefault();
    void update('/connect', { url: form.elements.url.value, key: form.elements.key.value });
  };
  void update('/status');
});
