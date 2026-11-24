// Test de bout en bout des stocks hors ligne. Mêmes prérequis que offline-sync.mjs
// (base e2e, API, `npx vite preview --port 4173`). Lancer : node e2e/offline-stocks.mjs <dossier-captures>
// Variable facultative BASE pour une autre adresse que http://localhost:4173.
import { chromium } from 'playwright-core'
const out = process.argv[2]
const B = process.env.BASE ?? 'http://localhost:4173'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const step = (m) => console.log('•', m)
const fail = (m) => { console.log('ÉCHEC :', m); process.exitCode = 1 }
const tomatoes = async () => (await page.textContent('section.card:not([aria-label]) tbody tr:has-text("Tomates") td.num')).trim()

await page.goto(B + '/connexion')
await page.fill('input[type=email]', 'jordan@exemple.fr')
await page.fill('input[type=password]', 'motdepasse-solide')
await page.check('input[type=checkbox]') // appareil personnel
await page.click('button[type=submit]')
await page.waitForSelector('h1:has-text("Tableau de bord")')
await page.evaluate(async () => { await navigator.serviceWorker.ready })
await page.reload(); await page.waitForSelector('h1:has-text("Tableau de bord")')

// En ligne : la page Stocks enregistre sa copie locale.
await page.goto(B + '/stocks'); await page.waitForSelector('text=Tomates')
step('Stocks en ligne : ' + await tomatoes())

// ---- Coupure réseau
await ctx.setOffline(true)
await page.goto(B + '/stocks')
await page.waitForSelector('text=Stocks enregistrés sur cet appareil', { timeout: 10000 })
step('Stocks consultés hors ligne : ' + await tomatoes())
const logoOk = await page.$$eval('img', (imgs) => imgs.filter((i) => i.offsetParent).every((i) => i.complete && i.naturalWidth > 0))
step('Logo affiché hors ligne : ' + logoOk)
if (!logoOk) fail('image non chargée hors ligne')

async function loss(qty, reason) {
  await page.click('.segmented button:has-text("Perte")')
  await page.selectOption('form label:has-text("Produit") select', { label: 'Tomates (kg)' })
  await page.selectOption('form label:has-text("Lieu") select', { label: 'Magasin' })
  await page.fill('form label:has-text("Quantité") input', qty)
  await page.fill('form label:has-text("Motif") input', reason)
  await page.click('form button[type=submit]')
  await page.waitForSelector('text=mouvement enregistré sur cet appareil')
}
await loss('10', 'Tomates abîmées')
await loss('500', 'Erreur de saisie volontaire') // refusée à l'envoi : stock insuffisant
const pending = await page.locator('section[aria-label="Mouvements en attente d’envoi"] li').count()
step(`Pertes saisies hors ligne : ${pending} en attente → ` + (await page.textContent('.status-group')).trim())
if (pending !== 2) fail('2 mouvements attendus dans la file')
await page.screenshot({ path: `${out}/stocks-offline.png`, fullPage: true })

await page.reload(); await page.waitForSelector('text=En attente d’envoi')
const order = await page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('yakafarm'); r.onsuccess = () => { const q = r.result.transaction('outbox').objectStore('outbox').getAll(); q.onsuccess = () => res(q.result.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((e) => `${e.payload.quantity}@${e.createdAt}`)) }
}))
step('Ordre d’envoi prévu : ' + order.join(' puis '))
step('File conservée après rechargement hors ligne')

// ---- Retour du réseau
await ctx.setOffline(false)
await page.waitForSelector('text=Refusé :', { timeout: 20000 })
await page.waitForSelector('text=Stocks enregistrés sur cet appareil', { state: 'detached', timeout: 10000 })
const refused = (await page.textContent('.error-text')).trim()
step('Envoi : la perte de 500 kg est refusée → ' + refused)
if (!refused.includes('Stock insuffisant')) fail('motif de refus inattendu')
step('Stocks après envoi : ' + await tomatoes())
if (!(await tomatoes()).startsWith('90')) fail('90 kg attendus après la perte de 10 kg')
await page.screenshot({ path: `${out}/stocks-synced.png`, fullPage: true })

await page.click('button:has-text("Supprimer")')
await page.waitForSelector('text=En attente d’envoi', { state: 'detached' })
step('Saisie refusée supprimée de l’appareil')

const moves = await page.evaluate(async () => (await fetch('/api/stock-movements')).json())
const losses = moves.filter((m) => m.kind === 'LOSS')
step(`Serveur : ${losses.length} perte(s) de ${losses.map((m) => m.quantity).join(', ')} kg`)
if (losses.length !== 1) fail('une seule perte attendue sur le serveur (pas de doublon)')
console.log(errors.length ? 'ERREURS: ' + errors.join(' | ') : 'aucune erreur JS')
await browser.close()
