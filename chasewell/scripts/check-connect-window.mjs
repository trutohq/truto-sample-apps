// `npm run check:connect`: opens Connect in a real browser in the Dark, Light
// and System themes (System both dark and light) and checks that Truto Link's
// window is on top of the page, where it can be seen and clicked, and that a
// message shown while it is open sits above it. jsdom can't check this: it
// applies no layers.
//
// Runs on this machine only, against the stand-in for the Truto API, with an
// empty tenant. Truto Link's page is a small stand-in too, so no network is
// needed. LIVE=1 loads the real https://app.truto.one instead (its calls to
// api.truto.one are held, so it stays open on its loading screen).
//
// The browser: CHROME (a Chromium or Chrome binary), else your installed
// Google Chrome. SHOTS=<folder> saves a screenshot per theme, and
// RECORD=<folder> a video.
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { startFakeTruto, VALID_TOKEN } from '../test/fake-truto.mjs'
import { startDev } from './serve.mjs'

const port = Number(process.env.PORT) || 3450
const apiPort = Number(process.env.API_PORT) || 3451
const live = process.env.LIVE === '1'
const shots = process.env.SHOTS
const record = process.env.RECORD

const fake = await startFakeTruto({ accounts: [] })
const dev = await startDev({
  label: 'Chasewell, for the Connect window check',
  port,
  apiPort,
  config: {
    token: VALID_TOKEN,
    apiUrl: fake.url,
    tenantId: 'northwind-demo',
    businessName: 'Northwind Dental',
    webhookSecret: 'check',
    dataFile: join(await mkdtemp(join(tmpdir(), 'chasewell-check-')), 'accounts.json'),
  },
})

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' })
const STAND_IN = '<!doctype html><title>Truto Link</title><body style="margin:0;display:grid;place-items:center;height:100vh"><main style="background:#fff;color:#111;padding:32px;border-radius:12px;font:16px system-ui">Connect HubSpot</main></body>'

// Each theme: the saved choice and the system's own scheme.
const RUNS = [
  { name: 'dark', choice: 'dark', scheme: 'light' },
  { name: 'light', choice: 'light', scheme: 'dark' },
  { name: 'system-dark', choice: 'system', scheme: 'dark' },
  { name: 'system-light', choice: 'system', scheme: 'light' },
]

const failures = []
try {
  if (shots) await mkdir(shots, { recursive: true })
  for (const run of RUNS) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: run.scheme,
      ...(record ? { recordVideo: { dir: record, size: { width: 1280, height: 800 } } } : {}),
    })
    await context.addInitScript((choice) => localStorage.setItem('chasewell-theme', choice), run.choice)
    if (live) await context.route('https://api.truto.one/**', () => {})
    else await context.route('https://app.truto.one/**', (route) => route.fulfill({ contentType: 'text/html', body: STAND_IN }))
    const page = await context.newPage()
    await page.goto(`http://127.0.0.1:${port}/connections`)
    await page.getByRole('button', { name: 'Connect' }).first().click()
    const frame = page.locator('#truto-link-iframe')
    await frame.waitFor({ state: 'attached', timeout: 20_000 })
    await page.waitForTimeout(live ? 3000 : 500)

    // What a click in the middle of the screen lands on.
    const onTop = await page.evaluate(() => {
      const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2)
      return hit?.id || hit?.tagName.toLowerCase() || null
    })
    const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
    if (onTop !== 'truto-link-iframe') failures.push(`${run.name}: a click in the middle of the screen lands on "${onTop}", not on Truto Link's window`)

    // A message shown while the window is open: the app's own toast, from the same module the page loaded.
    const toastOnTop = await page.evaluate(async () => {
      const url = performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .find((name) => name.includes('/node_modules/.vite/deps/sonner.js'))
      if (!url) return 'the page did not load sonner'
      const { toast } = await import(url)
      toast.error('Shown while Connect is open')
      await new Promise((resolve) => setTimeout(resolve, 600))
      const box = document.querySelector('[data-sonner-toast]')?.getBoundingClientRect()
      if (!box) return 'no toast showed'
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return hit?.closest('[data-sonner-toast]') ? true : `a click on the toast lands on "${hit?.id || hit?.tagName}"`
    })
    if (toastOnTop !== true) failures.push(`${run.name}: ${toastOnTop}`)

    if (shots) await page.screenshot({ path: join(shots, `connect-${run.name}.png`) })
    console.log(`${run.name} (page ${dark ? 'dark' : 'light'}): window on top ${onTop === 'truto-link-iframe' ? 'yes' : 'NO'}, message on top ${toastOnTop === true ? 'yes' : 'NO'}`)
    const video = page.video()
    await context.close()
    if (video) await video.saveAs(join(record, `connect-${run.name}.webm`))
  }
} finally {
  await browser.close()
  await dev.close()
  await fake.close()
}

if (failures.length) {
  console.error(`\nThe Connect window check failed:\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log('\nThe Connect window is on top, and can be clicked, in every theme.')
