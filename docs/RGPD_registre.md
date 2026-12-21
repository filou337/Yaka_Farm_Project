# Yaka Farm · Registre des traitements (RGPD, article 30)

Dernière mise à jour : 04/12/2026 (hébergement gratuit Render + Neon). Les cases **[À COMPLÉTER]** reprennent celles des pages publiques `/confidentialite`, `/mentions-legales` et `/suppression-compte` (fichier `frontend/src/pages/LegalPages.tsx`). Elles doivent toutes être remplies avant la publication sur le Play Store.

## Responsable du traitement

| | |
|---|---|
| Responsable | Yaka Farm, [À COMPLÉTER : adresse postale] |
| Contact | [À COMPLÉTER : e-mail, ex. contact@yakafarm.fr] |
| Sous-traitants | Render Services, Inc. (application) et Neon, LLC, filiale de Databricks, Inc. (base PostgreSQL) : sociétés américaines, serveurs et données à Francfort (Allemagne). Encadrement : Data Privacy Framework UE–États-Unis et clauses contractuelles types (DPA proposé par chaque hébergeur). Brevo (Sendinblue SAS, France, UE) pour l'envoi des e-mails « mot de passe oublié » : adresse e-mail et lien de réinitialisation uniquement |

## Traitement 1 · Gestion du projet Yaka Farm

| Rubrique | Contenu |
|---|---|
| Finalité | Suivre le financement, les achats, les ventes, les stocks et les caisses du projet, et rendre des comptes aux membres |
| Base légale | Intérêt légitime des membres et exécution des engagements pris entre eux |
| Personnes concernées | Environ 20 membres du projet (France et Afrique), comptable, administrateurs ; personnes qui demandent un compte depuis la page d'inscription |
| Données | E-mail, nom affiché, profil et droits, empreinte du mot de passe ; opérations (montants, notes, auteur, payeur, valideur), stocks, caisses ; journal d'audit |
| Destinataires | Membres du projet selon leurs droits ; hébergeur (sous-traitant technique) |
| Transferts hors UE | Données hébergées dans l'UE (Francfort) chez des sociétés américaines (voir sous-traitants) ; consultation par des membres depuis l'Afrique, selon leurs droits |
| Durée | Demande d'inscription : jusqu'à la décision de l'administrateur, 30 jours au plus ; refusée ou sans réponse, elle est effacée (compte, nom, e-mail, et e-mail masqué dans le journal d'audit). Compte : durée de participation, puis désactivation et anonymisation. Opérations et audit : 10 ans, sauf le journal des connexions (connexions, déconnexions, échecs, demandes de mot de passe) : 12 mois, effacé automatiquement, jamais affiché dans l'appli (recommandation CNIL sur la journalisation : 6 mois à 1 an). Sauvegardes : 4 copies hebdomadaires (environ un mois), plus l'historique court de Neon |
| Sécurité | HTTPS, mots de passe hachés, droits contrôlés à chaque requête, verrouillage après 5 échecs, limitation par IP, base accessible seulement en connexion chiffrée avec mot de passe, sauvegardes hebdomadaires (voir `SECURITE.md` et `DEPLOIEMENT_GRATUIT.md`) |

## Traitement 2 · Sécurité des accès

| Rubrique | Contenu |
|---|---|
| Finalité | Bloquer les tentatives d'intrusion et garder la trace des connexions |
| Base légale | Intérêt légitime (sécurité) |
| Données | Adresse IP des tentatives de connexion, d'activation, d'inscription et de changement de mot de passe ; sessions (cookie, appareil personnel ou partagé) ; journaux techniques du serveur (IP, page demandée) |
| Durée | IP des tentatives : 24 h (effacement automatique). Sessions : 12 h. Journaux du serveur : taille limitée à 2 × 5 Mo par service, puis écrasés |

## Données sur les appareils

Sur un appareil personnel, une copie des données utiles est gardée dans le navigateur (IndexedDB) pour le travail hors ligne. Elle n'est plus consultable après 7 jours sans connexion et elle est effacée à la déconnexion. Sur un appareil partagé, rien n'est conservé. Aucun traceur, aucune publicité, aucune ressource externe.

## Demandes des personnes (accès, rectification, effacement…)

1. La demande arrive à l'adresse de contact. Réponse sous un mois au plus.
2. **Suppression de compte :**
   - Désactiver le membre tout de suite : écran Membres, bouton « Désactiver ». Ses sessions sont coupées.
   - Puis l'anonymiser : bouton « Anonymiser », réservé à Jordan, confirmation en tapant ANONYMISER. L'e-mail, le mot de passe, les sessions et les droits sont supprimés. Le nom devient « Ancien membre », y compris dans le journal d'audit. Les opérations restent, rattachées à ce nom.
   - Limite : un nom écrit à la main dans une note ou un libellé d'opération n'est pas effacé automatiquement. Le vérifier à la main.
3. Noter la demande et sa date de traitement ci-dessous.

| Date | Demande | Traitée le | Par |
|---|---|---|---|
| | | | |
