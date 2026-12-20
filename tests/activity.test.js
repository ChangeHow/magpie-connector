import test from 'node:test';
import assert from 'node:assert/strict';
import { readActivity } from '../activity.js';

const base = 'https://gateway.example/v1';
const DAY = 86_400_000;
const iso = time => new Date(time).toISOString().slice(0, 10);
function ledger(period, end) {
  const [from, to] = period === '30d'
    ? [iso(Date.parse(`${end}T00:00:00Z`) - 29 * DAY), end] : period.split('..');
  const series = [];
  for (let day = Date.parse(from); day <= Date.parse(to); day += DAY) {
    const date = iso(day);
    series.push({ time: `${date}T00:00:00+08:00`, calls: date === '2028-02-29' ? 12 : 0, by: { private: true } });
  }
  return { period, bucket: series.length === 1 ? 'hour' : series.length > 60 ? 'week' : 'day', series };
}

test('53 Sunday-based weeks end on the gateway day with balanced, non-overlapping requests', async () => {
  for (const [end, first, length] of [['2028-02-27', '2027-02-28', 365], ['2028-03-04', '2027-02-28', 371]]) {
    const periods = [];
    let active = 0, peak = 0;
    const { days } = await readActivity(base, 'synthetic', async url => {
      const period = new URL(url).searchParams.get('period');
      periods.push(period);
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setImmediate(resolve));
      active--;
      return Response.json(ledger(period, end));
    });
    assert.equal(periods.length, 7);
    assert.equal(peak, 3);
    assert.equal(periods[0], '30d');
    const ranges = periods.slice(1).map(period => period.split('..').map(Date.parse));
    const lengths = ranges.map(([from, to]) => (to - from) / DAY + 1);
    assert.ok(lengths.every(n => n >= 2 && n <= 60));
    assert.ok(Math.max(...lengths) - Math.min(...lengths) <= 1);
    assert.equal(iso(ranges[0][0]), first);
    for (let i = 1; i < ranges.length; i++) assert.equal(ranges[i][0], ranges[i - 1][1] + DAY);
    assert.equal(ranges.at(-1)[1] + DAY, Date.parse(end) - 29 * DAY);
    assert.equal(days.length, length);
    assert.deepEqual(days[0], { date: first, value: 0, known: true });
    assert.deepEqual(days.at(-1), { date: end, value: 0, known: true });
    if (end === '2028-03-04') assert.deepEqual(days.find(day => day.date === '2028-02-29'),
      { date: '2028-02-29', value: 12, known: true });
    assert.doesNotMatch(JSON.stringify(days), /private|synthetic/);
  }
});

test('missing days and failed historical ranges remain unknown without losing recent data', async () => {
  const periods = [];
  const { days } = await readActivity(base, 'synthetic', async url => {
    const period = new URL(url).searchParams.get('period');
    periods.push(period);
    if (periods.length === 3) return new Response(null, { status: 403 });
    const page = ledger(period, '2028-03-01');
    if (period === '30d') page.series = page.series.filter(point => !point.time.startsWith('2028-02-10'));
    else page.series.splice(3, 1);
    return Response.json(page);
  });
  assert.equal(periods.length, 7);
  assert.deepEqual(days.find(day => day.date === '2028-02-10'), { date: '2028-02-10', value: 0, known: false });
  const [failedFrom, failedTo] = periods[2].split('..');
  assert.ok(days.filter(day => day.date >= failedFrom && day.date <= failedTo).every(day => !day.known));
  assert.ok(days.some(day => day.date < failedFrom && !day.known));
  assert.deepEqual(days.find(day => day.date === '2028-02-29'), { date: '2028-02-29', value: 12, known: true });
});

test('no key, denied recent data or missing gateway end date cannot produce a calendar', async () => {
  let hits = 0;
  const denied = async () => { hits++; return new Response(null, { status: 403 }); };
  assert.equal((await readActivity(base, '', denied)).days, null);
  assert.equal(hits, 0);
  assert.equal((await readActivity(base, 'synthetic', denied)).days, null);
  assert.equal(hits, 1);
  for (const series of [[], [{ time: '2028-02-30T00:00:00Z', calls: 1 }], [{ calls: 1 }]]) {
    assert.equal((await readActivity(base, 'synthetic', async () => Response.json({ period: '30d', bucket: 'day', series }))).days, null);
  }
});

test('the total deadline leaves unrequested history unknown', async t => {
  let now = 0, hits = 0;
  t.mock.method(Date, 'now', () => now);
  const { days } = await readActivity(base, 'synthetic', async url => {
    hits++;
    const period = new URL(url).searchParams.get('period');
    if (period !== '30d') now = 16_000;
    return Response.json(ledger(period, '2028-03-01'));
  });
  assert.equal(hits, 2);
  assert.ok(days.some(day => !day.known));
  assert.deepEqual(days.at(-1), { date: '2028-03-01', value: 0, known: true });
});

test('known days expose only valid input plus output tokens from the existing series', async () => {
  let hits = 0;
  const { days } = await readActivity(base, 'synthetic', async url => {
    hits++;
    const period = new URL(url).searchParams.get('period');
    const page = ledger(period, '2028-03-01');
    if (period === '30d') {
      Object.assign(page.series.find(point => point.time.startsWith('2028-02-29')),
        { input: 100, output: 40, cache_read: 500, cache_write: 200, account: 'private@example.com' });
      Object.assign(page.series.find(point => point.time.startsWith('2028-02-28')), { input: 0, output: 0 });
      Object.assign(page.series.find(point => point.time.startsWith('2028-02-27')), { input: 4 });
      Object.assign(page.series.find(point => point.time.startsWith('2028-02-26')), { input: -1, output: 9 });
      Object.assign(page.series.find(point => point.time.startsWith('2028-02-25')), { input: Number.MAX_SAFE_INTEGER, output: 1 });
      const duplicate = page.series.find(point => point.time.startsWith('2028-02-24'));
      Object.assign(duplicate, { input: 2, output: 3 });
      page.series.splice(page.series.indexOf(duplicate) + 1, 0, { ...duplicate });
    }
    return Response.json(page);
  });
  const day = date => days.find(item => item.date === date);
  assert.equal(hits, 7);
  assert.deepEqual(day('2028-02-29'), { date: '2028-02-29', value: 12, known: true, tokens: 140 });
  assert.equal(day('2028-02-28').tokens, 0);
  for (const date of ['2028-02-27', '2028-02-26', '2028-02-25']) {
    assert.equal(day(date).known, true);
    assert.equal(Object.hasOwn(day(date), 'tokens'), false);
  }
  assert.deepEqual(day('2028-02-24'), { date: '2028-02-24', value: 0, known: false });
  assert.doesNotMatch(JSON.stringify(days), /private|synthetic|cache_read|cache_write/);
});
