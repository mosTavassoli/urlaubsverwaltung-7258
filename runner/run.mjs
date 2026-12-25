// One employee has 10 vacation days and asks for two different 7-day vacations.
// Everything a user or the office does goes through the real web pages in real browsers.
// The database is used only to clean up between trials and to count what was saved.
import { chromium } from 'playwright';
import pg from 'pg';
import { writeFileSync } from 'node:fs';

const APP = 'http://localhost:8080';
const TRIALS = Number(process.env.TRIALS ?? 50);
const DELAY_TRIALS = Number(process.env.DELAY_TRIALS ?? 20);
const log = (...a) => console.log(...a);

for (let i = 0; ; i++) {
  try { if ((await fetch(APP + '/actuator/health')).ok) break; } catch { /* not up yet */ }
  if (i > 150) throw new Error('the app did not start');
  await new Promise(r => setTimeout(r, 2000));
}

const db = new pg.Client({ connectionString: 'postgres://urlaubsverwaltung:urlaubsverwaltung@localhost:5432/urlaubsverwaltung' });
await db.connect();
const reset = () => db.query('DELETE FROM application_comment; DELETE FROM application');
const saved = async () => (await db.query('SELECT id, start_date::text, end_date::text, status FROM application ORDER BY start_date')).rows;

// Two periods of 7 working days (Monday to Tuesday of the next week) next year, starting on the first Monday of February.
const year = new Date().getFullYear() + 1;
const monday = new Date(Date.UTC(year, 1, 1));
while (monday.getUTCDay() !== 1) monday.setUTCDate(monday.getUTCDate() + 1);
const day = n => { const d = new Date(monday); d.setUTCDate(d.getUTCDate() + n); return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`; };
const periods = [[day(0), day(8)], [day(14), day(22)]];

const browser = await chromium.launch();
const newSession = () => browser.newContext({ locale: 'en-GB', viewport: { width: 1280, height: 1000 } });
async function login(context, user) {
  const page = await context.newPage();
  await page.goto(APP + '/');
  await page.locator('#username').fill(`${user}@focus-shift.de`);
  await page.locator('#password').fill('secret');
  await page.locator('#kc-login').click();
  await page.waitForURL(/\/overview/);
  return page;
}

// The first person to log in becomes the office. The office gives the employee 10 days for next year.
const office = await login(await newSession(), 'office');
const sessionA = await newSession();
const sessionB = await newSession();
const a = await login(sessionA, 'user');
const b = await login(sessionB, 'user');
const personId = a.url().match(/person\/(\d+)/)[1];
for (const [y, days] of [[year - 1, 0], [year, 10]]) {
  await office.goto(`${APP}/web/person/${personId}/account?year=${y}`);
  await office.locator('#annualVacationDays').fill('10');
  await office.locator('#actualVacationDays').fill(String(days));
  await office.locator('#remainingVacationDays').fill('0');
  await office.locator('#holiday-account-settings-form button[type=submit]').first().click();
  await office.waitForLoadState('networkidle');
}
log('setup: accounts', JSON.stringify((await db.query('SELECT valid_from::text, actual_vacation_days, remaining_vacation_days FROM account WHERE person_id = $1 ORDER BY valid_from', [personId])).rows));

async function fillForm(page, [from, to]) {
  await page.goto(APP + '/web/application/new');
  await page.locator('duet-date-picker #from').fill(from);
  await page.locator('duet-date-picker #to').fill(to);
  await page.locator('duet-date-picker #to').blur();
  await page.waitForLoadState('networkidle');
}

// Click the real button and report what the user sees.
async function submit(page) {
  const sent = page.waitForRequest(r => r.method() === 'POST' && r.url() === APP + '/web/application');
  await page.locator('button#apply-application').click();
  const request = await sent;
  const response = await request.response();
  const start = request.timing().startTime + Math.max(0, request.timing().requestStart);
  if (response.status() === 302) {
    await page.waitForURL(/\/web\/application\/\d+/);
    return { start, outcome: 'accepted' };
  }
  await page.waitForLoadState('domcontentloaded');
  const alert = page.locator('.alert-danger').first();
  await alert.waitFor({ timeout: 5000 }).catch(() => {});
  const text = (await alert.count()) ? (await alert.innerText()).trim() : '';
  return { start, outcome: response.status() === 200 && text ? 'refused: ' + text : `UNEXPECTED ${response.status()} ${page.url()}` };
}

const overview = async (page, name) => {
  await page.goto(`${APP}/web/person/${personId}/overview?year=${year}`);
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: `/results/${name}.png`, fullPage: true });
};

const results = { image: 'urlaubsverwaltung/urlaubsverwaltung:6.30.0', date: new Date().toISOString(), year, periods, arms: [] };

// Control: one request after the other.
await reset();
await overview(a, '1-before');
await fillForm(a, periods[0]);
await fillForm(b, periods[1]);
const first = await submit(a);
const second = await submit(b);
await b.screenshot({ path: '/results/2-one-after-the-other-refused.png', fullPage: true });
results.sequential = { first: first.outcome, second: second.outcome, saved: await saved() };
log('one after the other:', first.outcome, '|', second.outcome, '| saved', results.sequential.saved.length);

async function arm(name, pageA, pageB, trials, delay = 0) {
  const rows = [];
  for (let t = 0; t < trials; t++) {
    await reset();
    await Promise.all([fillForm(pageA, periods[0]), fillForm(pageB, periods[1])]);
    const [x, y] = await Promise.all([
      submit(pageA),
      (delay ? new Promise(r => setTimeout(r, delay)) : Promise.resolve()).then(() => submit(pageB)),
    ]);
    const n = (await saved()).length;
    rows.push({ gapMs: Math.round((y.start - x.start) * 10) / 10, a: x.outcome, b: y.outcome, saved: n });
    if (n === 2 && !results.screenshot) {
      results.screenshot = `${name}, trial ${t + 1}`;
      results.example = await saved();
      await overview(pageA, '3-at-the-same-time-both-accepted');
      await office.goto(`${APP}/web/application`);
      await office.waitForLoadState('networkidle');
      await office.screenshot({ path: '/results/4-what-the-office-sees.png', fullPage: true });
    }
  }
  const both = rows.filter(r => r.saved === 2);
  const one = rows.filter(r => r.saved === 1);
  const unexpected = rows.filter(r => /UNEXPECTED/.test(r.a + r.b) || r.saved < 1).length;
  const range = l => l.length ? `${Math.min(...l.map(r => Math.abs(r.gapMs)))} to ${Math.max(...l.map(r => Math.abs(r.gapMs)))} ms` : '-';
  log(`${name}: both accepted ${both.length} of ${trials}, unexpected ${unexpected}, real gap when both accepted ${range(both)}, when one was refused ${range(one)}`);
  results.arms.push({ name, delay, trials, bothAccepted: both.length, oneRefused: one.length, unexpected, rows });
}

await arm('two browsers, clicked together', a, b, TRIALS);
const tab = await sessionA.newPage();
await arm('two tabs of one browser, clicked together', a, tab, TRIALS);
for (const delay of [10, 20, 50, 100, 200]) {
  await arm(`two browsers, second click ${delay} ms later`, a, b, DELAY_TRIALS, delay);
}

writeFileSync('/results/results.json', JSON.stringify(results, null, 2));
await browser.close();
await db.end();
