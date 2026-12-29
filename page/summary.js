import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarHeatmap } from '@thilakbhat/heatmap-ui';
import '@thilakbhat/heatmap-ui/styles.css';

const $ = id => document.getElementById(id);
const chart = createRoot($('calendar'));
const weeks = 53;
const weekdayWidth = 34;
let width = 0;
new ResizeObserver(([entry]) => {
  const next = entry.contentRect.width;
  if (!next || next === width) return;
  width = next;
  if (values) renderChart();
}).observe($('calendar'));
const colors = [1, 2, 3, 4].map(level => `var(--activity-${level})`);
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
function describe(day) {
  if (!day.known) return `${day.date} · 暂无数据`;
  const tokens = day.meta == null ? '—' : compact.format(day.meta);
  const calls = day.value < 1000 ? day.value : `${+(day.value / 1000).toFixed(2)}k`;
  return `${day.date}\n${tokens} Token · ${calls} 次调用`;
}
let values, theme;

export function setTheme(mode) {
  if (theme === mode) return;
  theme = mode;
  if (values) renderChart();
}

function renderChart() {
  if (width <= weekdayWidth) return;
  const available = width - weekdayWidth;
  const gap = Math.min(3, Math.floor(available / (weeks * 4)));
  const cellSize = (available - (weeks - 1) * gap) / weeks;
  chart.render(createElement(CalendarHeatmap, {
    values, to: values.at(-1).date, weeks, cellSize, gap, overflow: 'visible',
    showWeekdayLabels: true, style: { '--weekday-width': `${weekdayWidth}px` },
    colors, emptyColor: 'var(--activity-empty)', unknownOpacity: 0.7, 'data-heatmap-theme': theme,
    showLegend: true, legendLabels: { less: '少', more: '多', unknown: '暂无数据' },
    unitLabel: '次调用', tooltip: describe, cellLabel: describe,
  }));
}

function calendar({ days }) {
  if (!days?.some(day => day.known)) throw Error();
  values = days.map(({ date, value, known, tokens }) => ({ date, value, known, meta: tokens }));
  const total = days.reduce((sum, day) => sum + (day.known ? day.value : 0), 0);
  const partial = days.some(day => !day.known);
  $('activity-total').textContent = `近 ${weeks} 周 · ${partial ? '已记录 ' : ''}${total.toLocaleString('zh-CN')} 次`;
  renderChart();
}

function metric(label, value) {
  const item = document.createElement('div');
  const title = document.createElement('small');
  title.textContent = label;
  const text = document.createElement('div');
  text.textContent = value ?? '—';
  item.append(title, text);
  return item;
}

function overview({ quota, speed }) {
  if (!quota?.ok) throw Error();
  const windows = quota.usage.windows;
  $('plan').textContent = [quota.planLabel, windows.credits_balance?.valueLabel].filter(Boolean).join(' · ');
  const limits = document.createElement('div');
  limits.className = 'limits';
  for (const [key, label] of [['5h', '5 小时'], ['weekly', '每周']]) {
    const span = windows[key];
    if (span?.usedPercent == null) continue;
    const remaining = 100 - span.usedPercent;
    const item = metric(label, `剩余 ${+remaining.toFixed(1)}%`);
    const bar = document.createElement('progress');
    bar.max = 100;
    bar.value = remaining;
    bar.setAttribute('aria-label', `${label}剩余额度`);
    item.append(bar);
    if (span.resetAt) {
      const time = document.createElement('small');
      time.textContent = new Date(span.resetAt).toLocaleString('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
      }) + ' 重置';
      item.append(time);
    }
    limits.append(item);
  }
  if (windows['5h']?.usedPercent == null) {
    const item = metric('5 小时', '不可用');
    item.className = 'unavailable';
    limits.append(item);
  }
  const stats = document.createElement('div');
  stats.className = 'stats';
  stats.append(
    metric('今日消费与调用', windows.today?.valueLabel),
    metric('今日 Token', windows.tokens?.valueLabel),
    metric('输出速度中位数', speed.tps == null ? null : `${speed.tps.toFixed(1)} tok/s`),
    metric('平均首 Token', speed.ttftMs == null ? null : `${speed.ttftMs} ms`),
  );
  $('usage').replaceChildren(limits, stats);
}

export function setupSummary(request, icon) {
  function section(title, path, render, unavailable) {
    const button = icon('RefreshCw', `刷新${$(title).textContent}`, refresh);
    $(title).after(button);
    async function refresh() {
      if (button.disabled) return;
      button.disabled = true;
      try {
        render(await request(path));
      } catch {
        unavailable();
      } finally {
        button.disabled = false;
      }
    }
    return refresh;
  }
  const refreshCalendar = section('activity-title', '/activity', calendar, () => {
    values = null;
    $('activity-total').textContent = '';
    chart.render('暂无逐日调用数据');
  });
  const refreshUsage = section('usage-title', '/overview', overview, () => {
    $('plan').textContent = '';
    $('usage').textContent = '暂无用量数据';
  });
  return () => {
    values = null;
    $('plan').textContent = $('activity-total').textContent = '';
    $('usage').textContent = '正在读取…';
    chart.render('正在读取…');
    refreshCalendar();
    refreshUsage();
  };
}
