"""Gabarit tops_balance : la balance de la charge mentale, sur un plan de travail de cuisine (pubs d’appli en format « top »).

Écrit pour la pub « Top 3 des choses que ton couple ne dit jamais à voix haute ». Tous les temps du JSON sont en
secondes de VIDÉO ; `plage` [t0, t1] rend seulement ce morceau (l'image 1 = t0).

Décor : cuisine en lumière du jour (carrelage métro vert sauge, joints crème, plan de travail en chêne, meubles
crème à poignées laiton, ombre d'une fenêtre à croisillons sur le mur, plante, tasse). Au centre, une balance de
Roberval à fléau en laiton (colonne, fléau, aiguille sur cadran gradué, deux plateaux suspendus). Sous chaque
plateau, un pion (les deux personnes, face à face).

- `titre_chute` : lettres 3D épaisses au liseré encre qui tombent sur le plan de travail (ouverture standard des
  tops : aplatissement, rebond, onde, poussière de farine) ; `disparition` : elles basculent vers la caméra et
  tombent du plan de travail.
- `briques` : [{texte, couleur, plateau (g|d), t (arrivée), [retour_t, retour_plateau, perdue]}] : messages
  d'organisation en briques qui tombent du ciel et s'empilent sur un plateau ; le fléau penche selon le poids
  (ressort amorti). `effondrement` : {t, ...} la pile de gauche s'écroule (physique simple, rebonds sur le plan
  de travail, chute hors du plan) ; `retour` : {t, duree} les briques reviennent s'empiler (rembobinage) sur
  `retour_plateau` (perdue = ne revient pas). Briques `entree: t` qui n'arrivent qu'au retour.
- `oscillation` [[t0, t1, amplitude]] : la pile de gauche tangue.
- `pions` : [{id, x, couleur}] ; `telephone` : {t, ecran, position} il tombe et rebondit sur le plan de travail.
- `personnages` (remplace les pions) : les personnages signature de salle_personnages (mêmes champs : id, position
  [x, y], regarde, couleur, coiffure, cheveux, taille) debout sur le plan de travail ; `etats` [{id, t, etat}]
  (neutre, tape, impatient, calme, surpris, acquiesce, fier), `envois` / `receptions` [{id, t}] (le téléphone part
  en avant / vibre), `regard_telephone` t (ils regardent le téléphone de fin à partir de t). Les briques qui
  s'effondrent les contournent (obstacles).
- `camera` : [{t, az, el, d, cible, lentille, ease}] ; `secousses` [[t, amplitude]] ; `mise_au_point` [x, y, z].

Écrit <nom>_ancres.json : position à l'écran des deux plateaux, du sommet des piles, des pions (ou du haut de la
tête de chaque personnage, clé pion_<id>, avec menton_<id> et pieds_<id>) et du téléphone.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import salle_personnages as SP  # noqa: E402
import salle_scenes as SS  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Quaternion, Vector  # noqa: E402

ENCRE = "#241019"
DEFAUTS = {
    "duree": 36.6, "plage": None, "graine": 9, "echantillons": 32, "vue": "AgX", "look": "AgX - Medium High Contrast",
    "exposition": 0.0, "accent": "#2E8B84", "flou": 4.0, "tremble": 0.5,
    "balance": {"x": 0.0, "y": 0.4, "hauteur": 2.15, "bras": 1.25, "suspente": 1.05, "rayon_plateau": 0.56,
                "gain": 2.2, "max": 19.0},
    "briques": [], "effondrement": None, "retour": None, "oscillation": [],
    "pions": [{"id": "g", "x": -1.25, "couleur": "#2E8B84"}, {"id": "d", "x": 1.25, "couleur": "#E0784A"}],
    "titre_chute": None, "telephone": None,
    "personnages": [], "etats": [], "envois": [], "receptions": [], "regard_telephone": None,
    "battement": {"t0": 0.1323, "periode": 0.572993}, "mise_au_point": None,
    "camera": [{"t": 0, "az": 0, "el": 6, "d": 7.6, "cible": [0, 0.4, 1.7], "lentille": 35}],
    "secousses": [],
}
BW, BD, BH = 1.15, 0.36, 0.24         # brique : largeur (x), profondeur (y), hauteur (z)
BORD_Y = -2.5                        # bord avant du plan de travail
Z_SOL_BAS = -1.25                    # sol de la cuisine


def courbe(cles, t, defaut=0.0):
    if not cles:
        return defaut
    ks = sorted(cles, key=lambda k: float(k[0]))
    if t <= ks[0][0]:
        return float(ks[0][1])
    for a, b in zip(ks, ks[1:]):
        if t <= b[0]:
            s = C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), a[2] if len(a) > 2 else "sine_inout")
            return float(a[1]) + (float(b[1]) - float(a[1])) * s
    return float(ks[-1][1])


def revolution(nom, profil, mat, segments=64, parent=None):
    bm = bmesh.new()
    SP.bm_revolution(bm, profil, segments)
    ob = C.objet_mesh(nom, bm, mat, parent=parent, lisse=True)
    return ob


def chute_libre(p0, v0, q0, w0, t0, temps, graine, demi=BH / 2, obstacles=()):
    """Brique lancée à t0 : gravité, rebonds sur le plan de travail (ou sur le sol s'il est dépassé), puis à plat.
    `obstacles` [(x, y, rayon, hauteur)] : cylindres (les personnages) dont la brique est repoussée."""
    rng = random.Random(graine)
    lacet = rng.uniform(-0.6, 0.6)
    dt = 1.0 / 240.0
    p, v, q, w = Vector(p0), Vector(v0), Quaternion(q0), Vector(w0)
    t = t0
    repos = None
    out_p, out_q = [], []
    for tv in temps:
        if tv <= t0:
            out_p.append(Vector(p0))
            out_q.append(Quaternion(q0))
            continue
        while t < tv:
            t += dt
            if repos is None:
                v.z -= 9.8 * dt
                p += v * dt
                if w.length > 1e-6:
                    q = Quaternion(w.normalized(), w.length * dt) @ q
                zf = (0.0 if p.y > BORD_Y else Z_SOL_BAS) + demi
                if p.z < zf and v.z < 0:
                    p.z = zf
                    if abs(v.z) < 1.0:
                        repos = (Vector(p), Quaternion(q), t)
                        v = Vector((v.x, v.y, 0.0)) * 0.5
                    else:
                        v = Vector((v.x * 0.6, v.y * 0.6, -v.z * 0.3))
                        w *= 0.5
            else:
                v *= max(0.0, 1.0 - 7.0 * dt)
                p += Vector((v.x, v.y, 0.0)) * dt
            for ox, oy, orr, oh in obstacles:
                dx_, dy_ = p.x - ox, p.y - oy
                dist = math.hypot(dx_, dy_)
                if dist < orr and p.z < oh:
                    nx_, ny_ = (dx_ / dist, dy_ / dist) if dist > 1e-6 else (-1.0, 0.0)
                    p.x, p.y = ox + nx_ * orr, oy + ny_ * orr
                    vn = v.x * nx_ + v.y * ny_
                    if vn < 0:
                        v.x -= 1.6 * vn * nx_
                        v.y -= 1.6 * vn * ny_
        if repos is not None:
            k = C.ease(min(1.0, (tv - repos[2]) / 0.2), "quad_out")
            qp = Quaternion((0, 0, 1), lacet)
            if qp.dot(repos[1]) < 0:
                qp.negate()
            out_q.append(repos[1].slerp(qp, k))
        else:
            out_q.append(Quaternion(q))
        out_p.append(Vector(p))
    return out_p, C.quaternions_continus(out_q)


def construire(ctx):
    p = ctx.p
    fps = ctx.fps
    rng = random.Random(int(p.get("graine", 9)))
    pl = p.get("plage") or [0.0, float(p["duree"])]
    T0, T1 = float(pl[0]), float(pl[1])
    n = max(2, int(round((T1 - T0) * fps)))
    ctx.n = n
    ctx.scene.frame_end = n
    # la simulation tourne toujours depuis 0 (un morceau rendu ressemble au rendu complet)
    t_sim = [k / fps for k in range(int(round(T1 * fps)) + 2)]
    k0 = int(round(T0 * fps))
    temps = t_sim[k0:k0 + n]
    F = lambda t: 1 + int(round((t - T0) * fps))          # noqa: E731
    LARG, HAUT = C.FORMATS[ctx.format]
    encre = C.couleur(ENCRE)

    # ---------------- monde, cuisine ----------------
    C.monde(ctx, fond="degrade", haut="#F2E8DA", bas="#E6D7C2", nebuleuse=0.0, reflets=0.9, eclairage=0.38,
            accent=C.couleur("#FFD9A8"), accent2=C.couleur("#BFD8D2"))
    # plan de travail en chêne
    m_bois, nd = C._materiau("Chene")
    tc = nd.n("ShaderNodeTexCoord")
    wv = nd.n("ShaderNodeTexWave", wave_type="BANDS", bands_direction="Y")
    wv.inputs["Scale"].default_value = 1.4
    wv.inputs["Distortion"].default_value = 2.5
    wv.inputs["Detail"].default_value = 3.0
    nd.lien(nd.vmath("MULTIPLY", tc.outputs["Object"], (0.12, 1.0, 1.0)), wv.inputs["Vector"])
    mx = nd.n("ShaderNodeMix", data_type="RGBA")
    nd.lien(nd.plage(wv.outputs["Fac"], 0.2, 0.9), mx.inputs["Factor"])
    nd._entree(mx.inputs[6], C.couleur("#D6AE7E"))
    nd._entree(mx.inputs[7], C.couleur("#C49467"))
    b = C.principled(nd, base=mx.outputs[2], rugosite=0.38, vernis=0.35)
    nd.sortie_materiau(b.outputs[0])
    plan = C.boite_arrondie("PlanTravail", (14.0, 4.9, 0.12), 0.015, m_bois, position=(0, (BORD_Y + 2.4) / 2, -0.06))
    m_creme = C.mat_plastique("MeubleCreme", C.couleur("#EFE5D6"), rugosite=0.45, vernis=0.2)
    m_laiton = C.mat_metal("Laiton", C.couleur("#D9A94E"), rugosite=0.18)
    C.boite_arrondie("Meubles", (14.0, 0.6, 1.1), 0.01, m_creme, position=(0, BORD_Y + 0.35, -0.67))
    for i in range(-6, 7):
        x = i * 1.15
        C.boite_arrondie("Porte%d" % i, (1.08, 0.04, 1.0), 0.02, m_creme, position=(x, BORD_Y + 0.04, -0.66))
        C.boite_arrondie("Poignee%d" % i, (0.34, 0.04, 0.035), 0.015, m_laiton, position=(x, BORD_Y + 0.0, -0.24))
    m_sol = C.mat_plastique("SolCuisine", C.couleur("#B98C6A"), rugosite=0.55)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=14.0)
    ob = C.objet_mesh("Sol", bm, m_sol)
    ob.location = (0, -6, Z_SOL_BAS)
    # mur de carrelage métro sauge (joints crème derrière)
    YM = 2.4
    m_joint = C.mat_plastique("Joint", C.couleur("#ECE6D8"), rugosite=0.8)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.radians(90), 4, "X") @ Matrix.Diagonal((28, 16, 1, 1)),
                        verts=bm.verts[:])
    ob = C.objet_mesh("Joints", bm, m_joint)
    ob.location = (0, YM + 0.02, 3.9)
    m_car, nd = C._materiau("Carreau")
    at = nd.n("ShaderNodeVertexColor", layer_name="Col")
    b = C.principled(nd, base=at.outputs["Color"], rugosite=0.18, vernis=0.6, vernis_rugosite=0.06)
    nd.sortie_materiau(b.outputs[0])
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")
    tw, th_, gap, ep = 0.30, 0.15, 0.012, 0.035
    base_c = C.couleur("#9FBDA0")
    rt = random.Random(3)
    for r in range(int(8.0 / (th_ + gap))):
        z0 = r * (th_ + gap)
        dec = 0.0 if r % 2 == 0 else (tw + gap) / 2
        nb = int(14.0 / (tw + gap)) + 2
        for c in range(nb):
            x0 = -7.0 + c * (tw + gap) - dec
            k = rt.uniform(-0.06, 0.06)
            cc = tuple(max(0.0, base_c[i] * (1 + k + (0.04 if i == 1 else 0) * rt.uniform(-1, 1))) for i in range(3)) + (1.0,)
            bv = bmesh.ops.create_cube(bm, size=1.0)["verts"]
            for v in bv:
                v.co = Vector((x0 + tw / 2 + v.co.x * tw, YM - ep / 2 + v.co.y * ep, z0 + th_ / 2 + v.co.z * th_))
            for f in {f for v in bv for f in v.link_faces}:
                for lp in f.loops:
                    lp[col] = cc
    car = C.objet_mesh("Carrelage", bm, m_car)
    mb = car.modifiers.new("Biseau", "BEVEL")
    mb.width = 0.008
    mb.segments = 2
    # accessoires : plante, tasse, planche
    m_terre = C.mat_plastique("TerreCuite", C.couleur("#C8653F"), rugosite=0.7)
    revolution("Pot", [(0.0, 0.0), (0.2, 0.0), (0.25, 0.36), (0.27, 0.4), (0.0, 0.4)], m_terre).location = (2.75, 1.7, 0)
    m_feuille = C.mat_plastique("Feuille", C.couleur("#4E8B4A"), rugosite=0.5, vernis=0.3)
    rf = random.Random(5)
    for i in range(16):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=1.0)
        f_ = C.objet_mesh("Feuille%d" % i, bm, m_feuille, lisse=True)
        a = rf.uniform(0, 2 * math.pi)
        r_ = rf.uniform(0.0, 0.22)
        f_.location = (2.75 + r_ * math.cos(a), 1.7 + r_ * math.sin(a), 0.5 + rf.uniform(0, 0.55))
        f_.scale = (0.13, 0.05, 0.2)
        f_.rotation_euler = (rf.uniform(-0.6, 0.6), rf.uniform(-0.6, 0.6), a)
    m_tasse = C.mat_plastique("Tasse", C.couleur("#F6F1EA"), rugosite=0.15, vernis=0.8)
    revolution("Tasse", [(0.0, 0.0), (0.15, 0.0), (0.16, 0.3), (0.13, 0.3), (0.13, 0.03), (0.0, 0.03)], m_tasse).location = (-2.7, 1.3, 0)
    C.boite_arrondie("Planche", (0.9, 0.06, 1.25), 0.04, m_bois, position=(-1.95, YM - 0.12, 0.62)).rotation_euler = (math.radians(-8), 0, 0)

    # ---------------- la balance ----------------
    bal = p["balance"]
    BX, BY, BHt, L, SUS, RP = bal["x"], bal["y"], bal["hauteur"], bal["bras"], bal["suspente"], bal["rayon_plateau"]
    revolution("Socle", [(0.0, 0.0), (0.5, 0.0), (0.5, 0.05), (0.42, 0.1), (0.2, 0.14), (0.08, 0.2), (0.0, 0.2)],
               m_laiton).location = (BX, BY, 0)
    C.cylindre("Colonne", 0.055, BHt - 0.15, m_laiton, segments=32, position=(BX, BY, 0.15 + (BHt - 0.15) / 2 - 0.05))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=0.09)
    C.objet_mesh("Pommeau", bm, m_laiton, lisse=True).location = (BX, BY, BHt + 0.12)
    # cadran de l'aiguille (arc gradué crème)
    m_cad = C.mat_plastique("CadranB", C.couleur("#FBF4E6"), rugosite=0.4)
    m_enc = C.mat_plastique("EncreB", encre, rugosite=0.5)
    pts = [(0.0, 0.0)] + [(0.42 * math.sin(math.radians(a)), -0.42 * math.cos(math.radians(a))) for a in range(-32, 33, 4)]
    me = C.contour_en_maillage(pts, 0.02, 0.0, "CadranArc")
    ob = bpy.data.objects.new("CadranArc", me)
    C.lier(ob)
    me.materials.append(m_cad)
    ob.location = (BX, BY - 0.07, BHt)
    bm = bmesh.new()
    for a in range(-30, 31, 6):
        ra = math.radians(a)
        d = Vector((math.sin(ra), 0, -math.cos(ra)))
        tt = Vector((math.cos(ra), 0, math.sin(ra)))
        lg = 0.07 if a % 30 == 0 else 0.04
        c0, c1 = d * (0.40 - lg), d * 0.40
        vs = [bm.verts.new(Vector((q.x, -0.012, q.z))) for q in (c0 - tt * 0.008, c1 - tt * 0.008, c1 + tt * 0.008, c0 + tt * 0.008)]
        bm.faces.new(vs)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    C.objet_mesh("CadranTraits", bm, m_enc).location = (BX, BY - 0.07, BHt)
    pivot = C.vide("Fleau", (BX, BY, BHt))
    C.boite_arrondie("FleauBarre", (2 * L + 0.1, 0.07, 0.07), 0.025, m_laiton, parent=pivot)
    C.boite_arrondie("FleauAiguille", (0.025, 0.02, 0.36), 0.008, C.mat_plastique("AigB", C.couleur("#C8102E"), 0.3),
                     parent=pivot, position=(0, -0.11, -0.2))
    for sx in (-1, 1):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=8, radius=0.06)
        C.objet_mesh("Bout%d" % sx, bm, m_laiton, parent=pivot, lisse=True).location = (sx * (L + 0.05), 0, 0)
    C.cylindre("Axe", 0.035, 0.24, m_laiton, parent=pivot).rotation_euler = (math.radians(90), 0, 0)
    # plateaux suspendus (coupelle + 3 tiges + crochet), toujours horizontaux
    plateaux = {}
    for cote, sx in (("g", -1), ("d", 1)):
        rac = C.vide("Plateau_" + cote)
        revolution("Coupelle_" + cote, [(0.0, 0.0), (RP * 0.92, 0.0), (RP, 0.06), (RP + 0.015, 0.075), (RP - 0.02, 0.075),
                                        (RP * 0.9, 0.025), (0.0, 0.025)], m_laiton, parent=rac)
        for j in range(3):
            a = 2 * math.pi * j / 3 + math.pi / 2
            pa = Vector((RP * 0.93 * math.cos(a), RP * 0.93 * math.sin(a), 0.07))
            pb = Vector((0, 0, SUS - 0.05))
            d = pb - pa
            cyl = C.cylindre("Tige_%s%d" % (cote, j), 0.008, d.length, m_laiton, segments=8, parent=rac)
            cyl.location = (pa + pb) / 2
            cyl.rotation_mode = "QUATERNION"
            cyl.rotation_quaternion = d.to_track_quat("Z", "Y")
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.035)
        C.objet_mesh("Crochet_" + cote, bm, m_laiton, parent=rac, lisse=True).location = (0, 0, SUS - 0.03)
        plateaux[cote] = (rac, sx)

    # ---------------- personnages signature (salle_personnages) ----------------
    persos = []
    if p.get("personnages"):
        p_sp = dict(SP.DEFAUTS)
        bt = p.get("battement") or {}
        b_t0, b_per = float(bt.get("t0", 0.0)), max(0.05, float(bt.get("periode", 0.5)))

        def battement(v):
            x = (v - b_t0) / b_per
            k = math.floor(x)
            return x - k, int(k)
        persos = [SP.Personnage(ctx, spec, i, p_sp, int(p.get("graine", 9))) for i, spec in enumerate(p["personnages"])]
        for pe in persos:
            pe.beat = battement
            pe.v_de = lambda s: s
            autres = [q for q in persos if q is not pe]
            if autres:
                q = min(autres, key=lambda q: math.hypot(q.x - pe.x, q.y - pe.y))
                yd = math.atan2(q.x - pe.x, -(q.y - pe.y))
                rel = (yd - pe.yaw0 + math.pi) % (2 * math.pi) - math.pi
                pe.detour = -1.0 if rel > 0 else 1.0
            pe.definir_etats([(float(e_["t"]), e_.get("etat", "neutre")) for e_ in (p.get("etats") or [])
                              if str(e_.get("id")) == pe.id])
            pe.envois = sorted(float(e_["t"]) for e_ in (p.get("envois") or []) if str(e_.get("id")) == pe.id)
            pe.receptions = sorted(float(e_["t"]) for e_ in (p.get("receptions") or []) if str(e_.get("id")) == pe.id)
        mc = SP.mats_communs_personnages(ENCRE)
        for pe in persos:
            pe.construire(mc)
    obstacles = [(pe.x, pe.y, 0.24 * pe.T + 0.42, (SP.HAUT_TETE + 0.15) * pe.T) for pe in persos]

    # ---------------- pions (les deux personnes) ----------------
    pions = {}
    m_oeil = C.mat_plastique("OeilPion", C.couleur("#160A10"), rugosite=0.3)
    for pi_ in ([] if persos else p.get("pions", [])):
        mp = C.mat_plastique("Pion_" + pi_["id"], C.couleur(pi_["couleur"]), rugosite=0.25, vernis=0.7)
        rac = C.vide("Pion_" + pi_["id"], (pi_["x"], -0.7, 0))
        revolution("PionCorps_" + pi_["id"], [(0.0, 0.0), (0.21, 0.0), (0.21, 0.04), (0.15, 0.1), (0.1, 0.3), (0.13, 0.36),
                                              (0.09, 0.4), (0.0, 0.4)], mp, parent=rac)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=0.12)
        C.objet_mesh("PionTete_" + pi_["id"], bm, mp, parent=rac, lisse=True).location = (0, 0, 0.5)
        sens = 1 if pi_["x"] < 0 else -1
        for e in (-1, 1):
            bm = bmesh.new()
            bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.018)
            a = math.radians(-90 + sens * 38) + e * 0.32
            C.objet_mesh("Oeil_%s%d" % (pi_["id"], e), bm, m_oeil, parent=rac, lisse=True).location = (
                0.112 * math.cos(a) * 1.0, 0.112 * math.sin(a), 0.53)
        pions[pi_["id"]] = rac

    # ---------------- briques : temps d'arrivée, effondrement, retour ----------------
    br = p.get("briques", [])
    ef = p.get("effondrement") or {}
    t_ef = float(ef.get("t", 1e9))
    rt_ = p.get("retour") or {}
    t_ret, d_ret = float(rt_.get("t", 1e9)), float(rt_.get("duree", 0.9))
    gain, amax = float(bal["gain"]), float(bal["max"])
    # empilement : ordre d'arrivée par plateau, avant l'effondrement puis après le retour
    piles_av = {"g": [], "d": []}
    for i, d in enumerate(br):
        if d.get("entree") is None:
            piles_av[d["plateau"]].append(i)
    for c in piles_av:
        piles_av[c].sort(key=lambda i: float(br[i]["t"]))
    piles_ap = {"g": [], "d": []}
    for i, d in enumerate(br):
        if d.get("perdue"):
            continue
        cote = d.get("retour_plateau", d.get("plateau"))
        piles_ap[cote].append(i)
    for c in piles_ap:
        piles_ap[c].sort(key=lambda i: (br[i].get("entree") is not None, float(br[i].get("t", 0))))

    def t_arrivee_retour(i):
        d = br[i]
        if d.get("entree") is not None:
            return float(d["entree"])
        cote = d.get("retour_plateau", d.get("plateau"))
        rang = piles_ap[cote].index(i)
        return t_ret + 0.07 * rang + d_ret

    def poids(t):
        g = dd = 0
        for i, d in enumerate(br):
            if t < t_ef:
                if d.get("entree") is None and t >= float(d["t"]):
                    if d["plateau"] == "g":
                        g += 1
                    else:
                        dd += 1
            elif t >= t_ret:
                if not d.get("perdue") and t >= t_arrivee_retour(i):
                    if d.get("retour_plateau", d.get("plateau")) == "g":
                        g += 1
                    else:
                        dd += 1
        return g, dd
    # fléau : ressort amorti vers l'angle d'équilibre, coups à chaque arrivée
    w0, zeta = 2 * math.pi * 1.25, 0.32
    th, vth = 0.0, 0.0
    angles = []
    chocs = sorted([float(d["t"]) for d in br if d.get("entree") is None] + [t_arrivee_retour(i) for i in range(len(br))
                                                                                 if not br[i].get("perdue") and t_ret < 1e8])
    ichoc = 0
    dt = 1.0 / fps
    for t in t_sim:
        g, dd = poids(t)
        cible = max(-amax, min(amax, gain * (g - dd)))           # > 0 : le côté gauche descend
        while ichoc < len(chocs) and chocs[ichoc] <= t:
            vth += 28.0
            ichoc += 1
        for _ in range(4):
            acc = -w0 * w0 * (th - cible) - 2 * zeta * w0 * vth
            vth += acc * dt / 4
            th += vth * dt / 4
        angles.append(th)

    def tip(k, sx):
        a = math.radians(angles[k])
        # angle > 0 : le bout gauche (sx = -1) descend
        return Vector((BX + sx * L * math.cos(a), BY, BHt + sx * L * math.sin(a)))
    C.cles_par_image(pivot, "rotation_euler", [Euler((0, -math.radians(angles[k0 + j]), 0)) for j in range(n)], 1)
    for cote, (rac, sx) in plateaux.items():
        C.cles_par_image(rac, "location", [tip(k0 + j, sx) - Vector((0, 0, SUS)) for j in range(n)], 1)

    def plateau_pos(k, cote):
        return tip(k, plateaux[cote][1]) - Vector((0, 0, SUS - 0.025))
    osc = p.get("oscillation", [])

    def tangage(t, rang):
        s = 0.0
        for a0, a1, amp in osc:
            if a0 <= t <= a1 + 0.3:
                env = min(1.0, (t - a0) / max(1e-6, a1 - a0))
                s += amp * env * (rang / 10.0) ** 1.6 * math.sin(2 * math.pi * 1.9 * (t - a0))
        return s

    # matières et maillages des briques
    f_txt = C.police("Inter_800ExtraBold.ttf", "ExtraBold")
    ancres_piles = {"g": [], "d": []}
    pos_briques = {}
    for i, d in enumerate(br):
        mb_ = C.mat_plastique("Brique%dM" % i, C.couleur(d.get("couleur", "#E6E0FB")), rugosite=0.35, vernis=0.4)
        bm = bmesh.new()
        bv = bmesh.ops.create_cube(bm, size=1.0)["verts"]
        for v in bv:
            v.co = Vector((v.co.x * BW, v.co.y * BD, v.co.z * BH))
        me = bpy.data.meshes.new("Brique%d" % i)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(mb_)
        ob = bpy.data.objects.new("Brique%d" % i, me)
        C.lier(ob)
        mod = ob.modifiers.new("Biseau", "BEVEL")
        mod.width = 0.045
        mod.segments = 4
        me.shade_smooth()
        mt, mn, mxv = C.texte_en_maillage(d["texte"], f_txt, taille=0.105, nom="BriqueTxt%d" % i)
        larg = mxv.x - mn.x
        k_ = min(1.0, (BW - 0.12) / max(1e-3, larg))
        mt.transform(Matrix.Translation((-(mn.x + mxv.x) / 2, 0, -(mn.z + mxv.z) / 2)))
        mt.transform(Matrix.Diagonal((k_, 1, k_, 1)))
        mt.materials.append(m_enc)
        ot = bpy.data.objects.new("BriqueTxt%d" % i, mt)
        C.lier(ot)
        ot.parent = ob
        ot.location = (0, -BD / 2 - 0.004, 0)
        # trajectoire
        rb = random.Random(100 + i)
        dx0, yaw0 = rb.uniform(-0.05, 0.05), rb.uniform(-0.08, 0.08)
        locs, rots = [], []
        if d.get("entree") is None:
            t_a = float(d["t"])
            rang_av = piles_av[d["plateau"]].index(i)
        cote_ap = d.get("retour_plateau", d.get("plateau"))
        rang_ap = piles_ap[cote_ap].index(i) if i in piles_ap[cote_ap] else None
        dx1, yaw1 = rb.uniform(-0.03, 0.03), rb.uniform(-0.05, 0.05)

        def pile(k, cote, rang, dx, yaw, t):
            P_ = plateau_pos(k, cote) + Vector((dx + tangage(t, rang) if cote == "g" else dx, 0, BH / 2 + rang * BH * 0.98))
            return P_, Quaternion((0, 0, 1), yaw + 0.04 * tangage(t, rang))
        # 1) avant l'effondrement (ou pas encore entrée)
        sim_p = sim_q = None
        if d.get("entree") is None:
            k_ef = min(len(t_sim) - 1, int(round(t_ef * fps)))
            if t_ef < 1e8:
                P_ef, Q_ef = pile(k_ef, d["plateau"], rang_av, dx0, yaw0, t_ef)
                rr = random.Random(200 + i)
                h_rel = rang_av / max(1, len(piles_av[d["plateau"]]) - 1)
                vel = Vector((-0.5 - 1.6 * h_rel + rr.uniform(-0.4, 0.4), -(0.6 + 3.2 * h_rel) + rr.uniform(-0.5, 0.3),
                              0.4 + 1.6 * h_rel + rr.uniform(-0.2, 0.4)))
                if d.get("vers_camera"):
                    vel = Vector((rr.uniform(-0.6, 0.6), -7.5, 2.6))
                om = Vector((rr.uniform(-6, 6), rr.uniform(-6, 6), rr.uniform(-4, 4)))
                sim_p, sim_q = chute_libre(P_ef, vel, Q_ef, om, t_ef, t_sim, 300 + i, obstacles=obstacles)
        for k, t in enumerate(t_sim):
            if d.get("entree") is not None and (t < t_ret or rang_ap is None):
                locs.append(Vector((BX + 6.0, BY, 6.0)))
                rots.append(Quaternion())
                continue
            if t < t_ef and d.get("entree") is None:
                P_, Q_ = pile(k, d["plateau"], rang_av, dx0, yaw0, t)
                u = (t - (t_a - 0.42)) / 0.42
                if u < 0:
                    P_ = P_ + Vector((0, 0, 7.0))
                elif u < 1:
                    P_ = P_ + Vector((0, 0, 7.0 * (1 - C.ease(u, "quad_in"))))
                locs.append(P_)
                rots.append(Q_)
                continue
            if t < t_ret or rang_ap is None:
                if sim_p is not None:
                    locs.append(sim_p[k])
                    rots.append(sim_q[k])
                else:
                    locs.append(Vector((BX + 6.0, BY, 6.0)))
                    rots.append(Quaternion())
                continue
            # 3) retour (rembobinage) ou entrée tardive
            t_arr = t_arrivee_retour(i)
            Pf, Qf = pile(k, cote_ap, rang_ap, dx1, yaw1, t)
            if d.get("entree") is not None:
                u = (t - (t_arr - 0.42)) / 0.42
                if u < 0:
                    locs.append(Pf + Vector((0, 0, 7.0)))
                elif u < 1:
                    locs.append(Pf + Vector((0, 0, 7.0 * (1 - C.ease(u, "quad_in")))))
                else:
                    locs.append(Pf)
                rots.append(Qf)
                continue
            k_r = min(len(t_sim) - 1, int(round(t_ret * fps)))
            P0, Q0 = sim_p[k_r], sim_q[k_r]
            u = (t - (t_arr - d_ret)) / d_ret
            if u <= 0:
                locs.append(P0)
                rots.append(Q0)
            elif u < 1:
                s = C.ease(u, "quart_inout") if False else C.ease(u, "cubic_inout")
                haut_ = Vector((0, 0, 1.4 * math.sin(math.pi * s)))
                locs.append(P0.lerp(Pf, s) + haut_)
                q = Quaternion(Q0)
                if q.dot(Qf) < 0:
                    q.negate()
                rots.append(q.slerp(Qf, s) @ Quaternion((1, 0, 0), 2 * math.pi * s * (1 if i % 2 else -1)))
            else:
                locs.append(Pf)
                rots.append(Qf)
        ob.rotation_mode = "QUATERNION"
        C.cles_par_image(ob, "location", locs[k0:k0 + n], 1)
        C.cles_par_image(ob, "rotation_quaternion", C.quaternions_continus(rots[k0:k0 + n]), 1)
        pos_briques[i] = locs

    # ---------------- titre qui tombe (ouverture standard des tops) ----------------
    tcf = p.get("titre_chute")
    if tcf:
        m_ct = SS.mat_encre_contour("Encre3D")
        y_l = float(tcf.get("y", -1.4))
        t_cache = float(tcf.get("disparition", 1e9))
        m_far = C.mat_plastique("Farine", C.couleur("#FBF6EC"), rugosite=1.0)
        for i, d in enumerate(tcf["lettres"]):
            nom = "Lettre%d" % i
            me, w, h = SS.maillage_texte_3d(d["texte"], C.police(tcf.get("police", "Inter_900Black.ttf"), "Black"),
                                            float(d["hauteur"]), float(d.get("epaisseur", 0.3)), nom)
            me.materials.append(SP.mat_mat(nom + "M", C.couleur(d["couleur"]), rugosite=0.38, speculaire=0.5,
                                           emission=0.04, vernis=0.5))
            me.materials.append(m_ct)
            rac = C.vide(nom)
            ob = bpy.data.objects.new(nom + "Corps", me)
            C.lier(ob)
            ob.parent = rac
            ob.location = (0, 0, -h / 2)
            mod = ob.modifiers.new("Contour", "SOLIDIFY")
            mod.thickness = 0.034
            mod.offset = 1.0
            mod.use_flip_normals = True
            mod.use_rim = False
            mod.material_offset = 1
            mod.use_even_offset = True
            x, ti = float(d["x"]), float(d["t"])
            r0, r1 = float(d.get("rot0", -25)), float(d.get("rot1", -4))
            piste = SS.Piste([
                {"t": ti - 0.7, "pos": [x, y_l, 6.5], "rot": [0, 0, r0], "ech": 1.0, "ease": "quad_in"},
                {"t": ti, "pos": [x, y_l, 0.0], "rot": [0, 0, r1], "ech": [1.24, 1.0, 0.7], "ease": "quad_out"},
                {"t": ti + 0.12, "pos": [x, y_l, 0.13], "ech": [0.93, 1.0, 1.08], "ease": "quad_in"},
                {"t": ti + 0.24, "pos": [x, y_l, 0.0], "ech": [1.04, 1.0, 0.96], "ease": "sine_inout"},
                {"t": ti + 0.36, "pos": [x, y_l, 0.0], "ech": 1.0}])
            locs, rots, scs = [], [], []
            for t in temps:
                P_, rr, ss = piste(t)
                u = (t - t_cache - 0.07 * i) / 0.55
                c_ = P_ + Vector((0, 0, h / 2))
                e_ = Euler((rr.x, rr.y, rr.z))
                if u > 0:
                    s = C.ease(min(1.0, u), "quad_in")
                    # bascule vers la caméra puis tombe du plan de travail
                    e_ = Euler((rr.x + math.radians(100) * s, rr.y, rr.z))
                    c_ = c_ + Vector((0, -1.6 * s, -h / 2 * s - 2.2 * max(0.0, s - 0.5) ** 2 * 4))
                locs.append(c_)
                rots.append(e_)
                scs.append(ss if u < 1.3 else Vector((0.0001,) * 3))
            C.cles_par_image(rac, "location", locs, 1)
            C.cles_par_image(rac, "rotation_euler", rots, 1)
            C.cles_par_image(rac, "scale", scs, 1)
            C.onde(ctx, C.couleur(d.get("onde", d["couleur"])), F(ti), duree=16, rayon=(0.15, 1.6 if h > 1.2 else 1.1),
                   force=1.6, position=(x, y_l, 0.004), nom=nom + "Onde", finesse=0.07, interieur=0.12)
            nbp = 34 if h > 1.2 else 20
            for j in range(nbp):
                bm = bmesh.new()
                bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
                obp = C.objet_mesh("%sFarine%d" % (nom, j), bm, m_far, lisse=True)
                a = rng.uniform(0, 2 * math.pi)
                vit = rng.uniform(0.9, 2.4) * (1.3 if h > 1.2 else 1.0)
                taille = rng.uniform(0.04, 0.09) * (1.3 if h > 1.2 else 1.0)
                dz = rng.uniform(0.15, 0.5)
                vie = rng.uniform(0.6, 1.1)
                o = Vector((x + math.cos(a) * w * 0.35, y_l + math.sin(a) * 0.15, 0.03))
                dl, ds = [], []
                for t in temps:
                    u = t - ti
                    if u < 0 or u > vie:
                        dl.append(o)
                        ds.append(Vector((0.0001,) * 3))
                        continue
                    kk = 1 - math.exp(-u / 0.18)
                    dl.append(o + Vector((math.cos(a) * vit * 0.45 * kk, math.sin(a) * vit * 0.3 * kk, dz * kk)))
                    s = taille * (0.4 + 1.6 * kk) * (1 - (u / vie) ** 2)
                    ds.append(Vector((s, s, s * 0.8)))
                C.cles_par_image(obp, "location", dl, 1)
                C.cles_par_image(obp, "scale", ds, 1)
        # les pions sursautent à chaque impact
        impacts = [float(d["t"]) for d in tcf["lettres"]]
    else:
        impacts = []
    impacts += [t_ef]
    for pid, rac in pions.items():
        x0 = rac.location.x

        def zp(t):
            z = 0.0
            for ti in impacts:
                u = t - ti - 0.03
                if 0 <= u < 0.35:
                    z = max(z, 0.22 * math.sin(math.pi * u / 0.35))
            return z
        C.cles_par_image(rac, "location", [Vector((x0, -0.7, zp(t))) for t in temps], 1)

    # ---------------- téléphone de fin ----------------
    tel = p.get("telephone")
    tel_pos = None
    if tel:
        info = C.telephone(ctx, ecran=ctx.chemin(tel["ecran"]), couleur_coque=tel.get("coque", "#2A2530"),
                           force_ecran=0.0, nom="TelFin")
        racT = info["racine"]
        tp = Vector(tel.get("position", [0.0, -1.3, 0.76]))
        t_tel = float(tel["t"])
        pisteT = SS.Piste([
            {"t": t_tel - 0.6, "pos": list(tp + Vector((0, 0, 6.0))), "rot": [0, 0, -40], "ech": 1.0, "ease": "quad_in"},
            {"t": t_tel, "pos": list(tp), "rot": [0, 0, -6], "ech": [1.12, 1.0, 0.86], "ease": "quad_out"},
            {"t": t_tel + 0.14, "pos": list(tp + Vector((0, 0, 0.12))), "ech": [0.96, 1.0, 1.05], "ease": "quad_in"},
            {"t": t_tel + 0.3, "pos": list(tp), "rot": [0, 0, 0], "ech": 1.0, "ease": "sine_inout"}], pos0=tp)

        def pos_tel(t):
            return pisteT(t)[0]
        locs, rots, scs = [], [], []
        for t in temps:
            P_, rr, ss = pisteT(t)
            locs.append(P_ + Vector((0, 0, 0.02 * math.sin(1.8 * max(0.0, t - t_tel - 0.3)))))
            rots.append(Euler((rr.x, rr.y, rr.z + math.radians(5 * math.sin(0.9 * max(0.0, t - t_tel - 0.3))))))
            scs.append(ss)
        C.cles_par_image(racT, "location", locs, 1)
        C.cles_par_image(racT, "rotation_euler", rots, 1)
        C.cles_par_image(racT, "scale", scs, 1)
        if info["force"] is not None:
            C.cles_par_image(info["force"], "default_value",
                             [1.15 * C.ease((t - t_tel - 0.25) / 0.4, "quad_out") if t > t_tel + 0.25 else 0.0 for t in temps], 1)
        C.onde(ctx, C.couleur("#2E8B84"), F(t_tel), duree=18, rayon=(0.2, 1.7), force=1.4, position=(tp.x, tp.y, 0.004),
               nom="OndeTel", finesse=0.07, interieur=0.1)
        tel_pos = pos_tel

    # ---------------- personnages : une clé par image ----------------
    tetes = {}
    t_reg = p.get("regard_telephone")
    for pe in persos:
        if t_reg is not None and tel_pos is not None:
            pe.regard = (float(t_reg), lambda s: tel_pos(s) + Vector((0, 0, 0.35)))
        r_loc, r_rot, r_sc, c_rot, b_sc, t_loc, t_rot, y_sc, ph_loc, ph_rot = ([] for _ in range(10))
        bras_q, bras_s = [[], []], [[], []]
        o_loc, o_sc = [], []
        tetes[pe.id] = []
        h_tete = SP.TETE_DZ + SP.TETE_R[2] + SP.EXTRA_COIFFURE.get(pe.coiffure, 0.0) + 0.03
        for s in temps:
            pe._s_courant = s
            P = pe.pose(s)
            M_root, M_corps, M_tete, M_tel = pe.matrices(P)
            sq = P["sq"]
            sx = 1 / math.sqrt(sq)
            r_loc.append((pe.x, pe.y, P["hop"] * pe.T))
            r_rot.append((0.0, 0.0, pe.yaw0 + P["yaw"]))
            r_sc.append((sx * pe.T, sx * pe.T, sq * pe.T))
            c_rot.append((P["pitch"], P["roll"], 0.0))
            sf = pe._souffle(P)
            b_sc.append((1 + 0.009 * sf, 1 + 0.009 * sf, 1 + 0.016 * sf))
            t_loc.append((0.0, 0.0, SP.Z_COU + 0.006 * sf))
            t_rot.append((P["hp"], P["hr"], P["hy"]))
            ky = P["yeux"]
            y_sc.append((ky, ky, ky * P["cligne"] * (1 + 0.25 * (ky - 1))))
            ph_loc.append(tuple(P["ph"]))
            ph_rot.append((-math.radians(P["pt"]), 0.0, math.pi))
            for j, sxs in enumerate((-1, 1)):
                A = Vector((sxs * SP.EPAULE[0], SP.EPAULE[1], SP.EPAULE[2]))
                B = M_tel @ Vector((sxs * SP.MAIN[0], SP.MAIN[1], SP.MAIN[2]))
                d_ = B - A
                bras_q[j].append(Vector((0, 0, 1)).rotation_difference(d_))
                bras_s[j].append((1.0, 1.0, max(0.05, d_.length)))
            hop = P["hop"] * pe.T
            o_loc.append((pe.x, pe.y, 0.003))
            k_ = 1.0 / (1.0 + 3.0 * hop)
            o_sc.append((0.40 * pe.T * k_, 0.36 * pe.T * k_, 1.0))
            M_cou = M_root @ M_corps @ Matrix.Translation((0, 0, SP.Z_COU)) @ Euler((P["hp"], P["hr"], P["hy"]), "YXZ").to_matrix().to_4x4()
            tetes[pe.id].append(((M_cou @ Vector((0, 0, h_tete))).copy(), (M_cou @ Vector((0, 0, SP.TETE_DZ - SP.TETE_R[2]))).copy(),
                                 Vector((pe.x, pe.y, P["hop"] * pe.T))))
        C.cles_par_image(pe.racine, "location", r_loc, 1)
        C.cles_par_image(pe.racine, "rotation_euler", r_rot, 1)
        C.cles_par_image(pe.racine, "scale", r_sc, 1)
        C.cles_par_image(pe.pivot, "rotation_euler", c_rot, 1)
        C.cles_par_image(pe.corps, "scale", b_sc, 1)
        C.cles_par_image(pe.cou, "location", t_loc, 1)
        C.cles_par_image(pe.cou, "rotation_euler", t_rot, 1)
        for oe in pe.yeux:
            C.cles_par_image(oe, "scale", y_sc, 1)
        C.cles_par_image(pe.tel, "location", ph_loc, 1)
        C.cles_par_image(pe.tel, "rotation_euler", ph_rot, 1)
        for j in range(2):
            C.cles_par_image(pe.bras[j], "rotation_quaternion", C.quaternions_continus(bras_q[j]), 1)
            C.cles_par_image(pe.bras[j], "scale", bras_s[j], 1)
        C.cles_par_image(pe.ombre, "location", o_loc, 1)
        C.cles_par_image(pe.ombre, "scale", o_sc, 1)

    # ---------------- lumière du jour ----------------
    soleil = C.lumiere("Soleil", "SUN", (-4.5, -1.5, 5.0), (0.6, 2.3, 1.8), energie=5.0, couleur_=C.couleur("#FFDDAA"))
    soleil.data.angle = math.radians(0.35)
    # fenêtre à croisillons hors champ : son ombre se pose sur le carrelage
    m_fen = C.mat_plastique("Fenetre", C.couleur("#333333"), rugosite=0.8)
    fen = C.vide("Fenetre", (-4.6, -1.6, 5.2))
    dirs = (Vector((0.6, 2.3, 1.8)) - Vector((-4.5, -1.5, 5.0))).normalized()
    fen.rotation_mode = "QUATERNION"
    fen.rotation_quaternion = dirs.to_track_quat("Z", "Y")
    for nom, dims, pos in (("FenH", (3.4, 0.12, 0.05), (0, 1.6, 0)), ("FenB", (3.4, 0.12, 0.05), (0, -1.6, 0)),
                           ("FenG", (0.12, 3.3, 0.05), (-1.6, 0, 0)), ("FenD", (0.12, 3.3, 0.05), (1.6, 0, 0)),
                           ("FenMx", (3.4, 0.15, 0.05), (0, 0, 0)), ("FenMy", (0.15, 3.3, 0.05), (0, 0, 0))):
        ob = C.boite_arrondie(nom, dims, 0.01, m_fen, parent=fen, position=pos)
        ob.visible_camera = False
        ob.visible_glossy = False
    for nom, dims, pos in (("MurFenH", (8, 3, 0.05), (0, 3.2, 0)), ("MurFenB", (8, 3, 0.05), (0, -3.2, 0)),
                           ("MurFenG", (3, 3.6, 0.05), (-3.2, 0, 0)), ("MurFenD", (3, 3.6, 0.05), (3.2, 0, 0))):
        ob = C.boite_arrondie(nom, dims, 0.01, m_fen, parent=fen, position=pos)
        ob.visible_camera = False
        ob.visible_glossy = False
    C.lumiere("Remplissage", "AREA", (1.5, -7.0, 3.2), (0, 0.4, 1.4), energie=380, couleur_=C.couleur("#E3ECFF"), taille=5.0,
              ombre=False).data.specular_factor = 0.2
    C.lumiere("ContreD", "AREA", (3.6, 1.6, 3.4), (0, 0.4, 1.4), energie=380, couleur_=C.couleur("#FFD8A8"), taille=1.0, taille_y=3.0)
    C.lumiere("Plafond", "AREA", (0, -2.8, 6.5), (0, 0.0, 0), energie=380, couleur_=C.couleur("#FFF3E2"), taille=4.0,
              ombre=False).data.specular_factor = 0.0

    # ---------------- caméra ----------------
    cam, vise = C.camera(ctx, (0, -7, 1.8), (0, 0.4, 1.6), 35.0, flou=float(p.get("flou", 4.0)))
    cam_f = SP.fonction_camera(p["camera"], float(p.get("tremble", 0.5)), 0.5)
    secousses = [(float(a), float(b)) for a, b in p.get("secousses", [])]

    def choc(t):
        o = Vector((0, 0, 0))
        for ts, amp in secousses:
            u = t - ts
            if 0 <= u < 0.6:
                a = amp * math.exp(-u / 0.11)
                o += Vector((a * math.sin(2 * math.pi * 17 * u), 0.0, a * math.sin(2 * math.pi * 11 * u + 1.0)))
        return o
    cams = []
    for t in temps:
        pos, cib, lens = cam_f(t)
        o = choc(t)
        cams.append((pos + o, cib + o * 0.6, lens))
    C.cles_par_image(cam, "location", [c[0] for c in cams], 1)
    C.cles_par_image(vise, "location", [c[1] for c in cams], 1)
    C.cles_par_image(cam.data, "lens", [c[2] for c in cams], 1)
    cam.data.dof.focus_object = None
    mp_ = p.get("mise_au_point")
    if mp_ and isinstance(mp_[0], dict):          # [{t, point}] : la mise au point glisse d'une clé à l'autre
        cles_mp = sorted(((float(k_["t"]), Vector(k_["point"])) for k_ in mp_), key=lambda k_: k_[0])

        def point_mp(t):
            if t <= cles_mp[0][0]:
                return cles_mp[0][1]
            for (ta, pa), (tb, pb) in zip(cles_mp, cles_mp[1:]):
                if t <= tb:
                    return pa.lerp(pb, C.ease((t - ta) / max(1e-6, tb - ta), "sine_inout"))
            return cles_mp[-1][1]
    else:
        map_ = Vector(mp_) if mp_ else Vector((BX, BY - 0.6, 1.4))

        def point_mp(t):
            return map_
    C.cles_par_image(cam.data.dof, "focus_distance",
                     [max(0.5, (point_mp(t) - c[0]).length) for t, c in zip(temps, cams)], 1)

    ctx.scene.eevee.ray_tracing_method = "PROBE"
    C.compositeur(ctx, bloom=0.3, seuil=1.3, taille=0.55, vignette=0.18)

    # ---------------- ancres ----------------
    proj = SP.Projecteur(LARG, HAUT)
    anc = {"fps": fps, "t0": T0, "largeur": LARG, "hauteur": HAUT, "images": []}
    for j, t in enumerate(temps):
        k = k0 + j
        proj.regler(*cams[j])
        e = {"t": round(t, 4)}
        for cote in ("g", "d"):
            q = proj(plateau_pos(k, cote))
            if q:
                e["plateau_" + cote] = [round(q[0], 1), round(q[1], 1)]
            g, dd = poids(t)
            nb = g if cote == "g" else dd
            q2 = proj(plateau_pos(k, cote) + Vector((0, 0, BH * nb + 0.15)))
            if q2:
                e["sommet_" + cote] = [round(q2[0], 1), round(q2[1], 1)]
        for pid, rac in pions.items():
            q = proj(Vector((rac.location.x, -0.7, 0.75)))
            if q:
                e["pion_" + pid] = [round(q[0], 1), round(q[1], 1)]
        for pid, liste in tetes.items():
            for cle, pt in zip(("pion_", "menton_", "pieds_"), liste[j]):
                q = proj(pt)
                if q:
                    e[cle + pid] = [round(q[0], 1), round(q[1], 1)]
        if tel_pos:
            q = proj(tel_pos(t))
            if q:
                e["tel"] = [round(q[0], 1), round(q[1], 1)]
        anc["images"].append(e)
    C.ecrire_annexe(ctx, "ancres.json", anc)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
