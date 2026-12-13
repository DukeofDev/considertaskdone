# ConsiderTaskDone

[English](#english) · [Français](#français)

## English

A to-do and appointment list for your phone. Your tasks stay in **your own** Google Sheet. Share the sheet with someone and they get the same list.

The interface is currently in French only. Button names below are given as they appear on screen.

- **App:** https://app.considertaskdone.com/
- **Demo, nothing to set up:** https://app.considertaskdone.com/?demo (made-up data, nothing is saved)
- **Privacy policy:** https://app.considertaskdone.com/privacy.html

### Getting started

Use Chrome or Samsung Internet. There is nothing to install and no Google project to create.

1. Open the app, tap **Se connecter avec Google** and pick your account. If Google shows a checkbox for Drive file access, tick it.
2. Pick a board:
   - **Créer mon tableau** creates a ready-to-use sheet called "ConsiderTaskDone" in your Google Drive.
   - **Choisir une feuille** opens a sheet you already have, or one that was shared with you.
3. Optional: add your own free Gemini key in ⚙️ to have dictated sentences understood (who, when, where, priority). Get one at https://aistudio.google.com/apikey.
4. Tap **+**, then the 🎤 microphone, and say what needs doing. Check the result and tap **Ajouter**. Nothing is saved before that.

Tip: in Chrome's ⋮ menu, "Add to Home screen" creates an icon.

### Gestures

| On… | Gesture | Result |
| --- | --- | --- |
| Your task | Swipe left, or check it | Done 🎉 |
| Your task | Swipe right | Postponed to tomorrow |
| An unassigned task | Swipe left | You take it |
| An unassigned task | Swipe right | Deleted |
| Any task | Long press | All details, and editing |
| The page | Pull down, or ↻ | Refresh |

You have 5 seconds to undo a gesture. A deleted task stays in the sheet, marked as cancelled. The 🎨 button changes the colours.

### Members and recurring tasks

- ⚙️ → **Membres**: add, rename or remove the people you can assign tasks to. Everyone sharing the sheet sees the same list.
- A recurring task (daily, weekly, every 2 weeks, monthly, yearly) comes back when you check it off, or when its due date has passed. It needs a date.
- There is no server, so the next occurrence is created when someone opens or refreshes the app.

### Sharing and privacy

- ⚙️ → **Ouvrir la feuille Google** → **Partager**, then add the person as editor or viewer. They sign in and use **Choisir une feuille** → **Partagées avec moi**.
- Access is exactly what Google sharing allows. Anyone with access to the sheet sees every task in it.
- The app only reaches the files it creates or that you pick (`drive.file`), not the rest of your Drive.
- There is no server: your phone talks directly to Google.
- With a Gemini key, each analysis sends your sentence, the date and the member names to Gemini. On the free tier, Google may use that text to improve its products. Without a key, only the title and date are recognised.

### In preview

Not yet on the main page:

- works offline, then syncs when the connection returns;
- optional copy of your dated tasks to a separate "ConsiderTaskDone" calendar in Google Calendar, so your phone can remind you. It asks for calendar permissions only when you turn it on.

An Android version is being explored.

### Current limits

- The main page needs an Internet connection and sends no notifications or reminder sounds.
- The Google sign-in lasts about an hour. Then tap **Se connecter avec Google** again.

### Development

A static page with no build step, published with GitHub Pages.

```sh
npm test            # logic (Node 20+)
python3 e2e/run.py  # browser, with a fake Google (Playwright)
```

To run your own copy, create a Google Cloud project with the Sheets, Drive and Picker APIs, a web OAuth client for your address, and an API key restricted to the Picker (allowed sites: your address and `https://docs.google.com/*`). Put the client ID, key and project number in [`js/config.js`](js/config.js). These values are public by design. **Never put a Gemini key there.**

The sheet has a `Tâches` tab (21 columns, task IDs like `T-001` never reused, dates as `YYYY-MM-DD HH:MM` text) and a `Schéma` tab that feeds the drop-down lists. Columns V and W hold signatures and column X links recurring tasks, only if those columns are free.

---

## Français

Une liste de tâches et de rendez-vous pour le téléphone. Tes tâches restent dans **ta** feuille Google Sheets. Tu partages la feuille avec quelqu'un, et cette personne a la même liste.

- **Application :** https://app.considertaskdone.com/
- **Démo, sans rien installer :** https://app.considertaskdone.com/?demo (données inventées, rien n'est enregistré)
- **Politique de confidentialité :** https://app.considertaskdone.com/privacy.html

### Pour commencer

Utilise Chrome ou Samsung Internet. Il n'y a rien à installer et aucun projet Google à créer.

1. Ouvre l'application, touche **Se connecter avec Google** et choisis ton compte. Si Google montre une case pour l'accès aux fichiers Drive, coche-la.
2. Choisis un tableau :
   - **Créer mon tableau** crée dans ton Google Drive une feuille « ConsiderTaskDone » prête à utiliser.
   - **Choisir une feuille** ouvre une feuille que tu as déjà, ou qu'on t'a partagée.
3. Facultatif : ajoute ta propre clé Gemini gratuite dans ⚙️ pour que tes dictées soient comprises (qui, quand, où, priorité). Obtiens-la sur https://aistudio.google.com/apikey.
4. Touche **+**, puis le micro 🎤, et dis ce qu'il faut faire. Vérifie le résultat et touche **Ajouter**. Rien n'est enregistré avant.

Astuce : dans le menu ⋮ de Chrome, « Ajouter à l'écran d'accueil » crée une icône.

### Les gestes

| Sur… | Geste | Résultat |
| --- | --- | --- |
| Ta tâche | Glisser à gauche, ou cocher | Fait 🎉 |
| Ta tâche | Glisser à droite | Reportée à demain |
| Une tâche non assignée | Glisser à gauche | Je m'en occupe |
| Une tâche non assignée | Glisser à droite | Supprimée |
| N'importe quelle tâche | Appui long | Tous les détails, et modification |
| La page | Tirer vers le bas, ou ↻ | Actualiser |

Tu as 5 secondes pour annuler un geste. Une tâche supprimée reste dans la feuille avec le statut « Annulé ». Le bouton 🎨 change les couleurs.

### Membres et tâches qui reviennent

- ⚙️ → **Membres** : ajoute, renomme ou retire les personnes à qui assigner des tâches. Tous ceux qui partagent la feuille voient la même liste.
- Une tâche récurrente (quotidienne, hebdomadaire, aux 2 semaines, mensuelle, annuelle) revient quand tu la coches, ou quand son échéance est passée. Il lui faut une date.
- Il n'y a pas de serveur : la suivante se crée quand quelqu'un ouvre ou actualise l'application.

### Partage et vie privée

- ⚙️ → **Ouvrir la feuille Google** → **Partager**, puis ajoute la personne comme éditeur ou lecteur. Elle se connecte et utilise **Choisir une feuille** → **Partagées avec moi**.
- L'accès est exactement celui du partage Google. Toute personne qui a accès à la feuille voit toutes ses tâches.
- L'application n'atteint que les fichiers qu'elle crée ou que tu choisis (`drive.file`), pas le reste de ton Drive.
- Il n'y a pas de serveur : ton téléphone parle directement à Google.
- Avec une clé Gemini, chaque analyse envoie ta phrase, la date et les noms des membres à Gemini. Avec le forfait gratuit, Google peut utiliser ce texte pour améliorer ses produits. Sans clé, seuls le titre et la date sont reconnus.

### En avant-première

Pas encore sur la page principale :

- fonctionnement sans réseau, puis synchronisation au retour de la connexion ;
- copie facultative de tes tâches datées dans un agenda « ConsiderTaskDone » à part, dans Google Agenda, pour que ton téléphone te les rappelle. L'autorisation d'agenda n'est demandée que si tu l'actives.

Une version Android est à l'étude.

### Limites actuelles

- La page principale a besoin d'Internet et n'envoie ni notification ni rappel sonore.
- La connexion Google dure environ une heure. Touche ensuite **Se connecter avec Google** de nouveau.

### Développement

Page statique, sans étape de construction, publiée par GitHub Pages.

```sh
npm test            # logique (Node 20+)
python3 e2e/run.py  # navigateur, avec un Google simulé (Playwright)
```

Pour héberger ta propre copie, crée un projet Google Cloud avec les API Sheets, Drive et Picker, un client OAuth Web pour ton adresse et une clé API limitée au Picker (sites permis : ton adresse et `https://docs.google.com/*`). Mets l'ID client, la clé et le numéro de projet dans [`js/config.js`](js/config.js). Ces valeurs sont faites pour être visibles. **N'y mets jamais de clé Gemini.**

La feuille a un onglet `Tâches` (21 colonnes, IDs comme `T-001` jamais réutilisés, dates en texte `AAAA-MM-JJ HH:MM`) et un onglet `Schéma` qui alimente les listes. Les colonnes V et W servent aux signatures et X à la récurrence, seulement si elles sont libres.
