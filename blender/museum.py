"""
Musee de Marin Lachenaud — construction de la scene, cuisson de la lumiere (Cycles) et export web.

Usage (Blender 5.x, en arriere-plan) :
  blender -b --factory-startup -P museum.py -- stage=build root=<portfolio-musee> blend=<fichier.blend>
  blender -b <fichier.blend> -P museum.py -- stage=bake root=<...> blend=<...> quality=final
  blender -b <fichier.blend> -P museum.py -- stage=export root=<...> blend=<...>

Reperes : Blender Z vers le haut, la visite avance vers +Y.
Dans three.js (glTF Y-up) : (x, y, z)_blender -> (x, z, -y)_three.
"""
import bpy, bmesh, math, os, sys, json
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ARGS = dict(a.split('=', 1) for a in argv if '=' in a)
ROOT = ARGS.get('root', os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BLEND = ARGS.get('blend', os.path.join(ROOT, 'museum.blend'))
STAGE = ARGS.get('stage', 'build')
QUALITY = ARGS.get('quality', 'preview')
ART_DIR = os.path.join(ROOT, 'assets', 'art')
SCENE_DIR = os.path.join(ROOT, 'assets', 'scene')
BAKE_DIR = os.path.join(os.path.dirname(BLEND), 'bake')

# --------------------------------------------------------------------------------------------
# Plan du musee (metres, Blender)
# --------------------------------------------------------------------------------------------
FOYER = ((-7, 0, 0), (7, 11.6, 8))
GALLERY = ((-5, 12.4, 0), (5, 64, 7))
END = ((-7, 64.8, 0), (7, 77, 8.5))
PORTAL_1 = ((-2.4, 11.5, 0), (2.4, 12.5, 5.2))
PORTAL_2 = ((-2.6, 63.9, 0), (2.6, 64.9, 5.4))
SKY_WELL = ((-1.0, 13.0, 6.99), (1.0, 63.4, 7.9))
WINDOW_RECESS = ((-4.5, 76.99, 0.45), (4.5, 77.45, 7.2))
OCULUS = dict(center=(0, 6.4), r=2.3, z0=7.99, z1=9.4)
ART_Z = 1.72
# Texte grave sur le monolithe de l'entree (changer ici puis relancer build + bake + export)
ENGRAVED_NAME = 'MARIN  LACHENAUD'
ENGRAVED_SUB = ('PORTFOLIO', '2026  —  2027')

ALCOVES = [
    # nom, cote (-1 gauche / +1 droite), centre y, couleur du mur (lineaire)
    dict(id='guetteur', side=-1, y=20.0, wall=(0.016, 0.052, 0.060)),
    dict(id='tendresse', side=+1, y=29.0, wall=(0.150, 0.092, 0.062)),
    dict(id='etude', side=-1, y=38.0, wall=(0.026, 0.026, 0.028)),
    dict(id='slot4', side=+1, y=47.0, wall=(0.46, 0.445, 0.42)),
    dict(id='slot5', side=-1, y=56.0, wall=(0.46, 0.445, 0.42)),
]
ALC_W, ALC_D, ALC_H = 4.8, 1.4, 5.4

# dimensions des oeuvres (zone image visible, metres) — lues depuis art-meta.json
ART = {
    'guetteur': dict(h=1.50, kind='canvas'),
    'tendresse': dict(h=1.05, kind='mat', mat=0.13, frame='oak'),
    'etude': dict(h=1.22, kind='mat', mat=0.14, frame='black'),
    'slot4': dict(h=1.30, w=0.98, kind='empty'),
    'slot5': dict(h=1.05, w=1.50, kind='empty'),
}


def b2t(v):
    return [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]


# --------------------------------------------------------------------------------------------
# Utilitaires
# --------------------------------------------------------------------------------------------
def coll(name):
    c = bpy.data.collections.get(name)
    if not c:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
    return c


def link(ob, c):
    for uc in ob.users_collection:
        uc.objects.unlink(ob)
    c.objects.link(ob)
    return ob


def bsdf_of(m):
    return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def material(name, color, rough=0.85, metallic=0.0, emission=None, strength=0.0, noise=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    b = bsdf_of(m)
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metallic
    if emission:
        b.inputs['Emission Color'].default_value = (*emission, 1)
        b.inputs['Emission Strength'].default_value = strength
    if noise:  # variation douce de l'albedo (beton, platre) : (echelle, amplitude)
        scale, amp = noise
        tc = nt.nodes.new('ShaderNodeTexCoord')
        nz = nt.nodes.new('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = scale
        nz.inputs['Detail'].default_value = 8.0
        nz.inputs['Roughness'].default_value = 0.62
        nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
        mr = nt.nodes.new('ShaderNodeMapRange')
        mr.inputs['From Min'].default_value = 0.3
        mr.inputs['From Max'].default_value = 0.7
        mr.inputs['To Min'].default_value = 1 - amp
        mr.inputs['To Max'].default_value = 1 + amp
        nt.links.new(nz.outputs['Fac'], mr.inputs['Value'])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        mix.inputs[6].default_value = (*color, 1)  # A (couleur)
        nt.links.new(mr.outputs['Result'], mix.inputs[7])  # B
        nt.links.new(mix.outputs[2], b.inputs['Base Color'])
    return m


def image_material(name, path):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    b = bsdf_of(m)
    b.inputs['Roughness'].default_value = 0.55
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(path, check_existing=True)
    nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
    return m


def mesh_obj(name, bm, c, mats=()):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    c.objects.link(ob)
    for m in mats:
        me.materials.append(m)
    return ob


def bm_box(bm, mn, mx, mat_index=0):
    r = bmesh.ops.create_cube(bm, size=1.0)
    vs = r['verts']
    for v in vs:
        v.co = Vector(tuple(mn[i] if v.co[i] < 0 else mx[i] for i in range(3)))
    faces = {f for v in vs for f in v.link_faces}
    for f in faces:
        f.material_index = mat_index
    return vs


def box(name, mn, mx, c, mat):
    bm = bmesh.new()
    bm_box(bm, mn, mx)
    return mesh_obj(name, bm, c, [mat])


def cylinder(name, center, r, z0, z1, c, mat, seg=64):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=z1 - z0)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((center[0], center[1], (z0 + z1) / 2)))
    return mesh_obj(name, bm, c, [mat])


def evaluated_copy(ob, name):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    me.name = name
    return me


def look_at_euler(loc, target):
    d = Vector(target) - Vector(loc)
    return d.to_track_quat('-Z', 'Y').to_euler()


def add_light(name, kind, loc, target=None, energy=100, color=(1, 1, 1), c=None, **kw):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = color
    for k, v in kw.items():
        setattr(ld, k, v)
    ob = bpy.data.objects.new(name, ld)
    (c or coll('LIGHTS')).objects.link(ob)
    ob.location = loc
    if target is not None:
        ob.rotation_euler = look_at_euler(loc, target)
    return ob


def kelvin(k):
    # approximation couleur corps noir -> RGB lineaire (normalise)
    t = k / 100.0
    if t <= 66:
        r = 255; g = 99.4708025861 * math.log(t) - 161.1195681661
        b = 0 if t <= 19 else 138.5177312231 * math.log(t - 10) - 305.0447927307
    else:
        r = 329.698727446 * ((t - 60) ** -0.1332047592); g = 288.1221695283 * ((t - 60) ** -0.0755148492); b = 255
    c = [max(0, min(255, x)) / 255 for x in (r, g, b)]
    c = [x ** 2.2 for x in c]
    m = max(c)
    return tuple(x / m for x in c)


# --------------------------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------------------------
def art_dims():
    meta = json.load(open(os.path.join(ART_DIR, 'art-meta.json')))
    out = {}
    for k, spec in ART.items():
        s = dict(spec)
        if k in meta:
            s['w'] = round(spec['h'] * meta[k]['w'] / meta[k]['h'], 4)
        out[k] = s
    return out


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    try:
        scene.render.engine = 'CYCLES'
    except TypeError as e:
        print('engine', e)
    scene.unit_settings.system = 'METRIC'

    C_VOL = coll('_VOLUMES'); C_SHELL = coll('SHELL'); C_PROPS = coll('PROPS'); C_EMIT = coll('EMIT')
    C_ART = coll('ART_PREVIEW'); C_MARK = coll('MARKERS'); C_LIGHTS = coll('LIGHTS'); C_TMP = coll('_TMP')

    # ---------------- materiaux
    M = dict(
        wall=material('Mur_platre', (0.68, 0.665, 0.635), 0.92, noise=(0.9, 0.035)),
        wall_foyer=material('Mur_foyer', (0.17, 0.162, 0.152), 0.9, noise=(0.7, 0.06)),
        ceiling=material('Plafond', (0.62, 0.615, 0.6), 0.95),
        floor=material('Sol_beton_cire', (0.075, 0.072, 0.068), 0.35, noise=(0.28, 0.16)),
        basalt=material('Basalte', (0.022, 0.022, 0.024), 0.6, noise=(3.0, 0.12)),
        carved=material('Pierre_taillee', (0.62, 0.585, 0.53), 0.8),
        oak=material('Chene', (0.42, 0.29, 0.17), 0.55, noise=(9.0, 0.10)),
        black=material('Noir_mat', (0.018, 0.017, 0.017), 0.5),
        matboard=material('Passe_partout', (0.86, 0.85, 0.82), 0.9),
        linen=material('Lin', (0.55, 0.51, 0.45), 0.95, noise=(40.0, 0.06)),
        brass=material('Laiton', (0.55, 0.40, 0.18), 0.4),
        plinth=material('Socle', (0.82, 0.81, 0.79), 0.8),
        marble=material('Marbre', (0.86, 0.85, 0.83), 0.3, noise=(1.8, 0.06)),
        terracotta=material('Terre_cuite', (0.42, 0.18, 0.10), 0.7, noise=(5.0, 0.08)),
        steel=material('Acier_noir', (0.03, 0.03, 0.032), 0.45),
        canvas_side=material('Toile_tranche', (0.03, 0.07, 0.075), 0.8),
        emit_sky=material('EMIT_ciel', (1, 1, 1), 1.0, emission=kelvin(6500), strength=6.0),
        emit_warm=material('EMIT_chaud', (1, 1, 1), 1.0, emission=kelvin(4300), strength=8.0),
        emit_window=material('EMIT_fenetre', (1, 1, 1), 1.0, emission=kelvin(7000), strength=4.0),
    )
    alc_mats = {a['id']: material('Mur_' + a['id'], a['wall'], 0.9, noise=(1.2, 0.04)) for a in ALCOVES}

    # ---------------- volume interieur (union de boites) -> coque
    vols = [FOYER, GALLERY, END, PORTAL_1, PORTAL_2, SKY_WELL, WINDOW_RECESS]
    for a in ALCOVES:
        x0 = 5 if a['side'] > 0 else -5 - ALC_D
        vols.append(((x0 - 0.01 if a['side'] > 0 else x0, a['y'] - ALC_W / 2, 0),
                     (x0 + ALC_D if a['side'] > 0 else -4.99, a['y'] + ALC_W / 2, ALC_H)))
    base = box('VOL_base', *vols[0], C_VOL, M['wall'])
    for i, v in enumerate(vols[1:]):
        box('VOL_%02d' % i, *v, C_TMP, M['wall'])
    cylinder('VOL_oculus', OCULUS['center'], OCULUS['r'], OCULUS['z0'], OCULUS['z1'], C_TMP, M['wall'])
    mod = base.modifiers.new('union', 'BOOLEAN')
    mod.operation = 'UNION'; mod.operand_type = 'COLLECTION'; mod.collection = C_TMP; mod.solver = 'EXACT'
    me = evaluated_copy(base, 'shell_raw')

    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)          # normales vers l'interieur
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(0.5), verts=bm.verts, edges=bm.edges)
    # decoupe en grille (ilots UV de taille raisonnable)
    for axis, rng in ((0, range(-8, 9, 3)), (1, range(0, 80, 3)), (2, range(0, 10, 3))):
        for p in rng:
            co = [0, 0, 0]; co[axis] = p + 0.0013; no = [0, 0, 0]; no[axis] = 1
            geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
    bm.faces.ensure_lookup_table()

    # fond de la niche de fenetre : ouvert (le soleil y entre)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.y < -0.9 and f.calc_center_median().y > 77.4], context='FACES')
    groups = {'floor': [], 'walls': [], 'ceiling': []}
    bm.faces.index_update()
    for f in bm.faces:
        n = f.normal; c = f.calc_center_median()
        if n.z > 0.9:
            g = 'floor'
        elif n.z < -0.9 or (c.z > 6.98 and abs(c.x) <= 1.01 and 12.9 < c.y < 63.5) or c.z > 7.99:
            g = 'ceiling'
        else:
            g = 'walls'
        groups[g].append(f.index)

    def alcove_of(c):
        for a in ALCOVES:
            if abs(c.y - a['y']) < ALC_W / 2 + 0.01 and (c.x < -5.001 if a['side'] < 0 else c.x > 5.001) and c.z < ALC_H + 0.01:
                return a['id']
        return None

    for gname, idx in groups.items():
        sub = bm.copy()
        keep = set(idx)
        bmesh.ops.delete(sub, geom=[f for i, f in enumerate(sub.faces) if i not in keep], context='FACES')
        if gname == 'ceiling':  # poutres transversales de la galerie, cuites avec le plafond
            y = 14.2
            while y < 63.0:
                bm_box(sub, (-5, y - 0.16, 6.35), (5, y + 0.16, 7.0))
                y += 3.6
        mats = [M['floor']] if gname == 'floor' else [M['wall'] if gname == 'walls' else M['ceiling']]
        if gname != 'floor':
            for a in ALCOVES:
                mats.append(alc_mats[a['id']])
            mats.append(M['wall_foyer'])
            for f in sub.faces:
                c = f.calc_center_median()
                aid = alcove_of(c)
                if aid is not None:
                    f.material_index = 1 + [a['id'] for a in ALCOVES].index(aid)
                elif c.y < 11.65 and gname == 'walls':
                    f.material_index = len(mats) - 1
                else:
                    f.material_index = 0
        mesh_obj('SHELL_' + gname, sub, C_SHELL, mats)
    bm.free()
    bpy.data.meshes.remove(me)

    # ---------------- plafond de la galerie : poutres transversales

    # ---------------- monolithe grave
    mono = box('PROP_monolithe', (-3.7, 6.1, 0), (3.7, 6.75, 4.7), C_PROPS, M['basalt'])
    font_path = r'C:\Windows\Fonts\pala.ttf'
    font = bpy.data.fonts.load(font_path, check_existing=True) if os.path.exists(font_path) else None
    C_TXT = coll('_TXT')

    def text(body, size, spacing, z, depth=0.05):
        cu = bpy.data.curves.new('txt', 'FONT')
        cu.body = body
        if font:
            cu.font = font
        cu.size = size; cu.space_character = spacing; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
        cu.extrude = depth / 2
        cu.resolution_u = 6
        ob = bpy.data.objects.new('txt', cu)
        C_TXT.objects.link(ob)
        ob.location = (0, 6.1, z)
        ob.rotation_euler = (math.radians(90), 0, 0)
        ob.data.materials.append(M['carved'])
        me = evaluated_copy(ob, 'txt_mesh')
        mo = bpy.data.objects.new('txt_mesh', me)
        C_TXT.objects.link(mo)
        mo.matrix_world = Matrix.LocRotScale(Vector((0, 6.1, z)), Euler((math.radians(90), 0, 0)).to_quaternion(), None)
        bpy.data.objects.remove(ob)
        return mo

    text(ENGRAVED_NAME, 0.50, 1.22, 2.92)
    text(ENGRAVED_SUB[0], 0.155, 1.9, 2.18)
    text(ENGRAVED_SUB[1], 0.135, 1.6, 1.86)
    # filet grave
    rule = box('txt_rule', (-0.9, 6.07, 2.465), (0.9, 6.13, 2.475), C_TXT, M['carved'])
    m2 = mono.modifiers.new('grave', 'BOOLEAN')
    m2.operation = 'DIFFERENCE'; m2.operand_type = 'COLLECTION'; m2.collection = C_TXT; m2.solver = 'EXACT'
    m2.material_mode = 'TRANSFER'
    me = evaluated_copy(mono, 'monolithe')
    mono.modifiers.clear(); old = mono.data; mono.data = me; bpy.data.meshes.remove(old)
    for o in list(C_TXT.objects):
        bpy.data.objects.remove(o)
    # socle du monolithe (ombre portee nette)
    box('PROP_monolithe_socle', (-3.85, 5.95, 0), (3.85, 6.9, 0.06), C_PROPS, M['black'])

    # ---------------- rails d'eclairage + projecteurs
    bm = bmesh.new()
    for x in (-3.0, 3.0):
        bm_box(bm, (x - 0.025, 13.0, 6.28), (x + 0.025, 63.0, 6.33))
    rails = mesh_obj('FLAT_rails', bm, coll('FLAT'), [M['steel']])

    dims = art_dims()
    layout = {'art': [], 'lights': []}

    # ---------------- oeuvres, cadres, projecteurs
    for a in ALCOVES:
        sid = a['side']; d = dims[a['id']]
        wall_x = (5 + ALC_D) * sid               # fond de l'alcove
        nx = -sid                                # normale du mur vers la salle (x)
        w, h = d['w'], d['h']
        center = Vector((wall_x + nx * 0.0, a['y'], ART_Z))
        bm = bmesh.new()
        mats = [M['black'], M['matboard'], M['oak'], M['linen'], M['brass'], M['canvas_side']]

        def slab(x0, x1, y0, y1, z0, z1, mi):
            # x0/x1 : distances depuis le mur (0 = mur, positif = vers la salle)
            xa = wall_x + nx * x0; xb = wall_x + nx * x1
            bm_box(bm, (min(xa, xb), y0, z0), (max(xa, xb), y1, z1), mi)

        cy, cz = a['y'], ART_Z
        if d['kind'] == 'canvas':
            depth = 0.04; gap = 0.018; fw = 0.022; fd = 0.055
            slab(0.0, depth, cy - w / 2, cy + w / 2, cz - h / 2, cz + h / 2, 5)  # chassis + toile
            # caisse americaine noire
            W2, H2 = w / 2 + gap, h / 2 + gap
            slab(0.0, 0.01, cy - W2 - fw, cy + W2 + fw, cz - H2 - fw, cz + H2 + fw, 0)  # fond
            slab(0.0, fd, cy - W2 - fw, cy - W2, cz - H2 - fw, cz + H2 + fw, 0)
            slab(0.0, fd, cy + W2, cy + W2 + fw, cz - H2 - fw, cz + H2 + fw, 0)
            slab(0.0, fd, cy - W2, cy + W2, cz - H2 - fw, cz - H2, 0)
            slab(0.0, fd, cy - W2, cy + W2, cz + H2, cz + H2 + fw, 0)
            front = depth
            frame_outer = (w + 2 * (gap + fw), h + 2 * (gap + fw))
        elif d['kind'] == 'mat':
            mw = d['mat']; fw = 0.035; fd = 0.045
            fm = 2 if d['frame'] == 'oak' else 0
            W2, H2 = w / 2 + mw, h / 2 + mw
            Hb = h / 2 + mw * 1.15  # passe-partout plus haut en bas
            slab(0.0, 0.012, cy - W2, cy + W2, cz - Hb, cz + H2, 1)                       # fond
            # passe-partout (4 bandes, biseau simplifie)
            slab(0.0, 0.028, cy - W2, cy - w / 2, cz - Hb, cz + H2, 1)
            slab(0.0, 0.028, cy + w / 2, cy + W2, cz - Hb, cz + H2, 1)
            slab(0.0, 0.028, cy - w / 2, cy + w / 2, cz - Hb, cz - h / 2, 1)
            slab(0.0, 0.028, cy - w / 2, cy + w / 2, cz + h / 2, cz + H2, 1)
            slab(0.0, fd, cy - W2 - fw, cy - W2, cz - Hb - fw, cz + H2 + fw, fm)
            slab(0.0, fd, cy + W2, cy + W2 + fw, cz - Hb - fw, cz + H2 + fw, fm)
            slab(0.0, fd, cy - W2, cy + W2, cz - Hb - fw, cz - Hb, fm)
            slab(0.0, fd, cy - W2, cy + W2, cz + H2, cz + H2 + fw, fm)
            front = 0.016
            frame_outer = (2 * (W2 + fw), H2 + Hb + 2 * fw)
        else:  # emplacement vide : cadre laiton fin, fond lin
            fw = 0.018; fd = 0.035
            slab(0.0, 0.015, cy - w / 2, cy + w / 2, cz - h / 2, cz + h / 2, 3)
            W2, H2 = w / 2, h / 2
            slab(0.0, fd, cy - W2 - fw, cy - W2, cz - H2 - fw, cz + H2 + fw, 4)
            slab(0.0, fd, cy + W2, cy + W2 + fw, cz - H2 - fw, cz + H2 + fw, 4)
            slab(0.0, fd, cy - W2, cy + W2, cz - H2 - fw, cz - H2, 4)
            slab(0.0, fd, cy - W2, cy + W2, cz + H2, cz + H2 + fw, 4)
            front = 0.016
            frame_outer = (w + 2 * fw, h + 2 * fw)
        mesh_obj('PROP_cadre_' + a['id'], bm, C_PROPS, mats)

        art_center = Vector((wall_x + nx * (front + 0.001), cy, cz))
        # apercu de l'oeuvre dans Blender (rebond de lumiere + rendus de controle), non exporte
        if d['kind'] != 'empty':
            bm = bmesh.new()
            vs = [bm.verts.new(art_center + Vector((0, sy * w / 2 * nx, sz * h / 2))) for sy, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            f = bm.faces.new(vs)
            uv = bm.loops.layers.uv.new('UVMap')
            for loop, t in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                loop[uv].uv = t
            if f.normal.x * nx < 0:
                f.normal_flip()
            mesh_obj('ART_' + a['id'], bm, C_ART, [image_material('Oeuvre_' + a['id'], os.path.join(ART_DIR, a['id'] + '.jpg'))])

        # projecteur : depuis le rail, vise le centre de l'oeuvre
        lx = 3.0 * sid
        lpos = Vector((lx, cy, 6.18))
        tgt = Vector((wall_x, cy, cz + 0.05))
        is_art = d['kind'] != 'empty'
        energy = {'guetteur': 2600, 'tendresse': 2300, 'etude': 2800}.get(a['id'], 1100)
        spot = math.radians({'guetteur': 17, 'tendresse': 16, 'etude': 14, 'slot4': 17}.get(a['id'], 19))
        add_light('SPOT_' + a['id'], 'SPOT', lpos, tgt, energy, kelvin(3300 if a['id'] != 'etude' else 4000),
                  spot_size=spot, spot_blend=0.38, shadow_soft_size=0.05)
        # projecteur visible (cylindre noir oriente)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.055, radius2=0.075, depth=0.24)
        rot = (tgt - lpos).to_track_quat('-Z', 'Y').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=Matrix.Translation(lpos) @ rot, verts=bm.verts)
        bm_box(bm, (lx - 0.012, cy - 0.012, 6.2), (lx + 0.012, cy + 0.012, 6.29))
        mesh_obj('FLAT_spot_' + a['id'], bm, coll('FLAT'), [M['steel']])

        layout['art'].append(dict(
            id=a['id'], kind=d['kind'], side=sid,
            center=b2t(art_center), normal=b2t(Vector((nx, 0, 0))),
            width=w, height=h, frame=[round(frame_outer[0], 4), round(frame_outer[1], 4)],
            wall=list(a['wall']), light=b2t(lpos),
        ))
        mk = bpy.data.objects.new('MARK_' + a['id'], None)
        C_MARK.objects.link(mk)
        mk.location = art_center
        mk.rotation_euler = (0, 0, math.radians(90 if sid < 0 else -90))

    # ---------------- socles et sculptures dans la galerie (contre le mur oppose aux alcoves)
    def plinth(x, y, hgt=1.0, s=0.62):
        box('PROP_socle_%d' % int(y), (x - s / 2, y - s / 2, 0), (x + s / 2, y + s / 2, hgt), C_PROPS, M['plinth'])

    # 1. noeud torique en marbre
    plinth(4.35, 20.0)
    cu = bpy.data.curves.new('knot', 'CURVE'); cu.dimensions = '3D'
    sp = cu.splines.new('NURBS'); N = 220
    sp.points.add(N - 1)
    for i in range(N):
        t = i / N * 2 * math.pi
        p, q = 2, 3
        r = 0.105 * (2 + math.cos(q * t))
        sp.points[i].co = (r * math.cos(p * t), r * math.sin(p * t), 0.105 * -math.sin(q * t), 1)
    sp.use_cyclic_u = True; sp.order_u = 4
    cu.bevel_depth = 0.034; cu.bevel_resolution = 6; cu.resolution_u = 3
    kn = bpy.data.objects.new('knot', cu); C_TMP.objects.link(kn)
    kn.location = (4.35, 20.0, 1.0 + 0.33); kn.rotation_euler = (math.radians(68), 0, math.radians(30))
    me = evaluated_copy(kn, 'sculpt_noeud'); me.materials.clear(); me.materials.append(M['marble'])
    o = bpy.data.objects.new('PROP_sculpt_noeud', me); C_PROPS.objects.link(o)
    o.matrix_world = Matrix.LocRotScale(Vector((4.35, 20.0, 1.33)), Euler((math.radians(68), 0, math.radians(30))).to_quaternion(), None)
    add_light('SPOT_noeud', 'SPOT', (3.0, 20.0, 6.18), (4.35, 20, 1.4), 520, kelvin(3500), spot_size=math.radians(18), spot_blend=0.6, shadow_soft_size=0.04)

    # 2. pierres empilees (galets ellipsoidaux)
    plinth(-4.35, 29.0, 0.9)
    bm = bmesh.new()
    zc = 0.9
    for i, (rx, rz, rot) in enumerate(((0.26, 0.11, 0.0), (0.21, 0.095, 0.5), (0.17, 0.085, 1.2), (0.12, 0.07, 2.0), (0.08, 0.055, 2.6))):
        r = bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=20, radius=1.0)
        S = Matrix.Diagonal((rx, rx * 0.86, rz, 1))
        T = Matrix.Translation((-4.35 + 0.015 * math.sin(i * 2.1), 29.0 + 0.012 * math.cos(i * 1.7), zc + rz * 0.92)) @ Matrix.Rotation(rot, 4, 'Z') @ S
        bmesh.ops.transform(bm, matrix=T, verts=r['verts'])
        zc += rz * 1.82
    mesh_obj('PROP_sculpt_galets', bm, C_PROPS, [M['basalt']])
    add_light('SPOT_galets', 'SPOT', (-3.0, 29.0, 6.18), (-4.35, 29, 1.2), 480, kelvin(3500), spot_size=math.radians(18), spot_blend=0.6, shadow_soft_size=0.04)

    # 3. vase en terre cuite (profil de revolution)
    plinth(4.35, 38.0, 0.8)
    prof = [(0.0, 0.0), (0.12, 0.0), (0.17, 0.08), (0.22, 0.25), (0.23, 0.38), (0.19, 0.52), (0.11, 0.62),
            (0.085, 0.70), (0.10, 0.76), (0.092, 0.765), (0.07, 0.70), (0.0, 0.70)]
    bm = bmesh.new()
    vs = [bm.verts.new((r, 0, z)) for r, z in prof]
    es = [bm.edges.new((vs[i], vs[i + 1])) for i in range(len(vs) - 1)]
    bmesh.ops.spin(bm, geom=vs + es, axis=(0, 0, 1), cent=(0, 0, 0), steps=48, angle=2 * math.pi)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(4.35, 38.0, 0.8))
    mesh_obj('PROP_sculpt_vase', bm, C_PROPS, [M['terracotta']])
    add_light('SPOT_vase', 'SPOT', (3.0, 38.0, 6.18), (4.35, 38, 1.2), 450, kelvin(3300), spot_size=math.radians(16), spot_blend=0.6, shadow_soft_size=0.04)

    # ---------------- salle de fin : banc, menuiserie de la fenetre
    bm = bmesh.new()
    bm_box(bm, (-2.2, 70.6, 0.40), (2.2, 71.2, 0.46), 0)
    for x in (-1.8, 1.8):
        bm_box(bm, (x - 0.05, 70.65, 0), (x + 0.05, 71.15, 0.40), 1)
    mesh_obj('PROP_banc', bm, C_PROPS, [M['oak'], M['steel']])
    bm = bmesh.new()
    for x in (-4.5, -1.5, 1.5, 4.5):
        bm_box(bm, (x - 0.045, 77.2, 0.45), (x + 0.045, 77.45, 7.2))
    for z in (0.45, 3.9, 7.2):
        bm_box(bm, (-4.5, 77.2, z - 0.045), (4.5, 77.45, z + 0.045))
    mesh_obj('FLAT_fenetre', bm, coll('FLAT'), [M['steel']])

    # ---------------- surfaces emissives (non cuites, rendues lumineuses dans three.js)
    def emit_plane(name, corners, mat):
        bm = bmesh.new()
        vs = [bm.verts.new(c) for c in corners]
        bm.faces.new(vs)
        return mesh_obj(name, bm, C_EMIT, [mat])

    emit_plane('EMIT_verriere', [(-1.0, 13.0, 7.88), (-1.0, 63.4, 7.88), (1.0, 63.4, 7.88), (1.0, 13.0, 7.88)], M['emit_sky'])
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=64, radius=OCULUS['r'])
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(OCULUS['center'][0], OCULUS['center'][1], OCULUS['z1'] - 0.02))
    mesh_obj('EMIT_oculus', bm, C_EMIT, [M['emit_warm']])
    emit_plane('EMIT_fenetre', [(-4.5, 77.44, 0.45), (4.5, 77.44, 0.45), (4.5, 77.44, 7.2), (-4.5, 77.44, 7.2)], M['emit_window'])
    for o in C_EMIT.objects:  # visibles a la camera, transparents pour la lumiere
        o.visible_shadow = False

    # ---------------- feuillage derriere la fenetre : ombres de feuilles au sol (soleil rasant)
    leaves = material('Feuillage', (0.05, 0.08, 0.04), 0.9)
    nt = leaves.node_tree
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    bsdf = bsdf_of(leaves)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    vor = nt.nodes.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 2.1
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.35; nz.inputs['Detail'].default_value = 4
    nt.links.new(tc.outputs['Object'], vor.inputs['Vector'])
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    # feuilles = cellules de voronoi (distance faible), masquees par un bruit large (branches / trous)
    lt = nt.nodes.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = 0.42
    nt.links.new(vor.outputs['Distance'], lt.inputs[0])
    gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.47
    nt.links.new(nz.outputs['Fac'], gt.inputs[0])
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
    nt.links.new(lt.outputs[0], mul.inputs[0]); nt.links.new(gt.outputs[0], mul.inputs[1])
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    mx = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(mul.outputs[0], mx.inputs['Fac'])
    nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(bsdf.outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs['Surface'])
    lf = box('LEAVES', (-9, 80.5, -2), (9, 80.52, 12), coll('LIGHTS'), leaves)
    lf.visible_camera = False
    add_light('SUN_fenetre', 'SUN', (0, 85, 10), (1.6, 70.5, 0), 11.0, kelvin(5600), angle=math.radians(0.8))

    # ---------------- lumieres principales
    add_light('AREA_oculus', 'AREA', (OCULUS['center'][0], OCULUS['center'][1], OCULUS['z1'] - 0.05),
              (OCULUS['center'][0], OCULUS['center'][1], 0), 1500, kelvin(5200), shape='DISK', size=OCULUS['r'] * 2)
    # rayon de soleil a travers l'oculus : tache nette au sol devant le monolithe
    add_light('SPOT_soleil', 'SPOT', (0.9, 7.4, 9.3), (-0.4, 3.2, 0), 12000, kelvin(5000), spot_size=math.radians(17), spot_blend=0.25, shadow_soft_size=0.35)
    add_light('AREA_verriere', 'AREA', (0, 38.2, 7.85), (0, 38.2, 0), 2600, kelvin(6200), shape='RECTANGLE', size=1.9, size_y=50.2)
    add_light('AREA_fenetre', 'AREA', (0, 77.38, 3.8), (0, 60, 2.2), 2400, kelvin(6800), shape='RECTANGLE', size=8.9, size_y=6.7)
    # lumiere douce rasante sur le monolithe (lecture des lettres gravees)
    add_light('AREA_monolithe', 'AREA', (0, 3.2, 7.6), (0, 6.1, 2.6), 700, kelvin(4000), shape='RECTANGLE', size=6.5, size_y=0.6)
    # lumiere d'appoint du portail
    add_light('AREA_portail', 'AREA', (0, 12.0, 5.15), (0, 12.0, 0), 160, kelvin(3800), shape='RECTANGLE', size=4.6, size_y=0.6)

    world = bpy.data.worlds.new('Monde'); scene.world = world
    try:
        world.use_nodes = True
    except Exception:
        pass
    if world.node_tree:
        bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
        bg.inputs['Color'].default_value = (0.004, 0.0045, 0.006, 1); bg.inputs['Strength'].default_value = 1.0
    else:
        world.color = (0.004, 0.0045, 0.006)

    # ---------------- camera de controle
    cam = bpy.data.objects.new('CAM', bpy.data.cameras.new('CAM'))
    scene.collection.objects.link(cam)
    cam.location = (0, 0.8, 1.65); cam.rotation_euler = look_at_euler(cam.location, (0, 6.1, 2.55))
    cam.data.lens = 26
    scene.camera = cam
    scene.render.resolution_x = 1600; scene.render.resolution_y = 900

    # nettoyage
    for o in list(C_TMP.objects) + list(C_VOL.objects):
        bpy.data.objects.remove(o)
    for c in (C_TMP, C_VOL, C_TXT):
        bpy.data.collections.remove(c)

    layout['lights'] = [dict(name=o.name, pos=b2t(o.location)) for o in C_LIGHTS.objects]
    layout['camera_start'] = b2t(cam.location)
    os.makedirs(SCENE_DIR, exist_ok=True)
    json.dump(layout, open(os.path.join(SCENE_DIR, 'layout.json'), 'w'), indent=1)

    setup_render(scene)
    os.makedirs(os.path.dirname(BLEND), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    print('BUILD OK', BLEND)


def setup_render(scene, samples=128):
    try:
        scene.render.engine = 'CYCLES'
    except TypeError as e:
        print(e)
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = t
            prefs.refresh_devices()
            if any(d.type == t for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == t
                break
        except Exception:
            pass
    scene.cycles.device = 'GPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 5
    scene.cycles.glossy_bounces = 3
    scene.cycles.sample_clamp_indirect = 8.0
    vs = scene.view_settings
    try:
        vs.view_transform = 'AgX'
        vs.look = 'AgX - Medium High Contrast'
    except TypeError:
        try:
            vs.look = 'Medium High Contrast'
        except TypeError:
            pass
    vs.exposure = 0.0


# --------------------------------------------------------------------------------------------
# UV + cuisson
# --------------------------------------------------------------------------------------------
BAKE_GROUPS = {
    # atlas : (objets, resolution finale)
    'floor': (['SHELL_floor'], 4096),
    'walls': (['SHELL_walls'], 4096),
    'ceiling': (['SHELL_ceiling'], 2048),
    'props': (['PROPS'], 4096),
}


def select_only(obs):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def join_props():
    C = bpy.data.collections['PROPS']
    obs = [o for o in C.objects if o.type == 'MESH']
    if len(obs) == 1:
        return obs[0]
    for o in obs:  # appliquer les transformations
        o.data = o.data.copy() if o.data.users > 1 else o.data
    select_only(obs)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = 'PROPS_all'
    return j


def unwrap(ob, shell=True):
    me = ob.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='bake')
    select_only([ob])
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    if shell:
        # chaque face plane (deja decoupee en grille) devient un ilot
        bm = bmesh.from_edit_mesh(me)
        for e in bm.edges:
            e.seam = True
        bmesh.update_edit_mesh(me)
        bpy.ops.uv.unwrap(method='CONFORMAL', margin=0.0)
    else:
        bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.0035, shape_method='CONCAVE' if not shell else 'AABB')
    bpy.ops.object.mode_set(mode='OBJECT')


def bake():
    scene = bpy.context.scene
    final = QUALITY == 'final'
    setup_render(scene, samples=700 if final else 48)
    scene.render.bake.margin = 24
    try:
        scene.render.bake.margin_type = 'EXTEND'
    except Exception:
        pass
    os.makedirs(BAKE_DIR, exist_ok=True)
    props = bpy.data.objects.get('PROPS_all') or join_props()
    for o in bpy.data.objects:
        o.hide_render = False
    for name, (obs, res) in BAKE_GROUPS.items():
        if not final:
            res = res // 4
        targets = [props] if obs == ['PROPS'] else [bpy.data.objects[n] for n in obs]
        for t in targets:
            if 'bake' not in t.data.uv_layers or ARGS.get('reuv') == '1':
                unwrap(t, shell=t.name.startswith('SHELL'))
        img = bpy.data.images.get('BAKE_' + name)
        if img:
            bpy.data.images.remove(img)
        img = bpy.data.images.new('BAKE_' + name, res, res, alpha=False, float_buffer=True)
        for t in targets:
            t.data.uv_layers.active = t.data.uv_layers['bake']
            for m in t.data.materials:
                nt = m.node_tree
                node = next((n for n in nt.nodes if n.name == 'BAKE_TARGET'), None) or nt.nodes.new('ShaderNodeTexImage')
                node.name = 'BAKE_TARGET'
                node.image = img
                for n in nt.nodes:
                    n.select = False
                node.select = True
                nt.nodes.active = node
        select_only(targets)
        print('cuisson', name, res, 'px ...', flush=True)
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, margin=24,
                            use_clear=True, target='IMAGE_TEXTURES', uv_layer='bake')
        exr = os.path.join(BAKE_DIR, name + '.exr')
        img.filepath_raw = exr
        img.file_format = 'OPEN_EXR'
        img.save()
        # version affichee (transformation de vue AgX appliquee) en PNG 16 bits
        png = os.path.join(BAKE_DIR, name + '.png')
        scene.render.image_settings.file_format = 'PNG'
        scene.render.image_settings.color_depth = '16'
        img.save_render(png, scene=scene)
        print('cuit ->', png, flush=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    print('BAKE OK')


def export():
    os.makedirs(SCENE_DIR, exist_ok=True)
    props = bpy.data.objects.get('PROPS_all') or join_props()
    obs = [o for o in bpy.data.objects if o.users_collection and o.users_collection[0].name in ('SHELL', 'PROPS', 'EMIT', 'MARKERS', 'FLAT')]
    select_only([o for o in obs if o.type == 'MESH'] + [o for o in obs if o.type != 'MESH'])
    for o in obs:
        o.select_set(True)
    for o in obs:
        if o.type == 'MESH' and 'bake' in o.data.uv_layers:
            # ne garder que la carte 'bake'
            for uvl in [u for u in o.data.uv_layers if u.name != 'bake']:
                o.data.uv_layers.remove(uvl)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(SCENE_DIR, 'musee.glb'), export_format='GLB', use_selection=True,
        export_yup=True, export_apply=True, export_texcoords=True, export_normals=False,
        export_materials='EXPORT', export_cameras=False, export_lights=False, export_extras=False,
    )
    print('EXPORT OK')


if STAGE == 'build':
    build()
elif STAGE == 'bake':
    bake()
elif STAGE == 'export':
    export()
elif STAGE == 'all':
    build(); bake(); export()
