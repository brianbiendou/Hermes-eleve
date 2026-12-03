"""Gabarit salle_cadran : le Friendzone Meter de fête foraine dans la salle claire des personnages (pubs d’appli en format « top »).

Écrit pour la v2 de « Top 5 des preuves qu'il ou elle te kiffe » (les bonshommes de
salle_personnages du début à la fin, ambiance claire et lumineuse). Ne modifie ni salle_personnages, ni
salle_scenes, ni tops_cadran : il les appelle.

Tout ce que sait faire salle_personnages reste disponible avec les mêmes paramètres (personnages, états, messages,
flux, gel, caméra, salle). Tous les temps du JSON sont en secondes de VIDÉO. Ce gabarit ajoute :

- le décor « fête foraine au soleil » : salle pastel, `soleil` (lumière du jour chaude, ombres franches au sol),
  `fanions` (guirlandes de fanions roses, rouges, crème et teal au fond), `guirlandes` (ampoules crème) ;
- `cadran` : la machine de tops_cadran (cadran 0 / 50 / 100, lunette dorée, couronne d'ampoules, aiguille, moyeu en
  cœur, pied, boîte à ticket) avec `aiguille`, `tremblements`, `affolement`, `ampoules`, `eclats` (même format) ;
  les ampoules et l'aiguille se figent pendant le `gel` ;
- `titre_chute` : l'ouverture standard des tops (lettres qui tombent et s'écrasent, onde, poussière, puis trappe) ;
- `coeurs` : `{de, vers, temps: [t], vol, taille, grands: [t]}` cœurs 3D laqués qui volent du téléphone de `de` à
  celui de `vers` ;
- `jets` : `{de: [ids], debut, fin, cadence, vol}` bulles génériques qui partent des téléphones et sont aspirées en
  spirale dans le cadran ; `aspirer` : `{messages: [i], t0, t1}` les bulles de messages restées en l'air y passent aussi ;
- `eteindre` : `[{message, t}]` une bulle de message restée en l'air s'efface (petit pop) ;
- nouveaux états : `absent` (hors champ, au-dessus), `tombe` (tombe du ciel et s'écrase, il atterrit 0,45 s après le
  début de l'état), `camera` (se tourne vers l'objectif et le regarde), `fige` (garde la pose de l'instant où l'état
  commence : il reste figé pendant que le reste vit), `triste` (dos rond, tête basse), `regarde:x,y,z` ;
- `lumieres` : `[[t, facteur, ease]]` multiplie toutes les lumières (lumière qui vacille) ; `poursuite` :
  `{perso, cles: [[t, facteur, ease]]}` douche de lumière chaude sur un personnage ;
- `ticket` : `{debut, duree, image}` ; `telephone_fin` : `{t, ecran, position, coque}` (monte du sol en vrillant) ;
- `secousses` : `[[t, amplitude]]` la caméra tremble à l'impact ;
- `rendu_plage` : `[t0, t1]` ne rend que ces images (la scène entière est toujours calculée : deux moitiés rendues en
  parallèle se raccordent au pixel ; rendu.py lit le numéro de la première image).

Écrit <nom>_ancres.json (salle_personnages : têtes, boîtes, messages) et <nom>_cadran.json (centre et rayon du cadran,
fente du ticket, téléphone de fin, image par image, pixels du cadre final).
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import salle_personnages as SP  # noqa: E402
import salle_scenes as SS  # noqa: E402  (ajoute les états acquiesce et fier)
import tops_cadran as TC  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Quaternion, Vector  # noqa: E402

ENCRE = "#241019"
DEFAUTS = dict(SS.DEFAUTS)
DEFAUTS.update({
    "duree": 36.2, "graine": 5, "echantillons": 32, "rendu_plage": None,
    "salle": {"couleur": "#FBF0F2", "rose": "#FF5C8A", "teal": "#3EA5A0", "contre_jours": 1.0, "lumiere": 1.0,
              "brillance_sol": 0.3, "plafond": 0.9, "cle": 1.0, "ambiance": 1.0, "lueur_mur": 1.0},
    "soleil": {"force": 2.6, "couleur": "#FFE1B8", "direction": [0.55, 0.45, -0.7]},
    "fanions": {"couleurs": ["#FF3D7F", "#E0102F", "#FFF3E6", "#3EA5A0", "#FFB547", "#FF9EBB"],
                "fils": [{"y": 3.6, "z": 4.6, "fleche": 0.9, "x": [-6.5, 6.5]},
                         {"y": 4.4, "z": 5.3, "fleche": 1.0, "x": [-7.5, 7.5]}]},
    "guirlandes": {"y": 3.2, "z": 5.0, "fleche": 0.8, "nombre": 26, "force": 2.2},
    "cadran": {"centre": [0.0, 1.9, 2.3], "rayon": 0.955, "titre": "FRIENDZONE", "sous_titre": "METER", "ampoules": 32},
    "aiguille": [[0, 50, "sine_inout"]], "tremblements": [], "affolement": [],
    "ampoules": [[0, "chenille", 1.2]], "eclats": [], "force_ampoules": 7.0,
    "titre_chute": None, "coeurs": None, "jets": None, "aspirer": None, "eteindre": [],
    "lumieres": [], "poursuite": None, "ticket": None, "telephone_fin": None, "secousses": [],
})

# --------------------------------------------------------------------------
# États supplémentaires des personnages
# --------------------------------------------------------------------------
G = {"cam": None}                 # G["cam"](s) : position de la caméra au temps de scène s
_pose_etat_prec = SP.Personnage._pose_etat
_pose_prec = SP.Personnage.pose


def _angle(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def _vise(self, P, cible, w_corps, w):
    """Tourne le corps (part w_corps) puis la tête vers un point du monde ; w = avancement 0..1."""
    yd = math.atan2(cible.x - self.x, -(cible.y - self.y))
    rel = _angle(yd - self.yaw0)
    P["yaw"] = P["yaw"] * (1 - w) + rel * w_corps * w
    P["hy"] = P["hy"] * (1 - w) + max(-1.1, min(1.1, rel * (1 - w_corps))) * w
    zt = (SP.Z_HANCHE + SP.Z_COU + SP.TETE_DZ) * self.T
    el = math.atan2(cible.z - zt, max(0.3, math.hypot(cible.x - self.x, cible.y - self.y)))
    P["hp"] = P["hp"] * (1 - w) + max(-0.5, min(0.4, -0.85 * el)) * w
    return P


def _pose_etat(self, etat, s, tau):
    if etat == "fige":
        P = _pose_prec(self, s - tau - 1e-3)
        P["souffle"] = 0.0
        P["vib"] = 0.0
        return P
    if etat == "absent":
        P = _pose_etat_prec(self, "neutre", s, tau)
        P["hop"] = 40.0
        return P
    if etat == "tombe":
        D = 0.45
        P = _pose_etat_prec(self, "neutre", s, tau)
        if tau < D:
            u = tau / D
            P["hop"] = 14.0 * (1 - u * u)
            P["sq"] = 1.10
            P["hp"] = -0.25
            P["ph"] = Vector((0.0, -0.30, 0.46))
        else:
            x = tau - D
            if x < 0.07:
                P["sq"] = 1 - 0.26 * C.ease(x / 0.07, "quad_out")
            elif x < 0.34:
                y = (x - 0.07) / 0.27
                P["hop"] = 0.09 * math.sin(math.pi * y)
                P["sq"] = 0.74 + 0.36 * C.ease(min(1.0, y / 0.35), "quad_out") - 0.10 * C.ease(max(0.0, (y - 0.35) / 0.65), "sine_inout")
            elif x < 0.55:
                y = (x - 0.34) / 0.21
                P["sq"] = 1 - 0.07 * math.sin(math.pi * y)
            P["yeux"] = 1.0 + 0.25 * math.exp(-x / 0.5)
        return P
    if etat == "camera":
        P = _pose_etat_prec(self, "neutre", s, tau)
        P["ph"] = Vector((0.03, -0.26, 0.20))
        P["pt"] = 60.0
        P["hr"] = 0.07 * math.sin(2 * math.pi * s / 5.0 + self.phase) + 0.05
        if G["cam"] is not None:
            _vise(self, P, G["cam"](s), 0.72, C.ease(min(1.0, tau / 0.5), "quart_out"))
        return P
    if etat.startswith("regarde:"):
        P = _pose_etat_prec(self, "neutre", s, tau)
        x, y, z = (float(v) for v in etat.split(":", 1)[1].split(","))
        return _vise(self, P, Vector((x, y, z)), 0.35, C.ease(min(1.0, tau / 0.45), "quart_out"))
    if etat == "triste":
        P = _pose_etat_prec(self, "calme", s, tau)
        P["pitch"] = 0.12
        P["hp"] = 0.42 + 0.03 * math.sin(2 * math.pi * s / 4.0 + self.phase)
        P["hy"] = -0.25 * self.detour
        P["sq"] = 0.96
        P["ph"] = Vector((0.03, -0.24, 0.12))
        P["pt"] = 70.0
        P["souffle"] = 0.5
        return P
    return _pose_etat_prec(self, etat, s, tau)


def _pose(self, s):
    k = 0
    for j, (sj, _nom) in enumerate(self.etats):
        if sj <= s:
            k = j
        else:
            break
    sk, nom = self.etats[k]
    if nom == "fige" and k > 0:
        P = _pose_prec(self, sk - 1e-3)
        P["souffle"] = 0.0
        P["vib"] = 0.0
        return P
    return _pose_prec(self, s)


SP.Personnage._pose_etat = _pose_etat
SP.Personnage.pose = _pose


# --------------------------------------------------------------------------
# Outils
# --------------------------------------------------------------------------

def fonction_gel(p):
    gel = p.get("gel")
    g0, g1 = (float(gel[0]), float(gel[1])) if gel else (1e9, 1e9)
    dg = max(0.0, g1 - g0)

    def s_de(t):
        return t if t <= g0 else (g0 if t < g1 else t - dg)

    def v_de(s):
        return s if s <= g0 else s + dg
    return s_de, v_de, g0, g1


def cles_obj(ob, chemin):
    """Valeurs par image (dict image -> vecteur) des clés posées sur ob.chemin."""
    fcs = {fc.array_index: fc for fc in C.fcurves(ob) if fc.data_path == chemin}
    return fcs


def lire_valeurs(ob, chemin, images):
    fcs = cles_obj(ob, chemin)
    base = getattr(ob, chemin)
    return [Vector([fcs[i].evaluate(fr) if i in fcs else base[i] for i in range(len(base))]) for fr in images]


# --------------------------------------------------------------------------
# Décor : soleil, fanions, guirlandes
# --------------------------------------------------------------------------

def decor(ctx, p, TEMPS, F0, fac):
    sol = p.get("soleil")
    lum = {}
    if sol:
        d = Vector(sol.get("direction", [0.55, 0.45, -0.7])).normalized()
        so = C.lumiere("Soleil", "SUN", (0, 0, 8), (d.x * 10, d.y * 10, 8 + d.z * 10), energie=float(sol.get("force", 2.6)),
                       couleur_=C.couleur(sol.get("couleur", "#FFE1B8")))
        so.data.angle = math.radians(2.5)
        lum["Soleil"] = so
    fa = p.get("fanions")
    rng = random.Random(41)
    if fa:
        couls = fa.get("couleurs") or ["#FF3D7F"]
        mats = [SP.mat_mat("Fanion%d" % i, C.couleur(c), rugosite=0.7, emission=0.05) for i, c in enumerate(couls)]
        for m in mats:
            m.use_backface_culling = False
        m_fil = SP.mat_mat("FilFanions", C.couleur("#F2E4E8"), rugosite=0.6)
        for fi, fil in enumerate(fa.get("fils", [])):
            y, z, fl = float(fil["y"]), float(fil["z"]), float(fil["fleche"])
            x0, x1 = fil["x"]
            n = int((x1 - x0) / 0.42)
            pts = []
            for k in range(n + 1):
                u = k / n
                pts.append(Vector((x0 + (x1 - x0) * u, y + 0.15 * math.sin(3 * u), z - fl * 4 * u * (1 - u))))
            # fil
            bm = bmesh.new()
            for a, b in zip(pts, pts[1:]):
                v = b - a
                c = (a + b) / 2
                tmp = bmesh.new()
                bmesh.ops.create_cone(tmp, cap_ends=False, segments=6, radius1=0.008, radius2=0.008, depth=v.length)
                q = Vector((0, 0, 1)).rotation_difference(v.normalized())
                bmesh.ops.transform(tmp, matrix=Matrix.Translation(c) @ q.to_matrix().to_4x4(), verts=tmp.verts[:])
                SP._fusionner(bm, tmp, 0)
            C.objet_mesh("FilFanions%d" % fi, bm, m_fil)
            # fanions (triangles qui pendent, un léger balancement)
            for k in range(n):
                a, b = pts[k], pts[k + 1]
                c = (a + b) / 2
                w, h = (b - a).length * 0.86, 0.36
                bm = bmesh.new()
                vs = [bm.verts.new(v) for v in ((-w / 2, 0, 0), (w / 2, 0, 0), (0, 0, -h))]
                bm.faces.new(vs)
                ob = C.objet_mesh("Fanion%d_%d" % (fi, k), bm, mats[(k + fi) % len(mats)])
                ob.location = c
                ob.rotation_mode = "XYZ"
                ang = math.atan2((b - a).z, (b - a).x)
                ph = rng.uniform(0, 6.28)
                C.cles_par_image(ob, "rotation_euler", [Euler((0.10 * math.sin(1.6 * t + ph) + 0.05, -ang, 0.0))
                                                        for t in TEMPS], F0)
    gu = p.get("guirlandes")
    prises = []
    if gu:
        y, z, fl, nb = float(gu["y"]), float(gu["z"]), float(gu["fleche"]), int(gu["nombre"])
        m_g, pr = TC.mat_valeur("GuirlandeJour", C.couleur("#FFF1D6"), emission=C.couleur("#FFD9A0"),
                                force=float(gu.get("force", 2.2)))
        prises.append((pr, float(gu.get("force", 2.2))))
        for k in range(nb):
            u = k / (nb - 1)
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.055)
            ob = C.objet_mesh("Ampoule_jour%d" % k, bm, m_g, lisse=True)
            ob.location = (-5.8 + 11.6 * u, y, z - fl * 4 * u * (1 - u) - 0.05)
    for pr, f0 in prises:
        C.cles_par_image(pr, "default_value", [f0 * min(1.2, fac(t)) for t in TEMPS], F0)
    return lum


# --------------------------------------------------------------------------
# La machine (reprise de tops_cadran)
# --------------------------------------------------------------------------

def machine(ctx, p, TEMPS, F0, s_de, fac, g0=1e9, g1=1e9):
    cd = p["cadran"]
    CX, CY, CZ = cd["centre"]
    R = float(cd["rayon"])
    rose = C.couleur("#FF3D7F")
    or_ = C.couleur("#E7B65A")
    racine = C.vide("Cadran", (CX, CY, CZ))
    m_laque = C.mat_plastique("Laque", C.couleur("#C8142F"), rugosite=0.22, vernis=1.0)
    m_or = C.mat_metal("Or", or_, rugosite=0.22)
    m_encre = C.mat_plastique("EncreM", C.couleur(ENCRE), rugosite=0.5)
    m_creme, pr_creme = TC.mat_valeur("Creme", C.couleur("#FFF5EA"), force=0.08, rugosite=0.5)
    corps = C.cylindre("CadranCorps", R * 1.31, 0.34, m_laque, segments=128, parent=racine)
    corps.rotation_euler = (math.radians(90), 0, 0)
    for nom, rr, ep, yy in (("Lunette", R + 0.035, 0.06, -0.19), ("BordCorps", R * 1.31, 0.035, -0.17)):
        bm = bmesh.new()
        seg, segr = 128, 12
        anneaux = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            ring = []
            for j in range(segr):
                c = 2 * math.pi * j / segr
                r_ = rr + ep * math.cos(c)
                ring.append(bm.verts.new((r_ * math.sin(a), yy + ep * math.sin(c), r_ * math.cos(a))))
            anneaux.append(ring)
        for i in range(seg):
            for j in range(segr):
                a, b2 = anneaux[i], anneaux[(i + 1) % seg]
                bm.faces.new((a[j], b2[j], b2[(j + 1) % segr], a[(j + 1) % segr]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        C.objet_mesh(nom, bm, m_or, parent=racine, lisse=True)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=128, radius=R)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.radians(90), 4, "X"), verts=bm.verts[:])
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=(0, -0.185, 0))
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    C.objet_mesh("Face", bm, m_creme, parent=racine)
    bande = TC.anneau_secteur("Bande", 0.62 * R, 0.76 * R, -120, 120, -0.19,
                              [(0.0, C.couleur("#D90F2E")), (0.5, C.couleur("#FF5A8E")), (1.0, C.couleur("#F7CCD8"))])
    bande.parent = racine
    bm = bmesh.new()
    for v in range(0, 101, 5):
        a = math.radians(-120 + 2.4 * v)
        grand = v % 10 == 0
        lg, la = (0.13 if grand else 0.07) * R, (0.024 if grand else 0.013) * R
        r1 = 0.93 * R
        d = Vector((math.sin(a), 0, math.cos(a)))
        t = Vector((math.cos(a), 0, -math.sin(a)))
        c1, c0 = d * r1, d * (r1 - lg)
        y = -0.192
        vs = [bm.verts.new(Vector((q.x, y, q.z))) for q in (c0 - t * la / 2, c1 - t * la / 2, c1 + t * la / 2, c0 + t * la / 2)]
        bm.faces.new(vs)
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    C.objet_mesh("Graduations", bm, m_encre, parent=racine)
    f_black = C.police("Inter_900Black.ttf", "Black")
    for txt, v in (("0", 0), ("50", 50), ("100", 100)):
        me, w, h = TC.maillage_texte_plat(txt, f_black, 0.17 * R / 0.955, "Num" + txt)
        a = math.radians(-120 + 2.4 * v)
        ob = bpy.data.objects.new("Num" + txt, me)
        C.lier(ob)
        ob.parent = racine
        me.materials.append(m_encre)
        ob.location = (0.47 * R * math.sin(a), -0.194, 0.47 * R * math.cos(a))
    for txt, z, tl, coul in ((cd["titre"], -0.50, 0.128, m_encre), (cd["sous_titre"], -0.665, 0.10, None)):
        me, w, h = TC.maillage_texte_plat(txt, f_black, tl * R / 0.955, "Titre" + txt)
        ob = bpy.data.objects.new("Titre" + txt, me)
        C.lier(ob)
        ob.parent = racine
        me.materials.append(coul or C.mat_plastique("RoseTitre", C.couleur("#C8102E"), rugosite=0.4))
        ob.location = (0, -0.194, z * R / 0.955)
    pts_lame = [(-0.036, -0.17), (0.036, -0.17), (0.013, 0.79), (-0.013, 0.79)]
    pts_pointe = [(-0.0135, 0.785), (0.0135, 0.785), (0.0, 0.875)]
    piv = C.vide("AiguillePivot", (0, -0.215, 0), parent=racine)
    me = C.contour_en_maillage([(x * R / 0.955, y * R / 0.955) for x, y in pts_lame], 0.022, 0.006, "Lame")
    ob = bpy.data.objects.new("Lame", me)
    C.lier(ob)
    ob.parent = piv
    me.materials.append(m_encre)
    m_pointe = C.mat_emission("PointeM", C.couleur("#FF2E63"), 1.6)
    me = C.contour_en_maillage([(x * R / 0.955, y * R / 0.955) for x, y in pts_pointe], 0.024, 0.004, "Pointe")
    ob = bpy.data.objects.new("Pointe", me)
    C.lier(ob)
    ob.parent = piv
    me.materials.append(m_pointe)
    m_coeur = C.mat_plastique("CoeurM", C.couleur("#D3122F"), rugosite=0.18, vernis=1.0)
    me = C.contour_en_maillage(TC.coeur_points(0.0082 * R / 0.955), 0.07, 0.025, "Coeur")
    ob = bpy.data.objects.new("Coeur", me)
    C.lier(ob)
    ob.parent = racine
    me.materials.append(m_coeur)
    ob.location = (0, -0.262, -0.01)
    C.cylindre("Axe", 0.05, 0.08, m_or, parent=racine, position=(0, -0.22, 0)).rotation_euler = (math.radians(90), 0, 0)
    NB = int(cd.get("ampoules", 32))
    ampoules = []
    for k in range(NB):
        a = 2 * math.pi * k / NB
        pos = Vector((1.17 * R * math.sin(a), -0.2, 1.17 * R * math.cos(a)))
        m_a, pr = TC.mat_valeur("Ampoule%d" % k, C.couleur("#F3E3CF"), emission=C.couleur("#FFC98A"), force=0.0, rugosite=0.15)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.052 * R / 0.955)
        ob = C.objet_mesh("Ampoule%d" % k, bm, m_a, parent=racine, lisse=True)
        ob.location = pos
        C.cylindre("Douille%d" % k, 0.04, 0.05, m_or, segments=16, parent=racine,
                   position=(pos.x, -0.16, pos.z)).rotation_euler = (math.radians(90), 0, 0)
        ampoules.append(pr)
    C.cylindre("Colonne", 0.17, CZ - 1.25 * R + 0.1, m_or, segments=48, position=(CX, CY, (CZ - 1.25 * R + 0.1) / 2))
    C.boite_arrondie("Socle", (1.15, 1.0, 0.24), 0.05, m_laque, position=(CX, CY, 0.12))
    C.boite_arrondie("SocleOr", (1.22, 1.07, 0.05), 0.02, m_or, position=(CX, CY, 0.25))
    zb = 0.86
    C.boite_arrondie("BoiteTicket", (0.66, 0.36, 0.46), 0.05, m_laque, position=(CX, CY - 0.2, zb))
    C.boite_arrondie("BoiteOr", (0.70, 0.30, 0.04), 0.015, m_or, position=(CX, CY - 0.2, zb + 0.25))
    fente_y = CY - 0.2 - 0.18
    m_noir = C.mat_plastique("Fente", C.couleur("#2A0A12"), rugosite=0.6)
    C.boite_arrondie("Fente", (0.44, 0.03, 0.045), 0.01, m_noir, position=(CX, fente_y - 0.005, zb - 0.03))
    fente = Vector((CX, fente_y - 0.02, zb - 0.03))

    # ampoules (figées pendant le gel)
    modes = sorted(p["ampoules"], key=lambda m: float(m[0]))
    eclats = [float(t) for t in p.get("eclats", [])]
    rb = random.Random(11)
    fou = {}

    def mode_a(t):
        cur = modes[0]
        for m in modes:
            if t >= float(m[0]):
                cur = m
        return cur[1], float(cur[2]) if len(cur) > 2 else 1.0
    fa_ = float(p.get("force_ampoules", 7.0))
    vals = [[] for _ in range(NB)]
    for t in TEMPS:
        s = s_de(t)
        mode, vit = mode_a(g0 if g0 <= t < g1 else t)
        ec = 0.0
        for te in eclats:
            u = s - s_de(te)
            if 0 <= u < 0.6:
                ec = max(ec, math.exp(-u / 0.14))
        for k in range(NB):
            if mode == "chenille":
                ph = (k / 4.0 - s * vit) % 1.0
                v = 0.18 + 0.82 * (0.5 + 0.5 * math.cos(2 * math.pi * ph)) ** 6
            elif mode == "plein":
                v = 0.85
            elif mode == "fou":
                cle_ = (k, int(s * 22))
                if cle_ not in fou:
                    fou[cle_] = rb.random()
                v = fou[cle_] ** 0.6
            else:
                v = 0.05
            v = max(v, ec)
            vals[k].append(fa_ * v * min(1.0, fac(t)))
    for k in range(NB):
        C.cles_par_image(ampoules[k], "default_value", vals[k], F0)

    # aiguille (clés en temps vidéo ; tremblements et affolement en temps de scène : figés pendant le gel)
    ra = random.Random(7)
    aff = []
    for a0, a1, cen, ec in p.get("affolement", []):
        t = float(a0)
        pts = []
        while t <= float(a1) + 0.06:
            pts.append((t, max(-3, min(103, cen + ra.uniform(-1, 1) * ec))))
            t += ra.uniform(0.04, 0.09)
        aff.append((float(a0), float(a1), pts))

    def valeur(t):
        v = TC.courbe(p["aiguille"], t, 50.0)
        s = s_de(t)
        for a0, a1, amp, fr in p.get("tremblements", []):
            if a0 <= s <= a1:
                env = max(0.0, math.sin(math.pi * (s - a0) / max(1e-6, a1 - a0))) ** 0.5
                v += amp * env * (0.6 * math.sin(2 * math.pi * fr * s) + 0.4 * math.sin(2 * math.pi * fr * 1.73 * s + 1.1))
        for a0, a1, pts in aff:
            if a0 <= s <= a1:
                for (ta, va), (tb, vb) in zip(pts, pts[1:]):
                    if ta <= s <= tb:
                        v = va + (vb - va) * C.ease((s - ta) / (tb - ta), "quad_out")
                        break
        return max(-3.0, min(103.0, v))
    C.cles_par_image(piv, "rotation_euler", [Euler((0, math.radians(-120 + 2.4 * valeur(t)), 0)) for t in TEMPS], F0)
    return {"centre": Vector((CX, CY, CZ)), "R": R, "fente": fente, "m_laque": m_laque, "m_or": m_or,
            "rose": rose, "pr_creme": pr_creme}


# --------------------------------------------------------------------------
# Ouverture : TOP N qui tombe (reprise de tops_cadran)
# --------------------------------------------------------------------------

def titre_chute(ctx, tc, TEMPS, F0, rng):
    m_ct = SS.mat_encre_contour("Encre3D")
    y_l = float(tc.get("y", -0.9))
    t_cache = float(tc.get("disparition", 1e9))
    m_pous = C.mat_plastique("Poussiere", C.couleur(tc.get("poussiere", "#F6D3DB")), rugosite=1.0)
    for i, d in enumerate(tc["lettres"]):
        nom = "Lettre%d" % i
        me, w, h = SS.maillage_texte_3d(d["texte"], C.police(tc.get("police", "Inter_900Black.ttf"), "Black"),
                                        float(d["hauteur"]), float(d.get("epaisseur", 0.3)), nom)
        me.materials.append(SP.mat_mat(nom + "M", C.couleur(d["couleur"]), rugosite=0.38, speculaire=0.5,
                                       emission=0.06, vernis=0.5))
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
        C.visible_partout(ob, ombre=True, reflets=True)
        x, ti = float(d["x"]), float(d["t"])
        yl = float(d.get("y", y_l))
        r0, r1 = float(d.get("rot0", -25)), float(d.get("rot1", -4))
        piste = SS.Piste([
            {"t": ti - 0.7, "pos": [x, yl, 6.5], "rot": [0, 0, r0], "ech": 1.0, "ease": "quad_in"},
            {"t": ti, "pos": [x, yl, 0.0], "rot": [0, 0, r1], "ech": [1.24, 1.0, 0.7], "ease": "quad_out"},
            {"t": ti + 0.12, "pos": [x, yl, 0.13], "ech": [0.93, 1.0, 1.08], "ease": "quad_in"},
            {"t": ti + 0.24, "pos": [x, yl, 0.0], "ech": [1.04, 1.0, 0.96], "ease": "sine_inout"},
            {"t": ti + 0.36, "pos": [x, yl, 0.0], "ech": 1.0}])
        locs, rots, scs = [], [], []
        for t in TEMPS:
            P_, rr, ss = piste(t)
            u = (t - t_cache - 0.06 * i) / 0.42
            enf = -(h + 0.35) * C.ease(min(1.0, u), "quad_in") if u > 0 else 0.0
            locs.append(P_ + Vector((0, 0, h / 2 + enf)))
            rots.append(Euler((rr.x, rr.y, rr.z)))
            scs.append(ss if u < 1.2 else Vector((0.0001, 0.0001, 0.0001)))
        C.cles_par_image(rac, "location", locs, F0)
        C.cles_par_image(rac, "rotation_euler", rots, F0)
        C.cles_par_image(rac, "scale", scs, F0)
        C.onde(ctx, C.couleur(d["couleur"]), ctx.f(ti), duree=16, rayon=(0.15, 1.6 if h > 1.2 else 1.1), force=2.4,
               position=(x, yl, 0.004), nom=nom + "Onde", finesse=0.07, interieur=0.12)
        nbp = 30 if h > 1.2 else 18
        for j in range(nbp):
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
            obp = C.objet_mesh("%sPous%d" % (nom, j), bm, m_pous, lisse=True)
            a = rng.uniform(0, 2 * math.pi)
            vit = rng.uniform(0.9, 2.4) * (1.3 if h > 1.2 else 1.0)
            taille = rng.uniform(0.035, 0.085) * (1.3 if h > 1.2 else 1.0)
            dz = rng.uniform(0.15, 0.45)
            vie = rng.uniform(0.6, 1.0)
            o = Vector((x + math.cos(a) * w * 0.35, yl + math.sin(a) * 0.15, 0.03))
            dl, ds = [], []
            for t in TEMPS:
                u = t - ti
                if u < 0 or u > vie:
                    dl.append(o)
                    ds.append(Vector((0.0001,) * 3))
                    continue
                k = 1 - math.exp(-u / 0.18)
                dl.append(o + Vector((math.cos(a) * vit * 0.45 * k, math.sin(a) * vit * 0.3 * k, dz * k)))
                s = taille * (0.4 + 1.6 * k) * (1 - (u / vie) ** 2)
                ds.append(Vector((s, s, s * 0.8)))
            C.cles_par_image(obp, "location", dl, F0)
            C.cles_par_image(obp, "scale", ds, F0)


# --------------------------------------------------------------------------
# Cœurs, jets de bulles, bulles de messages qu'on efface ou qu'on aspire
# --------------------------------------------------------------------------

def coeurs(sc, d, s_de):
    if not d:
        return
    m = C.mat_plastique("CoeurVol", C.couleur(d.get("couleur", "#E3173E")), rugosite=0.2, vernis=1.0)
    m2 = C.mat_plastique("CoeurVolRose", C.couleur("#FF6F9A"), rugosite=0.2, vernis=1.0)
    taille = float(d.get("taille", 0.0105))
    me = C.contour_en_maillage(TC.coeur_points(taille), 0.06, 0.02, "CoeurVolM")
    me.materials.append(m)
    me2 = C.contour_en_maillage(TC.coeur_points(taille), 0.06, 0.02, "CoeurVolM2")
    me2.materials.append(m2)
    vol = float(d.get("vol", 0.75))
    rng = random.Random(23)
    grands = set(round(float(t), 3) for t in d.get("grands", []))
    for i, t0 in enumerate(sorted([float(t) for t in d["temps"]] + list(grands))):
        grand = round(t0, 3) in grands
        ob = sc.objet("CoeurVol%02d" % i, me if (i % 3 or grand) else me2)
        haut = rng.uniform(0.55, 0.95) * (1.4 if grand else 1.0)
        lat = rng.uniform(-0.25, 0.25)
        e_max = (1.6 if grand else 1.0) * float(d.get("echelle", 1.0)) * rng.uniform(0.85, 1.15)
        tour = rng.choice((-1, 1)) * rng.uniform(0.3, 0.8)
        dv = vol * (1.1 if grand else 1.0)

        def pos(t, t0=t0, haut=haut, lat=lat, dv=dv):
            tt = max(t0, min(t0 + dv, t))
            P0 = sc.tel(d["de"], t0) + Vector((0, 0, 0.06))
            P1 = sc.tel(d["vers"], t0 + dv) + Vector((0, 0, 0.04))
            u = (tt - t0) / dv
            k = C.ease(u, "sine_inout")
            base = P0.lerp(P1, k)
            return base + Vector((0, -0.3 * lat * math.sin(math.pi * u), haut * math.sin(math.pi * u)))

        def ech(t, t0=t0, e_max=e_max, dv=dv):
            u = (t - t0) / dv
            if u < 0 or u > 1:
                return 0.0
            a = C.ease(min(1.0, u / 0.22), "back_out")
            b = 1 - C.ease(max(0.0, (u - 0.8) / 0.2), "quad_in")
            return max(1e-4, e_max * a * b)

        def rot(t, t0=t0, tour=tour, dv=dv):
            u = max(0.0, min(1.0, (t - t0) / dv))
            return Quaternion((0, 1, 0), tour * math.sin(math.pi * u) * 0.6) @ Quaternion((0, 0, 1), tour * u * 0.0)
        sc.ajouter(ob, pos, rot, ech, face=True)


def jets(sc, d, atelier, cible, s_de):
    if not d:
        return
    rng = random.Random(31)
    couls = ["#DCE9FD", "#E6E0FB", "#FBE3EC", "#DDF1EE", "#FCE6DA", "#E9F0FF"]
    de = d["de"]
    t_a, t_b = float(d["debut"]), float(d["fin"])
    cad = float(d.get("cadence", 10))
    nb = max(1, int((t_b - t_a) * cad))
    vol = float(d.get("vol", 1.0))
    h = float(d.get("hauteur", 0.17))
    for k in range(nb):
        pid = de[k % len(de)]
        t0 = t_a + (t_b - t_a) * k / nb + rng.uniform(-0.03, 0.03)
        wv = rng.choice((1.6, 2.0, 2.5)) * h
        me, w, hh, ep = atelier.vide(rng.choice(couls), wv, h, 1, rng.choice((-1, 1)))
        ob = sc.objet("Jet%03d" % k, me)
        tours = rng.uniform(0.8, 1.4) * rng.choice((-1, 1))
        dv = vol * rng.uniform(0.85, 1.15)
        r0 = rng.uniform(0.6, 1.1)

        def pos(t, pid=pid, t0=t0, dv=dv, tours=tours, r0=r0):
            tt = max(t0, min(t0 + dv, t))
            u = (tt - t0) / dv
            P0 = sc.tel(pid, t0) + Vector((0, 0, 0.08))
            k_ = C.ease(u, "quad_in")
            # monte en arc puis spirale autour du centre du cadran
            th = math.atan2(P0.z - cible.z, P0.x - cible.x) + tours * 2 * math.pi * k_
            rr = r0 * (1 - k_) ** 1.2
            spi = cible + Vector((rr * math.cos(th), -0.25 * (1 - k_), rr * math.sin(th)))
            w_ = C.ease(min(1.0, u / 0.45), "sine_inout")
            haut = P0 + Vector((0, 0, 0.9 * math.sin(math.pi * min(1.0, u / 0.9))))
            return haut.lerp(spi, w_)

        def ech(t, t0=t0, dv=dv):
            u = (t - t0) / dv
            if u < 0 or u >= 1:
                return 0.0
            return max(1e-4, C.ease(min(1.0, u / 0.15), "back_out") * (1 - C.ease(max(0.0, (u - 0.55) / 0.45), "quad_in")))
        sc.ajouter(ob, pos, None, ech, face=True)


def retoucher_bulles(ctx, p, IMAGES, TEMPS, cible):
    """Après salle_personnages : efface (pop) ou aspire dans le cadran des bulles de messages restées en l'air."""
    for e in p.get("eteindre") or []:
        ob = bpy.data.objects.get("Bulle%03d" % int(e["message"]))
        if ob is None:
            continue
        t1 = float(e["t"])
        scs = lire_valeurs(ob, "scale", IMAGES)
        out = []
        for t, s in zip(TEMPS, scs):
            u = (t - t1) / 0.22
            if u <= 0:
                out.append(s)
            else:
                k = 1.0 + 0.18 * math.sin(math.pi * min(1.0, u / 0.35)) if u < 0.35 else (1 - C.ease((u - 0.35) / 0.65, "quad_in")) * 1.0
                out.append(s * max(1e-4, k) if u < 1 else Vector((1e-4,) * 3))
        C.cles_par_image(ob, "scale", out, IMAGES[0])
    a = p.get("aspirer")
    if a:
        rng = random.Random(5)
        t0, t1 = float(a["t0"]), float(a["t1"])
        ids = a["messages"]
        for j, i in enumerate(ids):
            ob = bpy.data.objects.get("Bulle%03d" % int(i))
            if ob is None:
                continue
            locs = lire_valeurs(ob, "location", IMAGES)
            scs = lire_valeurs(ob, "scale", IMAGES)
            ts = t0 + (t1 - t0 - 0.9) * j / max(1, len(ids) - 1)
            ks = min(range(len(TEMPS)), key=lambda k: abs(TEMPS[k] - ts))
            P0, S0 = locs[ks], scs[ks]
            th0 = math.atan2(P0.z - cible.z, P0.x - cible.x)
            r0 = math.hypot(P0.x - cible.x, P0.z - cible.z)
            tours = rng.choice((-1, 1)) * 1.1
            nl, ns = [], []
            for k, t in enumerate(TEMPS):
                if t <= ts:
                    nl.append(locs[k])
                    ns.append(scs[k])
                    continue
                u = min(1.0, (t - ts) / 0.9)
                kk = C.ease(u, "quad_in")
                th = th0 + tours * 2 * math.pi * kk
                rr = r0 * (1 - kk) ** 1.1
                y = P0.y + (cible.y - 0.25 - P0.y) * C.ease(u, "sine_inout")
                nl.append(Vector((cible.x + rr * math.cos(th), y, cible.z + rr * math.sin(th))))
                f = (1 - C.ease(u, "quad_in")) if u < 1 else 0.0
                ns.append(S0 * max(1e-4, f))
            C.cles_par_image(ob, "location", nl, IMAGES[0])
            C.cles_par_image(ob, "scale", ns, IMAGES[0])


# --------------------------------------------------------------------------
# Lumières (vacillement), poursuite, ticket, téléphone de fin
# --------------------------------------------------------------------------

def fonction_lumieres(cles):
    if not cles:
        return lambda t: 1.0
    ks = sorted([(float(c[0]), float(c[1]), c[2] if len(c) > 2 else "sine_inout") for c in cles])

    def fac(t):
        if t <= ks[0][0]:
            return ks[0][1]
        for a, b in zip(ks, ks[1:]):
            if t <= b[0]:
                return a[1] + (b[1] - a[1]) * C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), a[2])
        return ks[-1][1]
    return fac


def appliquer_lumieres(ctx, TEMPS, F0, fac, noms):
    for nom in noms:
        ob = bpy.data.objects.get(nom)
        if ob is None or ob.type != "LIGHT":
            continue
        e0 = ob.data.energy
        C.cles_par_image(ob.data, "energy", [e0 * fac(t) for t in TEMPS], F0)
    w = ctx.scene.world
    if w and w.node_tree:
        bg = next((n for n in w.node_tree.nodes if n.type == "BACKGROUND"), None)
        if bg:
            s0 = bg.inputs["Strength"].default_value
            C.cles_par_image(bg.inputs["Strength"], "default_value", [s0 * (0.35 + 0.65 * fac(t)) for t in TEMPS], F0)
    cyc = bpy.data.materials.get("Cyclorama")
    if cyc:
        b = next((n for n in cyc.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        lien = b.inputs["Emission Strength"].links[0] if b and b.inputs["Emission Strength"].links else None
        if lien:
            nt = cyc.node_tree
            mul = nt.nodes.new("ShaderNodeMath")
            mul.operation = "MULTIPLY"
            nt.links.new(lien.from_socket, mul.inputs[0])
            nt.links.new(mul.outputs[0], b.inputs["Emission Strength"])
            C.cles_par_image(mul.inputs[1], "default_value", [fac(t) for t in TEMPS], F0)


def poursuite(ctx, d, sc, TEMPS, F0):
    if not d:
        return
    pid = d["perso"]
    fcl = fonction_lumieres(d["cles"])
    sp = C.lumiere("Poursuite", "SPOT", (0, -3.0, 6.0), None, energie=900, couleur_=C.couleur(d.get("couleur", "#FFE7C2")),
                   taille=0.15)
    sp.data.spot_size = math.radians(float(d.get("angle", 22)))
    sp.data.spot_blend = 0.35
    cib = C.vide("PoursuiteCible")
    con = sp.constraints.new("TRACK_TO")
    con.target = cib
    con.track_axis = "TRACK_NEGATIVE_Z"
    con.up_axis = "UP_Y"
    locs, cibs = [], []
    for t in TEMPS:
        tt = max(0.0, t)
        h = sc.tete(pid, tt)
        cibs.append(h - Vector((0, 0, 0.45)))
        locs.append(h + Vector((0.6, -2.6, 4.6)))
    C.cles_par_image(sp, "location", locs, F0)
    C.cles_par_image(cib, "location", cibs, F0)
    C.cles_par_image(sp.data, "energy", [900 * fcl(t) for t in TEMPS], F0)


def ticket(ctx, tk, fente, TEMPS, F0):
    if not tk:
        return
    tw, th = 0.34, 0.34 * 1040 / 640
    m_t, nd = C._materiau("TicketM")
    img = bpy.data.images.load(ctx.chemin(tk["image"]), check_existing=True)
    tex = nd.n("ShaderNodeTexImage", image=img, interpolation="Cubic")
    bb = C.principled(nd, base=tex.outputs["Color"], rugosite=0.55)
    nd.lien(tex.outputs["Color"], bb.inputs["Emission Color"])
    bb.inputs["Emission Strength"].default_value = 0.2
    geo = nd.n("ShaderNodeNewGeometry")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(geo.outputs["Position"], sep.inputs[0])
    cache = nd.math("GREATER_THAN", sep.outputs[2], fente.z)
    tr = nd.n("ShaderNodeBsdfTransparent")
    nd.sortie_materiau(nd.mix_shader(cache, bb.outputs[0], tr.outputs[0]))
    m_t.surface_render_method = "DITHERED"
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    vs = [bm.verts.new(v) for v in ((-tw / 2, 0, -th / 2), (tw / 2, 0, -th / 2), (tw / 2, 0, th / 2), (-tw / 2, 0, th / 2))]
    f = bm.faces.new(vs)
    for lp in f.loops:
        lp[uvl].uv = (lp.vert.co.x / tw + 0.5, lp.vert.co.z / th + 0.5)
    if f.normal.y > 0:
        f.normal_flip()
    ob = C.objet_mesh("Ticket", bm, m_t)
    t0t, dt = float(tk["debut"]), float(tk["duree"])

    def pos_ticket(t):
        s = C.ease((t - t0t) / dt, "sine_inout") if t > t0t else 0.0
        s = min(1.0, s + 0.02 * math.sin(t * 40) * (0 < s < 1))
        return Vector((fente.x, fente.y - 0.01, fente.z + th / 2 + 0.01 - (th + 0.02) * s))
    C.cles_par_image(ob, "location", [pos_ticket(t) for t in TEMPS], F0)
    C.cles_par_image(ob, "rotation_euler", [Euler((math.radians(-8 * C.ease((t - t0t) / dt, "sine_inout") if t > t0t else 0), 0, 0))
                                            for t in TEMPS], F0)


def telephone_fin(ctx, tel, TEMPS, F0, rose):
    if not tel:
        return None
    info = C.telephone(ctx, ecran=ctx.chemin(tel["ecran"]), couleur_coque=tel.get("coque", "#2A1A22"),
                       force_ecran=0.0, nom="TelFin")
    rac = info["racine"]
    rac.scale = (float(tel.get("taille", 1.0)),) * 3
    tp = Vector(tel.get("position", [0.0, 0.1, 0.95]))
    t_tel = float(tel["t"])

    def pos_tel(t):
        u = (t - t_tel) / 1.0
        if u <= 0:
            return tp + Vector((0, 0, -2.6))
        s = C.ease(min(1.0, u), "back_out")
        flot = 0.02 * math.sin(2.1 * (t - t_tel)) if u > 1 else 0.0
        return tp + Vector((0, 0, -2.6 * (1 - s) + flot))

    def rot_tel(t):
        u = max(0.0, min(1.0, (t - t_tel) / 1.2))
        return Euler((0, 0, math.radians(-200 * (1 - C.ease(u, "quart_out")) + 4 * math.sin(0.9 * (t - t_tel)))))
    C.cles_par_image(rac, "location", [pos_tel(t) for t in TEMPS], F0)
    C.cles_par_image(rac, "rotation_euler", [rot_tel(t) for t in TEMPS], F0)
    if info["force"] is not None:
        C.cles_par_image(info["force"], "default_value",
                         [1.0 * C.ease((t - t_tel - 0.35) / 0.4, "quad_out") if t > t_tel + 0.35 else 0.0 for t in TEMPS], F0)
    C.onde(ctx, rose, ctx.f(t_tel + 0.05), duree=18, rayon=(0.2, 1.8), force=2.0, position=(tp.x, tp.y, 0.004),
           nom="OndeTel", finesse=0.07, interieur=0.1)
    return pos_tel


# --------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    fps = ctx.fps
    n = ctx.n
    rng = random.Random(int(p.get("graine", 5)))
    s_de, v_de, g0, g1 = fonction_gel(p)
    cam_f = SP.fonction_camera(p["camera"], float(p["tremble"]), float(p["derive"]))
    G["cam"] = lambda s: cam_f(v_de(s))[0]
    fac = fonction_lumieres(p.get("lumieres"))

    # 1. salle, personnages, messages, caméra (salle_personnages)
    SP.construire(ctx)
    sc = SS.Scene(ctx)
    IMAGES, TEMPS, F0 = sc.images, sc.temps, sc.f_debut

    # 2. décor, machine, ouverture, accessoires
    lum = decor(ctx, p, TEMPS, F0, fac)
    mc = machine(ctx, p, TEMPS, F0, s_de, fac, g0, g1)
    centre = mc["centre"]
    cible_cadran = centre + Vector((0, -0.2, 0))
    if p.get("titre_chute"):
        titre_chute(ctx, p["titre_chute"], TEMPS, F0, rng)
    coeurs(sc, p.get("coeurs"), s_de)
    jets(sc, p.get("jets"), sc.atelier, cible_cadran, s_de)
    sc.cuire()
    retoucher_bulles(ctx, p, IMAGES, TEMPS, cible_cadran)
    ticket(ctx, p.get("ticket"), mc["fente"], TEMPS, F0)
    pos_tel = telephone_fin(ctx, p.get("telephone_fin"), TEMPS, F0, mc["rose"])
    poursuite(ctx, p.get("poursuite"), sc, TEMPS, F0)

    # 3. lumières qui vacillent (salle, soleil)
    appliquer_lumieres(ctx, TEMPS, F0, fac, ["Plafond", "Cle", "Remplissage", "ContreRose", "ContreTeal"] + list(lum))

    # 4. secousses de caméra aux impacts (ajoutées aux clés posées par salle_personnages)
    secousses = [(float(a), float(b)) for a, b in p.get("secousses", [])]

    def choc(t):
        o = Vector((0, 0, 0))
        for ts, amp in secousses:
            u = t - ts
            if 0 <= u < 0.6:
                a = amp * math.exp(-u / 0.11)
                o += Vector((a * math.sin(2 * math.pi * 17 * u), 0.0, a * math.sin(2 * math.pi * 11 * u + 1.0)))
        return o
    cam = ctx.camera
    vise = next((c.target for c in cam.constraints if getattr(c, "target", None) is not None), None)
    cams = []
    for t in TEMPS:
        pos, cib, lens = cam_f(t)
        o = choc(t)
        cams.append((pos + o, cib + o * 0.6, lens))
    if secousses:
        C.cles_par_image(cam, "location", [c[0] for c in cams], F0)
        if vise is not None:
            C.cles_par_image(vise, "location", [c[1] for c in cams], F0)

    # 5. ancres du cadran
    proj = SP.Projecteur(*C.FORMATS[ctx.format])
    R = mc["R"]
    anc = {"fps": fps, "largeur": proj.largeur if hasattr(proj, "largeur") else C.FORMATS[ctx.format][0],
           "hauteur": C.FORMATS[ctx.format][1], "images": []}
    for k in range(2, n + 2):
        t = TEMPS[k]
        proj.regler(*cams[k])
        c = proj(Vector((centre.x, centre.y - 0.19, centre.z)))
        hautc = proj(Vector((centre.x, centre.y - 0.19, centre.z + R)))
        f_ = proj(mc["fente"])
        e = {"t": round(t, 4)}
        if c and hautc:
            e["cadran"] = [round(c[0], 1), round(c[1], 1)]
            e["rayon"] = round(math.hypot(hautc[0] - c[0], hautc[1] - c[1]), 1)
        if f_:
            e["fente"] = [round(f_[0], 1), round(f_[1], 1)]
        if pos_tel:
            q = proj(pos_tel(t) + Vector((0, -0.05, 0)))
            if q:
                e["tel"] = [round(q[0], 1), round(q[1], 1)]
        anc["images"].append(e)
    C.ecrire_annexe(ctx, "cadran.json", anc)

    # 6. rendu d'une partie seulement (deux moitiés en parallèle)
    rp = p.get("rendu_plage")
    if rp and not ctx.args.images:
        ctx.scene.frame_start = max(1, 1 + int(round(float(rp[0]) * fps)))
        ctx.scene.frame_end = min(n, int(round(float(rp[1]) * fps)))
        print("RENDU_PLAGE : images %d a %d" % (ctx.scene.frame_start, ctx.scene.frame_end))


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
