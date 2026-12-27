MANU AI — INSTALLATION

1. Dans GitHub, ouvre ton dépôt "manuai".
2. Clique Add file > Upload files.
3. Décompresse ce ZIP sur ton ordinateur.
4. Envoie index.html, style.css et app.js (ainsi que README.txt si tu veux) à la racine du dépôt.
5. Clique Commit changes.
6. Dans Settings > Pages, vérifie que la source est Deploy from a branch, branche main, dossier / (root).
7. Attends la publication puis ouvre https://phennixfcp21.github.io/manuai/

CONFIGURATION DU WEBHOOK
1. Ouvre la page publiée.
2. Clique sur la roue dentée en haut à droite.
3. Dans "Production Chat URL", colle l'URL de production de ton nœud Chat Trigger n8n en mode Embedded Chat.
4. Clique "Enregistrer l'URL".
5. Dans n8n, autorise l'origine exacte de ton site dans Allowed Origin (CORS), par exemple https://phennixfcp21.github.io
6. Teste un message.

IMPORTANT
- Le site ne contient aucune clé API n8n.
- L'historique et les préférences sont stockés localement dans le navigateur.
- La mémoire IA côté n8n doit être configurée séparément.
- Cette première version utilise les réponses non-streaming.
- Si ton workflow ne renvoie pas un champ "output" ou "text", adapte la lecture de réponse dans app.js.
- Ne publie pas un webhook sensible sans authentification ou protection adaptée.
