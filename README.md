# Marin Lachenaud — Portfolio 2026–2027

Un musée imaginaire en 3D qu'on visite en faisant défiler la page. Le bâtiment est modélisé et éclairé
dans **Blender** (lumière cuite avec Cycles), puis visité dans le navigateur avec **three.js**.
Le site est 100 % statique : il tourne tel quel sur **GitHub Pages**, sans étape de compilation.

## La visite

| Salle | Contenu | Effet |
|---|---|---|
| I · Entrée | Monolithe en basalte, nom gravé, rayon de soleil par l'oculus | La caméra part des lettres et recule ; la lumière monte |
| II · La galerie | Verrière, poutres, sol en béton ciré qui reflète | — |
| III · *Le Guetteur* | Alcôve bleu pétrole | Le chat suit le visiteur des yeux, ses yeux s'allument, la peinture coule hors de la toile jusqu'au sol, relief 2.5D |
| IV · *Tendresse* | Alcôve terre d'ombre, cadre en chêne | Le dessin se trace au fil du défilement, les chiens respirent, le graphite brille sous la souris |
| V · *Étude de dos* | Alcôve noire, lumière froide | La figure se forme à partir d'un nuage de poussière de fusain, lumière rasante sur la matière, salle en noir et blanc |
| VI · VII | Emplacements à venir | Animation standard, sans effet dédié |
| VIII · IX | Salle de la fenêtre | À propos, contact, ombres de feuillage |

Un clic sur une œuvre (ou « Voir l'œuvre ») l'ouvre en grand. Le « Plan du musée » permet de sauter d'une salle à l'autre.

## Lancer en local

Les modules ES ne s'ouvrent pas en double-cliquant sur `index.html` : il faut un petit serveur.

```powershell
cd portfolio-musee
python -m http.server 8000
```

Puis ouvrir http://localhost:8000.

## Mettre en ligne sur GitHub Pages

1. Créer un dépôt sur GitHub (par exemple `portfolio`).
2. Dans ce dossier :
   ```powershell
   git init -b main
   git add .
   git commit -m "Portfolio 2026-2027"
   git remote add origin https://github.com/<ton-compte>/portfolio.git
   git push -u origin main
   ```
3. Sur GitHub : **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**.
4. Le site sera en ligne après une minute environ à `https://<ton-compte>.github.io/portfolio/`.

Le fichier `.nojekyll` est déjà là (GitHub sert les fichiers tels quels). three.js et les polices sont chargés depuis des CDN.

## Modifier les textes

Tout le texte est dans [`js/config.js`](js/config.js) : titres, techniques, années, descriptions,
e-mail et Instagram (laissés vides, donc masqués, tant qu'ils ne sont pas remplis).
Le texte « À propos » et la fin de visite sont dans [`index.html`](index.html).

## Remplacer les photos des œuvres

Les photos retouchées sont dans `assets/art/`. Pour de meilleures photos :

- **Même cadrage** (même rapport largeur/hauteur) : remplacer simplement `guetteur.jpg`, `tendresse.jpg` ou `etude.jpg`
  (environ 2048 px de haut).
- **Nouvelles photos brutes** : les mettre dans un dossier et relancer la retouche automatique
  (redressement de perspective, éclairage, couleur, nettoyage du papier) :
  ```powershell
  python -I tools/retouch.py <dossier_photos> assets/art
  ```
  Les coins de la toile et les zones de recadrage sont réglés dans le script pour les photos actuelles.
- Si le format change, relancer Blender (ci-dessous) pour que les cadres suivent.

## Ajouter une œuvre dans un emplacement libre

Dans `js/config.js`, remplir `slot4` ou `slot5` : `title`, `technique`, `text` et `image`
(par exemple `'assets/art/nouvelle.jpg'`). L'œuvre apparaît dans le cadre, centrée sans déformation,
avec son panneau et son entrée dans le plan.

## Reconstruire le musée dans Blender

Tout le bâtiment est généré par [`blender/museum.py`](blender/museum.py) (Blender 5.2) : salles, alcôves,
monolithe gravé (le nom est dans `ENGRAVED_NAME`), cadres, sculptures, lumières, cuisson et export.

```powershell
$B = "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
$R = (Get-Location).Path
$BL = "$R\..\Blender\portfolio-musee\musee.blend"
& $B -b --factory-startup -P "$R\blender\museum.py" -- stage=build root=$R blend=$BL
& $B -b $BL -P "$R\blender\museum.py" -- stage=bake root=$R blend=$BL quality=final
& $B -b $BL -P "$R\blender\museum.py" -- stage=export root=$R blend=$BL
python -I tools/process_bakes.py "$R\..\Blender\portfolio-musee\bake" assets/scene
```

La cuisson finale prend environ 20 minutes sur une RTX 4080. `quality=preview` donne un aperçu en quelques secondes.

## Structure

```
index.html            page, panneaux, plan, visionneuse
css/style.css         mise en forme
js/config.js          textes et parcours de la caméra
js/tour.js            trajectoire (arrêts + courbes) pilotée par le défilement
js/museum.js          bâtiment, lumière cuite, sol réfléchissant, rayons et poussière
js/artworks.js        les œuvres et leurs effets (shaders)
js/post.js            halo, étalonnage par salle, vignettage, grain
assets/scene/         musee.glb + textures de lumière cuite (WebP, versions mobiles _m)
assets/art/           photos retouchées
blender/              scripts Blender (musée, image de partage)
tools/                retouche des photos, traitement des textures cuites
```
