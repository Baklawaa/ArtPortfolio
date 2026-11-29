"""
Retouche des photos d'oeuvres pour le portfolio.
  python -I retouch.py <dossier_photos_brutes> <dossier_sortie>

- Le Guetteur (chat, acrylique) : redressement de perspective a partir des 4 coins de la toile,
  correction de l'eclairage non uniforme (mesure sur le mur autour de la toile), niveaux,
  courbe, saturation, debruitage chroma, nettete.
- Tendresse (chiens, graphite) : recadrage, aplanissement de l'eclairage du papier, suppression
  des points de la grille du carnet, papier remis a un blanc chaud, graphite renforce.
- Etude de dos (fusain numerique photographie sur un ecran) : redressement, suppression de la
  trame des pixels de l'ecran, aplanissement du vignettage, blanc neutre, noirs denses.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageOps, ImageFilter
from scipy import ndimage

SRC, DST = sys.argv[1], sys.argv[2]
os.makedirs(DST, exist_ok=True)
H_OUT = 2048  # hauteur des textures web


def load(name):
    return ImageOps.exif_transpose(Image.open(os.path.join(SRC, name))).convert('RGB')


def to_f(im):
    return np.asarray(im).astype(np.float32) / 255.0


def to_im(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def srgb_to_lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(a):
    a = np.clip(a, 0, None)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(a, 1 / 2.4) - 0.055)


def homography(src_pts, dst_pts):
    """Coefficients PIL PERSPECTIVE: (x_out,y_out) -> (x_in,y_in)."""
    A, b = [], []
    for (xo, yo), (xi, yi) in zip(dst_pts, src_pts):
        A.append([xo, yo, 1, 0, 0, 0, -xi * xo, -xi * yo]); b.append(xi)
        A.append([0, 0, 0, xo, yo, 1, -yi * xo, -yi * yo]); b.append(yi)
    return np.linalg.solve(np.array(A, float), np.array(b, float))


def apply_h(c, x, y):
    d = c[6] * x + c[7] * y + 1
    return (c[0] * x + c[1] * y + c[2]) / d, (c[3] * x + c[4] * y + c[5]) / d


def inverse_point(c, xi, yi, w, h):
    """Trouve (x_out,y_out) qui donne (xi,yi) — par recherche numerique."""
    from scipy.optimize import least_squares
    r = least_squares(lambda p: np.array(apply_h(c, p[0], p[1])) - [xi, yi], [w / 2, h / 2])
    return r.x


def _s(a, k):
    # smoothstep blend : a + k * (smoothstep(a) - a)
    s = a * a * (3 - 2 * a)
    return k * (s - a)


def levels(a, lo, hi, gamma=1.0):
    a = np.clip((a - lo) / max(hi - lo, 1e-6), 0, 1)
    return a ** (1.0 / gamma)


def saturation(a, k):
    l = (a * np.array([0.2126, 0.7152, 0.0722])).sum(2, keepdims=True)
    return l + (a - l) * k


def unsharp(im, radius, percent, threshold=2):
    return im.filter(ImageFilter.UnsharpMask(radius=radius, percent=percent, threshold=threshold))


def chroma_denoise(im, r=2.0):
    ycc = im.convert('YCbCr')
    y, cb, cr = ycc.split()
    cb = cb.filter(ImageFilter.GaussianBlur(r)); cr = cr.filter(ImageFilter.GaussianBlur(r))
    return Image.merge('YCbCr', (y, cb, cr)).convert('RGB')


def save(im, name, q=90):
    im.save(os.path.join(DST, name), quality=q, optimize=True, progressive=True, subsampling=0)
    print('ecrit', name, im.size)


meta = {}

# ---------------------------------------------------------------- 1. Le Guetteur (chat)
im = load('0D02E755-8B59-4EC3-A845-9ECFE7555587.jpeg')
W0, H0 = im.size
quad = [(233, 827), (1953, 907), (2031, 3285), (113, 3362)]  # TL TR BR BL (detection auto)
# leger retrait pour ne pas garder la tranche de la toile
cx = sum(p[0] for p in quad) / 4; cy = sum(p[1] for p in quad) / 4
quad = [(x + (cx - x) * 0.006, y + (cy - y) * 0.006) for x, y in quad]

# --- eclairage : surface quadratique ajustee sur le mur (zone hors toile)
a = to_f(im)
lin = srgb_to_lin(a)
L = lin.mean(2)
yy, xx = np.mgrid[0:H0, 0:W0]
from PIL import ImageDraw


def poly_mask(points, w, h):
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).polygon(points, fill=255)
    return np.asarray(m) > 0


margin_poly = [(193, 777), (2003, 857), (2091, 3335), (63, 3422)]
mask_in = poly_mask(margin_poly, W0, H0)
step = 12
gy, gx = np.mgrid[0:H0:step, 0:W0:step]
inside = mask_in[::step, ::step].ravel()
wallL = L[::step, ::step].ravel()
ok = (~inside) & (gy.ravel() > 80) & (wallL > 0.08)  # exclut le cadre sombre en haut a droite
X = gx.ravel()[ok] / W0; Y = gy.ravel()[ok] / H0
M = np.stack([np.ones_like(X), X, Y, X * X, X * Y, Y * Y], 1)
coef, *_ = np.linalg.lstsq(M, np.log(wallL[ok] + 1e-4), rcond=None)
Xf = xx / W0; Yf = yy / H0
field = np.exp(coef[0] + coef[1] * Xf + coef[2] * Yf + coef[3] * Xf ** 2 + coef[4] * Xf * Yf + coef[5] * Yf ** 2)
field_n = field / field[mask_in].mean()
lin_c = lin / (field_n[..., None] ** 0.85)
flat = Image.fromarray((np.clip(lin_to_srgb(lin_c), 0, 1) * 255).astype(np.uint8))

# --- perspective
ratio = 0.74
Wc, Hc = int(H_OUT * ratio), H_OUT
SS = 2  # super-echantillonnage pour un redressement net
dst_pts = [(0, 0), (Wc * SS, 0), (Wc * SS, Hc * SS), (0, Hc * SS)]
c = homography(quad, dst_pts)
warp = flat.transform((Wc * SS, Hc * SS), Image.PERSPECTIVE, tuple(c), Image.BICUBIC)
warp = chroma_denoise(warp, 3.0)
warp = warp.resize((Wc, Hc), Image.LANCZOS)

# --- tonalite
a = to_f(warp)
lum = a.mean(2)
lo, hi = np.percentile(lum, 0.4), np.percentile(lum, 99.85)
a = levels(a, lo * 0.85, hi * 1.02, gamma=1.12)
a = a + _s(a, 0.22)
a = saturation(a, 1.12)
# legere chaleur dans les hautes lumieres (les yeux), sarcelle plus profonde dans les ombres
a = a * np.array([0.985, 1.0, 1.01])
warp = to_im(a)
warp = unsharp(warp, 2.2, 55, 2)
warp = unsharp(warp, 0.8, 70, 1)
save(warp, 'guetteur.jpg')

# yeux du chat : points mesures sur la photo d'origine -> uv dans la toile redressee
eyes_src = [(int(340 / 787 * W0), int(583 / 1400 * H0)), (int(462 / 787 * W0), int(625 / 1400 * H0))]
eyes = []
for ex, ey in eyes_src:
    u, v = inverse_point(c, ex, ey, Wc * SS, Hc * SS)
    eyes.append([round(float(u / (Wc * SS)), 4), round(float(v / (Hc * SS)), 4)])
meta['guetteur'] = {'w': Wc, 'h': Hc, 'eyes_uv_topleft': eyes}

# masque du chat (zones tres sombres et peu saturees) pour les effets
a = to_f(warp)
lum = a.mean(2)
sat = a.max(2) - a.min(2)
cat = (lum < 0.14) & (sat < 0.12)
cat = ndimage.binary_opening(cat, iterations=2)
lab, n = ndimage.label(cat)
if n:
    sizes = ndimage.sum(cat, lab, range(1, n + 1))
    cat = lab == (np.argmax(sizes) + 1)
cat = ndimage.binary_closing(cat, iterations=6)
cat_im = Image.fromarray((cat * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))
cat_im.resize((Wc // 2, Hc // 2), Image.LANCZOS).save(os.path.join(DST, 'guetteur_mask.png'), optimize=True)
print('ecrit guetteur_mask.png')

# ---------------------------------------------------------------- 2. Tendresse (chiens, graphite)
im = load('IMG_3244.jpeg')
W0, H0 = im.size
k = W0 / 787
box = (int(0 * k), int(150 * k), int(787 * k), int(1205 * k))
im = im.crop(box)
a = to_f(im)
L = a.mean(2)
# fond papier : fermeture morphologique (enleve le trait) puis flou large
small = Image.fromarray((L * 255).astype(np.uint8)).resize((L.shape[1] // 4, L.shape[0] // 4), Image.BILINEAR)
s = np.asarray(small).astype(np.float32) / 255
bg = ndimage.grey_closing(s, size=(25, 25))
bg = ndimage.gaussian_filter(bg, 18)
bg = np.asarray(Image.fromarray((bg * 255).astype(np.uint8)).resize((L.shape[1], L.shape[0]), Image.BICUBIC)).astype(np.float32) / 255
bg = ndimage.gaussian_filter(bg, 6)
norm = np.clip(L / np.maximum(bg, 1e-3), 0, 1.2)  # 1 = papier, <1 = graphite

# suppression des points de la grille du carnet (deux trames decalees : les points imprimes et
# leur report plus fin). Pour chaque trame :
# 1) detections strictes (taches rondes bien noires dans le papier vide) -> on mesure la grille
# 2) detections larges, gardees seulement si elles tombent sur un noeud de cette grille
from scipy.spatial import cKDTree


def remove_grid(norm, strict_area, strict_peak, relaxed_peak, tag):
    blackhat = ndimage.grey_closing(norm, size=(11, 11)) - norm
    density = ndimage.uniform_filter(np.clip(1 - norm, 0, 1), 41)

    def blobs(thr, max_area, min_area=2, min_peak=0.0):
        lab, n = ndimage.label(blackhat > thr)
        out = []
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            hgt = sl[0].stop - sl[0].start; wid = sl[1].stop - sl[1].start
            m = lab[sl] == i
            area = m.sum()
            if min_area <= area <= max_area and hgt <= 16 and wid <= 16 and                     max(hgt, wid) <= 2.4 * min(hgt, wid) and blackhat[sl][m].max() >= min_peak:
                cy, cx = ndimage.center_of_mass(m)
                out.append((sl[1].start + cx, sl[0].start + cy, sl, i, lab))
        return out

    strict = [b for b in blobs(0.06, strict_area[1], strict_area[0], strict_peak)
              if density[int(b[1]), int(b[0])] < 0.08]
    P = np.array([(b[0], b[1]) for b in strict])
    tree = cKDTree(P)
    d, idx = tree.query(P, k=5)
    vecs = (P[idx[:, 1:]] - P[:, None, :]).reshape(-1, 2)
    dist = np.hypot(vecs[:, 0], vecs[:, 1])
    sp = np.median(d[:, 1])
    hv = vecs[(np.abs(vecs[:, 1]) < sp * 0.3) & (vecs[:, 0] > 0) & (dist < sp * 1.4)]
    vv = vecs[(np.abs(vecs[:, 0]) < sp * 0.3) & (vecs[:, 1] > 0) & (dist < sp * 1.4)]
    ex = np.median(hv, 0); ey = np.median(vv, 0)
    B = np.linalg.inv(np.stack([ex, ey], 1))
    remove = np.zeros(norm.shape, bool)
    kept = 0
    for x, y, sl, i, lab in [b for thr in (0.04, 0.06, 0.09, 0.13, 0.18) for b in blobs(thr, 170, 3, relaxed_peak)]:
        dd, j = tree.query([x, y])
        ab = B @ (np.array([x, y]) - P[j])
        err = np.hypot(*((ab - np.round(ab)) @ np.stack([ex, ey])))
        if err < 6.0 and np.abs(ab).max() < 10:
            remove[sl] |= (lab[sl] == i); kept += 1
    remove = ndimage.binary_dilation(remove, iterations=3)
    med = ndimage.median_filter(norm, size=17)
    print('trame', tag, ': pas', round(float(sp), 1), 'strictes', len(P), 'retires', kept)
    return np.where(remove, np.maximum(norm, med), norm), remove, (tree, P, B, ex, ey)


def remove_offset_grid(norm, grid, tag):
    """Seconde trame : meme maillage que la premiere, decalee. On cherche le decalage par histogramme."""
    tree, P, B, ex, ey = grid
    E = np.stack([ex, ey])
    blackhat = ndimage.grey_closing(norm, size=(9, 9)) - norm
    lab, n = ndimage.label(blackhat > 0.035)
    cands = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        hgt = sl[0].stop - sl[0].start; wid = sl[1].stop - sl[1].start
        m = lab[sl] == i
        if 3 <= m.sum() <= 60 and hgt <= 11 and wid <= 11 and blackhat[sl][m].max() >= 0.06:
            cy, cx = ndimage.center_of_mass(m)
            x, y = sl[1].start + cx, sl[0].start + cy
            dd, j = tree.query([x, y])
            ab = B @ (np.array([x, y]) - P[j])
            f = ab - np.round(ab)
            cands.append((f, sl, i, blackhat[sl][m].max()))
    F = np.array([c[0] for c in cands]); Wt = np.array([c[3] for c in cands])
    Hh, xe, ye = np.histogram2d(F[:, 0], F[:, 1], bins=40, range=[[-0.5, 0.5], [-0.5, 0.5]], weights=Wt)
    Hh = ndimage.gaussian_filter(Hh, 1.0, mode='wrap')
    cxx, cyy = np.meshgrid((xe[:-1] + xe[1:]) / 2, (ye[:-1] + ye[1:]) / 2, indexing='ij')
    Hh[np.hypot(cxx, cyy) < 0.12] = 0  # ignore la trame A deja traitee
    bi = np.unravel_index(np.argmax(Hh), Hh.shape)
    off = np.array([cxx[bi], cyy[bi]])
    remove = np.zeros(norm.shape, bool); kept = 0
    for f, sl, i, pk in cands:
        dfr = (f - off + 0.5) % 1.0 - 0.5
        if np.hypot(*(dfr @ E)) < 5.0:
            remove[sl] |= (lab[sl] == i); kept += 1
    remove = ndimage.binary_dilation(remove, iterations=2)
    med = ndimage.median_filter(norm, size=13)
    print('trame', tag, ': decalage', off.round(3), 'retires', kept)
    return np.where(remove, np.maximum(norm, med), norm), remove


norm, rm1, gridA = remove_grid(norm, (20, 140), 0.25, 0.09, 'A')
norm, rm2 = remove_offset_grid(norm, gridA, 'B')


def remove_specks(norm):
    """Derniere passe : petits points sombres et nets isoles dans le papier (le grain reste intact)."""
    blackhat = ndimage.grey_closing(norm, size=(9, 9)) - norm
    density = ndimage.uniform_filter(np.clip(1 - norm, 0, 1), 61)
    dthr = np.percentile(density, 30) + 0.06
    remove = np.zeros(norm.shape, bool); kept = 0
    for thr in (0.10, 0.16, 0.24):
        lab, n = ndimage.label(blackhat > thr)
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            hgt = sl[0].stop - sl[0].start; wid = sl[1].stop - sl[1].start
            m = lab[sl] == i
            if 2 <= m.sum() <= 50 and hgt <= 10 and wid <= 10 and max(hgt, wid) <= 2.6 * min(hgt, wid)                     and blackhat[sl][m].max() >= 0.17:
                cy = (sl[0].start + sl[0].stop) // 2; cx = (sl[1].start + sl[1].stop) // 2
                if density[cy, cx] < dthr:
                    remove[sl] |= m; kept += 1
    remove = ndimage.binary_dilation(remove, iterations=2)
    med = ndimage.median_filter(norm, size=11)
    print('taches isolees retirees', kept)
    return np.where(remove, np.maximum(norm, med), norm), remove


norm, rm3 = remove_specks(norm)
if os.environ.get('RETOUCH_DEBUG'):
    dbg = np.stack([norm, norm, norm], 2); dbg[rm1] = [1, 0, 0]; dbg[rm2] = [0, 0.6, 1]; dbg[rm3] = [0, 0.8, 0]
    to_im(dbg).crop((1100, 2000, 2268, 3040)).save(os.path.join(os.environ['RETOUCH_DEBUG'], 'dots_dbg.png'))

# legere attenuation du grain du papier, graphite plus dense
norm = np.clip(norm, 0, 1)
g = 1 - norm
g = np.clip((g - 0.03) / 0.78, 0, 1)
g = g ** 0.80
g = g + _s(g, 0.20)
paper = np.array([0.957, 0.937, 0.902])      # blanc chaud
graphite = np.array([0.12, 0.112, 0.115])     # gris graphite
out = paper[None, None] * (1 - g[..., None]) + graphite[None, None] * g[..., None]
# vignettage tres doux du papier pour la profondeur
hh, ww = g.shape
vy, vx = np.mgrid[0:hh, 0:ww]
vig = 1 - 0.06 * (((vx / ww - 0.5) * 1.6) ** 2 + ((vy / hh - 0.5) * 1.3) ** 2)
out = out * vig[..., None]
im = to_im(out)
r = H_OUT / im.size[1]
im = im.resize((int(im.size[0] * r), H_OUT), Image.LANCZOS)
im = unsharp(im, 1.0, 60, 1)
save(im, 'tendresse.jpg')
meta['tendresse'] = {'w': im.size[0], 'h': im.size[1]}

# ---------------------------------------------------------------- 3. Etude de dos (fusain numerique)
im = load('IMG_7516.jpeg')
W0, H0 = im.size
k = W0 / 787
# redressement (l'ecran est tres legerement incline) puis recadrage dans la zone blanche
im = im.rotate(-0.75, resample=Image.BICUBIC, center=(W0 / 2, H0 / 2))
box = (int(28 * k), int(150 * k), int(770 * k), int(1283 * k))
im = im.crop(box)
# trame des pixels de l'ecran : flou gaussien avant reduction (anti-moire)
im = im.filter(ImageFilter.GaussianBlur(2.6))
target_h = H_OUT
r = target_h / im.size[1]
im = im.resize((int(im.size[0] * r), target_h), Image.LANCZOS)
a = to_f(im)
L = a.mean(2)
s = ndimage.grey_closing(L[::4, ::4], size=(31, 31))
s = ndimage.gaussian_filter(s, 20)
bg = np.asarray(Image.fromarray((np.clip(s, 0, 1) * 255).astype(np.uint8)).resize((L.shape[1], L.shape[0]), Image.BICUBIC)).astype(np.float32) / 255
bg = ndimage.gaussian_filter(bg, 8)
v = np.clip(L / np.maximum(bg, 1e-3), 0, 1.15)
g = np.clip((1 - v - 0.03) / 0.82, 0, 1)
g = g + _s(g, 0.15)
hi = np.clip((v - 1.0) / 0.07, 0, 1)            # rehauts blancs poses sur le fond gris
paper = np.array([0.905, 0.900, 0.890])
coal = np.array([0.07, 0.07, 0.08])
white = np.array([0.985, 0.98, 0.97])
out = paper[None, None] * (1 - g[..., None]) + coal[None, None] * g[..., None]
out = out * (1 - hi[..., None]) + white[None, None] * hi[..., None]
im = to_im(out)
im = unsharp(im, 1.6, 80, 1)
save(im, 'etude.jpg')
meta['etude'] = {'w': im.size[0], 'h': im.size[1]}

with open(os.path.join(DST, 'art-meta.json'), 'w') as f:
    json.dump(meta, f, indent=2)
print(json.dumps(meta))
