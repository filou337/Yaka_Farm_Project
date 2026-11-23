// Test de bout en bout du mode hors ligne. Prérequis : base e2e (backend/scripts/seed_e2e.py), API sur :8000,
// `npm run build && npx vite preview --port 4173`. Lancer : node e2e/<fichier>.mjs <dossier-captures>
import { chromium } from 'playwright-core'
const out = process.argv[2]
const B = 'http://localhost:4173'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const step = (m) => console.log('•', m)

await page.goto(B + '/connexion')
await page.fill('input[type=email]', 'jordan@exemple.fr')
await page.fill('input[type=password]', 'motdepasse-solide')
await page.check('input[type=checkbox]')
await page.click('button[type=submit]')
await page.waitForSelector('h1:has-text("Tableau de bord")')
// Laisser le service worker s'installer et prendre le contrôle
await page.evaluate(async () => { await navigator.serviceWorker.ready })
await page.reload(); await page.waitForSelector('h1:has-text("Tableau de bord")')
step('SW contrôle la page : ' + await page.evaluate(() => !!navigator.serviceWorker.controller))
await page.goto(B + '/operations'); await page.waitForTimeout(800)
await page.goto(B + '/operations/nouvelle?type=SALE'); await page.waitForTimeout(800)

// ---- Coupure réseau
await ctx.setOffline(true)
await page.goto(B + '/operations')
await page.waitForSelector('text=Mode hors ligne', { timeout: 10000 })
step('Appli chargée hors ligne, identité reprise de l’appareil')
await page.goto(B + '/operations/nouvelle?type=SALE')
await page.waitForSelector('h1:has-text("Nouvelle vente")')
await page.selectOption('label:has-text("Encaissé dans") select', { label: 'Caisse terrain (XOF)' })
await page.selectOption('label:has-text("Sorti du stock de") select', { label: 'Magasin' })
await page.selectOption('label:has-text("Activité") select', { label: 'Maraîchage' })
await page.selectOption('fieldset label:has-text("Produit") select', { label: 'Tomates (kg)' })
await page.fill('fieldset label:has-text("Quantité") input', '12,5')
await page.fill('fieldset label:has-text("Prix unitaire") input', '600')
await page.click('button:has-text("Enregistrer et soumettre")')
await page.waitForSelector('text=En attente d’envoi')
step('Vente saisie hors ligne → ' + (await page.textContent('.status-group')).trim())
await page.screenshot({ path: `${out}/offline-list.png`, fullPage: true })

// ---- Rechargement complet hors ligne : la saisie doit survivre
await page.reload(); await page.waitForSelector('text=En attente d’envoi')
step('Saisie conservée après rechargement hors ligne')

// ---- Retour du réseau
await ctx.setOffline(false)
await page.waitForFunction(() => !document.body.innerText.includes('En attente d’envoi'), null, { timeout: 20000 })
await page.waitForTimeout(1000)
step('Après retour réseau → ' + (await page.textContent('.status-group')).trim())
const ops = await page.evaluate(async () => (await fetch('/api/operations')).json())
step(`Serveur : ${ops.length} opération(s), statut ${ops[0]?.status}, total ${ops[0]?.total} ${ops[0]?.currency}`)
await page.screenshot({ path: `${out}/online-list.png`, fullPage: true })
console.log(errors.length ? 'ERREURS: ' + errors.join(' | ') : 'aucune erreur JS')
await browser.close()
