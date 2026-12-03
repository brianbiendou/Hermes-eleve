"""Gabarit bulles_echappees : des centaines de bulles de messages jaillissent
de l'écran d'un téléphone 3D et foncent vers la caméra, tournent en galaxie
autour du téléphone avec des traînées de lumière, s'assemblent en un titre 3D
chromé, puis le titre se brise et tout est aspiré en spirale dans l'écran,
qui s'allume sur la capture de l'appli.

Quatre phases (durées dans `durees`, sous-ensemble à rendre dans `phases`) :
jaillissement, galaxie, titre, aspiration. Tout est précalculé à graine fixe :
chaque image se rend seule, deux plans découpés se raccordent exactement.

Exemple de paramètres :
{"ecran": "C:/chemin/capture.png", "accent": "#B04BFF", "accent2": "#2EE6C5",
 "titre": "QUI TIENT À QUI ?", "phases": ["jaillissement", "galaxie"]}
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Quaternion, Vector  # noqa: E402

ORDRE = ["jaillissement", "galaxie", "titre", "aspiration"]

DEFAUTS = {
    "ecran": "",                    # capture (png, jpg, webp) ou vidéo de l'appli
    "couleur_coque": "#2A2530",
    "accent": "#B04BFF",            # bulles « envoyées »
    "accent2": "#2EE6C5",           # bulles « reçues », traînées
    "couleur_trainees": "",         # vide = accent2
    "titre": "QUI TIENT À QUI ?",
    "textes": ["tu dors ?", "on s'appelle ?", "t'es où ?", "tu me manques", "on se voit ?",
               "réponds…", "mdr", "ok.", "c'est qui ?", "bonne nuit", "je t'aime", "t'es fâché ?",
               "j'arrive", "toi d'abord"],
    "nombre": 300,                  # nombre de bulles
    "part_textes": 0.25,            # part des bulles qui portent un texte
    "part_points": 0.08,            # part des bulles « en train d'écrire »
    "part_titre": 0.55,             # part des bulles qui forment le titre
    "durees": {"jaillissement": 1.5, "galaxie": 3.5, "titre": 3.0, "aspiration": 3.0},
    "phases": [],                   # [] = tout ; ex. ["titre", "aspiration"]
    "duree": 11.0,                  # si écrite dans le JSON : met les durées à l'échelle
    "fond": "etoile",               # "etoile" ou "degrade"
    "couleur_haut": "#150A30",
    "couleur_bas": "#030208",
    "force_ecran": 1.15,
    "trainees": 1.0,                # multiplicateur du nombre de traînées
    "teinte_chrome": "#F1EEFF",
    "flou_mouvement": 0.6,          # obturateur (fraction d'image)
    "reflets": "PROBE",             # "PROBE" (sans fantôme du titre dans la vitre) ou "SCREEN"
    "ouverture": 2.8,               # flou de profondeur (f/)
    "bloom": 0.55,
    "vue": "Khronos PBR Neutral",
    "graine": 11,
}

H_BULLE = 0.10          # hauteur d'une bulle d'une ligne (unités Blender)
EP_BULLE = 0.024        # épaisseur


# --------------------------------------------------------------------------
# Bulles : formes, matières, maillages partagés
# --------------------------------------------------------------------------

def _bezier2(a, c, b, n=8):
    return [((1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0],
             (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1])
            for t in (i / n for i in range(n + 1))]


def contour_bulle(w, h, queue=1):
    """Bulle de message : rectangle très arrondi, petite queue en bas
    (queue=+1 à droite, -1 à gauche, 0 sans)."""
    r = h * 0.46
    n = 10
    pts = C.rectangle_arrondi(w, h, r, n_coin=n, depart=None)
    if queue == 0:
        return pts
    # le premier coin (indices 0..n) est le coin bas droit : on le remplace par la queue
    b0 = (w / 2 - 1.15 * r, -h / 2)
    pointe = (w / 2 + 0.11 * h, -h / 2 - 0.02 * h)
    b1 = (w / 2, -h / 2 + 0.62 * r)
    q = _bezier2(b0, (w / 2 - 0.2 * r, -h / 2 + 0.005 * h), pointe, 7)
    q += _bezier2(pointe, (w / 2 - 0.02 * r, -h / 2 + 0.10 * h), b1, 7)[1:]
    pts = q + pts[n + 1:]
    if queue < 0:
        pts = [(-x, y) for x, y in reversed(pts)]
    return pts


def mat_bulle(nom, coul, lueur=0.22):
    m, nd = C._materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(tc.outputs["Object"], sep.inputs[0])
    # léger dégradé vertical (plus clair en haut), comme une vraie bulle d'appli
    g = nd.plage(sep.outputs[2], -H_BULLE * 0.6, H_BULLE * 0.6)
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd._entree(mix.inputs["Factor"], g)
    nd._entree(mix.inputs[6], C.melange(coul, (0, 0, 0, 1), 0.5))
    nd._entree(mix.inputs[7], C.melange(coul, (0, 0, 0, 1), 0.08))
    b = C.principled(nd, base=mix.outputs[2], rugosite=0.32, vernis=1.0, vernis_rugosite=0.03)
    nd.lien(mix.outputs[2], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = lueur
    nd.sortie_materiau(b.outputs[0])
    return m


def luminance(c):
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


class Atelier:
    """Fabrique et partage les maillages de bulles (une forme = un maillage)."""

    def __init__(self, ctx, acc, acc2):
        self.ctx = ctx
        self.cache = {}
        self.couleurs = {1: acc, -1: acc2}
        self.mats = {1: mat_bulle("BulleA", acc), -1: mat_bulle("BulleB", acc2),
                     0: mat_bulle("BulleBlanche", C.couleur("#F3F1FA"), lueur=0.12)}
        self.mat_texte = {}
        for cote, c in ((1, acc), (-1, acc2), (0, C.couleur("#F3F1FA"))):
            fonce = luminance(c) > 0.35
            self.mat_texte[cote] = C.mat_emission("TexteBulle%d" % (cote + 1),
                                                  C.couleur("#160B24") if fonce else (1, 1, 1, 1),
                                                  0.0 if fonce else 1.05)
        self.mat_barre = {1: C.mat_emission("BarreA", C.eclaircir(acc, 0.62), 0.95),
                          -1: C.mat_emission("BarreB", C.eclaircir(acc2, 0.55), 0.95)}
        self.mat_points = C.mat_plastique("PointsEcrire", C.couleur("#6B6480"), rugosite=0.4)
        self.fonte = C.police("Montserrat-Bold.ttf", "Bold")

    def _base(self, w, h, cote, nom):
        me = C.contour_en_maillage(contour_bulle(w, h, cote if cote else -1), EP_BULLE,
                                   biseau=EP_BULLE * 0.42, nom=nom)
        bm = bmesh.new()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        return bm

    def _finir(self, bm, nom, mats):
        me = bpy.data.meshes.new(nom)
        bm.to_mesh(me)
        bm.free()
        for m in mats:
            me.materials.append(m)
        return me

    def vide(self, cote, w, lignes):
        cle = ("vide", cote, round(w, 3), lignes)
        if cle in self.cache:
            return self.cache[cle]
        h = H_BULLE * (1 if lignes == 1 else 1.5)
        nom = "Bulle%s%d_%d" % ("A" if cote > 0 else "B", int(w * 100), lignes)
        bm = self._base(w, h, cote, nom)
        rng = random.Random(int(w * 1000) + lignes * 7 + cote)
        y = -EP_BULLE / 2 - 0.0009
        hb = H_BULLE * 0.17
        for k in range(lignes):
            lb = (w - h * 0.62) * (rng.uniform(0.62, 0.95) if k == lignes - 1 else 0.96)
            zc = 0.0 if lignes == 1 else (h * 0.18 if k == 0 else -h * 0.18)
            pts = C.rectangle_arrondi(lb, hb, hb / 2, 6, depart=None)
            x0 = -(w - h * 0.62) / 2 + lb / 2
            vs = [bm.verts.new((x0 + x, y, zc + z)) for x, z in pts]
            f = bm.faces.new(vs)
            f.material_index = 1
        me = self._finir(bm, nom, [self.mats[cote], self.mat_barre[cote]])
        self.cache[cle] = (me, h)
        return me, h

    def ecrit(self, cote, txt):
        cle = ("texte", cote, txt)
        if cle in self.cache:
            return self.cache[cle]
        taille = H_BULLE * 0.47
        tm, mn, mx = C.texte_en_maillage(txt, self.fonte, taille=taille, nom="T_" + txt[:10])
        lt = mx.x - mn.x
        w = max(H_BULLE * 1.5, lt + H_BULLE * 0.78)
        nom = "BulleTxt%s_%s" % ("A" if cote > 0 else "B", txt[:10])
        bm = self._base(w, H_BULLE, cote, nom)
        dx = -(mn.x + mx.x) / 2
        dz = -taille * 0.36
        C.ajouter_maillage(bm, tm, Matrix.Translation((dx, -EP_BULLE / 2 - 0.0009, dz)), 1)
        bpy.data.meshes.remove(tm)
        me = self._finir(bm, nom, [self.mats[cote], self.mat_texte[cote]])
        self.cache[cle] = (me, H_BULLE)
        return me, H_BULLE

    def points(self):
        cle = ("points",)
        if cle in self.cache:
            return self.cache[cle]
        w, h = H_BULLE * 1.75, H_BULLE * 0.92
        bm = self._base(w, h, -1, "BulleEcrit")
        y = -EP_BULLE / 2 - 0.0012
        for k in (-1, 0, 1):
            centre = Vector((k * h * 0.30, y, 0))
            res = bmesh.ops.create_circle(bm, cap_ends=True, segments=16, radius=h * 0.105)
            for v in res["verts"]:
                v.co = Vector((v.co.x, 0, v.co.y)) + centre
            for f in {f for v in res["verts"] for f in v.link_faces}:
                f.material_index = 1
                f.normal_update()
                if f.normal.y > 0:
                    f.normal_flip()
        me = self._finir(bm, "BulleEcrit", [self.mats[0], self.mat_points])
        self.cache[cle] = (me, h)
        return me, h


# --------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    rng = random.Random(int(p["graine"]))
    acc = C.couleur(p["accent"])
    acc2 = C.couleur(p["accent2"])
    c_tr = C.couleur(p["couleur_trainees"]) if p["couleur_trainees"] else acc2
    ctx.accent = acc
    ph = C.Phases(ctx, ORDRE, DEFAUTS["durees"])
    T1 = ph.fin["jaillissement"]
    T2 = ph.fin["galaxie"]
    T3 = ph.fin["titre"]
    T4 = ph.fin["aspiration"]
    t_lum = T4 - min(0.85, 0.3 * (T4 - T3))          # l'écran s'allume
    ctx.scene.render.motion_blur_shutter = float(p["flou_mouvement"])
    # reflets en espace écran : le titre devant le téléphone y laisserait un fantôme dans la vitre
    ctx.scene.eevee.ray_tracing_method = p["reflets"]
    images = ph.images()
    temps = [ph.t(fr) for fr in images]
    f_debut = images[0]

    def utile(fa, fb):
        """Une animation entre ces images touche-t-elle la fenêtre rendue ?"""
        return fb >= images[0] and fa <= images[-1]

    C.monde(ctx, fond=p["fond"], haut=p["couleur_haut"], bas=p["couleur_bas"], accent=acc,
            accent2=acc2, nebuleuse=0.55, eclairage=0.6)

    # ---- Téléphone ----
    ecran = ctx.chemin(p["ecran"]) if p["ecran"] else None
    if ecran and not os.path.isfile(ecran):
        raise FileNotFoundError("capture d'écran introuvable : %s" % ecran)
    tel = C.telephone(ctx, ecran, p["couleur_coque"], float(p["force_ecran"]))
    rac = tel["racine"]
    W, H, D = tel["dims"]
    Ws, Hs = tel["ecran_dims"]
    z_e = tel["z_ecran"]
    fx = C.ecran_effets(tel, C.eclaircir(acc, 0.15), C.melange(acc2, (0, 0, 0, 1), 0.55))

    def rot_tel(t):
        return Euler((math.radians(4.0 + 1.5 * math.sin(0.7 * t)),
                      math.radians(1.2 * math.sin(0.5 * t + 1.0)),
                      math.radians(-11.0 + 10.0 * C.ease(t / T4, "sine_inout"))))

    def loc_tel(t):
        return Vector((0.0, 0.0, 0.012 * math.sin(1.1 * t)))

    def repere(t):
        M = rot_tel(t).to_matrix()
        c = loc_tel(t) + M @ Vector((0, -z_e - 0.004, 0))
        return c, M @ Vector((1, 0, 0)), M @ Vector((0, 0, 1)), M @ Vector((0, -1, 0))

    rac.rotation_mode = "XYZ"
    C.cles_par_image(rac, "location", [loc_tel(t) for t in temps], f_debut)
    C.cles_par_image(rac, "rotation_euler", [rot_tel(t) for t in temps], f_debut)

    # ---- Mise en page selon le format ----
    lentille = 40.0
    paysage = not ctx.portrait and ctx.ratio > 1.2
    d_jet = C.distance_pour(ctx, hauteur=H, lentille=lentille, marge=1 / 0.60)
    d_fin = C.distance_pour(ctx, hauteur=H, lentille=lentille, marge=1 / 0.64)
    if paysage:
        R_g = (Matrix.Rotation(math.radians(-12), 3, "Y") @ Matrix.Rotation(math.radians(24), 3, "X"))
    else:
        R_g = (Matrix.Rotation(math.radians(-22), 3, "Y") @ Matrix.Rotation(math.radians(58), 3, "Z")
               @ Matrix.Rotation(math.radians(90), 3, "X"))
    N_g = R_g @ Vector((0, 0, 1))
    # taille de la galaxie à l'écran (anneau moyen) -> distance de caméra
    ext = [R_g @ Vector((1.6 * math.cos(a), 1.6 * math.sin(a), 0)) for a in
           (i * math.pi / 18 for i in range(36))]
    ex = max(abs(v.x) for v in ext)
    ez = max(abs(v.z) for v in ext)
    d_gal = C.distance_pour(ctx, largeur=2 * ex * 0.95, hauteur=2 * ez * 0.95, lentille=lentille)
    d_gal = max(d_gal, d_jet * 1.5) * 1.12

    # titre : devant le téléphone, cadré par la caméra de la phase titre
    y_t = -1.0
    D_t = C.distance_pour(ctx, hauteur=H, lentille=lentille, marge=1 / (0.42 if paysage else 0.5))
    vw_t, vh_t = C.taille_visible(ctx, D_t, lentille)
    centre_titre = Vector((0.0, y_t, 0.02 * vh_t))

    # ---- Caméra (positions calculées, une clé par image) ----
    O = Vector((0, 0, 0))
    cles_cam = [
        (0.0, -9, 4, d_jet, O, "sine_inout"),
        (T1 * 0.75, -5, 5, d_jet * 1.22, O, "sine_inout"),
        (T1 + 1.25, -6, 8, d_gal, O, "sine_inout"),
        (T2 - 0.02, 22, 14, d_gal * 1.12, O, "expo_out"),
        (T2 + 0.62, 0, 3, D_t, centre_titre, "sine_inout"),
        (T3 - 0.02, -3, 2, D_t * 0.97, centre_titre, "sine_inout"),
        (T3 + 1.0, -30, 15, d_gal * 0.86, O, "sine_inout"),
        (t_lum - 0.15, -6, 4, d_fin * 1.12, O, "sine_inout"),
        (T4 + 0.3, 0, 1.5, d_fin * 0.99, O, "sine_inout"),
    ]
    cam = C.parcours_camera(cles_cam)

    camo, vise = C.camera(ctx, tuple(cam(0)[0]), tuple(cam(0)[1]), lentille, flou=float(p["ouverture"]))
    C.cles_par_image(camo, "location", [cam(t)[0] for t in temps], f_debut)
    C.cles_par_image(vise, "location", [cam(t)[1] for t in temps], f_debut)

    # ---- Titre chromé ----
    max_car = {"9:16": 10, "1:1": 14, "16:9": 26}[ctx.format]
    info, lettres = None, []
    if p["titre"].strip():
        info = C.titre_3d(ctx, p["titre"], vw_t * (0.68 if not paysage else 0.6),
                          vh_t * (0.30 if not paysage else 0.28), tuple(centre_titre),
                          teinte=p["teinte_chrome"], accent=acc, extrusion=0.16,
                          biseau=0.03, max_car=max_car, nom="Titre")
        lettres = sorted(info["lettres"], key=lambda o: o.matrix_world.translation.x)
        for lt in lettres:
            lt.visible_glossy = False

    # ---- Bulles : paramètres de chaque bulle ----
    atelier = Atelier(ctx, acc, acc2)
    N = int(p["nombre"])
    textes = [t for t in p["textes"] if t.strip()] or ["..."]
    n_titre = int(N * float(p["part_titre"])) if p["titre"].strip() else 0
    cibles = C.points_sur_faces(lettres, n_titre, random.Random(int(p["graine"]) + 5)) if n_titre else []
    n_titre = len(cibles)

    sens = 1 if N_g.dot(repere(T3)[3]) >= 0 else -1
    omega0 = 1.05

    bulles = []
    for i in range(N):
        u = rng.random()
        if u < float(p["part_points"]):
            genre = "points"
        elif u < float(p["part_points"]) + float(p["part_textes"]):
            genre = "texte"
        else:
            genre = "vide"
        cote = 1 if rng.random() < 0.5 else -1
        s = min(1.35, max(0.72, rng.lognormvariate(0.0, 0.17)))
        v = rng.random()
        if v < 0.22:
            b = rng.uniform(-0.6, -0.03)
        elif v < 0.84:
            b = rng.uniform(0.0, T1 * 0.8)
        else:
            b = rng.uniform(T1 * 0.8, T1 + 0.2)
        proche = rng.random() < 0.10
        if proche:                    # les passages au ras de la caméra commencent juste après l'image 1
            b = rng.uniform(0.06, 1.1)
        bulles.append({"genre": genre, "cote": cote, "s": s, "b": b, "proche": proche,
                       "ax": Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized(),
                       "A": rng.uniform(1.2, 3.2) * (1 if rng.random() < 0.5 else -1),
                       "ph": rng.uniform(0, 6.28), "texte": rng.choice(textes),
                       "w": rng.choice((1.55, 2.0, 2.6)) * H_BULLE,
                       "lignes": 2 if (genre == "vide" and rng.random() < 0.3) else 1})

    # bulles du titre : celles qui sont à gauche vont aux lettres de gauche
    def orbite_fn(bu):
        r, h0, th0, om = bu["r"], bu["h"], bu["th0"], bu["om"]

        def f(t):
            e = 1.0 + 0.6 * C.ease((t - (T2 - 0.25)) / 0.9, "sine_inout")
            th = th0 + om * t
            return R_g @ Vector((r * e * math.cos(th), r * e * math.sin(th), h0 * e))
        return f

    for bu in bulles:
        c, uu, vv, n = repere(bu["b"])
        S = c + uu * (rng.uniform(-0.4, 0.4) * Ws) + vv * (rng.uniform(-0.42, 0.42) * Hs) + n * 0.02
        # place sur l'anneau tirée uniformément ; le jet part vers cette place
        bu["r"] = 1.0 + 1.4 * rng.random() ** 1.2
        bu["h"] = rng.gauss(0, 0.04 + 0.03 * bu["r"])
        bu["om"] = omega0 * (1.25 / bu["r"]) ** 0.9
        bu["a"] = bu["b"] + rng.uniform(0.32, 0.52) + (0.25 if bu["proche"] else 0.0)
        t_rac = bu["a"] + 0.8
        th_place = rng.uniform(0, 2 * math.pi)
        place = R_g @ Vector((bu["r"] * math.cos(th_place), bu["r"] * math.sin(th_place), bu["h"]))
        proj = uu * place.dot(uu) + vv * place.dot(vv)
        lat = proj.normalized() if proj.length > 1e-3 else uu
        if bu["proche"]:
            d = (n + lat * rng.uniform(0.10, 0.22)).normalized()
            L = rng.uniform(1.6, 2.0)
        else:
            d = (n * rng.uniform(0.45, 0.9) + lat).normalized()
            L = min(1.8, max(0.9, proj.length * rng.uniform(0.9, 1.25)))
        tau = rng.uniform(0.24, 0.40)
        bu["S"], bu["d"], bu["L"], bu["tau"] = S, d, L, tau

        def jet(t, S=S, d=d, L=L, tau=tau, b=bu["b"]):
            if t <= b:
                return Vector(S)
            return S + d * (L * (1 - math.exp(-(t - b) / tau)))
        bu["jet"] = jet
        bu["th0"] = th_place - bu["om"] * t_rac
        bu["orbite"] = orbite_fn(bu)

    # répartition des cibles du titre
    if n_titre:
        dans_titre = rng.sample(range(N), n_titre)
        pos_t2 = {i: bulles[i]["orbite"](T2).x + rng.gauss(0, 0.25) for i in dans_titre}
        dans_titre.sort(key=lambda i: pos_t2[i])
        cibles.sort(key=lambda c: c[0].x)
        x_min = min(c[0].x for c in cibles)
        x_max = max(c[0].x for c in cibles)
        for i, (pt, lt) in zip(dans_titre, cibles):
            bu = bulles[i]
            fx_ = (pt.x - x_min) / max(1e-6, x_max - x_min)
            bu["titre"] = {"Q": pt + Vector((0, -0.035, 0)), "lettre": lt,
                           "t": T2 + 0.04 + 0.22 * fx_ + rng.uniform(0, 0.10)}
            bu["titre"]["arr"] = bu["titre"]["t"] + 0.55

    # ---- Lettres : apparition quand leurs bulles arrivent, bris au début de l'aspiration ----
    arrivees = {}
    for bu in bulles:
        if "titre" in bu:
            arrivees.setdefault(bu["titre"]["lettre"].name, []).append(bu["titre"]["arr"])
    xs = [lt.matrix_world.translation.x for lt in lettres]
    x0, x1 = (min(xs), max(xs)) if xs else (0, 1)
    t_bris = {}
    for lt in lettres:
        m = info["materiau"].copy()
        lt.data.materials[0] = m
        em = next(nd for nd in m.node_tree.nodes if nd.type == "BSDF_PRINCIPLED").inputs["Emission Strength"]
        arr = arrivees.get(lt.name) or [T2 + 0.6]
        t_app = sum(arr) / len(arr) + 0.05
        fxl = (lt.matrix_world.translation.x - x0) / max(1e-6, x1 - x0)
        tb = T3 + 0.04 + 0.14 * fxl
        t_bris[lt.name] = tb
        f_app, f_b = ph.fr(t_app), ph.fr(tb)
        rot0 = lt.rotation_euler.copy()
        C.anim(lt, "scale", [(f_app - 1, (0.0001,) * 3, "back_out"),
                             (f_app + 9, (1, 1, 1), "constant"), (f_b - 5, (1, 1, 1), "sine_out"),
                             (f_b, (1.1, 1.1, 1.1), "expo_in"), (f_b + 3, (0.0001,) * 3, "constant")])
        C.anim(lt, "rotation_euler", [(f_app - 1, (rot0.x - math.radians(70), rot0.y, rot0.z), "back_out"),
                                      (f_app + 12, rot0, "constant"), (f_b - 4, rot0, "sine_inout"),
                                      (f_b, (rot0.x, rot0.y + math.radians(6), rot0.z), "constant")])
        C.anim(em, "default_value", [(f_app - 1, 0.0, "constant"),
                                     (f_app, 6.0, "expo_out"), (f_app + 16, 0.0, "constant"),
                                     (f_b - 6, 0.0, "quad_in"), (f_b, 7.0, "constant")])

    # ---- Trajectoires complètes ----
    c_fin = []
    for i, bu in enumerate(bulles):
        tr = C.Trajet(bu["jet"]).puis(bu["a"], bu["orbite"], raccord=0.8)
        if "titre" in bu:
            ti = bu["titre"]
            Q = ti["Q"]
            tr.puis(ti["t"], lambda t, Q=Q: Vector(Q), raccord=0.55)
            tb = t_bris[ti["lettre"].name] + 0.02
            dirE = (Vector((Q.x - centre_titre.x, 0, (Q.z - centre_titre.z) * 1.4)) * 1.2
                    + Vector((rng.gauss(0, 0.25), -0.2 + rng.gauss(0, 0.15), rng.gauss(0, 0.25))))
            dirE = dirE.normalized() * rng.uniform(0.25, 0.55)

            def explo(t, Q=Q, tb=tb, dirE=dirE):
                return Q + dirE * (1 - math.exp(-max(0.0, t - tb) / 0.16))
            tr.puis(tb, explo, raccord=0.0)
            t_s = tb + 0.16
            ti["tb"] = tb
        else:
            rang = (bu["r"] - 1.0) / 1.4
            t_s = T3 - 0.45 + 0.8 * rang + rng.uniform(0, 0.25)
        t_e = min(t_s + rng.uniform(1.05, 1.55), t_lum - 0.06 - rng.uniform(0, 0.12))
        t_e = max(t_e, t_s + 0.6)
        depart = tr(t_s)
        arr = (rng.uniform(-0.3, 0.3) * Ws, rng.uniform(-0.32, 0.32) * Hs)
        spi = C.spirale_aspiration(repere, depart, t_s, t_e, tours=rng.uniform(1.0, 1.7), arrivee=arr,
                                   sens=sens)
        tr.puis(t_s, spi, raccord=0.3)
        bu["traj"], bu["ts"], bu["te"] = tr, t_s, t_e
        c_fin.append(t_e)

    # ---- Échelle et orientation ----
    def echelle(bu, t):
        s = bu["s"]
        if t < bu["b"]:
            return 0.0
        k = s * (0.25 + 0.75 * C.ease((t - bu["b"]) / 0.14, "quad_out"))
        k *= 1 - 0.2 * C.ease((t - bu["a"]) / 0.8, "sine_inout")      # un peu plus petites en orbite
        ti = bu.get("titre")
        if ti:
            if t >= ti["t"] and t < ti["tb"]:
                k *= 1 - 0.55 * C.ease((t - ti["t"]) / 0.55, "sine_inout")
                k *= 1 - C.ease((t - ti["arr"] - 0.02) / 0.16, "quad_in")
                return k
            if t >= ti["tb"]:
                k = s * 0.9 * C.ease((t - ti["tb"]) / 0.10, "quad_out")
        if t >= bu["ts"]:
            pr = (t - bu["ts"]) / max(1e-6, bu["te"] - bu["ts"])
            k *= (1 - 0.5 * C.ease(pr / 0.7, "sine_inout")) * (1 - C.ease((pr - 0.68) / 0.32, "quad_in"))
        return k if t < bu["te"] else 0.0

    def orientation(bu, t, pos, cam_pos):
        q = C.orientation_face(pos, cam_pos)
        ang = bu["A"] * math.exp(-max(0.0, t - bu["b"]) / 0.55) + 0.2 * math.sin(1.6 * t + bu["ph"])
        ti = bu.get("titre")
        if ti and t >= ti["tb"]:
            ang += bu["A"] * 0.8 * math.exp(-(t - ti["tb"]) / 0.45)
        roulis = 0.0
        if t >= bu["ts"]:
            pr = min(1.0, (t - bu["ts"]) / max(1e-6, bu["te"] - bu["ts"]))
            roulis = 5.0 * pr * pr * (1 if bu["A"] > 0 else -1)
        return q @ Quaternion(bu["ax"], ang) @ Quaternion((0, 1, 0), roulis)

    cams = [cam(t)[0] for t in temps]
    coll = bpy.data.collections.new("Bulles")
    ctx.scene.collection.children.link(coll)
    for i, bu in enumerate(bulles):
        ech = [echelle(bu, t) for t in temps]
        if max(ech) <= 1e-4:
            continue                                   # jamais visible dans la fenêtre rendue
        if bu["genre"] == "points":
            me, _ = atelier.points()
        elif bu["genre"] == "texte":
            me, _ = atelier.ecrit(bu["cote"], bu["texte"])
        else:
            me, _ = atelier.vide(bu["cote"], bu["w"], bu["lignes"])
        ob = bpy.data.objects.new("Bulle%03d" % i, me)
        coll.objects.link(ob)
        C.visible_partout(ob, ombre=False)
        ob.rotation_mode = "QUATERNION"
        pos = [bu["traj"](t) for t in temps]
        C.cles_par_image(ob, "location", pos, f_debut)
        C.cles_par_image(ob, "scale", [(max(k, 1e-4),) * 3 for k in ech], f_debut)
        qs = C.quaternions_continus([orientation(bu, t, pos[k], cams[k]) for k, t in enumerate(temps)])
        C.cles_par_image(ob, "rotation_quaternion", qs, f_debut)

    # ---- Traînées de lumière ----
    mult = float(p["trainees"])

    def position_image(bu):
        return lambda fr: bu["traj"](ph.t(fr))

    ordre = list(range(N))
    rng.shuffle(ordre)
    n_jet, n_gal, n_asp = int(40 * mult), int(90 * mult), int(70 * mult)
    k_jet = k_gal = k_asp = 0
    blanc = C.eclaircir(c_tr, 0.45)
    for i in ordre:
        bu = bulles[i]
        # tirages faits pour chaque bulle, que la traînée soit rendue ou non : un plan
        # découpé (phases) garde exactement les mêmes traînées que le rendu complet
        coul_g = c_tr if rng.random() < 0.75 else C.eclaircir(acc, 0.2)
        long_g = rng.uniform(10, 18)
        coul_a = C.eclaircir(acc if rng.random() < 0.5 else c_tr, 0.25)
        if k_jet < n_jet and -0.5 < bu["b"] < T1 * 0.9:
            fa, fb = ph.fr(bu["b"] + 0.02), ph.fr(bu["b"] + min(0.55, bu["tau"] * 1.6))
            if utile(fa, fb + 6):
                C.trainee_trajet(ctx, position_image(bu), fa, fb, blanc, longueur=5, epaisseur=0.0045,
                                 force=16, nom="SillageJet%03d" % i)
            k_jet += 1
        if k_gal < n_gal:
            fin_g = bu["titre"]["t"] if "titre" in bu else bu["ts"] - 0.05
            fa, fb = ph.fr(bu["a"] + 0.95), ph.fr(fin_g)
            if fb - fa > 12:
                if utile(fa, fb + 16):
                    C.trainee_trajet(ctx, position_image(bu), fa, fb, coul_g, longueur=long_g, epaisseur=0.004,
                                     force=13, nom="SillageGal%03d" % i)
                k_gal += 1
        if k_asp < n_asp:
            fa, fb = ph.fr(bu["ts"] + 0.12), ph.fr(bu["te"] - 0.02)
            if fb - fa > 8:
                if utile(fa, fb + 10):
                    C.trainee_trajet(ctx, position_image(bu), fa, fb, coul_a,
                                     longueur=9, epaisseur=0.0042, force=15, nom="SillageAsp%03d" % i)
                k_asp += 1

    # ---- Poussière de galaxie (3 anneaux qui tournent à leur vitesse) ----
    if True:                                   # fait partie du sujet (gardée en alpha)
        pivot = C.vide("Galaxie")
        pivot.rotation_euler = R_g.to_euler()
        palette = [C.eclaircir(acc2, 0.15), C.eclaircir(acc, 0.2), C.eclaircir(acc2, 0.6)]
        for k, (r0, r1) in enumerate(((1.0, 1.4), (1.4, 1.85), (1.85, 2.4))):
            bm = bmesh.new()
            col = bm.loops.layers.color.new("Col")
            rr = random.Random(int(p["graine"]) * 13 + k)
            for _ in range(520):
                r = rr.uniform(r0, r1)
                bras = rr.randrange(3)
                th = bras * 2 * math.pi / 3 + 2.4 * math.log(r) + rr.gauss(0, 0.32)
                c = Vector((r * math.cos(th), r * math.sin(th), rr.gauss(0, 0.035 + 0.02 * r)))
                t_ = rr.uniform(0.0025, 0.0065)
                lum = rr.uniform(0.8, 2.6)
                coul = rr.choice(palette)
                vs = [bm.verts.new(c + v * t_) for v in (Vector((1, 0, 0)), Vector((-1, 0, 0)),
                                                       Vector((0, 1, 0)), Vector((0, -1, 0)),
                                                       Vector((0, 0, 1)), Vector((0, 0, -1)))]
                for tri in ((0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4),
                            (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)):
                    f = bm.faces.new([vs[j] for j in tri])
                    for lp in f.loops:
                        lp[col] = (coul[0] * lum, coul[1] * lum, coul[2] * lum, 1.0)
            m, nd = C._materiau("Poussiere%d" % k)
            at = nd.n("ShaderNodeVertexColor", layer_name="Col")
            e = nd.n("ShaderNodeEmission")
            nd.lien(at.outputs["Color"], e.inputs["Color"])
            nd.sortie_materiau(e.outputs[0])
            ob = C.objet_mesh("PoussiereGalaxie%d" % k, bm, m, parent=pivot)
            C.visible_partout(ob, ombre=False, reflets=False)
            om = omega0 * (1.25 / ((r0 + r1) / 2)) ** 0.9

            def angle(t, om=om):
                a = om * t
                if t > T3:
                    a += 4.0 * C.ease((t - T3) / (t_lum - T3), "quad_in")
                return a

            def ech_g(t):
                e = 1.0 + 0.55 * C.ease((t - (T2 - 0.25)) / 0.9, "sine_inout")
                e *= C.ease((t - 0.6) / 1.4, "sine_out")
                e *= 1 - C.ease((t - (T3 + 0.1)) / max(0.3, t_lum - T3 - 0.3), "quad_in")
                return max(e, 1e-4)
            C.cles_par_image(ob, "rotation_euler", [(0, 0, angle(t)) for t in temps], f_debut)
            C.cles_par_image(ob, "scale", [(ech_g(t),) * 3 for t in temps], f_debut)

    # ---- Écran : éclat au jaillissement, s'éteint pour le titre, s'allume à la fin ----
    fe = float(p["force_ecran"])

    def force_ecran(t):
        if t < T1 + 0.6:
            v = 2.6 - 1.3 * C.ease(t / (T1 + 0.6), "sine_inout")
        elif t < T2:
            v = 1.3
        elif t < T3:
            v = 1.3 - 1.0 * C.ease((t - T2) / 0.5, "sine_inout")
        elif t < t_lum:
            entrees = sum(1 for c in c_fin if c <= t) / max(1, len(c_fin))
            v = 0.3 + 1.7 * entrees
        else:
            v = fe + (2.0 - fe) * math.exp(-(t - t_lum) / 0.15)
        return v
    C.cles_par_image(tel["force"], "default_value", [force_ecran(t) for t in temps], f_debut)
    C.cles_par_image(fx["revelation"], "default_value",
                     [C.ease((t - (t_lum - 0.04)) / 0.3, "sine_out") for t in temps], f_debut)

    # lumière qui sort de l'écran (éclaire les bulles proches)
    lum_e = C.lumiere("LumiereEcran", "POINT", (0, -0.45, 0), None, energie=40,
                      couleur_=C.eclaircir(acc, 0.35), taille=0.3, ombre=False, specular=0.0)
    lum_e.parent = rac
    C.cles_par_image(lum_e.data, "energy", [32 * force_ecran(t) for t in temps], f_debut)

    # pulsations du contour de l'écran à l'allumage
    C.pulsation_ecran(ctx, tel, ph.fr(t_lum), C.eclaircir(acc2, 0.2), duree=10, force=12.0,
                      agrandissement=1.12, nom="Pulsation1")
    C.pulsation_ecran(ctx, tel, ph.fr(t_lum) + 4, C.eclaircir(acc, 0.3), duree=12, force=6.0,
                      agrandissement=1.22, nom="Pulsation2")

    # ---- Reflet qui balaie le titre ----
    balai = C.lumiere("Balayage", "AREA", (-3, y_t - 2.4, 1.0), None, energie=110,
                      couleur_=(1, 1, 1, 1), taille=0.25, taille_y=6.0, ombre=False, diffuse=0.0)
    balai.rotation_euler = (math.radians(65), math.radians(-15), 0)
    fb0, fb1 = ph.fr(T2 + 0.9), ph.fr(T3 - 0.25)
    C.anim(balai.data, "energy", [(fb0 - 8, 0.0, "sine_inout"), (fb0, 110.0, "constant"),
                                  (fb1, 110.0, "sine_inout"), (fb1 + 8, 0.0)])
    C.anim(balai, "location", [(fb0, (-vw_t * 1.6, y_t - 2.4, 1.0), "sine_inout"),
                               (fb1, (vw_t * 1.6, y_t - 2.4, 1.0))])

    # ---- Lumières et décor ----
    C.eclairage_studio(ctx, centre=(0, -0.3, 0), echelle=1.1, accent=acc, accent2=acc2, force=0.9)
    if ctx.decor:
        if p["fond"] == "etoile":
            C.etoiles(ctx, nombre=2600, distance=(12, 70), accent=acc, force=4.0, ouverture=1.8)
        C.halo(ctx, (0, 3.5, 0.3), rayon=d_gal * 0.9, couleur_=acc, force=0.45, ecrasement=0.9)
        C.halo(ctx, (0.5, 3.0, -0.8), rayon=d_gal * 0.55, couleur_=acc2, force=0.2, ecrasement=0.8,
               nom="Halo2")

    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=1.1, taille=0.62, vignette=0.26)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
