# BetFriends — frontend

Application web installable (PWA) en Preact + TypeScript, construite avec Vite.

## Développement local

1. Installer les dépendances : `npm install`
2. Créer `.env.local` :

   ```
   VITE_API_URL=http://localhost:8787
   ```

3. Lancer le backend (`npx wrangler dev` dans `backend/`), puis `npm run dev`.

L'application est servie sous `/betfriends/`.

## Tests

```
npm test
```

`npm run build` vérifie les types puis construit `dist/` (manifest, service worker et icônes inclus).

## Icônes

Les icônes PWA (192, 512, maskable, favicon, apple-touch) sont générées depuis `public/logo.svg` :

```
npm run icons
```

Les PNG générés sont versionnés dans `public/`.

## Déploiement

1. Dans les réglages du dépôt GitHub, activer GitHub Pages avec la source « GitHub Actions ».
2. Définir la variable de dépôt `VITE_API_URL` (adresse publique de l'API).
3. Côté backend, régler `ALLOWED_ORIGIN` sur `https://<user>.github.io`.
