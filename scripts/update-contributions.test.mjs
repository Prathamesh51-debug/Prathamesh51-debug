import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { parseCalendar, summarize, refreshCards, pinCardUrls } from './update-contributions.mjs';

function day(date, count, level) {
  return '<td id="day-' + date + '" data-level="' + level + '" data-date="' + date + '"></td>' +
    '<tool-tip for="day-' + date + '">' +
    (count ? count.toLocaleString('en-US') : 'No') + ' ' +
    (count === 1 ? 'contribution' : 'contributions') + ' on January 1st.</tool-tip>';
}

test('reads exact counts from tooltips and ignores days outside the requested range', () => {
  const html = day('2028-02-29', 1, 1) + day('2028-03-01', 1234, 4) + day('2028-03-02', 0, 0);
  const days = parseCalendar(html, '2028-02-29', '2028-03-01');
  assert.deepEqual(days, [
    { date: '2028-02-29', count: 1, level: 1 },
    { date: '2028-03-01', count: 1234, level: 4 },
  ]);
  assert.throws(() => parseCalendar(html, '2028-02-28', '2028-03-01'), /missing.*2028-02-28/i);
  assert.throws(() => parseCalendar(html + day('2028-03-01', 1, 1), '2028-02-29', '2028-03-01'), /duplicate/i);
});

test('preserves an active streak when the current day is still empty', () => {
  const html = [day('2026-01-01', 2, 1), day('2026-01-02', 1, 1), day('2026-01-03', 0, 0)].join('');
  const days = parseCalendar(html, '2026-01-01', '2026-01-03');
  assert.deepEqual(summarize(days), {
    months: [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    total: 3, active: 2, longest: 2, current: 2,
  });
});

test('updates both cards and their README links while preserving the portfolio banner', () => {
  const files = {
    calendar: readFileSync(new URL('../assets/calendar.svg', import.meta.url), 'utf8'),
    monthly: readFileSync(new URL('../assets/monthly.svg', import.meta.url), 'utf8'),
    readme: readFileSync(new URL('../README.md', import.meta.url), 'utf8'),
  };
  const html = day('2028-01-01', 7, 3) + day('2028-01-02', 1, 1);
  const days = parseCalendar(html, '2028-01-01', '2028-01-02');
  const rendered = refreshCards(files, days);
  assert.equal(rendered.readme.split(/\r?\n/)[0], files.readme.split(/\r?\n/)[0]);
  assert.match(rendered.readme, /from=2028-01-01&amp;to=2028-01-02/);
  assert.match(rendered.calendar, /CONTRIBUTIONS \/ 2028/);
  assert.match(rendered.calendar, /class="dot active"/);
  assert.match(rendered.monthly, /8 contributions, 2 active days/);
  assert.match(rendered.monthly, /JAN|Jan/);
  assert.match(rendered.calendar, /prefers-reduced-motion:reduce/);
  assert.match(rendered.monthly, /prefers-reduced-motion:reduce/);
  assert.deepEqual(refreshCards(rendered, days), rendered);
});

test('fresh card URLs change only when their SVG content changes', () => {
  const files = {
    calendar: readFileSync(new URL('../assets/calendar.svg', import.meta.url), 'utf8'),
    monthly: readFileSync(new URL('../assets/monthly.svg', import.meta.url), 'utf8'),
    readme: readFileSync(new URL('../README.md', import.meta.url), 'utf8'),
  };
  const days = parseCalendar(day('2028-01-01', 7, 3) + day('2028-01-02', 1, 1), '2028-01-01', '2028-01-02');
  const first = refreshCards(files, days);
  const updated = refreshCards(first, [{ ...days[0], count: 8 }, days[1]]);
  const url = (readme, card) => readme.match(new RegExp('src="([^"]+/assets/' + card + '\\.svg\\?v=[a-f0-9]{12})"'))?.[1];
  for (const card of ['calendar', 'monthly']) {
    assert.ok(url(first.readme, card));
    assert.equal(url(first.readme, card), url(refreshCards(first, days).readme, card));
  }
  const revision = 'a'.repeat(40);
  const pinned = { ...first, readme: pinCardUrls(first.readme, revision) };
  assert.deepEqual(refreshCards(pinned, days), pinned);
  assert.equal(pinCardUrls(pinned.readme, 'b'.repeat(40)), pinned.readme);
  const changed = refreshCards(pinned, [{ ...days[0], count: 8 }, days[1]]);
  assert.equal(changed.readme, updated.readme);
  assert.match(url(pinCardUrls(changed.readme, 'b'.repeat(40)), 'monthly'), new RegExp('/' + 'b'.repeat(40) + '/assets/'));
  assert.notEqual(url(updated.readme, 'monthly'), url(first.readme, 'monthly'));
  assert.notEqual(url(updated.readme, 'calendar'), url(first.readme, 'calendar'));
  assert.match(first.calendar, /data-date="2028-01-02"/);
  assert.match(first.calendar, />Mon<\/text>/);
  assert.match(first.calendar, />Fri<\/text>/);
  assert.match(first.calendar, /1 contribution on January 2, 2028/);
});

