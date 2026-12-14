# Appli Android de ConsiderTaskDone

La même page web que le site, emballée avec Capacitor, plus les alarmes du téléphone et la connexion Google native.

Ce dépôt est public : la compilation GitHub sert seulement de contrôle et ne publie pas l'APK.

Pour que la connexion fonctionne : créer dans le projet Google Cloud du site un client OAuth de type **Android**,
paquet `com.considertaskdone.app`, avec l'empreinte SHA-1 affichée dans le résumé de l'exécution. L'API Google Drive
doit aussi être activée (liste des feuilles).
