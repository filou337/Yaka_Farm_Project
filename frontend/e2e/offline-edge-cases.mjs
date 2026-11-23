// Test de bout en bout du mode hors ligne. Prérequis : base e2e (backend/scripts/seed_e2e.py), API sur :8000,
// `npm run build && npx vite preview --port 4173`. Lancer : node e2e/<fichier>.mjs <dossier-captures>
import { chromium } from 'playwright-core'
const out = process.argv[2]
const B = 'http://localhost:4173'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true })
const step = (m) => console.log('•', m)
const errors = []

async function loginCtx(personal) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(B + '/connexion')
  await page.fill('input[type=email]', 'jordan@exemple.fr')
  await page.fill('input[type=password]', 'motdepasse-solide')
  if (personal) await page.check('input[type=checkbox]')
  await page.click('button[type=submit]')
  await page.waitForSelector('h1:has-text("Tableau de bord")')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload(); await page.waitForSelector('h1:has-text("Tableau de bord")')
  await page.goto(B + '/operations/nouvelle?type=SALE'); await page.waitForSelector('h1:has-text("Nouvelle vente")')
  return { ctx, page }
}

async function fillSale(page, date) {
  await page.fill('label:has-text("Date de l’opération") input', date)
  await page.selectOption('label:has-text("Encaissé dans") select', { label: 'Caisse terrain (XOF)' })
  await page.selectOption('label:has-text("Sorti du stock de") select', { label: 'Magasin' })
  await page.selectOption('fieldset label:has-text("Produit") select', { label: 'Tomates (kg)' })
  await page.fill('fieldset label:has-text("Quantité") input', '2')
  await page.fill('fieldset label:has-text("Prix unitaire") input', '700')
}

// ---------- A. Saisie refusée par le serveur puis corrigée
{
  const { ctx, page } = await loginCtx(true)
  await ctx.setOffline(true)
  await page.goto(B + '/operations/nouvelle?type=SALE'); await page.waitForSelector('h1:has-text("Nouvelle vente")')
  await fillSale(page, '2025-12-01') // avant l'ouverture de la caisse : le serveur refusera
  await page.click('button:has-text("Enregistrer et soumettre")')
  await page.waitForSelector('text=En attente d’envoi')
  await ctx.setOffline(false)
  await page.waitForSelector('.badge:has-text("à corriger")', { timeout: 20000 })
  step('Refus serveur conservé : ' + (await page.textContent('.status-group')).trim())
  await page.click('tr:has-text("À corriger")')
  await page.waitForSelector('text=Refusée à l’envoi')
  step('Motif affiché : ' + (await page.textContent('.alert-error')).trim().slice(0, 90))
  await page.screenshot({ path: `${out}/failed-edit.png`, fullPage: true })
  await page.fill('label:has-text("Date de l’opération") input', '2026-11-20')
  await page.click('button:has-text("Enregistrer et soumettre")')
  await page.waitForTimeout(300); await page.waitForSelector('.badge-btn', { state: 'detached', timeout: 20000 })
  const ops = await page.evaluate(async () => (await fetch('/api/operations')).json())
  step(`Après correction : ${ops.filter((o) => o.op_date === '2026-11-20' && o.total === '1400').length} vente de 1400 XOF au 20/11 sur le serveur (statut ${ops[0].status})`)

  // ---------- C. Déconnexion avec saisie en attente
  await ctx.setOffline(true)
  await page.goto(B + '/operations/nouvelle?type=SALE'); await page.waitForSelector('h1:has-text("Nouvelle vente")')
  await fillSale(page, '2026-11-21')
  await page.click('button:has-text("Enregistrer le brouillon")')
  await page.waitForSelector('text=En attente d’envoi')
  await page.click('button:has-text("Quitter")')
  await page.waitForSelector('text=1 saisie non envoyée')
  step('Déconnexion bloquée tant qu’une saisie attend : confirmation demandée')
  await page.click('button:has-text("Rester connecté")')
  await ctx.setOffline(false)
  await page.waitForTimeout(300); await page.waitForSelector('.badge-btn', { state: 'detached', timeout: 20000 })
  const drafts = await page.evaluate(async () => (await fetch('/api/operations?status=DRAFT')).json())
  step(`Brouillon envoyé au retour du réseau : ${drafts.length} brouillon sur le serveur`)
  await page.click('button:has-text("Quitter")')
  await page.waitForSelector('text=Connexion', { timeout: 10000 })
  const left = await page.evaluate(() => new Promise((r) => { const q = indexedDB.open('yakafarm'); q.onsuccess = () => { const t = q.result.transaction('kv').objectStore('kv').count(); t.onsuccess = () => r(t.result) } }))
  step(`Après déconnexion : ${left} entrée(s) locale(s) restante(s)`)
  await ctx.close()
}

// ---------- B. Appareil partagé : rien n'est conservé
{
  const { ctx, page } = await loginCtx(false)
  await page.goto(B + '/operations'); await page.waitForTimeout(800)
  const stored = await page.evaluate(() => new Promise((r) => { const q = indexedDB.open('yakafarm'); q.onsuccess = () => { const db = q.result; const t = db.transaction(['kv', 'operations']); let n = 0; const a = t.objectStore('kv').count(); const b = t.objectStore('operations').count(); a.onsuccess = () => (n += a.result); b.onsuccess = () => (n += b.result); t.oncomplete = () => r(n) } }))
  step(`Appareil partagé : ${stored} donnée(s) stockée(s) localement`)
  await ctx.setOffline(true)
  await page.reload()
  await page.waitForSelector('h2:has-text("Connexion")', { timeout: 10000 })
  step('Appareil partagé hors ligne : retour à l’écran de connexion, aucune donnée affichée')
  await ctx.close()
}
console.log(errors.length ? 'ERREURS: ' + errors.join(' | ') : 'aucune erreur JS')
await browser.close()
