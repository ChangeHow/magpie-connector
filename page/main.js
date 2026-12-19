import { connectHost } from '@openchamber/sdk';
import { applyHostReady, mountButton } from '@openchamber/sdk/ui';
import { createElement, Eye, EyeOff, SlidersHorizontal } from 'lucide';

const host = connectHost();
const $ = id => document.getElementById(id);
const main = document.querySelector('main');
let mounted = false;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function action(parent, label, onClick) {
  mountButton(parent, { label, variant: 'outline', size: 'xs', onClick });
}

async function update(path, body = {}) {
  if (main.inert) return;
  main.inert = true;
  main.setAttribute('aria-busy', 'true');
  $('message').textContent = '';
  try {
    const result = await host.serviceRequest({ method: 'POST', path, body: JSON.stringify(body) });
    if (result.status !== 200) throw Error();
    const { error, warning, connected, models } = JSON.parse(result.body);
    $('message').textContent = error || warning || '';
    if (error) return;
    $('models').hidden = !connected;
    $('list').replaceChildren(...models.map(row));
    $('count').textContent = `${models.filter(m => !m.hidden).length} / ${models.length}`;
    if (!models.length) $('list').textContent = '此 Key 没有可用的 Codex 模型。';
  } catch {
    $('message').textContent = '连接服务失败，请检查扩展权限和 OpenCode 状态后刷新。';
  } finally {
    main.inert = false;
    main.setAttribute('aria-busy', 'false');
  }
}

function icon(name, title, click) {
  const button = node('button', null, 'icon');
  button.title = title;
  button.setAttribute('aria-label', title);
  button.append(createElement(name));
  button.onclick = click;
  return button;
}

function row({ id, name, limit, hidden, alias, context }) {
  const item = node('div', null, 'item');
  const line = node('div', null, 'line');
  const tools = node('div', null, 'tools');
  const label = node('span', alias || name || id, hidden ? 'label dim' : 'label');
  label.title = id;
  const compact = n => n >= 1000 ? `${n / 1000}K` : n;
  tools.append(node('small', `${compact(context || limit.context)} ctx · ${compact(limit.output)} out`),
    icon(SlidersHorizontal, '模型设置', () => {
      const open = item.querySelector('.editor');
      if (open) return open.remove();
      const editor = node('div', null, 'editor');
      editor.innerHTML = `<label>显示名称<input maxlength="64" name="alias"></label>
        <label>上下文上限（tokens）<input type="number" name="context"></label>
        <footer><button type="button">恢复默认</button><button type="button" class="apply">应用</button></footer>`;
      const field = editor.querySelector('[name=context]');
      const title = editor.querySelector('[name=alias]');
      Object.assign(field, { min: limit.output, max: limit.context, placeholder: limit.context, value: context ?? '' });
      Object.assign(title, { placeholder: name || id, value: alias || '' });
      editor.querySelector('button').onclick = () => update('/edit', { id, name: '', context: null });
      const apply = () => {
        if (field.reportValidity()) update('/edit', { id, name: title.value, context: field.value ? field.valueAsNumber : null });
      };
      editor.querySelector('.apply').onclick = apply;
      editor.onkeydown = e => {
        if (e.key === 'Enter' && !e.isComposing && e.target.tagName === 'INPUT') apply();
      };
      item.append(editor);
    }),
    icon(hidden ? EyeOff : Eye, hidden ? '显示' : '隐藏', () => update('/edit', { id, hidden: !hidden })));
  line.append(label, tools);
  item.append(line);
  return item;
}

host.onReady(ctx => {
  applyHostReady(ctx, document.documentElement);
  if (mounted) return;
  mounted = true;
  action($('actions'), '刷新模型', () => update('/refresh'));
  action($('bulk'), '全部隐藏', () => update('/edit', { id: '*', hidden: true }));
  action($('bulk'), '全部显示', () => update('/edit', { id: '*', hidden: false }));
  void update('/status');
});
