# Aperçu Shop+

## Le parcours acheteur, dans le navigateur (WO-4.2E)

L'aperçu du parcours acheteur vit à l'adresse
**https://beurni2.github.io/shop-plus/** (publié à chaque mise à jour de
`main` par le workflow `pwa-preview`). C'est un **bac à sable** : les
produits, les prix et la commande sont des données d'essai — aucun paiement
n'est possible, aucun article n'existe, rien n'est réel. La page d'accueil ouvre
directement le parcours (produit → où vous trouver → livraison → paiement →
suivi) pour l'essayer du pouce, comme une cliente. Ce n'est **pas** la
boutique Shop+ : pas de vrais vendeurs, pas de vrais comptes, pas d'argent.
*Premier déploiement : si le premier run échoue sur « Pages not enabled »,
un seul clic l'arme — shop-plus → Settings → Pages → Source : « GitHub
Actions ».*

**Hors ligne, côté cliente : rien n'attend dans une file — par choix.** Une
cliente sans réseau lit un écran honnête (« Pas de connexion. Rien n'a été
payé. ») et rien n'est gardé pour plus tard : un paiement n'est jamais mis en
attente (loi 7 — jamais d'acte final hors ligne), et les étapes d'avant se
reprennent depuis le lien. La ligne « file hors ligne durable » du budget
(`docs/PERF-BUDGETS.md`, D17) se mesure donc sur l'application revendeuse
(Ma vitrine : ajouter et retirer un produit, depuis FILE-ATTENTE-1) et sur
Séra — pas sur ce parcours (AUDIT-SHOP-2 F-62).

# L'application revendeur dans Expo Go

Cette page explique comment ouvrir l'application revendeur **Shop+** sur votre
téléphone. Deux postures existent, choisies par la variable `EXPO_PUBLIC_PROFILE` :

- **Le canal publié (Chemin 1)** est l'application réelle des revendeuses depuis
  ACCES-ARME-2 : vraies sessions, vraies boutiques, vrais liens. Le workflow y
  déclare le profil `production` (PROFIL-PUBLIÉ, F-43) et aucun bandeau n'y est
  affiché. Les paiements restent en période d'essai (le fournisseur de paiement
  est encore le bac à sable) et, depuis le retrait du bandeau, l'application ne
  le dit nulle part à l'écran — la question est posée au fondateur (journal,
  PROFIL-PUBLIÉ).
- **Un lancement local (Chemin 2)** laisse la variable vide : c'est le profil
  `preview`, un **bac à sable** sur votre propre téléphone, et le bandeau
  **« Aperçu — bac à sable »** reste affiché en permanence pour le rappeler.

## Chemin 1 — automatique, à chaque fusion sur `main`

1. Ajoutez le secret `EXPO_TOKEN` dans GitHub, dans l'environnement « publication »
   (réservé à `main`) : *Settings → Environments → publication → Add environment secret*
   (un jeton d'accès créé sur expo.dev, compte du projet). Jamais comme secret du dépôt :
   une branche autre que `main` ne doit pas pouvoir le lire.
   Tant que le secret est absent, la publication est simplement sautée avec une note visible —
   rien ne casse.
2. À chaque fusion sur `main`, l'action **expo-preview** publie une mise à jour sur le
   canal `preview` du projet Expo (créé automatiquement au premier passage).
3. Sur expo.dev, ouvrez le projet → *Updates* → branche `preview` → scannez le QR avec
   **Expo Go** sur le téléphone.

## Chemin 2 — local, sans GitHub

1. Sur un ordinateur avec `pnpm` : lancez `apps/reseller-app/run-preview.sh`
   (ou `run-preview.bat` sous Windows).
2. Un QR s'affiche dans le terminal. Scannez-le avec **Expo Go** — le téléphone et
   l'ordinateur doivent être sur le même réseau Wi-Fi.

## Version du SDK

Cette application est sur **Expo SDK 57** (EXPO-57-1, 2026-09-05 : l'Expo Go des
stores a quitté le SDK 54 avec sa mise à jour — le re-ciblage WO-4.0d est levé). **L'Expo Go du Play Store est la voie normale** :
installez-le, scannez le QR, l'aperçu s'ouvre directement.

## Aperçu sur iPhone (Expo Go iOS)

Connectez-vous dans **Expo Go** avec le compte Expo du projet : l'application
apparaît sous « Projects ». Ouvrez le projet → branche `preview` → la dernière
mise à jour. (Sur expo.dev, la page de chaque mise à jour porte aussi un QR à
scanner.) **Android reste la vérité produit** : l'appareil de référence, les
budgets de performance et la cible de déploiement ne changent pas — l'aperçu
iOS existe uniquement pour la revue sur le téléphone du fondateur.

## Note locale (cache Metro)

Après avoir changé de profil (variable `EXPO_PUBLIC_PROFILE`), relancez avec
`npx expo start --clear` : le cache de Metro ne se rafraîchit pas tout seul
quand une variable inline change.

## Ce que « bac à sable » veut dire ici

Les écrans montrent le vrai design et les vrais parcours, avec des données d'essai.
Les actions « en attente du réseau » restent en attente : il n'y a pas de serveur —
c'est voulu et affiché honnêtement.
