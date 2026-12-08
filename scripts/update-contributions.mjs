import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const USER = 'Prathamesh51-debug';
const RAW_REPO = 'https://raw.githubusercontent.com/' + USER + '/' + USER + '/';
const RAW_REPO_PATTERN = 'https://raw\\.githubusercontent\\.com/' + USER + '/' + USER + '/';
const DAY = 86_400_000;
const PALETTE = ['#eaf0fa', '#a4c6ff', '#6398fc', '#3373ed', '#1748c9'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DATE_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const FULL_DATE_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const SHORT_DATE_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const MONTH_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

const utc = date => new Date(date + 'T00:00:00Z');
const iso = date => date.toISOString().slice(0, 10);
const number = value => value.toLocaleString('en-US');
const calendarUrl = (start, end) => 'https://github.com/users/' + USER + '/contributions?from=' + start + '&to=' + end;

function attribute(tag, name) {
  return tag.match(new RegExp('(?:^|\\s)' + name + '="([^"]*)"'))?.[1];
}

export function parseCalendar(html, start, end) {
  const countsById = new Map();
  for (const [, tag, tooltip] of html.matchAll(/(<tool-tip\b[^>]*>)([^<]*)<\/tool-tip>/g)) {
    const id = attribute(tag, 'for');
    const value = tooltip.trim().match(/^(No|[\d,]+) contributions? on /)?.[1];
    if (!id || value === undefined) continue;
    if (countsById.has(id)) throw new Error('Duplicate contribution tooltip: ' + id);
    countsById.set(id, value === 'No' ? 0 : Number(value.replaceAll(',', '')));
  }

  const byDate = new Map();
  for (const [tag] of html.matchAll(/<td\b[^>]*\bdata-date="[\d-]+"[^>]*>/g)) {
    const date = attribute(tag, 'data-date');
    if (date < start || date > end) continue;
    const id = attribute(tag, 'id');
    const level = attribute(tag, 'data-level');
    const count = countsById.get(id);
    if (byDate.has(date)) throw new Error('Duplicate calendar date: ' + date);
    if (!/^[0-4]$/.test(level) || !Number.isSafeInteger(count) || count < 0 || (level === '0') !== (count === 0)) {
      throw new Error('Invalid contribution count or activity level for ' + date);
    }
    byDate.set(date, { date, count, level: Number(level) });
  }

  const result = [];
  for (let time = +utc(start); time <= +utc(end); time += DAY) {
    const date = iso(new Date(time));
    const day = byDate.get(date);
    if (!day) throw new Error('GitHub calendar is missing ' + date);
    result.push(day);
  }
  if (!result.length || result.length !== byDate.size) throw new Error('Unexpected GitHub calendar date range');
  return result;
}

export function summarize(days) {
  const months = Array(12).fill(0);
  let total = 0;
  let active = 0;
  let longest = 0;
  let streak = 0;

  for (const [index, { date, count }] of days.entries()) {
    total += count;
    months[utc(date).getUTCMonth()] += count;
    if (count) {
      active++;
      streak++;
      longest = Math.max(longest, streak);
    } else if (index < days.length - 1) {
      // Today may still get a contribution. A zero yesterday breaks the streak.
      streak = 0;
    }
  }
  return { months, total, active, longest, current: streak };
}

function replaceOne(source, pattern, replacement) {
  const matched = [...source.matchAll(pattern)];
  if (matched.length !== 1) throw new Error('Expected one template field for ' + pattern);
  return source.replace(pattern, replacement);
}

function replaceText(svg, id, value) {
  return replaceOne(svg, new RegExp('(<text id="' + id + '"[^>]*>)[^<]*(</text>)', 'g'), (_, open, close) => open + value + close);
}

function replaceGroup(svg, id, contents) {
  return replaceOne(svg, new RegExp('(<g id="' + id + '">)[\\s\\S]*?(</g>)', 'g'), (_, open, close) => open + contents + close);
}

function replaceDescription(svg, description) {
  svg = replaceOne(svg, /(<svg\b[^>]*\baria-label=")[^"]*(")/g, (_, open, close) => open + description + close);
  return replaceOne(svg, /(<svg\b[^>]*>\s*)<title>[^<]*<\/title>/g, (_, open) => open + '<title>' + description + '</title>');
}

function calendarLabel(x, y, label, anchor = 'start') {
  return '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor +
    '" font-family="Arial,Helvetica,sans-serif" font-size="11" fill="#4b5f7a">' + label + '</text>';
}

function renderCalendar(svg, days, total) {
  const start = utc(days[0].date);
  const end = utc(days.at(-1).date);
  const year = end.getUTCFullYear();
  const firstWeekOffset = start.getUTCDay();
  const weeks = Math.ceil(((Date.UTC(year + 1, 0, 1) - +start) / DAY + firstWeekOffset) / 7);
  const step = 772 / weeks;
  const months = [];
  const weekdayLabels = WEEKDAYS.map((name, row) => calendarLabel(36, (62 + row * step + 9).toFixed(2), name, 'end'));
  const cells = days.map(({ date, count, level }, index) => {
    const day = utc(date);
    const column = Math.floor((index + firstWeekOffset) / 7);
    const weekday = day.getUTCDay();
    const x = 44 + column * step;
    const y = 62 + weekday * step;
    if (day.getUTCDate() === 1) {
      const label = MONTH_FORMAT.format(day);
      months.push(calendarLabel(Math.min(x, 792).toFixed(2), 52, label));
    }
    const animation = level ? ' active" style="animation-delay:' + (0.18 + column * 0.017 + weekday * 0.012).toFixed(3) + 's"' : '"';
    const size = (step - 3).toFixed(2);
    const description = number(count) + (count === 1 ? ' contribution on ' : ' contributions on ') + FULL_DATE_FORMAT.format(day);
    return '<rect data-date="' + date + '" x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + size +
      '" height="' + size + '" rx="1.7" fill="' + PALETTE[level] + '" class="dot' + animation +
      '><title>' + description + '</title></rect>';
  });
  const description = 'Public GitHub contributions, ' + number(total) + ', ' +
    DATE_FORMAT.format(start) + ' through ' + DATE_FORMAT.format(end) + ', ' + year + '.';
  svg = replaceDescription(svg, description);
  svg = replaceText(svg, 'calendar-year', 'CONTRIBUTIONS / ' + year);
  svg = replaceText(svg, 'calendar-range', SHORT_DATE_FORMAT.format(start) + '–' + SHORT_DATE_FORMAT.format(end) + '  ·  Public GitHub calendar');
  svg = replaceGroup(svg, 'calendar-months', months.concat(weekdayLabels).join(''));
  return replaceGroup(svg, 'calendar-days', cells.join(''));
}

function renderMonthly(svg, stats, end) {
  const { months, total, active, longest, current } = stats;
  const year = end.getUTCFullYear();
  const peak = Math.max(1, ...months);
  const bars = months.map((count, index) => {
    const height = count * 170 / peak;
    const x = 265 + index * 45;
    const y = 226 - height;
    const highlighted = count === peak;
    const animation = (0.82 + index * 0.055).toFixed(3);
    const bar = '<rect x="' + x + '" y="' + y.toFixed(4) + '" width="36" height="' + height.toFixed(4) +
      '" rx="2" fill="url(#monthly-' + (highlighted ? 'peak' : 'blue') + ')" class="bar" style="animation-delay:' + animation + 's"/>';
    if (!highlighted) return bar;
    return bar + '<text x="' + (x + 18) + '" y="' + (y - 10).toFixed(2) +
      '" class="peak-label" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="14" font-weight="700" fill="#214eaf">' + number(count) + '</text>';
  });
  const description = year + ' monthly contributions: [' + months.join(', ') + ']. ' + number(total) + ' contributions, ' +
    active + ' active days, longest streak ' + longest + ' days, current streak ' + current + ' days as of ' + DATE_FORMAT.format(end) + '.';
  const lastDayOfMonth = new Date(Date.UTC(year, end.getUTCMonth() + 1, 0)).getUTCDate();
  svg = replaceDescription(svg, description);
  svg = replaceText(svg, 'monthly-total', number(total));
  svg = replaceText(svg, 'monthly-active', active + ' active days  /  ' + longest + '-day best streak');
  svg = replaceText(svg, 'monthly-current', 'Current streak: ' + current + ' days');
  svg = replaceText(svg, 'monthly-partial', end.getUTCDate() === lastDayOfMonth ? '' : MONTH_FORMAT.format(end) + ' partial');
  return replaceGroup(svg, 'monthly-bars', bars.join(''));
}

export function refreshCards(files, days) {
  const stats = summarize(days);
  const start = days[0].date;
  const end = days.at(-1).date;
  const date = utc(end);
  const year = date.getUTCFullYear();
  const range = SHORT_DATE_FORMAT.format(utc(start)) + '–' + SHORT_DATE_FORMAT.format(date) + ' ' + year;
  const description = 'Monthly contribution counts: ' + number(stats.total) + ' contributions, ' + stats.active +
    ' active days, ' + stats.longest + '-day best streak, ' + stats.current + '-day current streak as of ' +
    SHORT_DATE_FORMAT.format(date) + ', ' + year;
  const link = calendarUrl(start, end).replace('&', '&amp;');
  const calendar = renderCalendar(files.calendar, days, stats.total);
  const monthly = renderMonthly(files.monthly, stats, date);
  let readme = files.readme;
  for (const [asset, svg, alt] of [['calendar', calendar, 'Public contributions calendar, ' + range], ['monthly', monthly, description]]) {
    // The browser sees a new image URL only when the SVG content changes.
    const version = createHash('sha256').update(svg).digest('hex').slice(0, 12);
    const previousHost = '(?:' + RAW_REPO_PATTERN + '(main|[a-f0-9]{40})/)?';
    const pattern = new RegExp('(<a href=")https://github\\.com/users/' + USER +
      '/contributions\\?from=[\\d-]+&amp;to=[\\d-]+("><img src=")' + previousHost +
      'assets/' + asset + '\\.svg(?:\\?v=([a-f0-9]{12}))?("[^>]* alt=")[^"]*(")', 'g');
    readme = replaceOne(readme, pattern, (_, a, b, previousRef, previousVersion, c, d) => {
      const ref = previousRef && previousVersion === version ? previousRef : 'main';
      const src = RAW_REPO + ref + '/assets/' + asset + '.svg?v=' + version;
      return a + link + b + src + c + alt + d;
    });
  }
  return { readme, calendar, monthly };
}

export function pinCardUrls(readme, revision) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Expected a full Git commit SHA');
  // Publish a new URL only for cards that changed, and use the commit containing those exact bytes.
  const pattern = new RegExp('(src=")' + RAW_REPO_PATTERN + 'main(/assets/(?:calendar|monthly)\\.svg\\?v=[a-f0-9]{12}")', 'g');
  return readme.replace(pattern, (_, open, suffix) => open + RAW_REPO + revision + suffix);
}

async function fetchCalendar(start, end) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(calendarUrl(start, end), {
        headers: { 'User-Agent': USER + ' profile card updater', 'Accept-Language': 'en-US', 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error('GitHub calendar returned HTTP ' + response.status);
      return parseCalendar(await response.text(), start, end);
    } catch (error) {
      if (attempt === 3) throw error;
      await delay(1000 * attempt);
    }
  }
}

async function main() {
  const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', dateStyle: 'short' }).formatToParts();
  const dateParts = Object.fromEntries(now.map(({ type, value }) => [type, value]));
  const end = dateParts.year + '-' + dateParts.month.padStart(2, '0') + '-' + dateParts.day.padStart(2, '0');
  const start = dateParts.year + '-01-01';
  const days = await fetchCalendar(start, end);
  const paths = { calendar: 'assets/calendar.svg', monthly: 'assets/monthly.svg', readme: 'README.md' };
  const files = Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([key, path]) => [
    key, await readFile(new URL('../' + path, import.meta.url), 'utf8'),
  ])));
  const rendered = refreshCards(files, days);
  for (const [key, path] of Object.entries(paths)) {
    if (rendered[key] !== files[key]) await writeFile(new URL('../' + path, import.meta.url), rendered[key], 'utf8');
  }
  const stats = summarize(days);
  console.log('Updated ' + days.length + ' public calendar days through ' + end + ', with ' + number(stats.total) + ' contributions.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--pin') {
    const readme = new URL('../README.md', import.meta.url);
    const before = await readFile(readme, 'utf8');
    const after = pinCardUrls(before, process.argv[3]);
    if (before !== after) await writeFile(readme, after, 'utf8');
  } else {
    await main();
  }
}
