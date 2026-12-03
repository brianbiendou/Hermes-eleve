"""Bibliothèque commune des gabarits Blender (Blender 5.2, EEVEE).

Chaque gabarit fait :

    import commun as C
    DEFAUTS = {...}
    def construire(ctx): ...
    if __name__ == "__main__":
        C.lancer(construire, DEFAUTS)

`lancer` lit les arguments (--params, --sortie, --format, --apercu, --alpha,
--images, --blend), vide la scène, règle le rendu (EEVEE, AgX, bloom), appelle
`construire(ctx)` puis rend la séquence PNG. L'assemblage vidéo est fait par
rendu.py (ffmpeg), pas ici.

Repère commun à tous les gabarits : le sujet est autour de l'origine, la
caméra regarde vers +Y (elle est du côté -Y), Z est la verticale.
"""

import argparse
import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils import geometry as mgeo

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
POLICES = os.path.join(RACINE, "polices")
FPS = 30
FORMATS = {"9:16": (1080, 1920), "16:9": (1920, 1080), "1:1": (1080, 1080)}
FOND_NOIR = "noir_profond"   # fond noir pur + étoiles blanches en plusieurs plans (ciel_profond)


# --------------------------------------------------------------------------
# Arguments, paramètres, contexte
# --------------------------------------------------------------------------

def lire_arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(prog="gabarit")
    ap.add_argument("--params", default="")
    ap.add_argument("--sortie", required=True, help="dossier des images PNG")
    ap.add_argument("--format", default="9:16", choices=sorted(FORMATS))
    ap.add_argument("--apercu", action="store_true")
    ap.add_argument("--alpha", action="store_true")
    ap.add_argument("--images", default="", help="liste d'images fixes, ex. 30,60,90")
    ap.add_argument("--blend", default="", help="enregistre aussi la scène .blend")
    ap.add_argument("--echantillons", type=int, default=0)
    return ap.parse_args(argv)


def fusion(defauts, donnees):
    """Fusion récursive : les clés de `donnees` écrasent celles de `defauts`."""
    out = dict(defauts)
    for k, v in (donnees or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = fusion(out[k], v)
        else:
            out[k] = v
    return out


class Ctx:
    """Tout ce dont un gabarit a besoin : scène, format, temps, hasard."""

    def __init__(self, args, params, dossier_params):
        self.args = args
        self.p = params
        self.dossier_params = dossier_params
        self.format = args.format
        self.largeur, self.hauteur = FORMATS[args.format]
        self.portrait = self.hauteur > self.largeur
        self.ratio = self.largeur / self.hauteur
        self.apercu = args.apercu
        self.alpha = args.alpha
        self.fps = FPS
        self.duree = float(params.get("duree", 5.0))
        self.n = max(2, int(round(self.duree * FPS)))
        self.scene = bpy.context.scene
        self.rng = random.Random(int(params.get("graine", 7)))
        self.camera = None
        self.accent = couleur(params.get("accent", "#7C5CFF"))
        # en mode alpha, le décor (étoiles, halos, sol, fonds) est retiré pour l'incrustation
        self.decor = (not self.alpha) or bool(params.get("decor_en_alpha", False))

    def f(self, secondes):
        """Numéro d'image pour un temps en secondes (image 1 = 0 s)."""
        return 1 + int(round(secondes * self.fps))

    def t(self, frac):
        """Numéro d'image pour une fraction de la durée (0..1)."""
        return 1 + int(round(max(0.0, min(1.0, frac)) * (self.n - 1)))

    def chemin(self, valeur):
        """Résout un chemin de fichier relatif au fichier de paramètres."""
        if not valeur:
            return ""
        valeur = os.path.expandvars(os.path.expanduser(str(valeur)))
        if os.path.isabs(valeur):
            return valeur
        for base in (self.dossier_params, os.getcwd(), RACINE):
            cand = os.path.join(base, valeur)
            if os.path.exists(cand):
                return os.path.abspath(cand)
        return os.path.abspath(valeur)


def lancer(construire, defauts):
    args = lire_arguments()
    donnees = {}
    dossier_params = os.getcwd()
    if args.params:
        with open(args.params, encoding="utf-8") as fh:
            donnees = json.load(fh)
        dossier_params = os.path.dirname(os.path.abspath(args.params))
    params = fusion(defauts, donnees)
    ctx = Ctx(args, params, dossier_params)
    ctx.donnees = donnees          # paramètres tels qu'écrits dans le JSON (sans les défauts)
    scene_vierge(ctx)
    configurer_rendu(ctx)
    construire(ctx)
    if ctx.camera is None:
        raise RuntimeError("le gabarit n'a pas créé de caméra")
    os.makedirs(args.sortie, exist_ok=True)
    if args.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
    rendre(ctx)


def scene_vierge(ctx):
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.lights,
                 bpy.data.cameras, bpy.data.curves):
        for b in list(coll):
            coll.remove(b)
    sc = ctx.scene
    sc.frame_start = 1
    sc.frame_end = ctx.n
    sc.frame_current = 1


def configurer_rendu(ctx):
    sc = ctx.scene
    r = sc.render
    r.engine = "BLENDER_EEVEE"
    r.resolution_x, r.resolution_y = ctx.largeur, ctx.hauteur
    r.resolution_percentage = 50 if ctx.apercu else 100
    r.fps = FPS
    r.fps_base = 1.0
    r.film_transparent = ctx.alpha
    r.use_motion_blur = not ctx.apercu
    r.motion_blur_shutter = 0.5
    r.use_file_extension = True
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA" if ctx.alpha else "RGB"
    r.image_settings.color_depth = "8"
    r.image_settings.compression = 15
    try:
        r.compositor_device = "GPU"
    except Exception:
        pass
    ee = sc.eevee
    ech = ctx.args.echantillons or int(ctx.p.get("echantillons", 48))
    ee.taa_render_samples = 12 if ctx.apercu else ech
    ee.use_raytracing = True
    ee.ray_tracing_method = "SCREEN"
    ee.ray_tracing_options.trace_max_roughness = 0.6
    ee.ray_tracing_options.use_denoise = True
    ee.use_shadows = True
    ee.shadow_ray_count = 2
    ee.shadow_step_count = 8
    ee.use_fast_gi = True
    vs = sc.view_settings
    vs.view_transform = ctx.p.get("vue", "AgX")
    look = ctx.p.get("look", "AgX - Medium High Contrast" if vs.view_transform == "AgX" else "None")
    try:
        vs.look = look
    except TypeError:
        vs.look = "None"
    vs.exposure = float(ctx.p.get("exposition", 0.0))
    vs.gamma = 1.0


def rendre(ctx):
    sc = ctx.scene
    r = sc.render
    sortie = os.path.abspath(ctx.args.sortie)
    if ctx.args.images:
        for tok in ctx.args.images.split(","):
            tok = tok.strip()
            if not tok:
                continue
            fr = int(tok)
            sc.frame_set(fr)
            r.filepath = os.path.join(sortie, "image_%04d" % fr)
            bpy.ops.render.render(write_still=True)
    else:
        r.filepath = os.path.join(sortie, "f_")
        bpy.ops.render.render(animation=True)


# --------------------------------------------------------------------------
# Couleurs et assouplissements (ease)
# --------------------------------------------------------------------------

def _srgb_vers_lineaire(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def couleur(valeur, alpha=1.0):
    """'#RRGGBB' (sRGB) ou (r, g, b) linéaire -> (r, g, b, a) linéaire."""
    if isinstance(valeur, str):
        h = valeur.strip().lstrip("#")
        if len(h) == 3:
            h = "".join(ch * 2 for ch in h)
        rgb = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
        return tuple(_srgb_vers_lineaire(c) for c in rgb) + (alpha,)
    v = tuple(valeur)
    return v[:3] + ((v[3],) if len(v) > 3 else (alpha,))


def melange(a, b, t):
    return tuple(a[i] * (1 - t) + b[i] * t for i in range(len(a)))


def eclaircir(c, t):
    return melange(c, (1.0, 1.0, 1.0, 1.0), t)


_EASE_F = {
    "sine": lambda t: 1 - math.cos(t * math.pi / 2),
    "quad": lambda t: t * t,
    "cubic": lambda t: t ** 3,
    "quart": lambda t: t ** 4,
    "quint": lambda t: t ** 5,
    "expo": lambda t: 0.0 if t <= 0 else 2 ** (10 * (t - 1)),
    "circ": lambda t: 1 - math.sqrt(max(0.0, 1 - t * t)),
    "back": lambda t: t * t * (2.70158 * t - 1.70158),
}
_BL_INTERP = {"sine": "SINE", "quad": "QUAD", "cubic": "CUBIC", "quart": "QUART",
              "quint": "QUINT", "expo": "EXPO", "circ": "CIRC", "back": "BACK",
              "elastic": "ELASTIC", "bounce": "BOUNCE"}
_BL_EASING = {"in": "EASE_IN", "out": "EASE_OUT", "inout": "EASE_IN_OUT"}


def ease(t, nom="sine_inout"):
    """Valeur d'assouplissement en Python (même famille que Blender)."""
    t = max(0.0, min(1.0, t))
    if nom in ("lineaire", "linear"):
        return t
    if nom == "constant":
        return 0.0 if t < 1 else 1.0
    if nom == "bezier":
        nom = "sine_inout"
    famille, _, mode = nom.partition("_")
    f = _EASE_F.get(famille, _EASE_F["sine"])
    if mode == "in":
        return f(t)
    if mode == "out":
        return 1 - f(1 - t)
    return f(2 * t) / 2 if t < 0.5 else 1 - f(2 * (1 - t)) / 2


def _regler_cle(kp, nom):
    if nom in ("lineaire", "linear"):
        kp.interpolation = "LINEAR"
    elif nom == "constant":
        kp.interpolation = "CONSTANT"
    elif nom == "bezier":
        kp.interpolation = "BEZIER"
    else:
        famille, _, mode = nom.partition("_")
        kp.interpolation = _BL_INTERP.get(famille, "SINE")
        kp.easing = _BL_EASING.get(mode or "inout", "EASE_IN_OUT")
        if famille == "back":
            kp.back = 1.4


def fcurves(idb):
    """F-courbes d'un datablock (API à emplacements de Blender 5)."""
    ad = idb.animation_data
    if ad is None or ad.action is None:
        return []
    act = ad.action
    if hasattr(act, "fcurves"):
        return list(act.fcurves)
    from bpy_extras import anim_utils
    cb = anim_utils.action_get_channelbag_for_slot(act, ad.action_slot)
    return list(cb.fcurves) if cb else []


def anim(cible, chemin, cles, index=-1):
    """Pose des clés. cles = [(image, valeur, ease), ...] ; l'ease d'une clé
    décrit le mouvement qui part de cette clé vers la suivante.
    ease : 'expo_out', 'back_out', 'sine_inout', 'lineaire', 'constant'..."""
    eases = {}
    for k in cles:
        fr, val = int(k[0]), k[1]
        nom = k[2] if len(k) > 2 else "sine_inout"
        if index >= 0:
            getattr(cible, chemin)[index] = val
        else:
            setattr(cible, chemin, val)
        cible.keyframe_insert(chemin, frame=fr, index=index)
        eases[fr] = nom
    _appliquer_eases(cible, chemin, eases, index)


def _appliquer_eases(cible, chemin, eases, index=-1):
    idb = cible.id_data
    chemin_complet = chemin if cible == idb else cible.path_from_id(chemin)
    for fc in fcurves(idb):
        if fc.data_path != chemin_complet:
            continue
        if index >= 0 and fc.array_index != index:
            continue
        for kp in fc.keyframe_points:
            nom = eases.get(int(round(kp.co[0])))
            if nom:
                _regler_cle(kp, nom)


def cuire(cible, chemin, fonction, f0, f1, pas=1, index=-1):
    """Clé à chaque image (interpolation linéaire) : valeur = fonction(image)."""
    eases = {}
    fr = f0
    while fr <= f1:
        val = fonction(fr)
        if index >= 0:
            getattr(cible, chemin)[index] = val
        else:
            setattr(cible, chemin, val)
        cible.keyframe_insert(chemin, frame=fr, index=index)
        eases[fr] = "lineaire"
        fr += pas
    _appliquer_eases(cible, chemin, eases, index)


def derive(ob, force=0.02, echelle=70.0, rotation=0.0, graine=1):
    """Flottement organique (bruit) sur la position (et la rotation)."""
    if ob.animation_data is None or ob.animation_data.action is None:
        ob.keyframe_insert("location", frame=1)
    if rotation and not any(fc.data_path == "rotation_euler" for fc in fcurves(ob)):
        ob.keyframe_insert("rotation_euler", frame=1)
    for fc in fcurves(ob):
        if fc.data_path == "location" and force:
            m = fc.modifiers.new("NOISE")
            m.scale, m.strength, m.phase = echelle, force, graine * 13.7 + fc.array_index * 5.1
        if fc.data_path == "rotation_euler" and rotation:
            m = fc.modifiers.new("NOISE")
            m.scale, m.strength, m.phase = echelle * 1.3, rotation, graine * 7.3 + fc.array_index * 3.9


# --------------------------------------------------------------------------
# Objets de base
# --------------------------------------------------------------------------

def lier(ob, collection=None):
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


def vide(nom, position=(0, 0, 0), parent=None):
    ob = bpy.data.objects.new(nom, None)
    ob.location = position
    ob.empty_display_size = 0.2
    lier(ob)
    if parent:
        ob.parent = parent
    return ob


def objet_mesh(nom, bm, materiau=None, parent=None, lisse=False):
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    if lisse:
        me.shade_smooth()
    ob = bpy.data.objects.new(nom, me)
    lier(ob)
    if materiau:
        me.materials.append(materiau)
    if parent:
        ob.parent = parent
    return ob


def visible_partout(ob, camera=True, ombre=True, reflets=True):
    ob.visible_camera = camera
    ob.visible_shadow = ombre
    ob.visible_glossy = reflets
    ob.visible_transmission = reflets
    ob.visible_diffuse = reflets


def taille_visible(ctx, distance, lentille=None):
    """Largeur et hauteur (unités) vues par la caméra à une distance donnée."""
    cam = ctx.camera.data if ctx.camera else None
    lens = lentille or (cam.lens if cam else 50.0)
    capteur = cam.sensor_width if cam else 36.0
    grand = distance * capteur / lens
    if ctx.largeur >= ctx.hauteur:
        return grand, grand * ctx.hauteur / ctx.largeur
    return grand * ctx.largeur / ctx.hauteur, grand


def distance_pour(ctx, largeur=None, hauteur=None, lentille=50.0, marge=1.0):
    """Distance caméra qui fait tenir un objet (largeur x hauteur) dans le cadre."""
    capteur = 36.0
    if ctx.largeur >= ctx.hauteur:
        fw, fh = capteur / lentille, capteur / lentille * ctx.hauteur / ctx.largeur
    else:
        fw, fh = capteur / lentille * ctx.largeur / ctx.hauteur, capteur / lentille
    d = 0.0
    if largeur:
        d = max(d, largeur * marge / fw)
    if hauteur:
        d = max(d, hauteur * marge / fh)
    return d


def camera(ctx, position=(0, -6, 0), cible=(0, 0, 0), lentille=50.0, flou=None):
    """Caméra qui vise un vide 'Cible'. flou = ouverture f/ (ex. 2.8) ou None."""
    cd = bpy.data.cameras.new("Camera")
    cd.lens = lentille
    cd.sensor_fit = "AUTO"
    cd.sensor_width = 36.0
    cd.clip_start = 0.05
    cd.clip_end = 500
    cam = bpy.data.objects.new("Camera", cd)
    lier(cam)
    cam.location = position
    vise = vide("Cible", cible)
    con = cam.constraints.new("TRACK_TO")
    con.target = vise
    con.track_axis = "TRACK_NEGATIVE_Z"
    con.up_axis = "UP_Y"
    if flou:
        cd.dof.use_dof = True
        cd.dof.focus_object = vise
        cd.dof.aperture_fstop = float(flou)
        cd.dof.aperture_blades = 7
    ctx.scene.camera = cam
    ctx.camera = cam
    return cam, vise


def lumiere(nom, type="AREA", position=(0, 0, 5), cible=(0, 0, 0), energie=200.0,
            couleur_=(1, 1, 1, 1), taille=1.0, taille_y=None, ombre=True, specular=1.0,
            diffuse=1.0, parent=None):
    ld = bpy.data.lights.new(nom, type)
    ld.energy = energie
    ld.color = couleur_[:3]
    ld.use_shadow = ombre
    ld.specular_factor = specular
    ld.diffuse_factor = diffuse
    if type == "AREA":
        if taille_y:
            ld.shape = "RECTANGLE"
            ld.size, ld.size_y = taille, taille_y
        else:
            ld.shape = "DISK"
            ld.size = taille
    elif type in ("POINT", "SPOT"):
        ld.shadow_soft_size = taille
    ob = bpy.data.objects.new(nom, ld)
    lier(ob)
    ob.location = position
    if parent:
        ob.parent = parent
    if cible is not None:
        if isinstance(cible, bpy.types.Object):
            tgt = cible
        else:
            tgt = vide(nom + "_cible", cible)
        con = ob.constraints.new("TRACK_TO")
        con.target = tgt
        con.track_axis = "TRACK_NEGATIVE_Z"
        con.up_axis = "UP_Y"
    return ob


def eclairage_studio(ctx, centre=(0, 0, 0), echelle=1.0, accent=None, force=1.0,
                     accent2=None):
    """Éclairage riche : clé douce, deux contre-jours colorés, remplissage, dessus."""
    c = Vector(centre)
    a = accent or ctx.accent
    a2 = accent2 or eclaircir(melange(a, couleur("#3FA9FF"), 0.6), 0.1)
    s = echelle
    k = force
    out = {}
    out["cle"] = lumiere("Cle", "AREA", c + Vector((-2.6, -3.2, 2.8)) * s, tuple(c),
                         energie=520 * k * s * s, couleur_=couleur("#FFF4EA"), taille=2.6 * s)
    out["contre_g"] = lumiere("ContreG", "AREA", c + Vector((-3.0, 2.4, 0.9)) * s, tuple(c),
                              energie=900 * k * s * s, couleur_=a, taille=0.5 * s, taille_y=4.0 * s)
    out["contre_d"] = lumiere("ContreD", "AREA", c + Vector((3.0, 2.2, 1.2)) * s, tuple(c),
                              energie=800 * k * s * s, couleur_=a2, taille=0.5 * s, taille_y=4.0 * s)
    out["rempl"] = lumiere("Remplissage", "AREA", c + Vector((3.2, -3.0, -0.6)) * s, tuple(c),
                           energie=120 * k * s * s, couleur_=couleur("#CFE0FF"), taille=3.0 * s,
                           ombre=False)
    out["dessus"] = lumiere("Dessus", "AREA", c + Vector((0.0, 0.4, 4.0)) * s, tuple(c),
                            energie=260 * k * s * s, couleur_=(1, 1, 1, 1), taille=1.0 * s,
                            taille_y=3.0 * s)
    return out


# --------------------------------------------------------------------------
# Nœuds de shader : petit outil d'écriture
# --------------------------------------------------------------------------

class Noeuds:
    def __init__(self, arbre, vider=True):
        self.t = arbre
        if vider:
            arbre.nodes.clear()
        self.x = 0

    def n(self, type_, **props):
        nd = self.t.nodes.new(type_)
        nd.location = (self.x, 0)
        self.x += 200
        for k, v in props.items():
            setattr(nd, k, v)
        return nd

    def _entree(self, prise, val):
        if val is None:
            return
        if isinstance(val, bpy.types.NodeSocket):
            self.t.links.new(val, prise)
        else:
            if isinstance(val, (int, float)) and hasattr(prise.default_value, "__len__"):
                val = (val,) * len(prise.default_value)
            elif hasattr(prise.default_value, "__len__") and len(val) != len(prise.default_value):
                val = tuple(val)[:len(prise.default_value)] if len(val) > len(prise.default_value) \
                    else tuple(val) + (1.0,) * (len(prise.default_value) - len(val))
            prise.default_value = val

    def lien(self, a, b):
        self.t.links.new(a, b)

    def math(self, op, a, b=None, c=None, borne=False):
        nd = self.n("ShaderNodeMath", operation=op, use_clamp=borne)
        self._entree(nd.inputs[0], a)
        self._entree(nd.inputs[1], b)
        if c is not None:
            self._entree(nd.inputs[2], c)
        return nd.outputs[0]

    def vmath(self, op, a, b=None, echelle=None):
        nd = self.n("ShaderNodeVectorMath", operation=op)
        self._entree(nd.inputs[0], a)
        self._entree(nd.inputs[1], b)
        if echelle is not None:
            self._entree(nd.inputs[3], echelle)
        return nd.outputs[0] if op not in ("DOT_PRODUCT", "LENGTH", "DISTANCE") else nd.outputs[1]

    def plage(self, v, de0, de1, a0=0.0, a1=1.0, lisse=True, borne=True):
        nd = self.n("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP" if lisse else "LINEAR",
                    clamp=borne)
        self._entree(nd.inputs["Value"], v)
        self._entree(nd.inputs["From Min"], de0)
        self._entree(nd.inputs["From Max"], de1)
        self._entree(nd.inputs["To Min"], a0)
        self._entree(nd.inputs["To Max"], a1)
        return nd.outputs["Result"]

    def couleur_x(self, c, f):
        """couleur (tuple ou prise) * facteur (float ou prise) -> prise vecteur."""
        return self.vmath("SCALE", c, echelle=f)

    def mix_shader(self, fac, a, b):
        nd = self.n("ShaderNodeMixShader")
        self._entree(nd.inputs[0], fac)
        self.lien(a, nd.inputs[1])
        self.lien(b, nd.inputs[2])
        return nd.outputs[0]

    def valeur(self, v=0.0):
        nd = self.n("ShaderNodeValue")
        nd.outputs[0].default_value = v
        return nd

    def sortie_materiau(self, shader):
        out = self.n("ShaderNodeOutputMaterial")
        self.lien(shader, out.inputs["Surface"])
        return out


def _materiau(nom):
    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    return m, Noeuds(m.node_tree)


def principled(nd, **entrees):
    b = nd.n("ShaderNodeBsdfPrincipled")
    noms = {
        "base": "Base Color", "metal": "Metallic", "rugosite": "Roughness", "ior": "IOR",
        "alpha": "Alpha", "transmission": "Transmission Weight", "vernis": "Coat Weight",
        "vernis_rugosite": "Coat Roughness", "emission": "Emission Color",
        "emission_force": "Emission Strength", "speculaire": "Specular IOR Level",
        "anisotropie": "Anisotropic", "teinte_spec": "Specular Tint",
    }
    for k, v in entrees.items():
        nd._entree(b.inputs[noms[k]], v)
    return b


def mat_chrome(nom="Chrome", teinte=(0.92, 0.94, 1.0, 1), rugosite=0.06, anisotropie=0.0):
    m, nd = _materiau(nom)
    b = principled(nd, base=teinte, metal=1.0, rugosite=rugosite, anisotropie=anisotropie)
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_metal(nom, couleur_, rugosite=0.28, vernis=0.0):
    m, nd = _materiau(nom)
    b = principled(nd, base=couleur_, metal=1.0, rugosite=rugosite, vernis=vernis,
                   vernis_rugosite=0.05)
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_plastique(nom, couleur_, rugosite=0.35, vernis=0.0):
    m, nd = _materiau(nom)
    b = principled(nd, base=couleur_, metal=0.0, rugosite=rugosite, vernis=vernis,
                   vernis_rugosite=0.03)
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_verre_noir(nom="VerreNoir", teinte=(0.004, 0.004, 0.006, 1), rugosite=0.03):
    m, nd = _materiau(nom)
    b = principled(nd, base=teinte, metal=0.0, rugosite=rugosite, speculaire=0.6,
                   vernis=1.0, vernis_rugosite=0.0)
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_emission(nom, couleur_, force=5.0, transparent_si_noir=False):
    m, nd = _materiau(nom)
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], couleur_)
    nd._entree(e.inputs["Strength"], force)
    nd.sortie_materiau(e.outputs[0])
    return m


def mat_verre(nom="Verre", teinte=(1, 1, 1, 1), rugosite=0.0, ior=1.45):
    m, nd = _materiau(nom)
    b = principled(nd, base=teinte, transmission=1.0, rugosite=rugosite, ior=ior)
    nd.sortie_materiau(b.outputs[0])
    m.surface_render_method = "DITHERED"
    m.use_raytrace_refraction = True
    m.thickness_mode = "SLAB"
    return m


def mat_texte_emissif(nom, couleur_=(1, 1, 1, 1), force=1.6):
    """Texte plat lumineux qui peut apparaître en fondu (entrée 'Fondu' animable)."""
    m, nd = _materiau(nom)
    fondu = nd.valeur(1.0)
    fondu.label = "Fondu"
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], couleur_)
    nd._entree(e.inputs["Strength"], force)
    tr = nd.n("ShaderNodeBsdfTransparent")
    sh = nd.mix_shader(fondu.outputs[0], tr.outputs[0], e.outputs[0])
    nd.sortie_materiau(sh)
    m.surface_render_method = "BLENDED"   # fondu sans bruit de tramage
    return m, fondu.outputs[0]


def fondu_materiau(m):
    """Prise 'Fondu' d'un matériau créé avec un nœud Valeur nommé Fondu."""
    for nd in m.node_tree.nodes:
        if nd.type == "VALUE" and nd.label == "Fondu":
            return nd.outputs[0]
    return None


def ajouter_fondu(m):
    """Ajoute à un matériau quelconque une entrée 'Fondu' (0 invisible, 1 visible)."""
    nt = m.node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    lien = out.inputs["Surface"].links[0]
    src = lien.from_socket
    nd = Noeuds(nt, vider=False)
    fondu = nd.valeur(1.0)
    fondu.label = "Fondu"
    tr = nd.n("ShaderNodeBsdfTransparent")
    sh = nd.mix_shader(fondu.outputs[0], tr.outputs[0], src)
    nd.lien(sh, out.inputs["Surface"])
    m.surface_render_method = "DITHERED"
    return fondu.outputs[0]


def mat_image(nom, chemin, force=1.0, cadrage="haut", rapport_surface=None, base_noire=True,
              rugosite=0.04, n_images=None):
    """Écran : image ou vidéo affichée en émission, sous un verre brillant.

    rapport_surface = hauteur/largeur de la surface ; l'image est recadrée
    (« cover ») sans jamais être étirée. cadrage : 'haut' ou 'centre'.
    Renvoie (matériau, prise de force d'émission)."""
    m, nd = _materiau(nom)
    ext = os.path.splitext(chemin)[1].lower()
    est_video = ext in (".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".gif")
    img = bpy.data.images.load(chemin, check_existing=True)
    if est_video:
        img.source = "MOVIE"
    larg, haut = img.size[0] or 1, img.size[1] or 1
    tc = nd.n("ShaderNodeTexCoord")
    uv = tc.outputs["UV"]
    if rapport_surface:
        r_img = haut / larg
        sx, sy = 1.0, 1.0
        if r_img > rapport_surface:
            sy = rapport_surface / r_img
        else:
            sx = r_img / rapport_surface
        ty = (1 - sy) if cadrage == "haut" else (1 - sy) / 2
        mp = nd.n("ShaderNodeMapping", vector_type="POINT")
        mp.inputs["Scale"].default_value = (sx, sy, 1)
        mp.inputs["Location"].default_value = ((1 - sx) / 2, ty, 0)
        nd.lien(uv, mp.inputs["Vector"])
        uv = mp.outputs["Vector"]
    tex = nd.n("ShaderNodeTexImage", image=img, extension="EXTEND", interpolation="Cubic")
    if est_video:
        iu = tex.image_user
        iu.frame_duration = max(1, int(n_images or img.frame_duration or 1))
        iu.frame_start = 1
        iu.frame_offset = 0
        iu.use_auto_refresh = True
        iu.use_cyclic = True
    nd.lien(uv, tex.inputs["Vector"])
    force_v = nd.valeur(force)
    force_v.label = "Force"
    b = principled(nd, base=(0.0, 0.0, 0.0, 1) if base_noire else tex.outputs["Color"],
                   rugosite=rugosite, speculaire=0.5, vernis=0.6, vernis_rugosite=0.02)
    nd.lien(tex.outputs["Color"], b.inputs["Emission Color"])
    nd.lien(force_v.outputs[0], b.inputs["Emission Strength"])
    nd.sortie_materiau(b.outputs[0])
    return m, force_v.outputs[0], img


# --------------------------------------------------------------------------
# Monde : fond (étoilé, dégradé) + environnement de reflets studio
# --------------------------------------------------------------------------

def monde(ctx, fond="etoile", haut="#0B1030", bas="#020308", nebuleuse=0.45,
          reflets=1.0, eclairage=1.0, accent=None, accent2=None):
    """Le fond vu par la caméra et les reflets (chrome, verre) sont séparés :
    la caméra voit un ciel sombre, les surfaces brillantes reflètent un studio
    (bandeaux lumineux), sinon le chrome serait noir."""
    sc = ctx.scene
    w = bpy.data.worlds.new("Monde")
    sc.world = w
    w.use_nodes = True
    w.sun_threshold = 1000.0
    w.probe_resolution = "1024" if ctx.apercu else "2048"
    nd = Noeuds(w.node_tree)
    a = accent or ctx.accent
    a2 = accent2 or melange(a, couleur("#2E7BFF"), 0.55)
    tc = nd.n("ShaderNodeTexCoord")
    d = nd.vmath("NORMALIZE", tc.outputs["Generated"])
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(d, sep.inputs[0])
    x, y, z = sep.outputs[0], sep.outputs[1], sep.outputs[2]

    # Fond caméra
    ch, cb = couleur(haut), couleur(bas)
    if fond == FOND_NOIR:
        # noir pur vu par la caméra (les étoiles sont des objets : ciel_profond)
        ch = cb = (0.0, 0.0, 0.0, 1.0)
        nebuleuse = 0.0
    g = nd.plage(z, -0.35, 0.55)
    mixc = nd.n("ShaderNodeMix", data_type="RGBA")
    nd._entree(mixc.inputs["Factor"], g)
    nd._entree(mixc.inputs[6], cb)
    nd._entree(mixc.inputs[7], ch)
    fond_col = mixc.outputs[2]
    if fond == "etoile" and nebuleuse > 0:
        nz = nd.n("ShaderNodeTexNoise", noise_dimensions="3D")
        nz.inputs["Scale"].default_value = 1.6
        nz.inputs["Detail"].default_value = 8.0
        nz.inputs["Roughness"].default_value = 0.62
        nd.lien(nd.vmath("SCALE", d, echelle=1.0), nz.inputs["Vector"])
        neb = nd.plage(nz.outputs["Fac"], 0.48, 0.78)
        neb = nd.math("POWER", neb, 2.0)
        nz2 = nd.n("ShaderNodeTexNoise", noise_dimensions="3D")
        nz2.inputs["Scale"].default_value = 3.1
        nz2.inputs["Detail"].default_value = 6.0
        nd.lien(nd.vmath("ADD", d, (4.2, 1.3, 7.7)), nz2.inputs["Vector"])
        neb2 = nd.math("POWER", nd.plage(nz2.outputs["Fac"], 0.5, 0.8), 2.0)
        c1 = nd.couleur_x(a, nd.math("MULTIPLY", neb, 0.10 * nebuleuse))
        c2 = nd.couleur_x(a2, nd.math("MULTIPLY", neb2, 0.07 * nebuleuse))
        fond_col = nd.vmath("ADD", nd.vmath("ADD", fond_col, c1), c2)
    bg_cam = nd.n("ShaderNodeBackground")
    nd._entree(bg_cam.inputs["Color"], fond_col)
    bg_cam.inputs["Strength"].default_value = 1.0

    # Environnement de reflets (studio) : ciel clair / sol teinté, ligne
    # d'horizon nette (signature du chrome), bandeaux latéraux et plafond.
    ciel = nd.couleur_x(melange((0.62, 0.66, 0.78, 1), eclaircir(a, 0.7), 0.25), 1.0)
    sol = nd.couleur_x(melange(cb if fond != FOND_NOIR else couleur("#020203"), a, 0.18), 1.0)
    mix_cs = nd.n("ShaderNodeMix", data_type="RGBA")
    nd._entree(mix_cs.inputs["Factor"], nd.plage(z, -0.01, 0.22))
    nd.lien(sol, mix_cs.inputs[6])
    nd.lien(ciel, mix_cs.inputs[7])
    derriere = nd.plage(y, -0.35, -0.7)
    base = nd.couleur_x(mix_cs.outputs[2],
                        nd.math("MULTIPLY", nd.math("SUBTRACT", 1.0, nd.math("MULTIPLY", derriere, 0.85)),
                                0.55 * reflets))
    bande_haut = nd.math("MULTIPLY", nd.plage(z, 0.42, 0.55),
                         nd.plage(z, 0.86, 0.97, 1.0, 0.0))
    horizon = nd.plage(nd.math("ABSOLUTE", nd.math("SUBTRACT", z, 0.0)), 0.0, 0.018, 1.0, 0.0)
    bande_acc = nd.math("MULTIPLY", nd.plage(z, -0.5, -0.36),
                        nd.plage(z, -0.2, -0.08, 1.0, 0.0))
    cote_d = nd.math("MULTIPLY", nd.plage(x, 0.70, 0.80), nd.plage(z, 0.6, 0.75, 1.0, 0.0))
    cote_g = nd.math("MULTIPLY", nd.plage(x, -0.70, -0.80), nd.plage(z, 0.5, 0.7, 1.0, 0.0))
    env = base
    env = nd.vmath("ADD", env, nd.couleur_x((1, 1, 1), nd.math("MULTIPLY", bande_haut, 2.6 * reflets)))
    env = nd.vmath("ADD", env, nd.couleur_x((1, 0.98, 0.96), nd.math("MULTIPLY", horizon, 6.0 * reflets)))
    env = nd.vmath("ADD", env, nd.couleur_x(a, nd.math("MULTIPLY", bande_acc, 2.4 * reflets)))
    env = nd.vmath("ADD", env, nd.couleur_x((0.9, 0.95, 1.0), nd.math("MULTIPLY", cote_d, 2.4 * reflets)))
    env = nd.vmath("ADD", env, nd.couleur_x(a2, nd.math("MULTIPLY", cote_g, 2.0 * reflets)))
    # bandes obliques derrière la caméra : le chrome « vit » quand la caméra bouge
    onde = nd.math("SINE", nd.math("MULTIPLY", nd.math("ADD", x, nd.math("MULTIPLY", z, 0.8)), 30.0))
    bandes = nd.math("MULTIPLY", nd.plage(onde, 0.45, 0.8), derriere)
    env = nd.vmath("ADD", env, nd.couleur_x((1, 1, 1), nd.math("MULTIPLY", bandes, 1.3 * reflets)))
    bg_env = nd.n("ShaderNodeBackground")
    nd._entree(bg_env.inputs["Color"], env)
    bg_env.inputs["Strength"].default_value = eclairage

    lp = nd.n("ShaderNodeLightPath")
    sh = nd.mix_shader(lp.outputs["Is Camera Ray"], bg_env.outputs[0], bg_cam.outputs[0])
    out = nd.n("ShaderNodeOutputWorld")
    nd.lien(sh, out.inputs["Surface"])
    return w


# --------------------------------------------------------------------------
# Étoiles, poussières, halos
# --------------------------------------------------------------------------

def etoiles(ctx, nombre=3500, distance=(14.0, 70.0), ouverture=1.25, centre=(0, 0, 0),
            direction=(0, 1, 0), taille_px=2.2, accent=None, graine=3, force=6.0, palette=None,
            nom="Etoiles", eclat=(-0.8, 0.95)):
    """Champ d'étoiles en vraie 3D (parallaxe quand la caméra bouge).

    Les étoiles remplissent un tronc de cône derrière le sujet ; `ouverture`
    élargit la zone (1 = tout juste le cadre). `palette` : [((r, g, b), poids)...]
    (défaut : surtout blanc, un peu de bleu, de chaud et d'accent)."""
    rng = random.Random(graine)
    a = accent or ctx.accent
    dirv = Vector(direction).normalized()
    haut = Vector((0, 0, 1)) if abs(dirv.z) < 0.9 else Vector((0, 1, 0))
    droite = dirv.cross(haut).normalized()
    haut = droite.cross(dirv).normalized()
    larg_frac, haut_frac = taille_visible(ctx, 1.0, 50.0)
    px = max(larg_frac, haut_frac) / max(ctx.largeur, ctx.hauteur)
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")
    if palette:
        palette, poids = [tuple(c[:3]) for c, _ in palette], [w for _, w in palette]
    else:
        palette = [(1.0, 1.0, 1.0), (0.75, 0.85, 1.0), (1.0, 0.9, 0.78), a[:3], (0.8, 0.9, 1.0)]
        poids = [0.55, 0.2, 0.1, 0.08, 0.07]
    for _ in range(nombre):
        u = rng.random()
        dist = distance[0] + (distance[1] - distance[0]) * (u ** 0.6)
        sx = (rng.random() * 2 - 1) * larg_frac * dist * 0.5 * ouverture * 1.6
        sz = (rng.random() * 2 - 1) * haut_frac * dist * 0.5 * ouverture * 1.25
        p = Vector(centre) + dirv * dist + droite * sx + haut * sz
        eclat_ = rng.lognormvariate(eclat[0], eclat[1])
        r = px * dist * taille_px * 0.5 * (0.6 + 0.5 * min(eclat_, 3.0))
        teinte = rng.choices(palette, poids)[0]
        lum = min(eclat_, 9.0)
        c = (teinte[0] * lum, teinte[1] * lum, teinte[2] * lum, 1.0)
        vs = [bm.verts.new(p + v * r) for v in (Vector((1, 0, 0)), Vector((-1, 0, 0)),
                                                  Vector((0, 1, 0)), Vector((0, -1, 0)),
                                                  Vector((0, 0, 1)), Vector((0, 0, -1)))]
        for tri in ((0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4),
                    (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)):
            f = bm.faces.new([vs[i] for i in tri])
            for lp in f.loops:
                lp[col] = c
    m, nd = _materiau(nom)
    at = nd.n("ShaderNodeVertexColor", layer_name="Col")
    e = nd.n("ShaderNodeEmission")
    nd.lien(at.outputs["Color"], e.inputs["Color"])
    fv = nd.valeur(force)
    fv.label = "Force"
    nd.lien(fv.outputs[0], e.inputs["Strength"])
    nd.sortie_materiau(e.outputs[0])
    ob = objet_mesh(nom, bm, m)
    visible_partout(ob, ombre=False, reflets=False)
    return ob, fv.outputs[0]


CIEL_PROFOND = {
    # du plus lointain au plus proche : beaucoup de petites étoiles au fond, peu
    # de grosses devant ; la parallaxe entre les plans donne la profondeur.
    "couches": [
        {"nombre": 2600, "distance": [60, 130], "taille_px": 1.25, "force": 2.6},
        {"nombre": 1200, "distance": [24, 60], "taille_px": 1.7, "force": 3.6},
        {"nombre": 380, "distance": [9, 24], "taille_px": 2.3, "force": 4.6},
    ],
    "ouverture": 1.7,            # largeur du champ (1 = le cadre tout juste)
    "teinte_froide": 0.12,       # part d'étoiles très légèrement bleutées (0 = tout blanc)
    "derive": 0.0,               # vitesse de dérive du plan proche (unités/s), fond vivant même caméra fixe
    "scintillement": 0.0,        # 0..1 : la force du plan proche respire doucement
    "force": 1.0,                # multiplicateur de luminosité de tous les plans
}


def ciel_profond(ctx, reglages=None, centre=(0, 0, 0), direction=(0, 1, 0), graine=3):
    """Fond « noir étoilé en profondeur » : plusieurs plans d'étoiles blanches à
    des distances différentes (vraie 3D : la parallaxe entre les plans se voit
    dès que la caméra bouge). À utiliser avec monde(ctx, fond=FOND_NOIR).
    `reglages` complète CIEL_PROFOND (ex. {"derive": 0.15, "force": 1.2})."""
    r = fusion(CIEL_PROFOND, reglages or {})
    froid = max(0.0, min(1.0, float(r.get("teinte_froide", 0.0))))
    palette = [((1.0, 1.0, 1.0), 1.0 - froid), ((0.86, 0.92, 1.0), froid)]
    obs = []
    couches = r["couches"]
    for k, c in enumerate(couches):
        ob, fv = etoiles(ctx, nombre=int(c["nombre"]), distance=tuple(c["distance"]),
                         ouverture=float(c.get("ouverture", r["ouverture"])), centre=centre,
                         direction=direction, taille_px=float(c["taille_px"]),
                         graine=graine * 31 + k, force=float(c["force"]) * float(r["force"]),
                         palette=palette, nom="EtoilesPlan%d" % k, eclat=(-0.9, 0.85))
        proche = k == len(couches) - 1
        if proche and float(r["derive"]) > 0:
            d = Vector((0.35, 0.0, 1.0)).normalized() * float(r["derive"]) * ctx.duree
            anim(ob, "location", [(1, (0, 0, 0), "lineaire"), (ctx.n, tuple(-d))])
        if proche and float(r["scintillement"]) > 0:
            base = float(c["force"]) * float(r["force"])
            amp = float(r["scintillement"]) * 0.35
            cles =[(fr, base * (1 + amp * math.sin(fr * 0.21) * math.sin(fr * 0.057 + 1.3)), "sine_inout")
                    for fr in range(1, ctx.n + 1, 6)]
            anim(fv, "default_value", cles)
        obs.append(ob)
    return obs


def ecrire_annexe(ctx, nom, donnees):
    """Écrit un fichier JSON annexe à côté des images (ex. positions à l'écran
    pour caler des étiquettes dans HyperFrames) ; rendu.py le recopie en
    <nom du rendu>_<nom>."""
    chemin = os.path.join(os.path.abspath(ctx.args.sortie), "annexe_" + nom)
    with open(chemin, "w", encoding="utf-8") as fh:
        json.dump(donnees, fh, ensure_ascii=False)
    return chemin


def poussieres(ctx, nombre=60, boite=((-2, -1, -3), (2, 3, 3)), couleur_=None, force=4.0,
               taille=(0.006, 0.02), derive_=0.25, graine=11):
    """Particules lumineuses qui flottent lentement (profondeur, flou de champ)."""
    rng = random.Random(graine)
    c = couleur_ or eclaircir(ctx.accent, 0.5)
    m = mat_emission("Poussiere", c, force)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    me = bpy.data.meshes.new("PoussiereMesh")
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    me.materials.append(m)
    obs = []
    b0, b1 = Vector(boite[0]), Vector(boite[1])
    for i in range(nombre):
        ob = bpy.data.objects.new("Poussiere%d" % i, me)
        lier(ob)
        p = Vector([b0[k] + (b1[k] - b0[k]) * rng.random() for k in range(3)])
        v = Vector([rng.uniform(-1, 1) for _ in range(3)]).normalized() * derive_ * rng.uniform(0.3, 1.0)
        s = rng.uniform(*taille)
        ob.scale = (s, s, s)
        anim(ob, "location", [(1, p, "lineaire"), (ctx.n, p + v * ctx.duree / 5.0)])
        visible_partout(ob, ombre=False, reflets=False)
        obs.append(ob)
    return obs


def halo(ctx, position=(0, 2, 0), rayon=3.0, couleur_=None, force=1.2, face=None, nom="Halo",
         ecrasement=1.0):
    """Disque lumineux à dégradé radial (lueur derrière le sujet).
    Opaque au centre, transparent sur les bords ; ne projette pas d'ombre."""
    c = couleur_ or ctx.accent
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=rayon)
    uvl = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for lp in f.loops:
            lp[uvl].uv = (lp.vert.co.x / (2 * rayon) + 0.5, lp.vert.co.y / (2 * rayon) + 0.5)
    m, nd = _materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    centre = nd.vmath("SUBTRACT", tc.outputs["UV"], (0.5, 0.5, 0))
    centre = nd.vmath("MULTIPLY", centre, (1.0, 1.0 / max(ecrasement, 0.01), 0))
    dist = nd.math("MULTIPLY", nd.vmath("LENGTH", centre), 2.0)
    falloff = nd.math("POWER", nd.plage(dist, 0.0, 1.0, 1.0, 0.0, lisse=True), 2.2)
    fv = nd.valeur(force)
    fv.label = "Force"
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], c)
    nd.lien(nd.math("MULTIPLY", falloff, fv.outputs[0]), e.inputs["Strength"])
    add = nd.n("ShaderNodeAddShader")
    tr = nd.n("ShaderNodeBsdfTransparent")
    nd.lien(e.outputs[0], add.inputs[0])
    nd.lien(tr.outputs[0], add.inputs[1])
    nd.sortie_materiau(add.outputs[0])
    m.surface_render_method = "BLENDED"
    ob = objet_mesh(nom, bm, m)
    ob.location = position
    ob.rotation_euler = (math.radians(90), 0, 0)
    if face is not None:
        con = ob.constraints.new("TRACK_TO")
        con.target = face
        con.track_axis = "TRACK_Z"
        con.up_axis = "UP_Y"
    visible_partout(ob, ombre=False, reflets=False)
    return ob, fv.outputs[0]


# --------------------------------------------------------------------------
# Géométrie 2D : rectangles arrondis, courbes lisses, rééchantillonnage
# --------------------------------------------------------------------------

def rectangle_arrondi(largeur, hauteur, rayon, n_coin=14, depart="bas"):
    """Points (x, y) d'un rectangle arrondi fermé, sens anti-horaire.
    depart='bas' commence au milieu du bord inférieur."""
    rayon = min(rayon, largeur / 2, hauteur / 2)
    hx, hy = largeur / 2 - rayon, hauteur / 2 - rayon
    pts = []
    coins = [((hx, -hy), -90), ((hx, hy), 0), ((-hx, hy), 90), ((-hx, -hy), 180)]
    for (cx, cy), a0 in coins:
        for i in range(n_coin + 1):
            a = math.radians(a0 + 90 * i / n_coin)
            pts.append((cx + rayon * math.cos(a), cy + rayon * math.sin(a)))
    if depart == "bas":
        pts = [(0.0, -hauteur / 2)] + pts
    return pts


def catmull_rom(points, n=200, ferme=False):
    pts = [Vector(p) for p in points]
    if ferme:
        pts = pts + pts[:3]
        ctrl = [pts[-4]] + pts
    else:
        ctrl = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    segs = len(ctrl) - 3
    out = []
    for s in range(segs):
        p0, p1, p2, p3 = ctrl[s], ctrl[s + 1], ctrl[s + 2], ctrl[s + 3]
        m = max(2, n // max(1, segs))
        for i in range(m):
            t = i / m
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                              + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(ctrl[-2].copy())
    return out


def reechantillonner(points, n=None, pas=None):
    """Points répartis régulièrement en longueur (n points, ou un pas donné)."""
    pts = [Vector(p) for p in points]
    cumul = [0.0]
    for i in range(1, len(pts)):
        cumul.append(cumul[-1] + (pts[i] - pts[i - 1]).length)
    total = cumul[-1] or 1e-6
    if n is None:
        n = max(8, int(total / (pas or 0.02)))
    out = []
    j = 0
    for i in range(n):
        s = total * i / (n - 1)
        while j < len(cumul) - 2 and cumul[j + 1] < s:
            j += 1
        seg = cumul[j + 1] - cumul[j] or 1e-9
        t = (s - cumul[j]) / seg
        out.append(pts[j].lerp(pts[j + 1], min(1.0, max(0.0, t))))
    return out


def longueur(points):
    return sum((Vector(points[i]) - Vector(points[i - 1])).length for i in range(1, len(points)))


def point_a(points, frac):
    """Point à une fraction de la longueur d'une polyligne (déjà régulière)."""
    frac = max(0.0, min(1.0, frac))
    pos = frac * (len(points) - 1)
    i = int(pos)
    if i >= len(points) - 1:
        return Vector(points[-1])
    return Vector(points[i]).lerp(Vector(points[i + 1]), pos - i)


def splines_en_polylignes(courbe, matrice=None, resolution=12):
    """Splines (Bézier ou poly) d'une courbe -> listes de Vector (monde)."""
    mat = matrice or Matrix.Identity(4)
    out = []
    for sp in courbe.splines:
        pts = []
        if sp.type == "BEZIER":
            bp = sp.bezier_points
            n = len(bp)
            segs = n if sp.use_cyclic_u else n - 1
            for i in range(segs):
                a, b = bp[i], bp[(i + 1) % n]
                seg = mgeo.interpolate_bezier(a.co, a.handle_right, b.handle_left, b.co, resolution + 1)
                pts.extend(seg[:-1])
            pts.append(bp[0].co.copy() if sp.use_cyclic_u else bp[-1].co.copy())
        else:
            pts = [Vector(p.co[:3]) for p in sp.points]
            if sp.use_cyclic_u:
                pts.append(pts[0].copy())
        if len(pts) >= 2:
            out.append(([mat @ Vector(p) for p in pts], bool(sp.use_cyclic_u)))
    return out


# --------------------------------------------------------------------------
# Plaques arrondies (téléphone, cartes), écrans
# --------------------------------------------------------------------------

def plaque_arrondie(nom, largeur, hauteur, rayon, epaisseur, biseau=0.0, materiau=None,
                    n_coin=16, parent=None, z=0.0):
    """Bloc à coins arrondis (courbe extrudée + biseau rond). Face avant en +Z."""
    cu = bpy.data.curves.new(nom, "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    b = min(biseau, epaisseur / 2 * 0.98)
    cu.extrude = max(0.0, epaisseur / 2 - b)
    cu.bevel_depth = b
    cu.bevel_resolution = 5 if b > 0 else 0
    cu.offset = -b if b > 0 else 0.0
    cu.resolution_u = 2
    sp = cu.splines.new("POLY")
    pts = rectangle_arrondi(largeur, hauteur, rayon, n_coin, depart=None)
    sp.points.add(len(pts) - 1)
    for p, (x, y) in zip(sp.points, pts):
        p.co = (x, y, 0, 1)
    sp.use_cyclic_u = True
    sp.use_smooth = True
    if materiau:
        cu.materials.append(materiau)
    ob = bpy.data.objects.new(nom, cu)
    lier(ob)
    if parent:
        ob.parent = parent
    ob.location.z = z
    return ob


def surface_arrondie(nom, largeur, hauteur, rayon, materiau=None, n_coin=16, parent=None, z=0.0):
    """Plan à coins arrondis avec UV 0..1 exactes (pour une image d'écran)."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    pts = rectangle_arrondi(largeur, hauteur, rayon, n_coin, depart=None)
    centre = bm.verts.new((0, 0, 0))
    vs = [bm.verts.new((x, y, 0)) for x, y in pts]
    for i in range(len(vs)):
        f = bm.faces.new((centre, vs[i], vs[(i + 1) % len(vs)]))
        for lp in f.loops:
            lp[uvl].uv = (lp.vert.co.x / largeur + 0.5, lp.vert.co.y / hauteur + 0.5)
    ob = objet_mesh(nom, bm, materiau, parent)
    ob.location.z = z
    return ob


def cylindre(nom, rayon, hauteur, materiau=None, segments=48, parent=None, position=(0, 0, 0),
             biseau=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments,
                          radius1=rayon, radius2=rayon, depth=hauteur)
    for f in bm.faces:
        f.smooth = abs(f.normal.z) < 0.5
    ob = objet_mesh(nom, bm, materiau, parent)
    ob.location = position
    if biseau > 0:
        mod = ob.modifiers.new("Biseau", "BEVEL")
        mod.width = biseau
        mod.segments = 3
        mod.limit_method = "ANGLE"
        mod.harden_normals = False
    return ob


def boite_arrondie(nom, dims, rayon, materiau=None, parent=None, position=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * dims[0], v.co.y * dims[1], v.co.z * dims[2]))
    ob = objet_mesh(nom, bm, materiau, parent)
    ob.location = position
    mod = ob.modifiers.new("Biseau", "BEVEL")
    mod.width = rayon
    mod.segments = 4
    mod.limit_method = "NONE"
    ob.data.shade_smooth()
    return ob


# --------------------------------------------------------------------------
# Texte 3D
# --------------------------------------------------------------------------

def police(nom=None, graisse="ExtraBold"):
    candidats = []
    if nom:
        candidats.append(nom)
        candidats.append(os.path.join(POLICES, nom))
    candidats += [
        os.path.join(POLICES, "Montserrat-%s.ttf" % graisse),
        os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Fonts\Montserrat-" + graisse + ".ttf"),
        r"C:\Windows\Fonts\arialbd.ttf",
    ]
    for c in candidats:
        if c and os.path.isfile(c):
            return bpy.data.fonts.load(c, check_existing=True)
    return bpy.data.fonts["Bfont Regular"] if "Bfont Regular" in bpy.data.fonts else None


def couper_lignes(texte, max_car):
    """Coupe un titre en lignes équilibrées si aucune coupure n'est donnée."""
    if "\n" in texte or len(texte) <= max_car:
        return texte
    mots = texte.split()
    meilleur, score_min = texte, 1e9
    for nb in (2, 3):
        if nb > len(mots):
            break

        def decoupes(ms, k):
            if k == 1:
                yield [" ".join(ms)]
                return
            for i in range(1, len(ms) - k + 2):
                for reste in decoupes(ms[i:], k - 1):
                    yield [" ".join(ms[:i])] + reste
        for lignes in decoupes(mots, nb):
            lmax = max(len(x) for x in lignes)
            score = lmax + (nb - 1) * 5.0 + (100 if lmax > max_car else 0)
            # éviter une ligne qui commence par un signe isolé (« + Blender » est accepté)
            if score < score_min:
                score_min, meilleur = score, "\n".join(lignes)
    return meilleur


def texte(contenu, fonte=None, taille=1.0, extrusion=0.0, biseau=0.0, biseau_res=4,
          align="CENTER", align_y="CENTER", interligne=1.0, espacement=1.0, materiau=None,
          nom="Texte", boite=None, resolution=5, parent=None, debordement="NONE"):
    """Objet texte (plan XY, face +Z). boite = (largeur, hauteur) pour couper
    automatiquement les lignes."""
    cu = bpy.data.curves.new(nom, "FONT")
    cu.body = contenu
    if fonte:
        cu.font = fonte
        cu.font_bold = fonte
    cu.size = taille
    cu.extrude = extrusion
    cu.bevel_depth = biseau
    cu.bevel_resolution = biseau_res
    if biseau > 0:
        cu.offset = -biseau * 0.6
    cu.align_x = align
    cu.align_y = align_y
    cu.space_line = interligne
    cu.space_character = espacement
    cu.resolution_u = resolution
    if boite:
        cu.text_boxes[0].width = boite[0]
        if len(boite) > 1 and boite[1]:
            cu.text_boxes[0].height = boite[1]
        cu.overflow = debordement
    if materiau:
        cu.materials.append(materiau)
    ob = bpy.data.objects.new(nom, cu)
    lier(ob)
    if parent:
        ob.parent = parent
    return ob


def dimensions_objet(ob):
    """Boîte englobante (min, max) dans le repère local de l'objet évalué."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    pts = [Vector(c) for c in ev.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def lettres(ob_texte, parent=None):
    """Découpe un texte en un objet maillage par caractère (crénage conservé).
    Renvoie la liste des lettres dans l'ordre de lecture ; chaque lettre a son
    origine au centre de sa boîte."""
    cu = ob_texte.data
    base = cu.materials[0] if len(cu.materials) else None
    n = len(cu.body)
    cu.materials.clear()
    for _ in range(n):
        cu.materials.append(base)
    for i, ch in enumerate(cu.body_format):
        ch.material_index = i
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob_texte.evaluated_get(dg))
    bm = bmesh.new()
    bm.from_mesh(me)
    groupes = {}
    for f in bm.faces:
        groupes.setdefault(f.material_index, []).append(f)
    out = []
    mat_monde = ob_texte.matrix_world.copy()
    for idx in sorted(groupes):
        faces = groupes[idx]
        vs = {v for f in faces for v in f.verts}
        mn = Vector((min(v.co.x for v in vs), min(v.co.y for v in vs), min(v.co.z for v in vs)))
        mx = Vector((max(v.co.x for v in vs), max(v.co.y for v in vs), max(v.co.z for v in vs)))
        c = (mn + mx) / 2
        b2 = bmesh.new()
        carte = {}
        for f in faces:
            nv = []
            for v in f.verts:
                if v not in carte:
                    carte[v] = b2.verts.new(v.co - c)
                nv.append(carte[v])
            try:
                nf = b2.faces.new(nv)
                nf.smooth = f.smooth
            except ValueError:
                pass
        ob = objet_mesh("%s_%02d" % (ob_texte.name, idx), b2, base)
        ob.matrix_world = mat_monde @ Matrix.Translation(c)
        if parent:
            mw = ob.matrix_world.copy()
            ob.parent = parent
            ob.matrix_parent_inverse = parent.matrix_world.inverted()
            ob.matrix_world = mw
        ob["caractere"] = cu.body[idx]
        ob["index"] = idx
        out.append(ob)
    bm.free()
    bpy.data.meshes.remove(me)
    bpy.data.objects.remove(ob_texte, do_unlink=True)
    return out


# --------------------------------------------------------------------------
# Traînées lumineuses et étincelles
# --------------------------------------------------------------------------

def _courbe_poly(nom, points, epaisseur, materiau):
    cu = bpy.data.curves.new(nom, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = epaisseur
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    cu.bevel_factor_mapping_start = "SPLINE"
    cu.bevel_factor_mapping_end = "SPLINE"
    sp = cu.splines.new("POLY")
    sp.points.add(len(points) - 1)
    for p, v in zip(sp.points, points):
        p.co = (v.x, v.y, v.z, 1.0)
    sp.use_smooth = True
    cu.materials.append(materiau)
    ob = bpy.data.objects.new(nom, cu)
    lier(ob)
    visible_partout(ob, ombre=False)
    return ob


def mat_trainee(nom, couleur_, force, coeur=0.6, puissance=2.2, fondu_tete=0.0):
    """Émission qui croît le long des UV (u=0 queue -> u=1 tête), cœur blanc."""
    m, nd = _materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(tc.outputs["UV"], sep.inputs[0])
    u = sep.outputs[0]
    grad = nd.math("POWER", u, puissance)
    if fondu_tete > 0:
        grad = nd.math("MULTIPLY", grad, nd.plage(u, 1.0, 1.0 - fondu_tete, 0.0, 1.0))
    fv = nd.valeur(force)
    fv.label = "Force"
    col = nd.vmath("ADD", nd.couleur_x(couleur_, 1.0),
                   nd.couleur_x((1, 1, 1), nd.math("MULTIPLY", nd.math("POWER", u, 8.0), coeur)))
    e = nd.n("ShaderNodeEmission")
    nd.lien(col, e.inputs["Color"])
    nd.lien(nd.math("MULTIPLY", grad, fv.outputs[0]), e.inputs["Strength"])
    tr = nd.n("ShaderNodeBsdfTransparent")
    a = nd.math("MINIMUM", nd.math("MULTIPLY", grad, 6.0), 1.0)
    sh = nd.mix_shader(a, tr.outputs[0], e.outputs[0])
    nd.sortie_materiau(sh)
    m.surface_render_method = "DITHERED"
    return m, fv.outputs[0]


def trainee(ctx, points, couleur_, debut, fin, epaisseur=0.012, queue=0.28, force=18.0,
            ease_="sine_inout", residuel=0.0, residuel_couleur=None, tete=0.0, nom="Trainee",
            disparition=None, etincelles_n=0, fermee=False):
    """Traînée lumineuse : une tête brillante parcourt `points` de l'image `debut`
    à l'image `fin`, suivie d'une queue qui s'estompe.

    residuel > 0 : le tracé reste allumé derrière la tête (dessin de contour).
    disparition = (f0, f1) : le résidu s'éteint entre ces images.
    Renvoie un dict (objets, fonction de position de la tête...)."""
    pts = reechantillonner(points, n=max(80, int(longueur(points) / 0.01)))
    L = longueur(pts)
    q = min(0.95, queue / max(L, 1e-6)) if queue > 1.0 else queue

    def tete_frac(fr):
        if fr <= debut:
            return 0.0
        if fr >= fin:
            return 1.0
        return ease((fr - debut) / max(1, fin - debut), ease_)

    m_t, force_t = mat_trainee(nom + "_mat", couleur_, force)
    ob_t = _courbe_poly(nom, pts, epaisseur, m_t)
    cu = ob_t.data
    f_a, f_b = int(debut) - 1, int(fin) + int(max(4, (fin - debut) * 0.5))

    def fin_f(fr):
        return tete_frac(fr)

    def debut_f(fr):
        h = tete_frac(fr)
        # la queue rattrape la tête quand celle-ci arrive au bout
        surplus = max(0, fr - fin) / max(1.0, (fin - debut) * 0.5)
        return min(h, max(0.0, h - q * (1 - min(1.0, surplus))))

    cuire(cu, "bevel_factor_end", fin_f, max(1, f_a), min(ctx.n, f_b))
    cuire(cu, "bevel_factor_start", debut_f, max(1, f_a), min(ctx.n, f_b))
    anim(ob_t, "hide_render", [(1, True, "constant"), (max(1, int(debut)), False, "constant"),
                               (min(ctx.n, f_b + 1), True, "constant")])
    out = {"tete": ob_t, "points": pts, "frac": tete_frac, "force": force_t, "longueur": L}

    if residuel > 0:
        rc = residuel_couleur or couleur_
        m_r, nd_r = _materiau(nom + "_residu")
        e = nd_r.n("ShaderNodeEmission")
        nd_r._entree(e.inputs["Color"], rc)
        fv = nd_r.valeur(residuel)
        fv.label = "Force"
        nd_r.lien(fv.outputs[0], e.inputs["Strength"])
        nd_r.sortie_materiau(e.outputs[0])
        ob_r = _courbe_poly(nom + "_residu", pts, epaisseur * 0.75, m_r)
        cuire(ob_r.data, "bevel_factor_end", tete_frac, max(1, int(debut) - 1),
              min(ctx.n, int(fin) + 1))
        anim(ob_r, "hide_render", [(1, True, "constant"), (max(1, int(debut)), False, "constant")])
        if disparition:
            anim(fv.outputs[0], "default_value", [(disparition[0], residuel, "sine_inout"),
                                                  (disparition[1], 0.0)])
            anim(ob_r, "hide_render", [(disparition[1] + 1, True, "constant")])
        out["residu"] = ob_r
        out["force_residu"] = fv.outputs[0]

    if tete > 0:
        mt = mat_emission(nom + "_point", eclaircir(couleur_, 0.6), force * 2.5)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=tete)
        ob_p = objet_mesh(nom + "_point", bm, mt, lisse=True)
        visible_partout(ob_p, ombre=False)
        cuire(ob_p, "location", lambda fr: point_a(pts, tete_frac(fr)), max(1, int(debut)),
              min(ctx.n, int(fin)))
        anim(ob_p, "hide_render", [(1, True, "constant"), (max(1, int(debut)), False, "constant"),
                                   (min(ctx.n, int(fin) + 1), True, "constant")])
        out["point"] = ob_p

    if etincelles_n > 0:
        out["etincelles"] = etincelles(ctx, lambda fr: point_a(pts, tete_frac(fr)), debut, fin,
                                       etincelles_n, couleur_, nom=nom + "_etinc")
    return out


_MESH_ETINCELLE = {}


def etincelles(ctx, position_fn, debut, fin, nombre, couleur_, vitesse=0.6, vie=(10, 26),
               taille=(0.004, 0.012), nom="Etinc", gravite=-0.15, graine=None, force=30.0):
    """Petites étincelles émises le long d'un trajet (position_fn(image) -> Vector)."""
    rng = random.Random(graine if graine is not None else hash(nom) & 0xFFFF)
    cle = (nom, tuple(round(c, 3) for c in couleur_))
    m = mat_emission(nom + "_mat", eclaircir(couleur_, 0.45), force)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    me = bpy.data.meshes.new(nom + "_mesh")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    obs = []
    for i in range(nombre):
        naissance = rng.uniform(debut, fin)
        duree = rng.uniform(*vie)
        p0 = position_fn(int(naissance))
        v = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized() * vitesse * rng.uniform(0.2, 1.0)
        s = rng.uniform(*taille)
        ob = bpy.data.objects.new("%s%03d" % (nom, i), me)
        lier(ob)
        visible_partout(ob, ombre=False, reflets=False)
        f0 = max(1, int(naissance))
        f1 = min(ctx.n, int(naissance + duree))
        if f1 <= f0 + 1:
            bpy.data.objects.remove(ob)
            continue
        t = (f1 - f0) / ctx.fps
        p1 = p0 + v * t + Vector((0, 0, gravite * t * t))
        anim(ob, "location", [(f0, p0, "quad_out"), (f1, p1)])
        anim(ob, "scale", [(max(1, f0 - 1), (0.0001,) * 3, "constant"), (f0, (s,) * 3, "quad_in"),
                           (f1, (0.0001,) * 3)])
        obs.append(ob)
    return obs


# --------------------------------------------------------------------------
# Compositeur : bloom, vignette, sortie alpha
# --------------------------------------------------------------------------

def _vec(prise, valeurs):
    n = len(prise.default_value)
    prise.default_value = tuple(valeurs[:n]) + (0.0,) * max(0, n - len(valeurs))


def compositeur(ctx, bloom=0.55, seuil=0.85, taille=0.62, vignette=0.22, saturation_bloom=1.0,
                halo_large=0.0):
    sc = ctx.scene
    ng = bpy.data.node_groups.new("Compositing", "CompositorNodeTree")
    sc.compositing_node_group = ng
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    N = ng.nodes
    L = ng.links
    rl = N.new("CompositorNodeRLayers")
    rl.location = (-600, 0)
    gl = N.new("CompositorNodeGlare")
    gl.location = (-300, 0)
    gl.inputs["Type"].default_value = "Bloom"
    gl.inputs["Quality"].default_value = "Medium" if ctx.apercu else "High"
    gl.inputs["Threshold"].default_value = seuil
    gl.inputs["Strength"].default_value = bloom
    gl.inputs["Size"].default_value = taille
    gl.inputs["Saturation"].default_value = saturation_bloom
    L.new(rl.outputs["Image"], gl.inputs["Image"])
    img = gl.outputs["Image"]
    glare_seul = gl.outputs["Glare"]
    if halo_large > 0:
        g2 = N.new("CompositorNodeGlare")
        g2.inputs["Type"].default_value = "Bloom"
        g2.inputs["Quality"].default_value = "Low" if ctx.apercu else "Medium"
        g2.inputs["Threshold"].default_value = seuil * 2.0
        g2.inputs["Strength"].default_value = halo_large
        g2.inputs["Size"].default_value = 0.95
        L.new(img, g2.inputs["Image"])
        img = g2.outputs["Image"]
    out = N.new("NodeGroupOutput")
    out.location = (600, 0)
    if ctx.alpha:
        # alpha = max(alpha d'origine, luminance du halo) pour garder la lueur
        sep = N.new("CompositorNodeSeparateColor")
        L.new(glare_seul, sep.inputs[0])
        m1 = N.new("ShaderNodeMath")
        m1.operation = "MAXIMUM"
        L.new(sep.outputs[0], m1.inputs[0])
        L.new(sep.outputs[1], m1.inputs[1])
        m2 = N.new("ShaderNodeMath")
        m2.operation = "MAXIMUM"
        L.new(m1.outputs[0], m2.inputs[0])
        L.new(sep.outputs[2], m2.inputs[1])
        m3 = N.new("ShaderNodeMath")
        m3.operation = "MAXIMUM"
        m3.use_clamp = True
        L.new(m2.outputs[0], m3.inputs[0])
        L.new(rl.outputs["Alpha"], m3.inputs[1])
        sa = N.new("CompositorNodeSetAlpha")
        sa.inputs["Type"].default_value = "Replace Alpha"
        L.new(img, sa.inputs["Image"])
        L.new(m3.outputs[0], sa.inputs["Alpha"])
        L.new(sa.outputs[0], out.inputs[0])
        return ng
    if vignette > 0:
        em = N.new("CompositorNodeEllipseMask")
        _vec(em.inputs["Size"], (1.35, 1.2))
        bl = N.new("CompositorNodeBlur")
        px = 140 if ctx.apercu else 280
        _vec(bl.inputs["Size"], (px, px))
        L.new(em.outputs[0], bl.inputs[0])
        mx = N.new("ShaderNodeMix")
        mx.data_type = "RGBA"
        mx.blend_type = "MULTIPLY"
        mx.inputs["Factor"].default_value = vignette
        L.new(img, mx.inputs[6])
        L.new(bl.outputs[0], mx.inputs[7])
        img = mx.outputs[2]
    L.new(img, out.inputs[0])
    return ng


# --------------------------------------------------------------------------
# Titre 3D chromé (partagé par plusieurs gabarits)
# --------------------------------------------------------------------------

def titre_3d(ctx, contenu, largeur_max, hauteur_max, centre=(0, 0, 0), police_="Montserrat-Black.ttf",
             teinte="#EEF0FF", accent=None, extrusion=0.16, biseau=0.03, max_car=0,
             rugosite=0.07, nom="Titre"):
    """Crée un titre 3D chromé découpé en lettres, mis à l'échelle pour tenir
    dans largeur_max x hauteur_max, centré sur `centre` (face à la caméra -Y).
    Les lettres ne sont pas animées : appeler animer_lettres()."""
    acc = accent or ctx.accent
    max_car = max_car or {"9:16": 12, "1:1": 16, "16:9": 26}[ctx.format]
    corps = couper_lignes(contenu, max_car)
    chrome = mat_chrome(nom + "Chrome", couleur(teinte) if isinstance(teinte, str) else teinte,
                        rugosite=rugosite)
    b = next(n for n in chrome.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Emission Color"].default_value = eclaircir(acc, 0.35)
    b.inputs["Emission Strength"].default_value = 0.0
    ob = texte(corps, police(police_, "Black"), taille=1.0, extrusion=extrusion, biseau=biseau,
               interligne=0.92, espacement=1.02, materiau=chrome, nom=nom, align_y="CENTER")
    ob.rotation_euler = (math.radians(90), 0, 0)
    mn, mx = dimensions_objet(ob)
    larg, haut = mx.x - mn.x, mx.y - mn.y
    c_txt = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2))
    echelle = min(largeur_max / larg, hauteur_max / haut)
    groupe = vide("Groupe" + nom)
    lets = lettres(ob, parent=groupe)
    groupe.scale = (echelle,) * 3
    c = Vector(centre)
    groupe.location = (c.x - c_txt.x * echelle, c.y, c.z - c_txt.y * echelle)
    bpy.context.view_layer.update()
    return {"groupe": groupe, "lettres": lets, "largeur": larg * echelle, "hauteur": haut * echelle,
            "materiau": chrome, "lignes": corps.count("\n") + 1, "echelle": echelle,
            "centre": c, "bas": c.z - haut * echelle / 2, "haut": c.z + haut * echelle / 2}


def animer_lettres(ctx, info, debut=10, cadence=2.0, mode="lettres", image_lettre=None, flash=7.0,
                   duree=16):
    """Fait apparaître les lettres : 'lettres' (bascule + éclair, de gauche à
    droite) ou 'glitch' (clignotements, décalages, fantômes RVB).
    image_lettre(x) -> image d'apparition (sinon debut + i * cadence)."""
    rng = random.Random(int(ctx.p.get("graine", 7)) + 17)
    lets = sorted(info["lettres"], key=lambda o: o.matrix_world.translation.x)
    ech = info["echelle"]
    fins = []
    for i, lt in enumerate(lets):
        x = lt.matrix_world.translation.x
        f_app = int(image_lettre(x)) if image_lettre else int(debut + i * cadence)
        f_app = max(2, f_app)
        rot0 = lt.rotation_euler.copy()
        loc0 = lt.location.copy()
        m = info["materiau"].copy()
        lt.data.materials[0] = m
        em = next(nd for nd in m.node_tree.nodes if nd.type == "BSDF_PRINCIPLED").inputs["Emission Strength"]
        if mode == "glitch":
            f0 = max(2, f_app - rng.randint(0, 6))
            vis = [(1, True, "constant")]
            f = f0
            for _ in range(rng.randint(2, 3)):
                vis.append((f, False, "constant"))
                vis.append((f + rng.randint(1, 2), True, "constant"))
                f += rng.randint(2, 4)
            vis.append((f, False, "constant"))
            anim(lt, "hide_render", vis)
            jit = [(1, loc0, "constant")]
            for k in range(f0, f + 1, 2):
                jit.append((k, loc0 + Vector((rng.uniform(-0.12, 0.12) / ech, 0,
                                              rng.uniform(-0.02, 0.02) / ech)), "constant"))
            jit.append((f + 1, loc0, "constant"))
            anim(lt, "location", jit)
            anim(em, "default_value", [(1, flash, "constant"), (f, flash, "expo_out"), (f + 14, 0.0)])
            for nom_c, coul, dx in (("Cyan", "#00E5FF", -0.05), ("Magenta", "#FF2BD6", 0.05)):
                fg = lier(bpy.data.objects.new(lt.name + nom_c, lt.data.copy()))
                fg.parent = lt.parent
                fg.matrix_parent_inverse = lt.matrix_parent_inverse
                fg.location = loc0 + Vector((dx / ech, 0, 0))
                fg.rotation_euler = rot0
                fg.data.materials[0] = mat_emission("G" + nom_c, couleur(coul), 4.0)
                gv = [(1, True, "constant")]
                for k in range(f0, f, 3):
                    gv += [(k, False, "constant"), (k + 1, True, "constant")]
                gv.append((f + 1, True, "constant"))
                anim(fg, "hide_render", gv)
                visible_partout(fg, ombre=False, reflets=False)
            fins.append(f + 14)
        else:
            depart_rot = (rot0.x - math.radians(100), rot0.y, rot0.z)
            anim(lt, "rotation_euler", [(1, depart_rot, "constant"), (f_app, depart_rot, "back_out"),
                                        (f_app + duree, rot0)])
            bas = loc0 + Vector((0, 0, -0.5))
            anim(lt, "location", [(1, bas, "constant"), (f_app, bas, "expo_out"), (f_app + duree, loc0)])
            anim(lt, "scale", [(1, (0.0001,) * 3, "constant"), (f_app, (0.2,) * 3, "expo_out"),
                               (f_app + 10, (1, 1, 1))])
            anim(em, "default_value", [(1, 0.0, "constant"), (f_app, flash, "expo_out"),
                                       (f_app + 18, 0.0)])
            fins.append(f_app + duree)
    return max(fins) if fins else debut


def sous_titre_3d(ctx, contenu, largeur_max, hauteur_lettre, centre, debut, accent=None,
                  police_="Montserrat-SemiBold.ttf", force=2.2, majuscules=True, nom="SousTitre"):
    """Ligne de texte lumineuse plate (fondu + montée)."""
    acc = accent or ctx.accent
    mat_s, fondu = mat_texte_emissif(nom, eclaircir(acc, 0.82), force)
    st = texte(contenu.upper() if majuscules else contenu, police(police_, "SemiBold"), taille=1.0,
               materiau=mat_s, nom=nom, espacement=1.2 if majuscules else 1.0)
    st.rotation_euler = (math.radians(90), 0, 0)
    smn, smx = dimensions_objet(st)
    s_ech = min(hauteur_lettre / max(smx.y - smn.y, 1e-3), largeur_max / max(smx.x - smn.x, 1e-3))
    st.scale = (s_ech,) * 3
    c = Vector(centre)
    pos = Vector((c.x - (smn.x + smx.x) / 2 * s_ech, c.y, c.z - (smn.y + smx.y) / 2 * s_ech))
    st.location = pos
    anim(fondu, "default_value", [(1, 0.0, "constant"), (debut, 0.0, "sine_out"), (debut + 16, 1.0)])
    anim(st, "location", [(1, pos + Vector((0, 0, -0.12)), "constant"),
                          (debut, pos + Vector((0, 0, -0.12)), "expo_out"), (debut + 22, pos)])
    return st, (smx.y - smn.y) * s_ech


# --------------------------------------------------------------------------
# Smartphone procédural (coque arrondie, verre, îlot photo, boutons, écran)
# --------------------------------------------------------------------------

TEL = {"largeur": 0.715, "hauteur": 1.47, "epaisseur": 0.083, "rayon": 0.118, "bord": 0.021}


def telephone(ctx, ecran=None, couleur_coque="#2B2B30", force_ecran=1.2, cadrage="haut",
              nom="Telephone", ecran_couleur=None):
    """Construit un téléphone face à la caméra (-Y), centré sur l'origine.

    Renvoie un dict : racine (vide à animer), corps, force (prise d'émission
    de l'écran, à animer pour l'allumage), dims."""
    W, H, D, R, bz = TEL["largeur"], TEL["hauteur"], TEL["epaisseur"], TEL["rayon"], TEL["bord"]
    coque = couleur(couleur_coque)
    lum = sum(coque[:3]) / 3
    racine = vide(nom)
    corps = vide(nom + "Corps", parent=racine)
    corps.rotation_euler = (math.radians(90), 0, 0)

    m_cadre = mat_metal(nom + "Cadre", eclaircir(coque, 0.12), rugosite=0.22)
    b = next(n for n in m_cadre.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Anisotropic"].default_value = 0.35
    m_dos = mat_plastique(nom + "Dos", coque, rugosite=0.5, vernis=0.12)
    m_ilot = mat_plastique(nom + "Ilot", melange(coque, (0.02, 0.02, 0.02, 1), 0.25), rugosite=0.08,
                           vernis=1.0)
    m_noir = mat_verre_noir(nom + "VerreNoir")
    m_lentille = mat_verre_noir(nom + "Lentille", teinte=(0.006, 0.008, 0.02, 1), rugosite=0.0)
    m_bague = mat_metal(nom + "Bague", eclaircir(coque, 0.25 if lum < 0.3 else 0.05), rugosite=0.18)

    # cadre métallique (bords arrondis)
    plaque_arrondie(nom + "Cadre", W, H, R, D, biseau=0.024, materiau=m_cadre, parent=corps)
    # verre avant noir (bordures), légèrement en relief
    plaque_arrondie(nom + "Face", W - 0.010, H - 0.010, R - 0.005, 0.008, biseau=0.0035,
                    materiau=m_noir, parent=corps, z=D / 2 - 0.0015)
    z_ecran = D / 2 + 0.0026
    Ws, Hs = W - 2 * bz, H - 2 * bz
    force = None
    img = None
    if ecran:
        m_ecran, force, img = mat_image(nom + "Ecran", ecran, force_ecran, cadrage=cadrage,
                                        rapport_surface=Hs / Ws, n_images=ctx.n)
    else:
        m_ecran, nd = _materiau(nom + "Ecran")
        fv = nd.valeur(force_ecran)
        fv.label = "Force"
        bb = principled(nd, base=(0, 0, 0, 1), rugosite=0.04, vernis=0.6)
        nd._entree(bb.inputs["Emission Color"], ecran_couleur or melange(ctx.accent, (0, 0, 0, 1), 0.3))
        nd.lien(fv.outputs[0], bb.inputs["Emission Strength"])
        nd.sortie_materiau(bb.outputs[0])
        force = fv.outputs[0]
    ob_ecran = surface_arrondie(nom + "Ecran", Ws, Hs, R - bz, m_ecran, n_coin=20, parent=corps,
                                z=z_ecran)
    # îlot (pilule noire)
    plaque_arrondie(nom + "Ile", 0.13, 0.038, 0.019, 0.002, materiau=m_noir, parent=corps,
                    z=z_ecran + 0.0012).location.y = Hs / 2 - 0.048
    # dos en verre dépoli
    plaque_arrondie(nom + "Dos", W - 0.010, H - 0.010, R - 0.005, 0.006, biseau=0.0025,
                    materiau=m_dos, parent=corps, z=-D / 2 + 0.0012)
    # bloc photo (au dos : apparaît en haut à gauche vu de dos)
    cx, cy = W / 2 - 0.035 - 0.155, H / 2 - 0.035 - 0.155
    zb = -D / 2 - 0.006
    ilot = plaque_arrondie(nom + "BlocPhoto", 0.31, 0.31, 0.085, 0.014, biseau=0.005,
                           materiau=m_ilot, parent=corps, z=zb)
    ilot.location.x, ilot.location.y = cx, cy
    for (dx, dy) in ((0.068, 0.07), (0.068, -0.07), (-0.07, 0.0)):
        cylindre(nom + "Bague", 0.056, 0.016, m_bague, parent=corps,
                 position=(cx + dx, cy + dy, zb - 0.012))
        cylindre(nom + "Lentille", 0.043, 0.018, m_lentille, parent=corps,
                 position=(cx + dx, cy + dy, zb - 0.013))
        cylindre(nom + "Reflet", 0.016, 0.002, mat_verre_noir(nom + "Coeur", (0.02, 0.03, 0.09, 1)),
                 parent=corps, position=(cx + dx, cy + dy, zb - 0.0225))
    cylindre(nom + "Flash", 0.017, 0.006, mat_plastique(nom + "FlashM", (0.9, 0.85, 0.7, 1), 0.3),
             parent=corps, position=(cx - 0.075, cy + 0.088, zb - 0.008))
    cylindre(nom + "Lidar", 0.014, 0.006, m_noir, parent=corps,
             position=(cx - 0.075, cy - 0.088, zb - 0.008))
    # boutons
    for (x, y, h) in ((-1, 0.40, 0.065), (-1, 0.27, 0.12), (-1, 0.12, 0.12), (1, 0.24, 0.20)):
        boite_arrondie(nom + "Bouton", (0.010, h, 0.026), 0.0045, m_cadre, parent=corps,
                       position=(x * (W / 2 + 0.002), y, 0))
    return {"racine": racine, "corps": corps, "ecran": ob_ecran, "force": force, "image": img,
            "dims": (W, H, D), "ecran_dims": (Ws, Hs), "z_ecran": z_ecran}


def sol(ctx, z=-1.0, couleur_=None, rayon=6.0, rugosite=0.22, centre=(0, 0)):
    """Sol brillant qui s'estompe vers les bords (reçoit ombres douces et reflets)."""
    c = couleur_ or (0.01, 0.01, 0.015, 1)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=96, radius=rayon)
    uvl = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for lp in f.loops:
            lp[uvl].uv = (lp.vert.co.x / (2 * rayon) + 0.5, lp.vert.co.y / (2 * rayon) + 0.5)
    m, nd = _materiau("Sol")
    tc = nd.n("ShaderNodeTexCoord")
    dist = nd.math("MULTIPLY", nd.vmath("LENGTH", nd.vmath("SUBTRACT", tc.outputs["UV"], (0.5, 0.5, 0))), 2.0)
    fade = nd.math("POWER", nd.plage(dist, 0.05, 1.0, 1.0, 0.0), 1.6)
    b = principled(nd, base=c, rugosite=rugosite, speculaire=0.35)
    tr = nd.n("ShaderNodeBsdfTransparent")
    sh = nd.mix_shader(fade, tr.outputs[0], b.outputs[0])
    nd.sortie_materiau(sh)
    m.surface_render_method = "DITHERED"
    ob = objet_mesh("Sol", bm, m)
    ob.location = (centre[0], centre[1], z)
    return ob


def fond_orbes(ctx, distance=14.0, couleurs=None, base="#05040C", intensite=1.0, graine=4,
               nombre=4, derive_=0.08):
    """Grand fond opaque fait de taches de couleur douces qui dérivent lentement.
    Opaque : le verre dépoli peut le réfracter et le flouter."""
    rng = random.Random(graine)
    couls = couleurs or [ctx.accent, couleur("#2E7BFF"), couleur("#FF4FB8")]
    vw, vh = taille_visible(ctx, distance + 10.0, 50.0)
    L, Hh = vw * 1.6, vh * 1.6
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    uvl = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for lp in f.loops:
            lp[uvl].uv = (lp.vert.co.x + 0.5, lp.vert.co.y + 0.5)
    m, nd = _materiau("FondOrbes")
    tc = nd.n("ShaderNodeTexCoord")
    uv = nd.vmath("MULTIPLY", tc.outputs["UV"], (L / Hh, 1.0, 0.0))
    col = nd.couleur_x(couleur(base), 1.0)
    for i in range(nombre):
        c = couls[i % len(couls)]
        cx, cy = rng.uniform(0.25, 0.75) * L / Hh, rng.uniform(0.25, 0.75)
        r = rng.uniform(0.18, 0.32)
        v = nd.valeur(0.0)
        dx, dy = rng.uniform(-1, 1) * derive_, rng.uniform(-1, 1) * derive_
        anim(v.outputs[0], "default_value", [(1, 0.0, "sine_inout"), (ctx.n, 1.0)])
        centre = nd.vmath("ADD", (cx, cy, 0), nd.vmath("SCALE", (dx, dy, 0), echelle=v.outputs[0]))
        d = nd.vmath("DISTANCE", uv, centre)
        fall = nd.math("POWER", nd.plage(d, 0.0, r, 1.0, 0.0), 2.0)
        col = nd.vmath("ADD", col, nd.couleur_x(c, nd.math("MULTIPLY", fall, 0.9 * intensite)))
    e = nd.n("ShaderNodeEmission")
    nd.lien(col, e.inputs["Color"])
    e.inputs["Strength"].default_value = 1.0
    nd.sortie_materiau(e.outputs[0])
    ob = objet_mesh("FondOrbes", bm, m)
    ob.scale = (L, Hh, 1)
    ob.rotation_euler = (math.radians(90), 0, 0)
    ob.location = (0, distance, 0)
    visible_partout(ob, ombre=False)
    return ob


def limiter_texte(ob, lignes_max=2, interligne=1.0):
    """Raccourcit un texte (à boîte, aligné TOP_BASELINE) mot par mot et ajoute « … »
    tant qu'il dépasse `lignes_max` lignes. À appeler avant tout fondu/animation."""
    cu = ob.data
    taille = cu.size
    pas = taille * interligne
    mots = cu.body.split()
    ancien_debordement = cu.overflow
    cu.overflow = "NONE"
    for _ in range(80):
        bpy.context.view_layer.update()
        mn, _mx = dimensions_objet(ob)
        n = int(math.floor((-mn.y + 0.05 * taille) / pas + 1e-6)) + 1 if mn.y < 0 else 1
        if n <= lignes_max or len(mots) <= 1:
            break
        mots = mots[:-1]
        while mots and mots[-1][-1:] in ",;:.!?":
            mots[-1] = mots[-1][:-1] or mots[-1]
            if mots[-1][-1:] not in ",;:.!?":
                break
        cu.body = " ".join(mots) + "\u2026"
    cu.overflow = ancien_debordement
    return ob


# --------------------------------------------------------------------------
# Plans en phases et trajectoires précalculées (des centaines d'objets)
#
# Tout est calculé en Python à la construction (hasard à graine fixe) puis
# posé en clés, une par image : aucune simulation ni cache, chaque image se
# rend seule et deux plans découpés dans la même scène se raccordent.
# --------------------------------------------------------------------------

class Phases:
    """Découpe un plan en phases nommées.

    Lit dans ctx.p : `durees` {phase: secondes}, `duree` (si elle est écrite
    dans le JSON, les durées sont mises à l'échelle pour faire ce total) et
    `phases` (liste de phases contiguës à rendre, ex. ["galaxie", "titre"] ;
    vide = tout). La scène est toujours calculée sur toute la durée : le temps
    `t` est global, l'image 1 correspond au début de la première phase rendue."""

    def __init__(self, ctx, ordre, durees):
        p = ctx.p
        brut = getattr(ctx, "donnees", {}) or {}
        d = {k: float(durees[k]) for k in ordre}
        for k, v in (p.get("durees") or {}).items():
            if k not in d:
                raise ValueError("phase inconnue dans durees : %s (phases : %s)" % (k, ", ".join(ordre)))
            d[k] = max(0.2, float(v))
        if brut.get("duree"):
            ech = float(brut["duree"]) / sum(d.values())
            d = {k: v * ech for k, v in d.items()}
        self.ordre = list(ordre)
        self.durees = d
        self.debut, self.fin = {}, {}
        t = 0.0
        for k in ordre:
            self.debut[k] = t
            t += d[k]
            self.fin[k] = t
        self.total = t
        choix = p.get("phases") or list(ordre)
        if isinstance(choix, str):
            choix = [c.strip() for c in choix.split(",") if c.strip()]
        for c in choix:
            if c not in d:
                raise ValueError("phase inconnue : %s (phases : %s)" % (c, ", ".join(ordre)))
        idx = sorted(self.ordre.index(c) for c in choix)
        self.rendues = self.ordre[idx[0]:idx[-1] + 1]
        self.t0 = self.debut[self.rendues[0]]
        self.t1 = self.fin[self.rendues[-1]]
        self.fps = ctx.fps
        ctx.duree = self.t1 - self.t0
        ctx.n = max(2, int(round(ctx.duree * ctx.fps)))
        ctx.scene.frame_start = 1
        ctx.scene.frame_end = ctx.n
        self.n = ctx.n

    def fr(self, t):
        """Image (flottante) d'un temps global en secondes."""
        return 1.0 + (t - self.t0) * self.fps

    def image(self, t):
        return int(round(self.fr(t)))

    def t(self, fr):
        """Temps global d'une image (flottante)."""
        return self.t0 + (fr - 1.0) / self.fps

    def images(self, marge=2):
        """Images à cuire : de 1 - marge à n + marge (le flou de mouvement lit au-delà)."""
        return list(range(1 - marge, self.n + 1 + marge))


def cles_par_image(cible, chemin, valeurs, f0=0, index=-1):
    """Pose en bloc une clé par image : valeurs[k] est la valeur à l'image f0 + k
    (nombre ou vecteur). Beaucoup plus rapide que keyframe_insert en boucle :
    300 objets x 10 canaux x 340 images en moins d'une seconde."""
    valeurs = list(valeurs)
    if not valeurs:
        return
    vecteur = hasattr(valeurs[0], "__len__")
    if index >= 0:
        getattr(cible, chemin)[index] = valeurs[0][index] if vecteur else valeurs[0]
    else:
        setattr(cible, chemin, valeurs[0])
    cible.keyframe_insert(chemin, frame=f0, index=index)
    idb = cible.id_data
    chemin_complet = chemin if cible == idb else cible.path_from_id(chemin)
    n = len(valeurs)
    for fc in fcurves(idb):
        if fc.data_path != chemin_complet or (index >= 0 and fc.array_index != index):
            continue
        kp = fc.keyframe_points
        while len(kp) > 1:
            kp.remove(kp[len(kp) - 1], fast=True)
        kp.add(n - 1)
        k = fc.array_index
        co = [0.0] * (2 * n)
        for i, v in enumerate(valeurs):
            co[2 * i] = f0 + i
            co[2 * i + 1] = float(v[k]) if vecteur else float(v)
        kp.foreach_set("co", co)
        fc.update()


def quaternions_continus(qs):
    """Évite les sauts de signe entre quaternions successifs (interpolation propre)."""
    out, prec = [], None
    for q in qs:
        q = Quaternion(q)
        if prec is not None and prec.dot(q) < 0:
            q.negate()
        out.append(q)
        prec = q
    return out


def orientation_face(position, cible):
    """Quaternion qui tourne la face avant d'un objet (-Y local, haut +Z) vers `cible`."""
    d = Vector(position) - Vector(cible)
    if d.length < 1e-6:
        return Quaternion()
    return d.to_track_quat("Y", "Z")


def hermite(p0, v0, p1, v1, s, duree):
    s2, s3 = s * s, s * s * s
    return (p0 * (2 * s3 - 3 * s2 + 1) + v0 * ((s3 - 2 * s2 + s) * duree)
            + p1 * (-2 * s3 + 3 * s2) + v1 * ((s3 - s2) * duree))


class Trajet:
    """Trajectoire faite de régimes successifs (fonctions t -> Vector).

    traj = Trajet(jet).puis(1.2, orbite, raccord=0.8).puis(5.0, cible, raccord=0.5)
    Pendant `raccord` secondes après le début d'un régime, une courbe de Hermite
    relie la position et la vitesse du régime précédent à celles du suivant :
    aucun à-coup, quelle que soit la forme des régimes. raccord=0 : bascule nette."""

    def __init__(self, depart):
        self.segs = [(-1e9, 0.0, depart)]
        self._ponts = {}

    def puis(self, t, fonction, raccord=0.4):
        self.segs.append((float(t), max(0.0, float(raccord)), fonction))
        return self

    def _pos(self, t, k):
        while k > 0:
            t0, d, f = self.segs[k]
            if t >= t0 + d:
                return f(t)
            if t >= t0:
                pont = self._ponts.get(k)
                if pont is None:
                    h = 1e-3
                    p0 = Vector(self._pos(t0, k - 1))
                    v0 = (p0 - Vector(self._pos(t0 - h, k - 1))) / h
                    p1 = Vector(f(t0 + d))
                    v1 = (Vector(f(t0 + d + h)) - p1) / h
                    pont = self._ponts[k] = (p0, v0, p1, v1)
                return hermite(*pont, (t - t0) / d, d)
            k -= 1
        return self.segs[0][2](t)

    def __call__(self, t):
        return Vector(self._pos(t, len(self.segs) - 1))

    def vitesse(self, t, h=1e-3):
        return (self(t + h) - self(t - h)) / (2 * h)


def spirale_aspiration(repere, depart, t0, t1, tours=1.5, arrivee=(0.0, 0.0), acceleration=1.7,
                       sens=1):
    """Aspiration en vortex vers un point d'un écran (fonction t -> Vector).

    repere(t) -> (centre, u, v, n) : centre de l'écran, axes du plan (droite,
    haut) et normale sortante (l'écran peut bouger). `depart` : position à t0.
    `arrivee` : point d'entrée (a, b) dans le plan de l'écran, atteint à t1.
    Le rayon et la hauteur fondent, la rotation accélère comme dans un siphon ;
    `sens` = +1 tourne de u vers v (sens direct autour de n)."""
    c0, u0, v0, n0 = repere(t0)
    rel = Vector(depart) - c0
    a, b = arrivee
    x, y, h = rel.dot(u0) - a, rel.dot(v0) - b, rel.dot(n0)
    r0, phi0 = math.hypot(x, y), math.atan2(y, x)
    norme = -math.log(0.05)

    def f(t):
        s = max(0.0, min(1.0, (t - t0) / max(1e-6, t1 - t0)))
        q = s ** acceleration
        c, u, v, n = repere(t)
        r = r0 * (1 - q)
        phi = phi0 + sens * 2 * math.pi * tours * (-math.log(1 - 0.95 * q) / norme)
        hh = h * (1 - q) ** 1.6
        return c + u * (a + r * math.cos(phi)) + v * (b + r * math.sin(phi)) + n * hh
    return f


def trainee_trajet(ctx, position, f0, f1, couleur_, longueur=8.0, epaisseur=0.006, force=16.0,
                   nom="Sillage", pas=0.5, coeur=0.6):
    """Traînée lumineuse qui suit un objet sur n'importe quelle trajectoire.

    position(image flottante) -> Vector. La queue fait `longueur` images : elle
    pousse à partir de f0, suit l'objet jusqu'à f1 puis se résorbe. Renvoie
    {"objet", "force"} ou None si le trajet est trop court."""
    pts, fr = [], float(f0)
    while fr <= f1 + 1e-6:
        pts.append(Vector(position(fr)))
        fr += pas
    if len(pts) < 3:
        return None
    cumul = [0.0]
    for i in range(1, len(pts)):
        cumul.append(cumul[-1] + (pts[i] - pts[i - 1]).length)
    L = cumul[-1]
    if L < 1e-3:
        return None

    def abscisse(fr):
        x = (min(max(fr, f0), f1) - f0) / pas
        i = int(x)
        if i >= len(cumul) - 1:
            return 1.0
        return (cumul[i] + (cumul[i + 1] - cumul[i]) * (x - i)) / L

    m, force_sock = mat_trainee(nom + "_mat", couleur_, force, coeur=coeur)
    ob = _courbe_poly(nom, pts, epaisseur, m)
    visible_partout(ob, ombre=False, reflets=False)
    images = list(range(int(math.floor(f0)) - 1, int(math.ceil(f1 + longueur)) + 2))
    cles_par_image(ob.data, "bevel_factor_start", [abscisse(i - longueur) for i in images], images[0])
    cles_par_image(ob.data, "bevel_factor_end", [abscisse(i) for i in images], images[0])
    anim(ob, "hide_render", [(images[0] - 1, True, "constant"), (int(math.floor(f0)) + 1, False, "constant"),
                             (int(math.ceil(f1 + longueur)), True, "constant")])
    return {"objet": ob, "force": force_sock}


def ecran_effets(tel, lueur, lueur_bord=None, mode="fondu"):
    """Prépare l'écran d'un téléphone (telephone()) pour un plan d'effets :
    avant la capture, l'écran diffuse une lueur radiale (`lueur` au centre,
    `lueur_bord` sur les bords) ; la capture apparaît quand la prise
    'Revelation' passe de 0 à 1, en fondu ou en 'rideau' (de haut en bas, avec
    un liseré lumineux). Renvoie {"revelation", "lueur"} (prises à animer ;
    la force globale reste tel["force"])."""
    m = tel["ecran"].data.materials[0]
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    prise = b.inputs["Emission Color"]
    nd = Noeuds(nt, vider=False)
    src = prise.links[0].from_socket if prise.links else tuple(prise.default_value)
    Ws, Hs = tel["ecran_dims"]
    tc = nd.n("ShaderNodeTexCoord")
    uv = tc.outputs["UV"]
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(uv, sep.inputs[0])
    centre = nd.vmath("MULTIPLY", nd.vmath("SUBTRACT", uv, (0.5, 0.5, 0.0)), (1.0, Hs / Ws, 0.0))
    dist = nd.math("MULTIPLY", nd.vmath("LENGTH", centre), 2.0)
    fall = nd.math("POWER", nd.plage(dist, 0.0, 2.3, 1.0, 0.0), 1.8)
    bord = lueur_bord or melange(lueur, (0, 0, 0, 1), 0.75)
    mixl = nd.n("ShaderNodeMix", data_type="RGBA")
    nd._entree(mixl.inputs["Factor"], fall)
    nd._entree(mixl.inputs[6], bord)
    nd._entree(mixl.inputs[7], eclaircir(lueur, 0.35))
    v_lueur = nd.valeur(1.0)
    v_lueur.label = "Lueur"
    couleur_lueur = nd.couleur_x(mixl.outputs[2], v_lueur.outputs[0])
    rev = nd.valeur(0.0)
    rev.label = "Revelation"
    lisere = None
    if mode == "rideau":
        w = 0.14
        p = nd.math("SUBTRACT", 1.0, sep.outputs[1])                      # 0 en haut, 1 en bas
        front = nd.math("MULTIPLY", rev.outputs[0], 1.0 + w)
        fac = nd.math("DIVIDE", nd.math("SUBTRACT", front, p), w, borne=True)
        bosse = nd.math("SUBTRACT", 1.0, nd.math("ABSOLUTE", nd.math("SUBTRACT", nd.math("MULTIPLY", fac, 2.0), 1.0)))
        actif = nd.math("MULTIPLY", nd.plage(rev.outputs[0], 0.0, 0.05), nd.plage(rev.outputs[0], 1.0, 0.95))
        lisere = nd.math("MULTIPLY", nd.math("POWER", bosse, 3.0), actif)
    else:
        fac = rev.outputs[0]
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd._entree(mix.inputs["Factor"], fac)
    nd.lien(couleur_lueur, mix.inputs[6])
    nd._entree(mix.inputs[7], src)
    sortie = mix.outputs[2]
    if lisere is not None:
        sortie = nd.vmath("ADD", sortie, nd.couleur_x(eclaircir(lueur, 0.7), nd.math("MULTIPLY", lisere, 2.5)))
    nd.lien(sortie, prise)
    return {"revelation": rev.outputs[0], "lueur": v_lueur.outputs[0]}


def onde(ctx, couleur_, f0, duree=16, rayon=(0.05, 1.0), force=6.0, parent=None, position=(0, 0, 0),
         rotation=(0, 0, 0), nom="Onde", finesse=0.12, interieur=0.25):
    """Anneau lumineux qui s'élargit et s'éteint (impact, allumage d'écran).
    Disque dans le plan XY local (rotation pour l'orienter)."""
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=64, radius=1.0)
    m, nd = _materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    d = nd.vmath("LENGTH", nd.vmath("MULTIPLY", tc.outputs["Object"], (1.0, 1.0, 0.0)))
    anneau = nd.math("POWER", nd.plage(nd.math("ABSOLUTE", nd.math("SUBTRACT", d, 1.0 - finesse)),
                                       0.0, finesse, 1.0, 0.0), 2.0)
    voile = nd.math("MULTIPLY", nd.plage(d, 0.0, 1.0 - finesse, 0.0, interieur), nd.plage(d, 0.9, 1.0, 1.0, 0.0))
    fv = nd.valeur(0.0)
    fv.label = "Fondu"
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], eclaircir(couleur_, 0.3))
    nd.lien(nd.math("MULTIPLY", nd.math("ADD", anneau, voile), nd.math("MULTIPLY", fv.outputs[0], force)),
            e.inputs["Strength"])
    add = nd.n("ShaderNodeAddShader")
    tr = nd.n("ShaderNodeBsdfTransparent")
    nd.lien(e.outputs[0], add.inputs[0])
    nd.lien(tr.outputs[0], add.inputs[1])
    nd.sortie_materiau(add.outputs[0])
    m.surface_render_method = "BLENDED"
    ob = objet_mesh(nom, bm, m, parent=parent)
    ob.location = position
    ob.rotation_euler = rotation
    visible_partout(ob, ombre=False, reflets=False)
    f0 = int(f0)
    anim(ob, "scale", [(f0 - 1, (rayon[0],) * 3, "constant"), (f0, (rayon[0],) * 3, "expo_out"),
                       (f0 + duree, (rayon[1],) * 3)])
    anim(fv.outputs[0], "default_value", [(f0 - 1, 0.0, "constant"), (f0, 1.0, "quad_in"), (f0 + duree, 0.0)])
    return ob


def texte_en_maillage(contenu, fonte, taille=1.0, align="CENTER", interligne=1.0, nom="TexteM",
                      resolution=4, plan="XZ"):
    """Texte plat converti en maillage (rapide à rendre, partageable entre objets).
    plan 'XZ' : face vers -Y (convention des gabarits). Renvoie (maillage, min, max)
    dans ce plan, origine à la ligne de base du premier caractère."""
    ob = texte(contenu, fonte, taille=taille, align=align, align_y="TOP_BASELINE",
               interligne=interligne, nom=nom, resolution=resolution)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    cu = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.curves.remove(cu)
    me.name = nom
    if plan == "XZ":
        me.transform(Matrix.Rotation(math.radians(90), 4, "X"))
    xs = [v.co.x for v in me.vertices] or [0.0]
    zs = [v.co.z if plan == "XZ" else v.co.y for v in me.vertices] or [0.0]
    return me, Vector((min(xs), 0, min(zs))), Vector((max(xs), 0, max(zs)))


def contour_en_maillage(points, epaisseur, biseau=0.0, nom="Contour", plan="XZ", resolution_biseau=3):
    """Contour 2D fermé [(x, y)...] extrudé avec un biseau rond, converti en
    maillage (partageable). plan 'XZ' : face avant vers -Y."""
    cu = bpy.data.curves.new(nom, "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    b = min(biseau, epaisseur / 2 * 0.98)
    cu.extrude = max(0.0, epaisseur / 2 - b)
    cu.bevel_depth = b
    cu.bevel_resolution = resolution_biseau if b > 0 else 0
    cu.offset = -b if b > 0 else 0.0
    sp = cu.splines.new("POLY")
    sp.points.add(len(points) - 1)
    for p, (x, y) in zip(sp.points, points):
        p.co = (x, y, 0, 1)
    sp.use_cyclic_u = True
    sp.use_smooth = True
    ob = lier(bpy.data.objects.new(nom, cu))
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.curves.remove(cu)
    me.name = nom
    if plan == "XZ":
        me.transform(Matrix.Rotation(math.radians(90), 4, "X"))
    return me


def ajouter_maillage(bm, me, matrice=None, materiau_index=0):
    """Ajoute la géométrie d'un maillage à un bmesh (avec un indice de matériau)."""
    n0 = len(bm.faces)
    tmp = me.copy()
    if matrice is not None:
        tmp.transform(matrice)
    bm.from_mesh(tmp)
    bpy.data.meshes.remove(tmp)
    bm.faces.ensure_lookup_table()
    for i in range(n0, len(bm.faces)):
        bm.faces[i].material_index = materiau_index


def points_sur_faces(obs, n, rng, normale=(0, -1, 0), seuil=0.6):
    """n points tirés uniformément (en surface) sur les faces des objets dont la
    normale (monde) regarde vers `normale`. Renvoie [(point, objet)]."""
    import bisect
    nv = Vector(normale).normalized()
    tris = []
    for ob in obs:
        me = ob.data
        me.calc_loop_triangles()
        mw = ob.matrix_world
        rot = mw.to_3x3()
        for tri in me.loop_triangles:
            nw = (rot @ tri.normal).normalized()
            if nw.dot(nv) < seuil:
                continue
            a, b, c = (mw @ me.vertices[i].co for i in tri.vertices)
            aire = ((b - a).cross(c - a)).length / 2
            if aire > 1e-9:
                tris.append((aire, a, b, c, ob))
    if not tris:
        return []
    cumul, s = [], 0.0
    for t in tris:
        s += t[0]
        cumul.append(s)
    out = []
    for _ in range(n):
        k = bisect.bisect_left(cumul, rng.random() * s)
        _, a, b, c, ob = tris[min(k, len(tris) - 1)]
        r1, r2 = rng.random(), rng.random()
        if r1 + r2 > 1:
            r1, r2 = 1 - r1, 1 - r2
        out.append((a + (b - a) * r1 + (c - a) * r2, ob))
    return out


def pulsation_ecran(ctx, tel, f0, couleur_, duree=12, force=10.0, agrandissement=1.15, epaisseur=0.0035,
                    nom="Pulsation"):
    """Contour lumineux de l'écran d'un téléphone (telephone()) qui s'élargit et
    s'éteint : allumage de l'écran, impact. Plus élégant qu'un anneau rond."""
    Ws, Hs = tel["ecran_dims"]
    R = TEL["rayon"] - TEL["bord"]
    pts = [Vector((x, y, 0.0)) for x, y in rectangle_arrondi(Ws, Hs, R, 12, depart=None)]
    pts.append(pts[0].copy())
    m, nd = _materiau(nom)
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], eclaircir(couleur_, 0.25))
    fv = nd.valeur(0.0)
    fv.label = "Force"
    nd.lien(fv.outputs[0], e.inputs["Strength"])
    tr = nd.n("ShaderNodeBsdfTransparent")
    # transparente quand elle s'éteint (une émission nulle serait un tube noir)
    sh = nd.mix_shader(nd.math("MULTIPLY", fv.outputs[0], 0.6, borne=True), tr.outputs[0], e.outputs[0])
    nd.sortie_materiau(sh)
    m.surface_render_method = "BLENDED"
    ob = _courbe_poly(nom, pts, epaisseur, m)
    ob.parent = tel["corps"]
    ob.location = (0, 0, tel["z_ecran"] + 0.003)
    visible_partout(ob, ombre=False, reflets=False)
    f0 = int(f0)
    anim(ob, "scale", [(f0 - 1, (1, 1, 1), "constant"), (f0, (1, 1, 1), "expo_out"),
                       (f0 + duree, (agrandissement,) * 3)])
    anim(fv.outputs[0], "default_value", [(f0 - 1, 0.0, "constant"), (f0, force, "quad_out"),
                                          (f0 + duree, 0.0)])
    anim(ob, "hide_render", [(f0 - 2, True, "constant"), (f0 - 1, False, "constant"),
                             (f0 + duree + 1, True, "constant")])
    return ob


def parcours_camera(cles, tremble=1.0):
    """Trajet de caméra en coordonnées sphériques autour d'une cible qui peut
    changer d'une clé à l'autre (le mouvement reste courbe, jamais en ligne droite).

    cles = [(t, azimut°, élévation°, distance, cible (Vector), ease vers la clé suivante)]
    azimut 0 = caméra du côté -Y ; tremble = petit bougé de caméra à l'épaule.
    Renvoie une fonction t -> (position, cible)."""
    cles = sorted(cles, key=lambda k: k[0])

    def etat(t):
        if t <= cles[0][0]:
            k = cles[0]
            return k[1], k[2], k[3], Vector(k[4])
        for a, b in zip(cles, cles[1:]):
            if t <= b[0]:
                s = ease((t - a[0]) / max(1e-6, b[0] - a[0]), a[5])
                return (a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s,
                        a[3] + (b[3] - a[3]) * s, Vector(a[4]).lerp(Vector(b[4]), s))
        k = cles[-1]
        return k[1], k[2], k[3], Vector(k[4])

    def cam(t):
        az, el, d, cible = etat(t)
        az, el = math.radians(az), math.radians(el)
        bouge = Vector((0.006 * math.sin(2.3 * t + 1.0) + 0.003 * math.sin(5.1 * t), 0.0,
                        0.005 * math.sin(1.9 * t + 2.0) + 0.003 * math.sin(4.3 * t + 0.4))) * tremble
        pos = cible + Vector((d * math.sin(az) * math.cos(el), -d * math.cos(az) * math.cos(el),
                              d * math.sin(el))) + bouge
        return pos, cible
    return cam
