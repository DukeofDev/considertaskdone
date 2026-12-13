# ConsiderTaskDone

Une liste de tâches et de rendez-vous pour le téléphone. Tes tâches restent dans **ta** feuille Google Sheets. Tu partages la feuille avec quelqu'un, et cette personne a la même liste.

**Page :** https://dukeofdev.github.io/taches-partagees/
**Pour essayer sans rien installer :** https://dukeofdev.github.io/taches-partagees/?demo (données inventées, rien n'est enregistré)

## Par où commencer

| Tu es… | Fais les parties |
| --- | --- |
| La personne qui installe l'outil (une seule fois pour tout le monde) | A, puis B |
| Une personne qui l'utilise | B |

---

## A. Installation (une seule fois, environ 15 minutes, sur un ordinateur)

**D'abord, mettre la page en ligne** (si ce n'est pas déjà fait) : dans le dépôt GitHub, **Settings** → **Pages** → **Deploy from a branch** → `main` et `/ (root)` → **Save**.

Ensuite, l'outil doit se présenter à Google. On crée pour ça un « projet » gratuit. Aucune carte de crédit n'est nécessaire. Les menus de Google changent parfois de nom : garde les mots entre guillemets comme repères.

### 1. Créer le projet

1. Ouvre https://console.cloud.google.com/projectcreate
2. Nom du projet : `Taches partagees`. Clique sur **Créer**.
3. Vérifie que ce projet est bien choisi en haut de la page pour la suite.
4. Sur la page d'accueil du projet, note le **Numéro du projet** (des chiffres seulement).

### 2. Activer trois services

Ouvre chaque lien et clique sur **Activer** :

1. Google Sheets API : https://console.cloud.google.com/apis/library/sheets.googleapis.com
2. Google Drive API : https://console.cloud.google.com/apis/library/drive.googleapis.com
3. Google Picker API (la fenêtre pour choisir une feuille) : https://console.cloud.google.com/apis/library/picker.googleapis.com

### 3. Préparer l'écran de connexion

1. Ouvre https://console.cloud.google.com/auth/overview et clique sur **Commencer**.
2. Nom de l'application : `ConsiderTaskDone`. Adresse d'assistance : la tienne.
3. Public (« Audience ») : **Externe**.
4. Coordonnées : ton courriel. Accepte les conditions, puis **Créer**.
5. Dans le menu **Audience**, clique sur **Publier l'application** et confirme.

> Si tu laisses l'application « En cours de test », seules les adresses ajoutées à la main pourront se connecter.
> L'outil ne demande que l'accès aux feuilles qu'il crée ou que tu choisis. Il ne voit pas le reste de ton Drive.

### 4. Créer l'« ID client OAuth »

1. Ouvre https://console.cloud.google.com/auth/clients et clique sur **Créer un client**.
2. Type d'application : **Application Web**.
3. Sous **Origines JavaScript autorisées**, ajoute exactement : `https://dukeofdev.github.io` (sans barre à la fin).
4. Clique sur **Créer**, puis copie l'**ID client** (il finit par `.apps.googleusercontent.com`). Le « code secret » n'est pas utilisé.

### 5. Créer la « clé API »

1. Ouvre https://console.cloud.google.com/apis/credentials
2. **Créer des identifiants** → **Clé API**.
3. Restriction d'application : **Sites Web**. Ajoute **les deux** lignes :
   - `https://dukeofdev.github.io/*`
   - `https://docs.google.com/*` (sans elle, Google dit que la clé est invalide)
4. Restriction d'API : **Restreindre la clé** → coche seulement **Google Picker API**.
5. Enregistre et copie la clé (elle commence par `AIza`).

### 6. Coller les trois valeurs dans l'outil

1. Sur GitHub, ouvre le fichier [`js/config.js`](js/config.js) et clique sur le crayon ✏️.
2. Colle les trois valeurs entre les apostrophes :

```js
export default {
  clientId: 'ton-id-client.apps.googleusercontent.com',
  apiKey: 'AIza…',
  appId: '123456789012',
};
```

3. Clique sur **Commit changes**. Attends 2 minutes, puis recharge la page.

Ces trois valeurs sont faites pour être visibles : ce ne sont pas des mots de passe. **Ne mets jamais ta clé Gemini dans ce fichier.**

---

## B. Utiliser l'outil (chaque personne, sur son téléphone)

Utilise **Chrome** (ou Samsung Internet).

### 1. Ouvrir la page et se connecter

1. Ouvre https://dukeofdev.github.io/taches-partagees/
2. Touche **Se connecter avec Google** et choisis ton compte.
3. Si Google montre une case pour l'accès aux fichiers Drive, **coche-la**.

Astuce : dans le menu ⋮ de Chrome, « Ajouter à l'écran d'accueil » crée une icône.

### 2. Choisir ton tableau

Fais **un** de ces trois choix :

- **Tu commences à zéro :** touche **Créer mon tableau**. Une feuille « ConsiderTaskDone » apparaît dans ton Google Drive, déjà prête.
- **Tu as déjà une feuille au bon format :** touche **Choisir une feuille**, onglet **Mes feuilles**.
- **Quelqu'un t'a partagé sa feuille :** touche **Choisir une feuille**, onglet **Partagées avec moi**.

L'outil demande parfois « qui es-tu ? » dans la feuille. Choisis ton nom, ou « Autre nom » et écris ton prénom.

### 3. Ajouter ta clé Gemini (gratuite)

La clé sert à comprendre tes dictées : qui, quand, où, priorité… À chaque analyse, la phrase, la date et les noms des membres du tableau sont envoyés à Gemini.

1. Ouvre https://aistudio.google.com/apikey et connecte-toi.
2. Touche **Create API key** (Créer une clé), puis copie la clé.
3. Dans l'outil, touche ⚙️, colle la clé sous **Clé Gemini**, puis **Enregistrer**.

La clé reste dans ton navigateur. Chaque personne met la sienne, sur chaque appareil. Ne la partage pas.

> **À savoir :** avec le forfait gratuit, Google peut utiliser le texte envoyé à Gemini pour améliorer ses produits. Évite de dicter des détails très personnels, ou n'ajoute pas de clé. Sans clé, l'outil comprend seulement le titre et la date.

### 4. Dicter ta première tâche

1. Touche le gros **+**.
2. Touche le micro 🎤 et autorise-le.
3. Dis par exemple :

   > « Appeler le dentiste demain à 10 heures, priorité haute, catégorie santé, rappelle-moi un jour avant. »

4. Regarde **Voici ce que j'ai compris** et corrige au besoin.
5. Touche **Ajouter**. Rien n'est enregistré tant que tu n'as pas touché ce bouton.

Tu peux aussi écrire la phrase et toucher **Analyser le message**.

---

## Les gestes

| Sur… | Geste | Résultat |
| --- | --- | --- |
| Ta tâche | Glisser à gauche, ou cocher | Fait 🎉 (si elle est récurrente, la suivante est créée) |
| Ta tâche | Glisser à droite | Reportée à demain |
| Une tâche non assignée | Glisser à gauche | Je m'en occupe |
| Une tâche non assignée | Glisser à droite | Supprimée |
| N'importe quelle tâche | Appui long | Tous les détails, et **Modifier** |
| La page | Tirer vers le bas, ou ↻ | Actualiser |

Après un geste, tu as 5 secondes pour toucher **Annuler**. Une tâche « supprimée » reste dans la feuille avec le statut « Annulé ».

Le bouton 🎨 change les couleurs.

Une tâche cochée aujourd'hui reste visible sur l'accueil, sous **Faites aujourd'hui** ; décoche-la pour la remettre à faire.

## Les membres

⚙️ → **👥 Membres** (ou le lien sous **Assigné à**) : ajoute, renomme ou supprime les personnes à qui assigner des tâches.

- La liste est gardée dans la feuille (onglet `Schéma`, ligne « Assigné à ») : tous ceux qui la partagent voient la même.
- Un nouveau tableau ne contient que toi.
- Renommer quelqu'un renomme aussi ses tâches. Le supprimer ne les efface pas.

## Les tâches qui reviennent

Dans **Plus de détails**, mets **Récurrente ?** à « Oui » et choisis une **Fréquence** (quotidienne, hebdomadaire, aux 2 semaines, mensuelle, annuelle). Il faut aussi une date.

- La suivante apparaît quand tu coches la tâche, **ou** quand son échéance est passée, même si tu ne l'as pas cochée. La date part de l'échéance prévue : une tâche du lundi 9 h revient le lundi suivant à 9 h.
- Une tâche non cochée reste dans **En retard**. Tu peux la cocher ou la supprimer : la suivante reste.
- L'outil n'a pas de serveur : la suivante se crée quand quelqu'un ouvre la page (ou l'actualise). Après plusieurs semaines sans l'ouvrir, une seule tâche à venir est créée, pas toutes celles manquées.
- **Pour arrêter la série :** supprime la prochaine (celle à venir), ou mets-y **Récurrente ?** à « Non ».
- **Fin de récurrence** : aucune tâche n'est créée après cette date.
- Cocher, décocher puis recocher ne crée pas de doublon. Si tu avais coché par erreur, la suivante reste dans la liste.

---

## Partager sa feuille avec quelqu'un

1. Dans l'outil : ⚙️ → **Ouvrir la feuille Google**.
2. Dans la feuille : **Partager**, écris l'adresse Google de la personne.
3. Choisis **Éditeur** (elle peut tout modifier) ou **Lecteur** (elle peut seulement regarder).
4. La personne ouvre la page, se connecte, puis **Choisir une feuille** → **Partagées avec moi**.

Pour retirer l'accès, retire la personne du partage dans Google.

## Qui voit quoi

- L'accès est **exactement** celui du partage Google. Sans accès à la feuille, personne ne voit tes tâches.
- Toute personne qui a accès à la feuille voit **toutes** les tâches qu'elle contient.
- Chaque ajout est signé. La colonne « Créé par » donne le nom. Les colonnes V et W donnent l'adresse Google de la personne qui a créé la tâche et de la dernière qui l'a modifiée. La colonne X relie une tâche récurrente à la précédente.
- La personne qui a fait l'installation ne voit pas les feuilles des autres.
- Il n'y a pas de serveur : ton téléphone parle directement à Google.

## Dépannage

| Problème | Solution |
| --- | --- |
| Pas de bouton micro | Ton navigateur ne reconnaît pas la voix. Utilise Chrome ou Samsung Internet. |
| « Autorise le micro » | Touche le cadenas à gauche de l'adresse, puis autorise le micro. |
| « La connexion Google n'est pas encore configurée » | La partie A, étape 6, n'est pas faite, ou la page n'est pas encore à jour (attends 2 minutes). |
| La fenêtre de connexion ne s'ouvre pas | Autorise les fenêtres surgissantes pour ce site. |
| `origin_mismatch` | Partie A, étape 4 : l'adresse doit être exactement `https://dukeofdev.github.io`. |
| « La clé API du développeur n'est pas valide » | Partie A, étape 5 : il manque probablement `https://docs.google.com/*`. |
| « Cette feuille n'a pas les bonnes colonnes » | Choisis une autre feuille, ou touche **Créer mon tableau**. |
| « Lecture seule » | Demande au propriétaire de te mettre **Éditeur**. |
| « Ta connexion Google a expiré » | Normal après environ une heure. Touche **Se connecter avec Google**. |
| « Clé Gemini refusée » | Recopie la clé dans ⚙️, sans espace. |
| Le rappel ne sonne pas | L'outil note les rappels dans la feuille, mais n'envoie pas de notification. |

## Ce que l'outil ne fait pas (encore)

- Aucune notification ni rappel sonore.
- Cocher une tâche récurrente ailleurs (directement dans la feuille) ne crée la suivante qu'à la prochaine ouverture de la page, une fois l'échéance passée.
- Il faut une connexion Internet.

---

## Pour la maintenance

Page statique, sans étape de construction, publiée par GitHub Pages.

```sh
npm test            # logique (Node 20+)
python3 e2e/run.py  # navigateur, avec un Google simulé (Playwright)
```

La feuille a un onglet `Tâches` (21 colonnes, IDs `T-001` jamais réutilisés, dates en texte `AAAA-MM-JJ HH:MM`) et un onglet `Schéma` dont la colonne « Choix possibles » alimente les listes. Les colonnes V et W servent aux signatures et X à la récurrence, seulement si elles sont libres. Les nouvelles lignes sont insérées après la dernière tâche.
