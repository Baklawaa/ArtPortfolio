"""
Post-traitement des textures de lumiere cuites par Blender (museum.py stage=bake).
  python -I process_bakes.py <dossier_bake> <dossier_sortie> [taille_max]

- debruitage par filtre guide (He et al.) : lisse le bruit de Monte-Carlo, garde les bords d'ombre nets
- leger tramage pour eviter les bandes en 8 bits
- sortie WebP : bake_<nom>.webp (pleine resolution) et bake_<nom>_m.webp (mobile, moitie)
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

SRC, DST = sys.argv[1], sys.argv[2]
MAX = int(sys.argv[3]) if len(sys.argv) > 3 else 4096
os.makedirs(DST, exist_ok=True)


def box(a, r):
    return ndimage.uniform_filter(a, size=2 * r + 1, mode='reflect')


def guided(I, p, r, eps):
    mI, mp = box(I, r), box(p, r)
    cov = box(I * p, r) - mI * mp
    var = box(I * I, r) - mI * mI
    a = cov / (var + eps)
    b = mp - a * mI
    return box(a, r) * I + box(b, r)


for name in ('floor', 'walls', 'ceiling', 'props'):
    path = os.path.join(SRC, name + '.png')
    if not os.path.exists(path):
        print('absent', path); continue
    im = Image.open(path).convert('RGB')
    if im.size[0] > MAX:
        im = im.resize((MAX, MAX), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255.0
    g = a.mean(2)
    # 1 passe large douce (bruit basse frequence de l'eclairage indirect) + 1 passe fine
    r1 = max(2, a.shape[0] // 1024 * 3)
    out = np.stack([guided(g, a[..., c], r1, 7e-3) for c in range(3)], 2)
    g2 = out.mean(2)
    out = np.stack([guided(g2, out[..., c], 2, 6e-4) for c in range(3)], 2)
    rng = np.random.default_rng(7)
    out = out + (rng.random(out.shape, dtype=np.float32) - 0.5) / 255.0
    img = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8))
    img.save(os.path.join(DST, 'bake_%s.webp' % name), quality=90, method=6)
    half = img.resize((img.size[0] // 2, img.size[1] // 2), Image.LANCZOS)
    half.save(os.path.join(DST, 'bake_%s_m.webp' % name), quality=88, method=6)
    print('ok', name, img.size, os.path.getsize(os.path.join(DST, 'bake_%s.webp' % name)) // 1024, 'Ko')
