const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const KEY = 'timbro-data-v1';
const CFG = { repo: 'test/repo', path: 'data/ore.json', branch: 'main', token: 'fake-test-token' };
const TARGET = JSON.stringify([CFG.repo, CFG.path, CFG.branch]);
const DAY = '2026-09-14';
const blank = () => ({ weeks: {}, turnoSchedule: [], leaveAllowance: {}, leaveCarryOver: {}, yearArchive: {}, calendar: { patronDate: '06-24' } });
const copy = value => JSON.parse(JSON.stringify(value));
const dayData = (permesso = 0, straordinario = 0) => ({
  ...blank(), weeks: { [DAY]: { [DAY]: { permesso, straordinario } } }
});
let server, browser, origin;

before(async () => {
  server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\//, '') || 'index.html');
    if (!file.startsWith(ROOT + path.sep)) return res.writeHead(403).end();
    fs.readFile(file, (err, body) => {
      if (err) return res.writeHead(404).end();
      res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png' })[path.extname(file)] || 'text/plain');
      res.end(body);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.CHROMIUM_EXECUTABLE || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
});
after(async () => {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

async function fixture(t, data = {}, remote = blank(), options = {}) {
  const context = await browser.newContext({ locale: 'it-IT', timezoneId: options.timezone || 'Europe/Rome', viewport: { width: 390, height: 844 }, serviceWorkers: options.sw ? 'allow' : 'block' });
  t.after(() => context.close());
  const page = await context.newPage();
  const state = { context, page, remote: copy(remote), gets: [], puts: [], errors: [], failGet: false, failPut: false, hold: null, active: 0, maxActive: 0, version: 1 };
  page.on('pageerror', err => state.errors.push(err.message));
  await page.route('https://**/*', async route => {
    if (!route.request().url().startsWith('https://api.github.com/')) return route.abort();
    state.active++;
    state.maxActive = Math.max(state.maxActive, state.active);
    try {
      if (route.request().method() === 'GET') {
        state.gets.push(route.request());
        if (state.failGet) return await route.fulfill({ status: 503, json: {} });
        if (state.remote === null) return await route.fulfill({ status: 404, json: {} });
        return await route.fulfill({ json: { sha: `sha-${state.version}`, content: Buffer.from(JSON.stringify(state.remote)).toString('base64') } });
      }
      const body = route.request().postDataJSON();
      const payload = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
      state.puts.push(payload);
      if (state.hold) await state.hold();
      if (state.failPut) return await route.fulfill({ status: 503, json: {} });
      if (state.remote !== null && body.sha !== `sha-${state.version}`) return await route.fulfill({ status: 409, json: {} });
      state.remote = payload;
      state.version++;
      return await route.fulfill({ json: { content: { sha: `sha-${state.version}` } } });
    } finally { state.active--; }
  });
  await page.addInitScript(({ key, seed }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(seed));
  }, { key: KEY, seed: { ...blank(), settings: {}, ...data } });
  await page.clock.setFixedTime(new Date('2026-09-17T10:00:00+02:00'));
  await page.goto(origin);
  await page.locator('.day').first().waitFor();
  if (data.settings?.repo) await settled(page);
  return state;
}
async function settled(page) {
  await page.waitForFunction(() => /^(Sincronizzato|Errore:|Nessun file remoto)/.test(document.querySelector('#appSyncStatus').textContent), null, { timeout: 5000 });
}
const stored = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY);
async function editDay(page, value, field = 'permesso', day = DAY) {
  const input = page.locator(`[data-day="${day}"][data-field="${field}"] input`);
  await input.fill(String(value));
  await input.blur();
}
async function openPeriod(page, start, end) {
  await page.locator('#btnPeriod').click();
  await page.locator('#periodStart').fill(start);
  await page.locator('#periodEnd').fill(end);
}
async function configure(page) {
  await page.locator('#btnSettings').click();
  await page.locator('#cfgRepo').fill(CFG.repo);
  await page.locator('#cfgPath').fill(CFG.path);
  await page.locator('#cfgBranch').fill(CFG.branch);
  await page.locator('#cfgToken').fill(CFG.token);
}

test('typing keeps focus, accepts comma and HH:MM, and displays hours/minutes', async t => {
  const { page, errors } = await fixture(t);
  const input = page.locator(`[data-day="${DAY}"][data-field="permesso"] input`);
  await input.fill('');
  await input.pressSequentially('1,5');
  assert.equal(await input.inputValue(), '1,5');
  assert.equal(await input.evaluate(el => document.activeElement === el), true);
  await input.blur();
  assert.equal((await stored(page)).weeks[DAY][DAY].permesso, 1.5);
  assert.equal(await page.locator('#sumPermesso').textContent(), '2 h 30 min');
  assert.equal(await page.locator('#sumLavorate').textContent(), '37 h 30 min');
  await editDay(page, '2:30');
  assert.equal((await stored(page)).weeks[DAY][DAY].permesso, 2.5);
  await editDay(page, '30min');
  assert.equal((await stored(page)).weeks[DAY][DAY].permesso, 0.5);
  await editDay(page, '1h30');
  assert.equal((await stored(page)).weeks[DAY][DAY].permesso, 1.5);
  assert.equal(await input.inputValue(), '1 h 30 min');
  await page.reload();
  assert.equal(await page.locator('#sumPermesso').textContent(), '2 h 30 min');
  assert.deepEqual(errors, []);
});

test('invalid and negative durations do not replace saved data', async t => {
  const { page } = await fixture(t, dayData(1.5));
  for (const value of ['-1', '8,5', 'Infinity', '1:75', 'abc']) {
    await editDay(page, value);
    assert.equal((await stored(page)).weeks[DAY][DAY].permesso, 1.5);
    assert.equal(await page.locator(`[data-day="${DAY}"][data-field="permesso"] input`).getAttribute('aria-invalid'), 'true');
  }
});

test('annual allowance accepts multiple digits without rewriting the field', async t => {
  const { page } = await fixture(t, dayData(1.5));
  await page.locator('#tabPermessi').click();
  const input = page.locator('#allowanceInput');
  await input.fill('');
  await input.pressSequentially('104,5');
  assert.equal(await input.inputValue(), '104,5');
  assert.equal(await input.evaluate(el => document.activeElement === el), true);
  await input.blur();
  await page.locator('#carryOverInput').fill('2');
  await page.locator('#carryOverInput').blur();
  assert.equal(await page.locator('#permTotal').textContent(), '106 h 30 min');
  assert.equal(await page.locator('#permUsed').textContent(), '37 h 30 min');
  assert.equal(await page.locator('#remainingVal').textContent(), '69 h');
  await page.locator('#tabMonth').click();
  assert.equal(await page.locator('#mSumPermesso').textContent(), '3 h 30 min');
  assert.equal((await stored(page)).syncPending, true);
});

test('opening and browsing weeks does not create stored working days', async t => {
  const { page } = await fixture(t);
  await page.locator('#nextWeek').click();
  await page.locator('#prevWeek').click();
  assert.deepEqual((await stored(page)).weeks, {});
});

test('a two-week period skips weekends, replaces Friday defaults and can be undone', async t => {
  const f = await fixture(t, dayData(1.5, 0.5));
  await f.page.locator('#btnPeriod').click();
  await f.page.locator('#periodStart').fill('2026-09-14');
  await f.page.locator('#periodEnd').fill('2026-09-27');
  assert.match(await f.page.locator('#periodPreview').textContent(), /10 giorni lavorativi · 80 h totali/);
  await f.page.locator('#btnApplyPeriod').click();
  const data = await stored(f.page);
  const entries = Object.values(data.weeks).flatMap(Object.entries);
  assert.equal(entries.length, 10);
  assert.equal(entries.reduce((sum, [,day]) => sum + day.permesso, 0), 80);
  assert.equal(data.weeks[DAY][DAY].straordinario, 0.5);
  assert.equal(data.weeks[DAY]['2026-09-18'].permesso, 8);
  assert.equal(entries.some(([key]) => [0,6].includes(new Date(key + 'T12:00:00').getDay())), false);
  await f.page.locator('#btnUndoPeriod').click();
  assert.deepEqual((await stored(f.page)).weeks, dayData(1.5, 0.5).weeks);
});

test('Christmas and Boxing Day are excluded and a festive Friday has no automatic leave', async t => {
  const { page, errors } = await fixture(t);
  await openPeriod(page, '2025-12-22', '2025-12-26');
  assert.match(await page.locator('#periodPreview').textContent(), /3 giorni lavorativi · 24 h totali/);
  await page.locator('.period-days summary').click();
  assert.equal(await page.locator('[data-period-day="2025-12-25"]').isChecked(), false);
  assert.equal(await page.locator('[data-period-day="2025-12-26"]').isChecked(), false);
  assert.match(await page.locator('#periodDays').textContent(), /Natale/);
  assert.match(await page.locator('#periodDays').textContent(), /Santo Stefano/);
  await page.locator('#btnApplyPeriod').click();
  assert.equal(await page.locator('[data-day="2025-12-26"][data-field="permesso"] input').inputValue(), '0 h');
  assert.equal(await page.locator('#sumPermesso').textContent(), '24 h');
  assert.equal((await stored(page)).weeks['2025-12-22']['2025-12-26'], undefined);
  assert.deepEqual(errors, []);
});

test('Easter Monday moves correctly; Good Friday remains a working day', async t => {
  const { page } = await fixture(t);
  for (const [start, end, monday, count] of [
    ['2024-04-01', '2024-04-02', '2024-04-01', 1],
    ['2025-04-21', '2025-04-22', '2025-04-21', 1],
    ['2026-04-02', '2026-04-07', '2026-04-06', 3],
    ['2027-03-26', '2027-03-30', '2027-03-29', 2],
    ['2011-04-25', '2011-04-26', '2011-04-25', 1]
  ]) {
    await openPeriod(page, start, end);
    assert.match(await page.locator('#periodPreview').textContent(), new RegExp(`${count} ${count === 1 ? 'giorno lavorativo' : 'giorni lavorativi'} · ${count * 8} h totali`));
    await page.locator('.period-days summary').click();
    assert.equal(await page.locator(`[data-period-day="${monday}"]`).isChecked(), false);
    assert.match(await page.locator(`[data-period-day="${monday}"]`).locator('..').textContent(), /Pasquetta/);
    if (start === '2026-04-02') assert.equal(await page.locator('[data-period-day="2026-04-03"]').isChecked(), true);
    await page.locator('#closePeriod').click();
  }
});

test('Saint Francis is a national holiday from 2026 and cross-year ranges use both calendars', async t => {
  const { page } = await fixture(t);
  await openPeriod(page, '2021-10-04', '2021-10-05');
  assert.match(await page.locator('#periodPreview').textContent(), /2 giorni lavorativi · 16 h totali/);
  await page.locator('#closePeriod').click();
  await openPeriod(page, '2027-10-04', '2027-10-05');
  assert.match(await page.locator('#periodPreview').textContent(), /1 giorno lavorativo · 8 h totali/);
  await page.locator('.period-days summary').click();
  assert.equal(await page.locator('[data-period-day="2027-10-04"]').isChecked(), false);
  assert.match(await page.locator('#periodDays').textContent(), /San Francesco/);
  await page.locator('#closePeriod').click();
  await openPeriod(page, '2026-12-21', '2027-01-08');
  assert.match(await page.locator('#periodPreview').textContent(), /12 giorni lavorativi · 96 h totali/);
  await page.locator('.period-days summary').click();
  for (const day of ['2026-12-25', '2027-01-01', '2027-01-06']) assert.equal(await page.locator(`[data-period-day="${day}"]`).isChecked(), false);
});

test('Genoa patron is preset on 24 June and bulk days remain individually editable', async t => {
  const { page } = await fixture(t, { calendar: undefined });
  await openPeriod(page, '2026-06-22', '2026-06-26');
  assert.match(await page.locator('#periodPreview').textContent(), /4 giorni lavorativi · 32 h totali/);
  await page.locator('#calendarOptions summary').click();
  assert.equal(await page.locator('#patronDay').inputValue(), '24');
  assert.equal(await page.locator('#patronMonth').inputValue(), '06');
  assert.match(await page.locator('#patronStatus').textContent(), /Genova/);
  await page.locator('.period-days summary').click();
  assert.equal(await page.locator('[data-period-day="2026-06-24"]').isChecked(), false);
  assert.match(await page.locator('#periodDays').textContent(), /San Giovanni Battista/);
  await page.locator('#btnApplyPeriod').click();
  await editDay(page, '4', 'permesso', '2026-06-23');
  const data = await stored(page);
  assert.equal(data.calendar.patronDate, '06-24');
  assert.equal(data.weeks['2026-06-22']['2026-06-23'].permesso, 4);
  assert.equal(data.weeks['2026-06-22']['2026-06-22'].permesso, 8);
  assert.equal(data.weeks['2026-06-22']['2026-06-25'].permesso, 8);
  assert.equal(data.weeks['2026-06-22']['2026-06-26'].permesso, 8);
  assert.equal(data.weeks['2026-06-22']['2026-06-24'], undefined);
  assert.equal(await page.locator('#sumPermesso').textContent(), '28 h');
});

test('patron settings validate dates, persist on reload and can be removed', async t => {
  const { page } = await fixture(t);
  await openPeriod(page, DAY, '2026-09-18');
  await page.locator('#calendarOptions summary').click();
  await page.locator('#patronDay').selectOption('14');
  await page.locator('#patronMonth').selectOption('09');
  await page.locator('#btnSavePatron').click();
  assert.equal((await stored(page)).calendar.patronDate, '09-14');
  assert.match(await page.locator('#periodPreview').textContent(), /4 giorni lavorativi · 32 h totali/);
  await page.reload();
  await openPeriod(page, DAY, '2026-09-18');
  assert.match(await page.locator('#periodPreview').textContent(), /4 giorni lavorativi · 32 h totali/);
  await page.locator('#calendarOptions summary').click();
  await page.locator('#patronDay').selectOption('31');
  await page.locator('#patronMonth').selectOption('02');
  assert.equal(await page.locator('#btnSavePatron').isDisabled(), true);
  assert.equal((await stored(page)).calendar.patronDate, '09-14');
  await page.locator('#btnClearPatron').click();
  assert.equal((await stored(page)).calendar.patronDate, '');
  assert.match(await page.locator('#periodPreview').textContent(), /5 giorni lavorativi · 40 h totali/);
  await page.reload();
  await openPeriod(page, DAY, '2026-09-18');
  assert.equal(await page.locator('#patronMonth').inputValue(), '');
});

test('manual holiday inclusion and other exceptions survive duration and date changes', async t => {
  const { page } = await fixture(t);
  await openPeriod(page, '2025-12-22', '2025-12-26');
  await page.locator('.period-days summary').click();
  await page.locator('[data-period-day="2025-12-25"]').check();
  await page.locator('[data-period-day="2025-12-22"]').uncheck();
  await page.locator('#periodDuration').selectOption('4');
  await page.locator('#periodEnd').fill('2025-12-29');
  assert.equal(await page.locator('[data-period-day="2025-12-25"]').isChecked(), true);
  assert.equal(await page.locator('[data-period-day="2025-12-22"]').isChecked(), false);
  assert.match(await page.locator('#periodPreview').textContent(), /4 giorni lavorativi · 16 h totali/);
});

test('explicit hours on holidays are preserved when the period excludes those days', async t => {
  const original = { permesso: 2, straordinario: 0.5 };
  const { page } = await fixture(t, { weeks: { '2025-12-22': { '2025-12-26': original } } });
  await openPeriod(page, '2025-12-22', '2025-12-26');
  await page.locator('#btnApplyPeriod').click();
  assert.deepEqual((await stored(page)).weeks['2025-12-22']['2025-12-26'], original);
  await editDay(page, '1h30', 'permesso', '2025-12-26');
  assert.equal((await stored(page)).weeks['2025-12-22']['2025-12-26'].permesso, 1.5);
});

test('patron settings sync to another device and legacy sync bases accept the new calendar', async t => {
  const f = await fixture(t, { settings: CFG });
  await openPeriod(f.page, DAY, '2026-09-18');
  await f.page.locator('#calendarOptions summary').click();
  await f.page.locator('#patronDay').selectOption('18');
  await f.page.locator('#patronMonth').selectOption('09');
  await f.page.locator('#btnSavePatron').click();
  await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('timbro-data-v1')).syncPending === false);
  assert.equal(f.remote.calendar.patronDate, '09-18');
  const oldBase = blank(); delete oldBase.calendar;
  const second = await fixture(t, { settings: CFG, syncBase: oldBase, syncTarget: TARGET }, f.remote);
  assert.equal((await stored(second.page)).calendar.patronDate, '09-18');
  assert.equal(await second.page.locator('#sumPermesso').textContent(), '0 h');
  second.remote.calendar.patronDate = '02-31';
  await second.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await second.page.waitForFunction(() => document.querySelector('#appSyncStatus').textContent.includes('Calendario remoto non valido'));
  assert.equal((await stored(second.page)).calendar.patronDate, '09-18');
});

test('period preview supports exceptions and half-hour overtime', async t => {
  const { page } = await fixture(t);
  await page.locator('#btnPeriod').click();
  await page.locator('#periodField').selectOption('straordinario');
  await page.locator('#periodDuration').selectOption('0.5');
  await page.locator('.period-days summary').click();
  await page.locator(`[data-period-day="${DAY}"]`).uncheck();
  assert.match(await page.locator('#periodPreview').textContent(), /4 giorni lavorativi · 2 h totali/);
  await page.locator('#btnApplyPeriod').click();
  const entries = (await stored(page)).weeks[DAY];
  assert.equal(entries[DAY], undefined);
  assert.equal(entries['2026-09-18'].permesso, 1);
  assert.equal(entries['2026-09-18'].straordinario, 0.5);
  await page.locator('#btnPeriod').click();
  await page.locator('#periodEnd').fill('2026-09-01');
  assert.equal(await page.locator('#btnApplyPeriod').isDisabled(), true);
});

test('a bulk insertion is uploaded once with all selected days', async t => {
  const f = await fixture(t, { settings: CFG });
  await f.page.locator('#btnPeriod').click();
  await f.page.locator('#periodEnd').fill('2026-09-27');
  await f.page.locator('#btnApplyPeriod').click();
  await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('timbro-data-v1')).syncPending === false);
  assert.equal(f.puts.length, 1);
  assert.equal(Object.values(f.remote.weeks).reduce((sum, week) => sum + Object.keys(week).length, 0), 10);
});

test('undo keeps subsequent individual corrections', async t => {
  const { page } = await fixture(t);
  await page.locator('#btnPeriod').click();
  await page.locator('#btnApplyPeriod').click();
  await editDay(page, '2,5');
  await page.locator('#btnUndoPeriod').click();
  assert.equal((await stored(page)).weeks[DAY][DAY].permesso, 2.5);
});

test('storage failure is visible and the in-memory data can be backed up', async t => {
  const { page, errors } = await fixture(t);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Storage full', 'QuotaExceededError'); }; });
  await editDay(page, '1,5');
  assert.match(await page.locator('#appSyncStatus').textContent(), /Salvataggio sul dispositivo non riuscito/);
  await page.locator('#btnSettings').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnBackup').click();
  const content = JSON.parse(fs.readFileSync(await (await downloadPromise).path(), 'utf8'));
  assert.equal(content.weeks[DAY][DAY].permesso, 1.5);
  assert.deepEqual(errors, []);
});

test('startup sync uses saved settings and imports every data section', async t => {
  const remote = { ...dayData(2.5), leaveAllowance: { 2026: 104.5 }, leaveCarryOver: { 2026: 4.5 }, yearArchive: { 2025: { allowance: 104, carryOver: 0, used: 100, remaining: 4, closedAt: '2026-01-01T10:00:00Z' } } };
  const f = await fixture(t, { settings: CFG }, remote);
  const data = await stored(f.page);
  assert.deepEqual(data.settings, CFG);
  for (const key of Object.keys(blank())) assert.deepEqual(data[key], remote[key]);
  assert.equal(f.gets[0].headers().authorization, `Bearer ${CFG.token}`);
  assert.equal(f.puts.length, 0);
  assert.deepEqual(f.errors, []);
});

test('a missing remote file never clears local data and an explicit push recreates it', async t => {
  const original = dayData(1.5, 0.5);
  const f = await fixture(t, { ...original, settings: CFG, syncBase: copy(original), syncTarget: TARGET }, null);
  assert.deepEqual((await stored(f.page)).weeks, original.weeks);
  assert.equal(f.puts.length, 0);
  await f.page.locator('#btnSettings').click();
  await f.page.locator('#btnPush').click();
  await settled(f.page);
  assert.deepEqual(f.remote.weeks, original.weeks);
  assert.equal(f.puts.length, 1);
});

test('auto push includes allowances, carryover and archives without credentials', async t => {
  const remote = { ...dayData(), leaveAllowance: { 2026: 104.5 }, leaveCarryOver: { 2026: 4.5 } };
  const f = await fixture(t, { settings: CFG }, remote);
  await editDay(f.page, '1,5');
  await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('timbro-data-v1')).syncPending === false);
  assert.equal(f.puts.length, 1);
  assert.deepEqual(Object.keys(f.puts[0]).sort(), Object.keys(blank()).sort());
  assert.equal(f.puts[0].weeks[DAY][DAY].permesso, 1.5);
  assert.deepEqual(f.puts[0].leaveAllowance, remote.leaveAllowance);
  assert.equal(JSON.stringify(f.puts[0]).includes(CFG.token), false);
  const count = f.gets.length;
  await f.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await f.page.waitForFunction(() => document.querySelector('#appSyncStatus').textContent.startsWith('Sincronizzato'));
  assert.equal(f.gets.length, count + 1);
});

test('annual edits and year closure are sent to GitHub', async t => {
  const f = await fixture(t, { settings: CFG });
  await f.page.locator('#tabPermessi').click();
  await f.page.locator('#allowanceInput').fill('104,5');
  await f.page.locator('#allowanceInput').blur();
  await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('timbro-data-v1')).syncPending === false);
  assert.equal(f.remote.leaveAllowance[2026], 104.5);
  f.page.once('dialog', dialog => dialog.accept());
  await f.page.locator('#btnCloseYear').click();
  await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('timbro-data-v1')).syncPending === false);
  assert.equal(f.remote.yearArchive[2026].remaining, 68.5);
  assert.equal(f.remote.leaveCarryOver[2027], 68.5);
});

test('failed uploads remain pending across reload and retry automatically', async t => {
  const f = await fixture(t, { settings: CFG }, dayData());
  f.failPut = true;
  await editDay(f.page, '1,5');
  await f.page.waitForFunction(() => document.querySelector('#appSyncStatus').textContent.startsWith('Errore:'));
  assert.equal((await stored(f.page)).syncPending, true);
  assert.equal(f.remote.weeks[DAY][DAY].permesso, 0);
  f.failPut = false;
  await f.page.reload();
  await settled(f.page);
  assert.equal(f.remote.weeks[DAY][DAY].permesso, 1.5);
  assert.equal((await stored(f.page)).syncPending, false);
});

test('independent remote and local edits merge; same-field conflicts preserve both sides', async t => {
  const base = dayData();
  const f = await fixture(t, { settings: CFG }, base);
  f.remote.weeks[DAY][DAY].straordinario = 0.5;
  f.version++;
  await editDay(f.page, '1,5');
  await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('timbro-data-v1')).syncPending === false);
  assert.deepEqual(f.remote.weeks[DAY][DAY], { permesso: 1.5, straordinario: 0.5 });
  f.remote.weeks[DAY][DAY].permesso = 3;
  f.version++;
  await editDay(f.page, '2,0');
  await f.page.waitForFunction(() => document.querySelector('#appSyncStatus').textContent.includes('Conflitto'));
  assert.equal(f.remote.weeks[DAY][DAY].permesso, 3);
  assert.equal((await stored(f.page)).weeks[DAY][DAY].permesso, 2);
  assert.equal((await stored(f.page)).syncPending, true);
});

for (const keepLocal of [true, false]) {
  test(`conflicts can keep ${keepLocal ? 'local' : 'remote'} values after downloading a backup`, async t => {
    const f = await fixture(t, { settings: CFG }, dayData());
    f.remote.weeks[DAY][DAY].permesso = 3;
    f.remote.weeks[DAY]['2026-09-15'] = { permesso: 1, straordinario: 0 };
    f.version++;
    await editDay(f.page, '2,5');
    await f.page.waitForFunction(() => document.querySelector('#appSyncStatus').textContent.includes('Conflitto'));
    await f.page.locator('#btnSettings').click();
    assert.match(await f.page.locator('#conflictList').textContent(), /Dispositivo: 2 h 30 min/);
    const downloadPromise = f.page.waitForEvent('download');
    await f.page.locator(keepLocal ? '#btnKeepLocal' : '#btnKeepRemote').click();
    const backup = JSON.parse(fs.readFileSync(await (await downloadPromise).path(), 'utf8'));
    assert.equal(backup.weeks[DAY][DAY].permesso, 2.5);
    await settled(f.page);
    assert.equal(f.remote.weeks[DAY][DAY].permesso, keepLocal ? 2.5 : 3);
    assert.equal((await stored(f.page)).weeks[DAY][DAY].permesso, keepLocal ? 2.5 : 3);
    assert.equal(f.remote.weeks[DAY]['2026-09-15'].permesso, 1);
    assert.equal(await f.page.locator('#syncConflict').isHidden(), true);
    assert.deepEqual(f.errors, []);
  });
}

test('edits made during an upload are preserved and requests stay sequential', async t => {
  const f = await fixture(t, { settings: CFG }, dayData());
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  f.hold = () => hold;
  await editDay(f.page, '1');
  await f.page.waitForFunction(() => document.querySelector('#btnPush').disabled);
  while (f.puts.length === 0) await new Promise(resolve => setTimeout(resolve, 10));
  await editDay(f.page, '2,5');
  release();
  f.hold = null;
  await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('timbro-data-v1')).syncPending === false);
  assert.equal(f.remote.weeks[DAY][DAY].permesso, 2.5);
  assert.equal(f.puts.length, 2);
  assert.equal(f.maxActive, 1);
});

test('legacy remote files retain local allowances and malformed files do not replace data', async t => {
  const f = await fixture(t, { settings: CFG, leaveAllowance: { 2026: 104.5 }, leaveCarryOver: { 2026: 3 } }, { weeks: {}, turnoSchedule: [] });
  await f.page.waitForFunction(() => JSON.parse(localStorage.getItem('timbro-data-v1')).syncPending === false);
  assert.equal((await stored(f.page)).leaveAllowance[2026], 104.5);
  f.remote = { weeks: [] };
  await f.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await f.page.waitForFunction(() => document.querySelector('#appSyncStatus').textContent.startsWith('Errore:'));
  assert.equal((await stored(f.page)).leaveAllowance[2026], 104.5);
  assert.deepEqual(f.errors, []);
});

test('turn alternation uses local calendar dates in American timezones', async t => {
  const f = await fixture(t, { turnoSchedule: [{ from: DAY, entrata: '07:00' }] }, blank(), { timezone: 'America/Los_Angeles' });
  assert.equal(await f.page.locator('#turnoCurrentLabel').textContent(), 'Entrata 07:00');
  await f.page.locator('#nextWeek').click();
  assert.equal(await f.page.locator('#turnoCurrentLabel').textContent(), 'Entrata 09:00');
});

test('PDF export downloads a real file named after the selected year', async t => {
  const { page, errors } = await fixture(t, { leaveAllowance: { 2026: 104.5 } });
  await page.locator('#tabPermessi').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportPdf').click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), 'timbro-riepilogo-2026.pdf');
  const file = await download.path();
  assert.equal(fs.readFileSync(file).subarray(0, 5).toString(), '%PDF-');
  if (process.env.TIMBRO_ARTIFACTS) {
    fs.mkdirSync(process.env.TIMBRO_ARTIFACTS, { recursive: true });
    await download.saveAs(path.join(process.env.TIMBRO_ARTIFACTS, download.suggestedFilename()));
  }
  assert.deepEqual(errors, []);
});

test('backup exports every data section and excludes settings and tokens', async t => {
  const { page } = await fixture(t, { settings: CFG, leaveAllowance: { 2026: 104.5 } });
  await page.locator('#btnSettings').click();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnBackup').click();
  const download = await downloadPromise;
  const content = fs.readFileSync(await download.path(), 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(content)).sort(), Object.keys(blank()).sort());
  assert.equal(content.includes(CFG.token), false);
});

test('mobile layout fits at 320, 375 and 430 pixels', async t => {
  const { page } = await fixture(t, dayData(1.5));
  for (const width of [320, 375, 430, 768]) {
    await page.setViewportSize({ width, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `horizontal overflow at ${width}px`);
    for (const tab of ['#tabPermessi', '#tabMonth', '#tabWeek']) {
      await page.locator(tab).click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${tab} overflows at ${width}px`);
    }
    await page.locator('#btnPeriod').click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `period form overflows at ${width}px`);
    await page.locator('#calendarOptions summary').click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `calendar form overflows at ${width}px`);
    await page.locator('#calendarOptions summary').click();
    await page.locator('#closePeriod').click();
  }
  if (process.env.TIMBRO_ARTIFACTS) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(process.env.TIMBRO_ARTIFACTS, 'timbro-mobile.png'), fullPage: true });
    await page.locator('#btnPeriod').click();
    await page.locator('#periodStart').fill('2026-06-22');
    await page.locator('#periodEnd').fill('2026-06-26');
    await page.locator('.period-days summary').click();
    await page.screenshot({ path: path.join(process.env.TIMBRO_ARTIFACTS, 'timbro-periodo.png') });
  }
});

test('service worker activation preserves caches belonging to other apps', async () => {
  const handlers = {}, deleted = [];
  let claim = false, task;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), {
    self: { addEventListener: (name, fn) => { handlers[name] = fn; }, clients: { claim: async () => { claim = true; } } },
    caches: { keys: async () => ['other-app-cache', 'timbro-cache-v4', 'timbro-cache-v5'], delete: async key => { deleted.push(key); } }
  });
  handlers.activate({ waitUntil: promise => { task = promise; } });
  await task;
  assert.deepEqual(deleted, ['timbro-cache-v4']);
  assert.equal(claim, true);
});

test('installed app and PDF export work offline', async t => {
  const f = await fixture(t, { leaveAllowance: { 2026: 104.5 } }, blank(), { sw: true });
  await f.page.evaluate(() => navigator.serviceWorker.ready);
  await f.page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await f.context.setOffline(true);
  await f.page.reload({ waitUntil: 'domcontentloaded' });
  await f.page.locator('#tabPermessi').click();
  const downloadPromise = f.page.waitForEvent('download');
  await f.page.locator('#btnExportPdf').click();
  assert.equal((await downloadPromise).suggestedFilename(), 'timbro-riepilogo-2026.pdf');
  assert.equal(await f.page.locator('#permTotal').textContent(), '104 h 30 min');
  await f.page.locator('#tabWeek').click();
  await openPeriod(f.page, '2025-12-22', '2025-12-26');
  assert.match(await f.page.locator('#periodPreview').textContent(), /3 giorni lavorativi · 24 h totali/);
  assert.deepEqual(f.errors, []);
});
