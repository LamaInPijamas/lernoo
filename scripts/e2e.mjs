#!/usr/bin/env node
/**
 * Test przepływu na prawdziwym Chrome: klika, wpisuje odpowiedzi, sprawdza,
 * czy stan przechodzi przez wszystkie fazy i czy raport się otwiera.
 *
 * Wymaga uruchomionego serwera (npm start) na BASE_URL.
 * Dyktowanie pomijamy — headless nie ma mikrofonu — ale ścieżka tekstowa
 * przechodzi przez ten sam endpoint i ten sam harness.
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE_URL || 'http://localhost:3111';
const OUT = process.env.SHOTS_DIR || '/tmp/lernoo-shots';
const CHROME =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

mkdirSync(OUT, { recursive: true });

const ANSWERS = [
  'Tak, jestem gotowy.',
  'Uważam, że miasto naprawdę kształtuje człowieka. Bohater, o którym myślę, mieszka w kamienicy wśród ludzi, ale czuje się w tłumie sam. To pokazuje, że przestrzeń miasta nie daje bliskości automatycznie, trzeba jej szukać.',
  'Najważniejsze jest podwórko, bo tam ludzie rozmawiają po pracy. To jest prawdziwa wspólnota, a nie tylko przejście z bramy na ulicę.',
  'Na wsi byłoby inaczej, bo wszyscy się znają, ale też wszystko o wszystkich wiedzą. Miasto daje wolność i samotność jednocześnie.',
  'Na karcie widzę okno kamienicy i jedno zapalone światło. Reszta okien jest ciemna, więc dom jest prawie pusty.',
  'To światło jest jak ktoś, kto jeszcze czeka na drugiego człowieka. Obraz mówi o nadziei, która nie gaśnie do końca.',
];

const problems = [];
const consoleErrors = [];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

try {
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 45000 });
  await page.screenshot({ path: `${OUT}/01-intro.png` });

  // 1. Imię + start (czekamy, aż aplikacja wstanie — inaczej boot nadpisze pole)
  await page.waitForFunction(() => document.body.dataset.state !== 'loading', { timeout: 30000 });
  await page.fill('#name', 'Marek');
  await page.getByRole('button', { name: 'Zacznij próbę' }).click();
  await page.waitForFunction(
    () => document.querySelector('#line')?.textContent?.includes('Dzień dobry'),
    { timeout: 20000 },
  );
  await page.waitForSelector('#mic:not([hidden])', { timeout: 15000 });
  await page.screenshot({ path: `${OUT}/02-greeting.png` });

  // 2. Sesja przechodzi przez fazy
  const seen = new Set();
  for (const answer of ANSWERS) {
    const before = await page.textContent('#line');
    await page.fill('#typed', answer);
    await page.press('#typed', 'Enter');

    await page.waitForFunction(
      (previous) => {
        const now = document.querySelector('#line')?.textContent || '';
        return now && now !== previous;
      },
      before,
      { timeout: 25000 },
    );

    const phase = await page.evaluate(
      () => document.querySelector('#rundown li[data-status="now"]')?.dataset.phase || '?',
    );
    seen.add(phase);

    if (phase === 'zadanie2' || phase === 'ocena') {
      const cardVisible = await page.isVisible('#card-card');
      if (!cardVisible) problems.push('karta tekstu ikonicznego nie pojawiła się w fazie ' + phase);
    }
    if (seen.has('pytania') && seen.has('zadanie2')) {
      await page.screenshot({ path: `${OUT}/03-mid.png` });
    }
  }

  // 3. Raport
  await page.waitForSelector('#report:not([hidden])', { timeout: 25000 });
  const overall = await page.textContent('#report-overall');
  const bars = await page.locator('#report-bars .bar').count();
  await page.screenshot({ path: `${OUT}/04-report.png` });

  if (bars !== 5) problems.push(`raport ma ${bars} słupków, oczekiwano 5`);
  if (!overall || overall === '—') problems.push('raport bez wyniku');

  const reportWho = await page.textContent('#report-who');
  if (!reportWho?.includes('Marek')) problems.push('raport bez imienia ucznia');

  for (const phase of ['zadanie1', 'pytania', 'zadanie2', 'ocena']) {
    if (!seen.has(phase)) problems.push(`faza "${phase}" nigdy nie wystąpiła`);
  }

  // 4. Mobilny widok
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.goto(`${BASE}/?start=1&name=Marek`, { waitUntil: 'networkidle', timeout: 45000 });
  await mobile.waitForSelector('#mic:not([hidden])', { timeout: 20000 });
  await mobile.screenshot({ path: `${OUT}/05-mobile.png`, fullPage: false });

  console.log('\nFazy:', [...seen].join(' → '));
  console.log('Raport:', overall, '| słupki:', bars);
  console.log('Błędy konsoli:', consoleErrors.length ? consoleErrors : 'brak');
  console.log('Problemy:', problems.length ? problems : 'brak');
  console.log('Zrzuty:', OUT);

  if (problems.length || consoleErrors.length) process.exitCode = 1;
} finally {
  await browser.close();
}
