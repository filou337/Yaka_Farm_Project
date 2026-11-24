// Pose le thème avant l'affichage (fichier externe : compatible avec la CSP « script-src 'self' »).
;(function () {
  var t = null
  try { t = localStorage.getItem('yaka-theme') } catch { /* stockage indisponible */ }
  if (t !== 'jour' && t !== 'nuit') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'nuit' : 'jour'
  document.documentElement.dataset.theme = t
  var m = document.querySelector('meta[name="theme-color"]')
  if (m) m.setAttribute('content', t === 'nuit' ? '#1C271F' : '#EEE6D8')
})()
