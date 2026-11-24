# Yaka Farm · Charte graphique Jour et Nuit

## Activer les icônes Untitled UI Line

Décompresser le ZIP. Avec Node.js, npm et tar disponibles, ouvrir un terminal dans le dossier du kit et lancer :

```bash
node preparer-icones.cjs
```

Cette commande récupère la collection officielle et met à jour `Planches/`, `Apercu.html` et `code.js`. Après préparation, les icônes sont intégrées en calques vectoriels dans les composants et les planches. Le ZIP fourni contient les emplacements et le script. Les tracés officiels sont téléchargés dans ta copie locale selon la [licence Untitled UI](https://www.untitledui.com/license).

Les destinations de navigation ont chacune les états Repos, Actif et Focus. Les pictogrammes suivent une couleur neutre au repos et l’accent de chaque thème à l’état actif. La navigation utilise 24 px, les actions 20 px et les badges réseau 16 px. Les libellés de statut restent visibles.

| Usage | Nom dans Untitled UI |
|---|---|
| Tableau de bord / Opérations / Stocks | grid-01 / receipt / package |
| Investissements / Imports / Autorisations | trend-up-01 / upload-cloud-01 / shield-tick |
| Connecté / Hors ligne / À synchroniser | wifi / wifi-off / refresh-cw-01 |
| Conflit / À valider / Validé | alert-circle / clock / check-circle |
| Ajouter / Menu / Dérouler | plus / menu-01 / chevron-down |

## Ouvrir dans Figma

### Figma dans le navigateur Linux

Une fois les icônes préparées, ouvrir un fichier Figma Design vierge. Glisser les six fichiers de `Planches_Jour/` (Jour) ou de `Planches/` (Nuit) sur le canevas. Les formes et les textes suivent les groupes des planches. Selon la prise en charge du motif SVG, Figma peut omettre le grain : ajouter alors le PNG fourni en remplissage image Mosaïque. L’import SVG donne une base graphique organisée en groupes. Recréer les styles, les composants, les variantes et les contraintes nécessaires à partir de `tokens.json` et des planches. Vérifier les textes après import et utiliser Inter si Satoshi n’est pas disponible dans le fichier. Ouvrir `Apercu_Jour.html` pour la charte de jour et `Apercu.html` pour celle de nuit. Les palettes sont disponibles dans `tokens.jour.json` et `tokens.json`.

### Générer les composants natifs sur Mac ou Windows

1. Exécuter la commande de préparation ci-dessus, puis installer [Boska Variable](https://www.fontshare.com/fonts/boska), [Gambarino](https://www.fontshare.com/fonts/gambarino) et [Satoshi](https://www.fontshare.com/fonts/satoshi) depuis Fontshare, puis relancer Figma Desktop.
2. Dans Figma Design, ouvrir un fichier de travail vierge. Aller dans **Plugins → Development → Import plugin from manifest**, puis sélectionner `manifest.json`.
3. Si Figma demande un identifiant de développement, choisir **Development → New Plugin**, garder le manifest et son identifiant générés par Figma et remplacer le script qu’il désigne par le `code.js` du kit.
4. Dans **Yaka Farm — Kit graphique**, choisir **Créer le kit Jour · Papier et terre** ou **Créer le kit Nuit · Forêt mate**. Les deux commandes fournissent leurs propres collections de variables et composants. Les fondations, les exemples et les composants maîtres sont placés sur la page active. Les variantes et instances sont éditables. Inter sert de police de secours.

Le générateur utilise l’API de plugins Figma. Son JavaScript et ses données ont été contrôlés localement. L’import et l’exécution restent à vérifier dans Figma Desktop. Utiliser une page vierge pour le premier essai.

## Direction artistique

**Jour · Papier et terre.** Le papier mat `#EEE6D8` sert de fond et l’ivoire `#FAF5EC` porte les formulaires et les données. Le brun profond `#430C05` souligne les grands titres et la terre cuite `#93441A` marque les actions principales. Le gris charbon `#424340` sert aux textes courants. Le sauge `#606C5A` et le gris sauge `#B0B9A8` rafraîchissent le paysage et les accents secondaires. Les ocres `#C18845`, `#B67332` et `#DAAB3A` dessinent les champs, le soleil et l’une des séries du graphique.

**Nuit · Forêt mate.** Le vert forêt `#1C271F` structure les écrans. Le vert feuille `#384F3B` habille les illustrations et la sauge `#B4D1AD` identifie l’action principale. Le sable `#D8C29A` accueille le titre de connexion. Le crème `#F7F2E7` sert de fond uni à son formulaire.

Les deux thèmes utilisent le même grain papier mat. L’aperçu `Apercu_Jour_Nuit.png` compare les deux palettes sur l’accueil, la connexion et le tableau de bord.

| Intensité | Opacité du calque | Application |
|---|---:|---|
| Sans | 0 % | Formulaires, chiffres, tableaux et graphiques |
| Léger | 10 % | Fond Nuit, barres d’outils et navigation |
| Subtil | 28 % | Fond beige des six planches Jour et surfaces de présentation |
| Marqué | 52 % | Papier sable et paysage d’accueil |

Ces valeurs s’appliquent au calque. Le PNG est déjà semi-transparent. Le kit comprend `Textures/Grain_papier.png`, une tuile de 256 px, et douze variantes `Surface/Papier` qui combinent trois teintes avec quatre intensités. Dans Figma, le générateur installe trois styles de remplissage image et place le calque verrouillé entre le fond et le contenu. En import manuel, régler Mosaïque à 100 %, choisir l’opacité correspondante et placer le grain sous les textes.

## Typographie

- **Boska Variable 600** est le choix principal pour les grands titres d’accueil. Dans Figma, régler l’axe Weight à 600. Fontshare fournit ce poids via la version variable.
- **Gambarino Regular 400** est l’alternative pour ces mêmes titres, avec un rendu plus éditorial.
- **Satoshi** sert aux écrans de gestion, y compris leurs titres, boutons, tableaux et chiffres. **Inter** sert de police de secours si Satoshi est indisponible.
- Le générateur crée des styles de titre Boska 600 et Gambarino 400 dans le dossier du thème choisi. Il signale les polices de secours. `Typographie.png` montre les deux familles réelles, même si les polices ne sont pas installées dans Figma.

Les styles du kit couvrent Display 56/64, H1 36/44, H2 26/34, H3 20/28, Body 16/24, Label 14/20, Caption 12/16 et Metric 32/40. Aligner les montants à droite dans les tableaux. Afficher la devise d’origine, séparer les milliers par des espaces et garder le code XOF ou XAF selon le pays configuré. Vérifier la disponibilité des chiffres tabulaires dans la police livrée avant d’activer cette option.

## Composants et états

- **Bouton** : primaire, secondaire, discret ou danger. Repos, survol, pressé, focus, désactivé, chargement. Conserver une action principale par contexte.
- **Champ** : vide, saisi, focus, erreur, désactivé. Libellé au-dessus du champ, aide ou erreur directement dessous.
- **Navigation** : latérale au bureau, barre basse sur téléphone, entrée active distincte. Prévoir une cible d’au moins 44 px pour les commandes tactiles.
- **Données** : carte KPI, filtre de période, ligne d’opération et exemples de graphique avec légende. Les détails s’ouvrent en conservant les filtres. Utiliser aussi des formes ou des libellés pour distinguer entrées et sorties.
- **Retours** : statut et bannière réseau, conflit, brouillon, validation, refus, vérification en ligne, confirmation et état vide. Une opération « à synchroniser » et une opération « à valider » appartiennent à deux étapes différentes.
- **Import** : identifier les lignes prêtes, à corriger et en doublon. Présenter l’aperçu avant validation.

## Organisation des calques

Ordre dans un écran : **Navigation / Barre d’outils / Contenu / Filtres / Données / Retours**. Convention des maîtres : **Famille/Composant** puis propriétés **Type**, **État** ou **Format**. À l’intérieur : **Libellé**, **Valeur**, **Icône**, **Aide**, **Contour**, **Séparateur**. Utiliser une instance pour chaque élément répété. Le générateur applique l’Auto Layout aux boutons de gestion. Les compositions des écrans sont livrées en cadres de référence.

## Barre d’outils

Au bureau : marque, fil d’Ariane, état réseau, sélection de devise et action principale. Les filtres période et activité se placent au-dessus des indicateurs. Sur téléphone : marque, menu et état de connexion dans l’en-tête, navigation de section en bas, action principale dans le contenu. Les exemples de navigation représentent un administrateur. Adapter les entrées visibles aux permissions de chaque rôle.

## Contraste et ton

Indiquer les états par une icône et un texte en plus de la couleur. Les bordures interactives utilisent `border/control`, avec un contour `focus/ring` pour le clavier. `border/subtle` sert aux séparations décoratives. Employer des verbes courts et descriptifs, comme « Enregistrer », « Vérifier les lignes » et « Comparer les versions ».

## Références

- [Fontshare · Satoshi](https://www.fontshare.com/fonts/satoshi), [General Sans](https://www.fontshare.com/fonts/general-sans), [Cabinet Grotesk](https://www.fontshare.com/fonts/cabinet-grotesk)
- [PaletteDeCouleur.net](https://www.palettedecouleur.net/)
- [Figma · Import d’un plugin de développement](https://help.figma.com/hc/en-us/articles/360042786733-Create-a-classic-plugin-for-development)
- [Figma · Polices supplémentaires](https://help.figma.com/hc/en-us/articles/360039956894-Add-a-font-to-Figma)
