# Solar pour iPhone, iPad et Android

Application [Expo](https://expo.dev) (React Native, SDK 58) : interface native (barre d'onglets du système,
listes SwiftUI / Jetpack Compose via `@expo/ui`), construite et envoyée sur TestFlight par
[EAS](https://docs.expo.dev/eas/), sans Mac.

Ce dossier **n'est pas** un espace de travail npm de la racine : Expo fixe ses propres versions de React et
React Native. On y installe donc ses dépendances à part (`npm install` dans `apps/mobile`), et toujours avec
`npx expo install <paquet>`.

## Identité

| | |
|---|---|
| Nom sous l'icône | Solar |
| Identifiant iOS / Android | `org.letrefle.solar` |
| App Store Connect | « Solar - Le Trèfle 2.0 » (Apple ID 6749146710) |
| Projet Expo | organisation `le-trefle-2-0`, projet `solar` |
| Numéros de build | gérés par EAS (`appVersionSource: remote`), à partir de 100 |

## Serveur

Production par défaut (`https://solar.letrefle.org`). Pour un build de développement branché sur le serveur
local, `EXPO_PUBLIC_SOLAR_URL` donne l'adresse de l'ordinateur **sur le réseau local** (un téléphone ne
voit pas son `localhost`), par exemple `http://192.168.1.20:3000`.

## Développer

1. Installer sur l'iPhone le build de développement (TestFlight, voir plus bas) : une seule fois, puis à
   chaque changement natif (nouvelle bibliothèque native, permissions, version d'Expo).
2. Lancer le serveur de développement sur l'ordinateur, sur le même Wi-Fi que l'iPhone :

   ```bash
   npm start
   ```

3. Dans l'app Solar de développement, choisir ce serveur : chaque modification du code s'affiche en quelques
   secondes.

Avant de livrer : `npm run typecheck` et `npx expo-doctor`.

## Construire pour TestFlight

```bash
npm run build:ios:dev     # build de développement, envoyé sur TestFlight
```

La construction se fait dans le cloud d'Expo ; un e-mail d'Apple prévient quand le build est disponible
dans TestFlight. La clé App Store Connect reste sur l'ordinateur de qui lance le build (jamais dans le dépôt).
