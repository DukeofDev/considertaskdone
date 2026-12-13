# Essai Capacitor (étape 0 de la spec « version marché »)

Branche d'essai seulement : ne touche pas au site. But : vérifier sur un vrai téléphone
qu'une alarme locale sonne à l'heure et que la connexion Google fonctionne en natif.

## Écart avec la spec
La spec propose le navigateur système pour la connexion. Google n'accepte plus les schémas
d'URI personnalisés sur Android ; l'essai utilise donc l'API native d'autorisation
(`AuthorizationClient`), dans `GoogleAuthPlugin.java`.

## Installer
GitHub → Actions → « APK d'essai » → dernière exécution → artefact `taches-essai-apk`.
Dézipper sur le téléphone, ouvrir l'APK, autoriser l'installation.

## Tester
1. « Alarme dans 1 minute » : autoriser les notifications et les alarmes exactes.
2. « Alarme dans 15 minutes », fermer l'appli, écran éteint : sonne-t-elle à l'heure ?
3. « Connexion Google » : exige d'abord, dans le même projet Google Cloud que le site, un
   client OAuth de type Android avec le paquet `ca.dukeofdev.taches` et l'empreinte SHA-1
   affichée dans le résumé de l'exécution GitHub.

## Pas encore vérifié
Ouvrir une feuille partagée avec `drive.file` passe par le sélecteur Google, conçu pour le web.
À éprouver avant d'investir dans la suite.
