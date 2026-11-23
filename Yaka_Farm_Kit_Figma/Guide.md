# Yaka Farm · Charte graphique Forêt

## Ouvrir dans Figma

### Figma dans le navigateur Linux

Décompresser le ZIP et ouvrir un fichier Figma Design vierge. Glisser les quatre fichiers de `Planches/` sur le canevas. Les formes arrivent comme éléments vectoriels. L’import SVG donne une base graphique organisée en groupes. Recréer les styles, les composants, les variantes et les contraintes nécessaires à partir de `tokens.json` et des planches. Vérifier les textes après import et utiliser Inter si Satoshi n’est pas disponible dans le fichier. Ouvrir `Apercu.html` pour consulter l’intégralité de la charte sans Figma.

### Générer les composants natifs sur Mac ou Windows

1. Installer [Satoshi](https://www.fontshare.com/fonts/satoshi) depuis Fontshare, puis relancer Figma Desktop.
2. Dans Figma Design, ouvrir un fichier de travail vierge. Aller dans **Plugins → Development → Import plugin from manifest**, puis sélectionner `manifest.json`.
3. Si Figma demande un identifiant de développement, choisir **Development → New Plugin**, garder le manifest et son identifiant générés par Figma et remplacer le script qu’il désigne par le `code.js` du kit.
4. Lancer **Yaka Farm — Kit graphique** depuis le menu Development. Les fondations, les exemples et les composants maîtres sont placés sur la page active. Les variantes et instances sont éditables. Inter sert de police de secours.

Le générateur utilise l’API de plugins Figma. Son JavaScript et ses données ont été contrôlés localement. L’import et l’exécution restent à vérifier dans Figma Desktop. Utiliser une page vierge pour le premier essai.

## Direction artistique

La palette reprend les couleurs unies de la capture. Le fond forêt `#171E1A` installe le contexte. La surface `#212C25` distingue panneaux et navigation. La menthe `#ACD9B6` signale l’action principale. L’ocre `#BC9D60` est réservé aux accents et à la série des décaissements. Le vert sauge `#7BA785` et le vert champ `#4C6850` soutiennent les illustrations. Réserver un paysage à l’accueil et aux états peu denses. Les tableaux financiers privilégient les surfaces calmes, les séparateurs et l’alignement des montants.

## Typographie

- **Satoshi**, choisie pour ses formes géométriques et conviviales. Regular pour les textes courants, Medium pour les commandes, Bold pour titres et indicateurs.
- **General Sans**, variante plus neutre pour des tableaux très denses.
- **Cabinet Grotesk**, variante expressive pour les grands titres de la page d’accueil.
- **Inter**, police de secours lorsque Satoshi ne peut pas être chargée dans Figma.

Les styles du kit couvrent Display 56/64, H1 36/44, H2 26/34, H3 20/28, Body 16/24, Label 14/20, Caption 12/16 et Metric 32/40. Aligner les montants à droite dans les tableaux. Afficher la devise d’origine, séparer les milliers par des espaces et garder le code XOF ou XAF selon le pays configuré. Vérifier la disponibilité des chiffres tabulaires dans la police livrée avant d’activer cette option.

## Composants et états

- **Bouton** : primaire, secondaire, discret ou danger. Repos, survol, pressé, focus, désactivé, chargement. Conserver une action principale par contexte.
- **Champ** : vide, saisi, focus, erreur, désactivé. Libellé au-dessus du champ, aide ou erreur directement dessous.
- **Navigation** : latérale au bureau, barre basse sur téléphone, entrée active distincte. Prévoir une cible d’au moins 44 px pour les commandes tactiles.
- **Données** : carte KPI, filtre de période, ligne d’opération et exemples de graphique avec légende. Les détails s’ouvrent en conservant les filtres. Utiliser aussi des formes ou des libellés pour distinguer entrées et sorties.
- **Retours** : statut et bannière réseau, conflit, brouillon, validation, refus, vérification en ligne, confirmation et état vide. Une opération « à synchroniser » et une opération « à valider » appartiennent à deux étapes différentes.
- **Import** : identifier les lignes prêtes, à corriger et en doublon. Présenter l’aperçu avant validation.

## Organisation des calques

Ordre dans un écran : **Navigation / Barre d’outils / Contenu / Filtres / Données / Retours**. Convention des maîtres : **Famille/Composant** puis propriétés **Type**, **État** ou **Format**. À l’intérieur : **Libellé**, **Valeur**, **Icône**, **Aide**, **Contour**, **Séparateur**. Utiliser une instance pour chaque élément répété. Le générateur applique l’Auto Layout aux boutons. Les compositions des écrans sont livrées en cadres de référence.

## Barre d’outils

Au bureau : marque, fil d’Ariane, état réseau, sélection de devise et action principale. Les filtres période et activité se placent au-dessus des indicateurs. Sur téléphone : marque, menu et état de connexion dans l’en-tête, navigation de section en bas, action principale dans le contenu. Les exemples de navigation représentent un administrateur. Adapter les entrées visibles aux permissions de chaque rôle.

## Contraste et ton

Indiquer les états par une icône et un texte en plus de la couleur. Les bordures interactives utilisent `border/control`, avec un contour `focus/ring` pour le clavier. `border/subtle` sert aux séparations décoratives. Employer des verbes courts et descriptifs, comme « Enregistrer », « Vérifier les lignes » et « Comparer les versions ».

## Références

- [Fontshare · Satoshi](https://www.fontshare.com/fonts/satoshi), [General Sans](https://www.fontshare.com/fonts/general-sans), [Cabinet Grotesk](https://www.fontshare.com/fonts/cabinet-grotesk)
- [PaletteDeCouleur.net](https://www.palettedecouleur.net/)
- [Figma · Import d’un plugin de développement](https://help.figma.com/hc/en-us/articles/360042786733-Create-a-classic-plugin-for-development)
- [Figma · Polices supplémentaires](https://help.figma.com/hc/en-us/articles/360039956894-Add-a-font-to-Figma)
