"""Gabarit tops_cadran : le « Friendzone Meter » de fête foraine, sur une scène de velours rouge (pubs d’appli en format « top »).

Écrit pour la pub « Top 5 des preuves qu'il ou elle te kiffe ». Tous les temps du JSON sont en secondes de
VIDÉO ; `plage` [t0, t1] rend seulement ce morceau (l'image 1 du rendu = t0).

Décor : rideau de velours plissé, plancher laqué qui reflète, guirlandes d'ampoules floues au fond, rampe
d'ampoules au pied du rideau. Au centre, la machine : un grand cadran de jauge (laque rouge, lunette dorée,
couronne d'ampoules qui chenillent), face crème graduée 0 / 50 / 100 avec bande dégradée rouge -> rose pâle,
« FRIENDZONE / METER », aiguille d'encre à pointe rose, moyeu en cœur ; pied doré, boîte à ticket et sa fente.

- `titre_chute` : lettres 3D épaisses au liseré encre (même effet que l'ouverture des tops, salle_scenes) qui
  tombent du ciel et s'écrasent sur le plancher sur des temps forts (aplatissement, rebond, onde au sol,
  poussière) ; `disparition` : instant où elles sont retirées.
- `aiguille` : clés [t, valeur 0..100, ease] ; `tremblements` [[t0, t1, amplitude, frequence]] ;
  `affolement` [[t0, t1, centre, ecart]] (l'aiguille saute au hasard) ; butées à -3 et 103.
- `ampoules` : [[t, mode, vitesse]] (mode chenille | plein | fou | eteint) ; `eclats` [t] : toutes les ampoules
  flashent puis retombent.
- `lumiere` : [[t, facteur, ease]] multiplie toutes les lumières de la scène, ampoules comprises (panne) ;
  `ampoules_lumiere` (option) : même chose pour la seule couronne d'ampoules (elles peuvent briller dans le noir) ;
  `poursuite` : [[t, facteur, ease]] projecteur de poursuite étroit sur le cadran.
- `ticket` : {debut, duree, image} le ticket sort de la fente ; `telephone` : {t, ecran, position} un téléphone
  monte du plancher et s'allume ; `camera` : [{t, az, el, d, cible, lentille, ease}] ; `secousses` [[t, amplitude]].

Écrit <nom>_ancres.json : position à l'écran (pixels du cadre final) du centre du cadran, rayon du cadran,
fente du ticket et écran du téléphone, image par image.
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
from mathutils import Euler, Matrix, Vector  # noqa: E402

ENCRE = "#241019"
DEFAUTS = {
    "duree": 36.2, "plage": None, "graine": 5, "echantillons": 32, "vue": "AgX", "look": "AgX - Medium High Contrast",
    "exposition": 0.0, "accent": "#FF3D7F", "flou": 3.2, "tremble": 0.6,
    "cadran": {"centre": [0.0, 1.0, 2.25], "rayon": 0.955, "titre": "FRIENDZONE", "sous_titre": "METER", "ampoules": 32},
    "aiguille": [[0, 50, "sine_inout"]], "tremblements": [], "affolement": [],
    "ampoules": [[0, "chenille", 1.2]], "eclats": [],
    "lumiere": [[0, 1.0, "constant"]], "poursuite": [[0, 0.0, "constant"]],
    "titre_chute": None, "ticket": None, "telephone": None,
    "camera": [{"t": 0, "az": 0, "el": 5, "d": 6.4, "cible": [0, 1.0, 1.15], "lentille": 35}],
    "secousses": [],
}


# --------------------------------------------------------------------------
# Outils
# --------------------------------------------------------------------------

def courbe(cles, t, defaut=0.0):
    """Clés [[t, valeur, ease]] -> valeur à t (l'ease d'une clé vaut jusqu'à la suivante)."""
    if not cles:
        return defaut
    ks = sorted(cles, key=lambda k: float(k[0]))
    if t <= ks[0][0]:
        return float(ks[0][1])
    for a, b in zip(ks, ks[1:]):
        if t <= b[0]:
            e = a[2] if len(a) > 2 else "sine_inout"
            s = C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), e)
            return float(a[1]) + (float(b[1]) - float(a[1])) * s
    return float(ks[-1][1])


def mat_valeur(nom, base, rugosite=0.4, emission=None, force=0.0, vernis=0.0, metal=0.0):
    """Principled dont la force d'émission est une prise Valeur (à animer). Renvoie (matériau, prise)."""
    m, nd = C._materiau(nom)
    fv = nd.valeur(force)
    fv.label = "Force"
    b = C.principled(nd, base=base, rugosite=rugosite, vernis=vernis, vernis_rugosite=0.05, metal=metal)
    nd._entree(b.inputs["Emission Color"], emission or base)
    nd.lien(fv.outputs[0], b.inputs["Emission Strength"])
    nd.sortie_materiau(b.outputs[0])
    return m, fv.outputs[0]


def maillage_texte_plat(contenu, fonte, taille, nom, epaisseur=0.0):
    """Texte en maillage dans le plan XZ (face -Y), centré en x et en z."""
    me, mn, mx = C.texte_en_maillage(contenu, fonte, taille=taille, nom=nom)
    cx, cz = (mn.x + mx.x) / 2, (mn.z + mx.z) / 2
    me.transform(Matrix.Translation((-cx, 0, -cz)))
    if epaisseur > 0:
        bm = bmesh.new()
        bm.from_mesh(me)
        res = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])
        vs = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, verts=vs, vec=(0, epaisseur, 0))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(me)
        bm.free()
    return me, mx.x - mn.x, mx.z - mn.z


def anneau_secteur(nom, r0, r1, a0, a1, y, couleurs, n=120):
    """Bande de jauge (secteur d'anneau) dans le plan XZ, angles en degrés depuis le haut (horaire),
    couleur par sommet le long de l'arc (attribut « Col »)."""
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")
    rangs = []
    for i in range(n + 1):
        u = i / n
        a = math.radians(a0 + (a1 - a0) * u)
        rangs.append((bm.verts.new((r0 * math.sin(a), y, r0 * math.cos(a))),
                      bm.verts.new((r1 * math.sin(a), y, r1 * math.cos(a))), u))
    for (v0, v1, u), (w0, w1, u2) in zip(rangs, rangs[1:]):
        f = bm.faces.new((v0, w0, w1, v1))
        for lp in f.loops:
            uu = u if lp.vert in (v0, v1) else u2
            lp[col] = degrade(couleurs, uu)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    m, nd = C._materiau(nom + "M")
    at = nd.n("ShaderNodeVertexColor", layer_name="Col")
    b = C.principled(nd, base=at.outputs["Color"], rugosite=0.45, vernis=0.2)
    nd.lien(at.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 0.12
    nd.sortie_materiau(b.outputs[0])
    return C.objet_mesh(nom, bm, m)


def degrade(couleurs, u):
    """couleurs = [(u, (r, g, b, a) linéaire)...] -> couleur à u."""
    for (ua, ca), (ub, cb) in zip(couleurs, couleurs[1:]):
        if u <= ub:
            s = (u - ua) / max(1e-6, ub - ua)
            return tuple(ca[k] + (cb[k] - ca[k]) * s for k in range(4))
    return couleurs[-1][1]


def coeur_points(echelle, n=90):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x * echelle, (y + 2.5) * echelle))
    return pts


# --------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    fps = ctx.fps
    rng = random.Random(int(p.get("graine", 5)))
    pl = p.get("plage") or [0.0, float(p["duree"])]
    T0, T1 = float(pl[0]), float(pl[1])
    n = max(2, int(round((T1 - T0) * fps)))
    ctx.n = n
    ctx.scene.frame_end = n
    temps = [T0 + k / fps for k in range(n)]           # image k + 1
    F = lambda t: 1 + int(round((t - T0) * fps))       # noqa: E731
    LARG, HAUT = C.FORMATS[ctx.format]
    rose = C.couleur("#FF3D7F")
    or_ = C.couleur("#E7B65A")

    # ---------------- monde, plancher, rideau ----------------
    C.monde(ctx, fond="degrade", haut="#12020A", bas="#060104", nebuleuse=0.0, reflets=0.55, eclairage=0.22,
            accent=rose, accent2=C.couleur("#FFB04A"))
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=20.0)
    m_sol = C.mat_plastique("Plancher", C.couleur("#1E0509"), rugosite=0.16, vernis=0.7)
    C.objet_mesh("Plancher", bm, m_sol)

    bm = bmesh.new()
    nx, nz, L, H, y0 = 420, 3, 20.0, 11.0, 4.3
    cols = []
    for i in range(nx + 1):
        x = -L / 2 + L * i / nx
        dy = 0.26 * math.sin(x * 2.5) + 0.09 * math.sin(x * 5.9 + 1.3) + 0.04 * math.sin(x * 11.0 + 0.4)
        cols.append([bm.verts.new((x, y0 + dy, H * j / nz - 0.02)) for j in range(nz + 1)])
    for i in range(nx):
        for j in range(nz):
            bm.faces.new((cols[i][j], cols[i + 1][j], cols[i + 1][j + 1], cols[i][j + 1]))
    m_vel, nd = C._materiau("Velours")
    b = C.principled(nd, base=C.couleur("#5E0918"), rugosite=0.85, speculaire=0.2)
    b.inputs["Sheen Weight"].default_value = 1.0
    b.inputs["Sheen Roughness"].default_value = 0.32
    b.inputs["Sheen Tint"].default_value = (1.0, 0.42, 0.5, 1.0)
    nd.sortie_materiau(b.outputs[0])
    C.objet_mesh("Rideau", bm, m_vel, lisse=True)

    # ---------------- ampoules du fond (guirlandes floues + rampe) ----------------
    eclairage_fond = []                 # (prise, force de base)
    for s in range(3):
        ys, z0, sag = 2.7 + 0.45 * s, 5.4 + 0.35 * s, 0.75 + 0.15 * s
        m_g, pr = mat_valeur("Guirlande%d" % s, C.couleur("#FFE2B0"), emission=C.couleur("#FFC07A"), force=9.0)
        eclairage_fond.append((pr, 9.0))
        nb = 24
        for k in range(nb):
            u = k / (nb - 1)
            x = -5.2 + 10.4 * u + (0.3 if s == 1 else 0.0)
            z = z0 - sag * 4 * u * (1 - u)
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.04)
            ob = C.objet_mesh("GuirlandeA%d_%d" % (s, k), bm, m_g, lisse=True)
            ob.location = (x, ys, z)
    m_r, pr = mat_valeur("Rampe", C.couleur("#FFE2B0"), emission=C.couleur("#FFB36B"), force=6.0)
    eclairage_fond.append((pr, 6.0))
    for k in range(30):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.05)
        ob = C.objet_mesh("RampeA%d" % k, bm, m_r, lisse=True)
        ob.location = (-7.25 + 0.5 * k, 3.75, 0.08)

    # ---------------- la machine ----------------
    cd = p["cadran"]
    CX, CY, CZ = cd["centre"]
    R = float(cd["rayon"])
    racine = C.vide("Cadran", (CX, CY, CZ))
    m_laque = C.mat_plastique("Laque", C.couleur("#B3122C"), rugosite=0.22, vernis=1.0)
    m_or = C.mat_metal("Or", or_, rugosite=0.2)
    m_encre = C.mat_plastique("EncreM", C.couleur(ENCRE), rugosite=0.5)
    m_creme, pr_creme = mat_valeur("Creme", C.couleur("#FFF2E2"), force=0.16, rugosite=0.5)
    corps = C.cylindre("CadranCorps", R * 1.31, 0.34, m_laque, segments=128, parent=racine)
    corps.rotation_euler = (math.radians(90), 0, 0)
    for nom, rr, ep, yy in (("Lunette", R + 0.035, 0.06, -0.19), ("BordCorps", R * 1.31, 0.035, -0.17)):
        bm = bmesh.new()                          # tore (lunette dorée) autour de l'axe Y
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
        ob = C.objet_mesh(nom, bm, m_or, parent=racine, lisse=True)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=128, radius=R)
    bmesh.ops.transform(bm, matrix=Matrix.Rotation(math.radians(90), 4, "X"), verts=bm.verts[:])
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=(0, -0.185, 0))
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    C.objet_mesh("Face", bm, m_creme, parent=racine)
    # bande dégradée (0 = rouge vif, 100 = rose pâle)
    bande = anneau_secteur("Bande", 0.62 * R, 0.76 * R, -120, 120, -0.19,
                           [(0.0, C.couleur("#D90F2E")), (0.5, C.couleur("#FF5A8E")), (1.0, C.couleur("#F7CCD8"))])
    bande.parent = racine
    # graduations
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
    for txt, v, rr, tl in (("0", 0, 0.47, 0.17), ("50", 50, 0.47, 0.17), ("100", 100, 0.47, 0.17)):
        me, w, h = maillage_texte_plat(txt, f_black, tl * R / 0.955, "Num" + txt)
        a = math.radians(-120 + 2.4 * v)
        ob = bpy.data.objects.new("Num" + txt, me)
        C.lier(ob)
        ob.parent = racine
        me.materials.append(m_encre)
        ob.location = (rr * R * math.sin(a), -0.194, rr * R * math.cos(a))
    for txt, z, tl, coul in ((cd["titre"], -0.50, 0.128, m_encre), (cd["sous_titre"], -0.665, 0.10, None)):
        me, w, h = maillage_texte_plat(txt, f_black, tl * R / 0.955, "Titre" + txt)
        ob = bpy.data.objects.new("Titre" + txt, me)
        C.lier(ob)
        ob.parent = racine
        me.materials.append(coul or C.mat_plastique("RoseTitre", C.couleur("#C8102E"), rugosite=0.4))
        ob.location = (0, -0.194, z * R / 0.955)
    # aiguille
    pts_lame = [(-0.036, -0.17), (0.036, -0.17), (0.013, 0.79), (-0.013, 0.79)]
    pts_pointe = [(-0.0135, 0.785), (0.0135, 0.785), (0.0, 0.875)]
    piv = C.vide("AiguillePivot", (0, -0.215, 0), parent=racine)
    me = C.contour_en_maillage([(x * R / 0.955, y * R / 0.955) for x, y in pts_lame], 0.022, 0.006, "Lame")
    ob = bpy.data.objects.new("Lame", me)
    C.lier(ob)
    ob.parent = piv
    me.materials.append(m_encre)
    m_pointe = C.mat_emission("PointeM", C.couleur("#FF2E63"), 2.2)
    me = C.contour_en_maillage([(x * R / 0.955, y * R / 0.955) for x, y in pts_pointe], 0.024, 0.004, "Pointe")
    ob = bpy.data.objects.new("Pointe", me)
    C.lier(ob)
    ob.parent = piv
    me.materials.append(m_pointe)
    # moyeu en cœur
    m_coeur = C.mat_plastique("CoeurM", C.couleur("#D3122F"), rugosite=0.18, vernis=1.0)
    me = C.contour_en_maillage(coeur_points(0.0082 * R / 0.955), 0.07, 0.025, "Coeur")
    ob = bpy.data.objects.new("Coeur", me)
    C.lier(ob)
    ob.parent = racine
    me.materials.append(m_coeur)
    ob.location = (0, -0.262, -0.01)
    C.cylindre("Axe", 0.05, 0.08, m_or, parent=racine, position=(0, -0.22, 0)).rotation_euler = (math.radians(90), 0, 0)
    # couronne d'ampoules
    NB = int(cd.get("ampoules", 32))
    ampoules = []
    for k in range(NB):
        a = 2 * math.pi * k / NB
        pos = Vector((1.17 * R * math.sin(a), -0.2, 1.17 * R * math.cos(a)))
        m_a, pr = mat_valeur("Ampoule%d" % k, C.couleur("#7A5E52"), emission=C.couleur("#FFC98A"), force=0.0,
                             rugosite=0.15)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.052 * R / 0.955)
        ob = C.objet_mesh("Ampoule%d" % k, bm, m_a, parent=racine, lisse=True)
        ob.location = pos
        C.cylindre("Douille%d" % k, 0.04, 0.05, m_or, segments=16, parent=racine,
                   position=(pos.x, -0.16, pos.z)).rotation_euler = (math.radians(90), 0, 0)
        ampoules.append(pr)
    # pied, socle, boîte à ticket
    C.cylindre("Colonne", 0.17, CZ - 1.25 * R + 0.1, m_or, segments=48,
               position=(CX, CY, (CZ - 1.25 * R + 0.1) / 2))
    C.boite_arrondie("Socle", (1.15, 1.0, 0.24), 0.05, m_laque, position=(CX, CY, 0.12))
    C.boite_arrondie("SocleOr", (1.22, 1.07, 0.05), 0.02, m_or, position=(CX, CY, 0.25))
    zb = 0.86
    C.boite_arrondie("BoiteTicket", (0.66, 0.36, 0.46), 0.05, m_laque, position=(CX, CY - 0.2, zb))
    C.boite_arrondie("BoiteOr", (0.70, 0.30, 0.04), 0.015, m_or, position=(CX, CY - 0.2, zb + 0.25))
    fente_y = CY - 0.2 - 0.18
    m_noir = C.mat_plastique("Fente", C.couleur("#080204"), rugosite=0.6)
    C.boite_arrondie("Fente", (0.44, 0.03, 0.045), 0.01, m_noir, position=(CX, fente_y - 0.005, zb - 0.03))
    fente = Vector((CX, fente_y - 0.02, zb - 0.03))

    # ---------------- ticket ----------------
    tk = p.get("ticket")
    if tk:
        tw, th = 0.34, 0.34 * 1040 / 640
        m_t, nd = C._materiau("TicketM")
        img = bpy.data.images.load(ctx.chemin(tk["image"]), check_existing=True)
        tex = nd.n("ShaderNodeTexImage", image=img, interpolation="Cubic")
        bb = C.principled(nd, base=tex.outputs["Color"], rugosite=0.55)
        nd.lien(tex.outputs["Color"], bb.inputs["Emission Color"])
        bb.inputs["Emission Strength"].default_value = 0.35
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
            for lp in f.loops:
                pass
        ticket = C.objet_mesh("Ticket", bm, m_t)
        t0t, dt = float(tk["debut"]), float(tk["duree"])

        def pos_ticket(t):
            s = C.ease((t - t0t) / dt, "sine_inout") if t > t0t else 0.0
            # sortie par petits à-coups d'imprimante
            s = min(1.0, s + 0.02 * math.sin(t * 40) * (0 < s < 1))
            return Vector((fente.x, fente.y - 0.01, fente.z + th / 2 + 0.01 - (th + 0.02) * s))
        C.cles_par_image(ticket, "location", [pos_ticket(t) for t in temps], 1)
        C.cles_par_image(ticket, "rotation_euler", [Euler((math.radians(-8 * C.ease((t - t0t) / dt, "sine_inout") if t > t0t else 0), 0, 0)) for t in temps], 1)

    # ---------------- téléphone de fin ----------------
    tel = p.get("telephone")
    tel_info = None
    if tel:
        info = C.telephone(ctx, ecran=ctx.chemin(tel["ecran"]), couleur_coque=tel.get("coque", "#2A1A22"),
                           force_ecran=0.0, nom="TelFin")
        rac = info["racine"]
        tp = Vector(tel.get("position", [0.0, 0.1, 0.95]))
        t_tel = float(tel["t"])

        def pos_tel(t):
            u = (t - t_tel) / 1.0
            if u <= 0:
                return tp + Vector((0, 0, -2.4))
            s = C.ease(min(1.0, u), "back_out")
            flot = 0.02 * math.sin(2.1 * (t - t_tel)) if u > 1 else 0.0
            return tp + Vector((0, 0, -2.4 * (1 - s) + flot))

        def rot_tel(t):
            u = max(0.0, min(1.0, (t - t_tel) / 1.2))
            return Euler((0, 0, math.radians(-200 * (1 - C.ease(u, "quart_out")) + 4 * math.sin(0.9 * (t - t_tel)))))
        C.cles_par_image(rac, "location", [pos_tel(t) for t in temps], 1)
        C.cles_par_image(rac, "rotation_euler", [rot_tel(t) for t in temps], 1)
        if info["force"] is not None:
            C.cles_par_image(info["force"], "default_value",
                             [1.15 * C.ease((t - t_tel - 0.35) / 0.4, "quad_out") if t > t_tel + 0.35 else 0.0 for t in temps], 1)
        C.onde(ctx, rose, F(t_tel + 0.05), duree=18, rayon=(0.2, 1.8), force=2.0, position=(tp.x, tp.y, 0.004),
               nom="OndeTel", finesse=0.07, interieur=0.1)
        tel_info = (info, tp, pos_tel)

    # ---------------- lumières ----------------
    centre = Vector((CX, CY - 0.2, CZ))
    L_ = {}
    L_["cle"] = C.lumiere("Cle", "SPOT", (-1.9, -3.6, 5.6), tuple(centre), energie=1100, couleur_=C.couleur("#FFE6CF"), taille=0.35)
    L_["face"] = C.lumiere("Face", "AREA", (0.4, -6.5, 2.4), tuple(centre), energie=260, couleur_=C.couleur("#FFEDE6"), taille=3.0, ombre=False)
    L_["contre_g"] = C.lumiere("ContreG", "AREA", (-3.2, 2.6, 3.2), tuple(centre), energie=700, couleur_=C.couleur("#FF3D7F"), taille=0.6, taille_y=4.0)
    L_["contre_d"] = C.lumiere("ContreD", "AREA", (3.2, 2.4, 3.0), tuple(centre), energie=650, couleur_=C.couleur("#FF2436"), taille=0.6, taille_y=4.0)
    L_["rideau_g"] = C.lumiere("RideauG", "SPOT", (-2.6, 0.6, 0.15), (-3.2, 4.2, 3.6), energie=1500, couleur_=C.couleur("#FF2E63"), taille=0.2)
    L_["rideau_d"] = C.lumiere("RideauD", "SPOT", (2.6, 0.6, 0.15), (3.2, 4.2, 3.6), energie=1500, couleur_=C.couleur("#E0157A"), taille=0.2)
    L_["sol"] = C.lumiere("SolChaud", "AREA", (0, -1.5, 4.5), (0, -0.8, 0), energie=220, couleur_=C.couleur("#FFC7A0"), taille=3.0, ombre=False)
    for k in ("contre_g", "contre_d", "sol", "face"):
        L_[k].data.specular_factor = 0.0
    for k, nom in (("cle", 40), ("rideau_g", 34), ("rideau_d", 34)):
        L_[k].data.spot_size = math.radians(nom)
        L_[k].data.spot_blend = 0.55
    pour = C.lumiere("Poursuite", "SPOT", (0.7, -4.8, 7.6), tuple(centre), energie=1500, couleur_=C.couleur("#FFF4EA"), taille=0.12)
    pour.data.spot_size = math.radians(17)
    pour.data.spot_blend = 0.18
    fac = [max(0.0, courbe(p["lumiere"], t, 1.0)) for t in temps]
    fpo = [max(0.0, courbe(p["poursuite"], t, 0.0)) for t in temps]
    for k, ob in L_.items():
        e0 = ob.data.energy
        C.cles_par_image(ob.data, "energy", [e0 * f for f in fac], 1)
    e0 = pour.data.energy
    C.cles_par_image(pour.data, "energy", [e0 * f for f in fpo], 1)
    for pr, f0 in eclairage_fond:
        C.cles_par_image(pr, "default_value", [f0 * min(1.0, f) for f in fac], 1)
    C.cles_par_image(pr_creme, "default_value", [0.16 * max(0.12, min(1.0, f)) for f in fac], 1)
    # éclairage du monde (reflets, ambiance) : suit la panne
    for nd_ in ctx.scene.world.node_tree.nodes:
        if nd_.type == "BACKGROUND" and abs(nd_.inputs["Strength"].default_value - 1.0) > 1e-3:
            s0 = nd_.inputs["Strength"].default_value
            C.cles_par_image(nd_.inputs["Strength"], "default_value", [s0 * max(0.1, min(1.0, f)) for f in fac], 1)

    # ampoules du cadran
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
    vals = [[] for _ in range(NB)]
    fac_a = [max(0.0, courbe(p["ampoules_lumiere"], t, 1.0)) for t in temps] if p.get("ampoules_lumiere") else fac
    for fi, t in enumerate(temps):
        mode, vit = mode_a(t)
        ec = 0.0
        for te in eclats:
            u = t - te
            if 0 <= u < 0.6:
                ec = max(ec, math.exp(-u / 0.14))
        for k in range(NB):
            if mode == "chenille":
                ph = (k / 4.0 - t * vit) % 1.0
                v = 0.16 + 0.84 * (0.5 + 0.5 * math.cos(2 * math.pi * ph)) ** 6
            elif mode == "plein":
                v = 0.85
            elif mode == "fou":
                cle_ = (k, int(t * 22))
                if cle_ not in fou:
                    fou[cle_] = rb.random()
                v = fou[cle_] ** 0.6
            else:
                v = 0.0
            v = max(v, ec)
            vals[k].append(11.0 * v * min(1.0, fac_a[fi]))
    for k in range(NB):
        C.cles_par_image(ampoules[k], "default_value", vals[k], 1)

    # ---------------- aiguille ----------------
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
        v = courbe(p["aiguille"], t, 50.0)
        for a0, a1, amp, fr in p.get("tremblements", []):
            if a0 <= t <= a1:
                env = max(0.0, math.sin(math.pi * (t - a0) / max(1e-6, a1 - a0))) ** 0.5
                v += amp * env * (0.6 * math.sin(2 * math.pi * fr * t) + 0.4 * math.sin(2 * math.pi * fr * 1.73 * t + 1.1))
        for a0, a1, pts in aff:
            if a0 <= t <= a1:
                for (ta, va), (tb, vb) in zip(pts, pts[1:]):
                    if ta <= t <= tb:
                        s = C.ease((t - ta) / (tb - ta), "quad_out")
                        v = va + (vb - va) * s
                        break
        return max(-3.0, min(103.0, v))
    C.cles_par_image(piv, "rotation_euler", [Euler((0, math.radians(-120 + 2.4 * valeur(t)), 0)) for t in temps], 1)

    # ---------------- titre qui tombe (ouverture standard des tops) ----------------
    tc = p.get("titre_chute")
    if tc:
        m_ct = SS.mat_encre_contour("Encre3D")
        y_l = float(tc.get("y", -0.9))
        t_cache = float(tc.get("disparition", 1e9))
        m_pous = C.mat_plastique("Poussiere", C.couleur("#F6D3DB"), rugosite=1.0)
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
                u = (t - t_cache - 0.06 * i) / 0.42
                enf = -(h + 0.35) * C.ease(min(1.0, u), "quad_in") if u > 0 else 0.0
                locs.append(P_ + Vector((0, 0, h / 2 + enf)))
                rots.append(Euler((rr.x, rr.y, rr.z)))
                scs.append(ss if u < 1.2 else Vector((0.0001, 0.0001, 0.0001)))
            C.cles_par_image(rac, "location", locs, 1)
            C.cles_par_image(rac, "rotation_euler", rots, 1)
            C.cles_par_image(rac, "scale", scs, 1)
            C.onde(ctx, C.couleur(d["couleur"]), F(ti), duree=16, rayon=(0.15, 1.6 if h > 1.2 else 1.1), force=2.4,
                   position=(x, y_l, 0.004), nom=nom + "Onde", finesse=0.07, interieur=0.12)
            # poussière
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
                o = Vector((x + math.cos(a) * w * 0.35, y_l + math.sin(a) * 0.15, 0.03))
                dl, ds = [], []
                for t in temps:
                    u = t - ti
                    if u < 0 or u > vie:
                        dl.append(o)
                        ds.append(Vector((0.0001,) * 3))
                        continue
                    k = 1 - math.exp(-u / 0.18)
                    dl.append(o + Vector((math.cos(a) * vit * 0.45 * k, math.sin(a) * vit * 0.3 * k, dz * k)))
                    s = taille * (0.4 + 1.6 * k) * (1 - (u / vie) ** 2)
                    ds.append(Vector((s, s, s * 0.8)))
                C.cles_par_image(obp, "location", dl, 1)
                C.cles_par_image(obp, "scale", ds, 1)

    # ---------------- caméra ----------------
    cam, vise = C.camera(ctx, (0, -6, 1.5), (0, 1, 1.2), 35.0, flou=float(p.get("flou", 3.2)))
    cam_f = SP.fonction_camera(p["camera"], float(p.get("tremble", 0.6)), 0.6)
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
    C.cles_par_image(cam.data.dof, "focus_distance",
                     [max(0.5, (Vector((CX, CY - 0.2, CZ * 0.75)) - c[0]).length) for c in cams], 1)

    # ---------------- rendu, ancres ----------------
    ctx.scene.eevee.ray_tracing_method = "PROBE"
    C.compositeur(ctx, bloom=0.55, seuil=1.0, taille=0.62, vignette=0.3)
    proj = SP.Projecteur(LARG, HAUT)
    anc = {"fps": fps, "t0": T0, "largeur": LARG, "hauteur": HAUT, "images": []}
    for k, t in enumerate(temps):
        proj.regler(*cams[k])
        c = proj(Vector((CX, CY - 0.19, CZ)))
        hautc = proj(Vector((CX, CY - 0.19, CZ + R)))
        f_ = proj(fente)
        e = {"t": round(t, 4)}
        if c and hautc:
            e["cadran"] = [round(c[0], 1), round(c[1], 1)]
            e["rayon"] = round(math.hypot(hautc[0] - c[0], hautc[1] - c[1]), 1)
        if f_:
            e["fente"] = [round(f_[0], 1), round(f_[1], 1)]
        if tel_info:
            q = proj(tel_info[2](t) + Vector((0, -0.05, 0)))
            if q:
                e["tel"] = [round(q[0], 1), round(q[1], 1)]
        anc["images"].append(e)
    C.ecrire_annexe(ctx, "ancres.json", anc)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
