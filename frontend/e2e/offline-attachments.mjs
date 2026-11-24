// Test de bout en bout des justificatifs hors ligne. Mêmes prérequis que offline-sync.mjs
// (base e2e, API, `npx vite preview --port 4173`). Lancer : node e2e/offline-attachments.mjs <dossier-captures>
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
const PDF = { name: 'facture.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n') }

await page.goto(B + '/connexion')
await page.fill('input[type=email]', 'jordan@exemple.fr')
await page.fill('input[type=password]', 'motdepasse-solide')
await page.check('input[type=checkbox]') // appareil personnel
await page.click('button[type=submit]')
await page.waitForSelector('h1:has-text("Tableau de bord")')
await page.evaluate(async () => { await navigator.serviceWorker.ready })
await page.reload(); await page.waitForSelector('h1:has-text("Tableau de bord")')
// Une vraie photo JPEG, fabriquée par le navigateur.
const JPEG = {
  name: 'recu.jpg', mimeType: 'image/jpeg',
  buffer: Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 800
    const g = c.getContext('2d'); g.fillStyle = '#b07840'; g.fillRect(0, 0, 1200, 800)
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]
  }), 'base64'),
}
await page.goto(B + '/operations'); await page.waitForTimeout(800)
await page.goto(B + '/operations/nouvelle?type=PURCHASE'); await page.waitForSelector('h1:has-text("Nouvel achat")')

// ---- Achat saisi hors ligne avec une photo et un PDF
await ctx.setOffline(true)
await page.reload(); await page.waitForSelector('h1:has-text("Nouvel achat")')
await page.selectOption('label:has-text("Payé depuis") select', { label: 'Caisse terrain (XOF)' })
await page.fill('fieldset label:has-text("Libellé") input', 'Semences')
await page.fill('fieldset label:has-text("Quantité") input', '1')
await page.fill('fieldset label:has-text("Prix unitaire") input', '5000')
await page.setInputFiles('#att-new', [JPEG, PDF])
await page.waitForSelector('text=facture.pdf')
await page.click('button:has-text("Enregistrer et soumettre")')
await page.waitForSelector('text=En attente d’envoi')
step('Achat + 2 justificatifs saisis hors ligne → ' + (await page.textContent('.status-group')).trim())
await page.screenshot({ path: `${out}/attachments-offline.png`, fullPage: true })
await page.reload(); await page.waitForSelector('text=📎 2')
step('Justificatifs conservés après rechargement hors ligne')

// ---- Retour du réseau : l'opération part, puis ses justificatifs
await ctx.setOffline(false)
await page.waitForFunction(() => !document.body.innerText.includes('En attente d’envoi'), null, { timeout: 30000 })
await page.waitForTimeout(1000)
let ops = await page.evaluate(async () => (await fetch('/api/operations')).json())
step(`Serveur : ${ops.length} opération, ${ops[0]?.attachments.length} justificatif(s) : ${ops[0]?.attachments.map((a) => a.content_type).join(', ')}`)
if (ops.length !== 1 || ops[0].attachments.length !== 2) fail('1 opération et 2 justificatifs attendus')

// ---- Fiche d'une opération déjà envoyée : ajout d'un justificatif hors ligne
await page.goto(B + '/operations'); await page.waitForTimeout(1000) // copie locale à jour
await ctx.setOffline(true)
await page.goto(B + `/operations/${ops[0].id}`); await page.waitForSelector('h2:has-text("Justificatifs")')
await page.setInputFiles(`#att-${ops[0].id}`, [{ ...JPEG, name: 'recu-2.jpg' }])
await page.waitForSelector('text=En attente d’envoi')
step('Photo ajoutée hors ligne sur la fiche → en attente')
await page.screenshot({ path: `${out}/attachments-detail-offline.png`, fullPage: true })
await ctx.setOffline(false)
await page.waitForSelector('[aria-label="Justificatifs en attente d’envoi"]', { state: 'detached', timeout: 30000 })
ops = await page.evaluate(async () => (await fetch('/api/operations')).json())
step(`Serveur : ${ops[0].attachments.length} justificatif(s) après envoi`)
if (ops[0].attachments.length !== 3) fail('3 justificatifs attendus (aucun doublon)')
console.log(errors.length ? 'ERREURS: ' + errors.join(' | ') : 'aucune erreur JS')
await browser.close()
