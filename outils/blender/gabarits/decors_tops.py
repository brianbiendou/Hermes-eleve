"""Gabarit decors_tops : les mises en scène de salle_scenes dans d'autres décors que la salle blanche.

Pensé pour des pubs d’appli en format « top » (par exemple « Top 3 des signes que tu parles trop de toi » dans la loge, « Top 3
des personnes de ton groupe WhatsApp » sur le plateau). Tout ce que savent faire salle_personnages et
salle_scenes reste disponible (personnages, états, messages, gel, téléphone, textes3d avec impacts,
bulles_tete...) ; ce gabarit ajoute (tous les temps en secondes de VIDÉO, le gel est respecté) :

- `decor` : "loge" (loge d'artiste la nuit : grand miroir de star cerclé d'ampoules, rideaux de
  velours, sol laqué) ou "plateau" (plateau de remise de prix : podium à trois marches, barres
  lumineuses, poursuites). Les couleurs de la pièce viennent de `salle` (couleur, contre-jours...).
- `miroir` : {position, largeur, hauteur, bas} ; `ampoules` : {niveau: [[t, n]], chenillard: [t0, t1],
  flashs: [t], couleur} (les ampoules du miroir) ; `rideaux` : {ecart, couleur}.
- `rouge` : {texte, t, duree, couleur, hauteur, z, police} mot écrit au rouge à lèvres sur le miroir.
- `ballons` : [{texte, perso, couleur, hauteur, decalage, cles: [[t, ech, ease]], eclate}] lettres-ballons
  au bout d'une ficelle tenue par le personnage ; `eclate` : le ballon éclate (éclats, confettis,
  anneau, flash).
- `podium` : {position, largeur, profondeur, marches: [{rang, x, h}], couleurs} ; `barres` :
  {nombre, rayon, flashs: [t]} barres lumineuses derrière ; `faisceaux` : [{position, couleur,
  angle, longueur, cles: [[t, [x, y, z], ease]], force}] poursuites (cône lumineux + vrai spot).
- `sauts` : [{perso, t, depart: [x, y], duree, hauteur}] le personnage saute de `depart` (au sol)
  sur sa `position` à la hauteur `hauteur` (une marche du podium).
- `couronnes` : [{perso, t}] ; `medailles` : [{perso, t, couleur}].
- `confettis` : [{t, origine: [x, y, z], nombre, vitesse, couleurs}] rafales de confettis.
- `poussiere` : true = nuages de poussière à chaque impact de `textes3d` ; `couleur_poussiere`.
- `lumieres` : [[t, facteur, ease]] (comme salle_scenes, étendu aux lumières du décor).

Écrit <nom>_accessoires.json (salle_scenes) et <nom>_avatars.json : sommet de la tête de chaque
personnage à l'écran, image par image (pixels du cadre final), sauts compris.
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

DEFAUTS = dict(SS.DEFAUTS)
DEFAUTS.update({
    "decor": None, "miroir": None, "ampoules": None, "rideaux": None, "rouge": None, "ballons": [],
    "podium": None, "barres": None, "faisceaux": [], "sauts": [], "couronnes": [], "medailles": [],
    "confettis": [], "poussiere": True, "couleur_poussiere": "#C9A27A",
})


class Gel:
    def __init__(self, p):
        g = p.get("gel")
        self.g0, self.g1 = (float(g[0]), float(g[1])) if g else (1e9, 1e9)

    def s(self, t):
        if t <= self.g0:
            return t
        if t < self.g1:
            return self.g0
        return t - (self.g1 - self.g0)


def lisse(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def mat_brillant(nom, hexa, rugosite=0.2, emission=0.1, vernis=0.8, metal=0.0):
    m, nd = C._materiau(nom)
    c = C.couleur(hexa) if isinstance(hexa, str) else hexa
    b = C.principled(nd, base=c, metal=metal, rugosite=rugosite, vernis=vernis, vernis_rugosite=0.05,
                     speculaire=0.6, emission=c, emission_force=emission)
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_emission_anim(nom, hexa, force):
    """Émission dont la force est une prise animable (renvoie matière, prise)."""
    m, nd = C._materiau(nom)
    fv = nd.valeur(force)
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], C.couleur(hexa) if isinstance(hexa, str) else hexa)
    nd.lien(fv.outputs[0], e.inputs["Strength"])
    nd.sortie_materiau(e.outputs[0])
    return m, fv.outputs[0]


def maillage_bm(nom, construire_bm, mats):
    bm = bmesh.new()
    construire_bm(bm)
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    return me


def fonction_cles(cles, defaut=1.0):
    """[[t, valeur, ease]] -> f(t) (interpolation avec l'ease de la clé de départ)."""
    ks = sorted([(float(c[0]), float(c[1]), c[2] if len(c) > 2 else "sine_inout") for c in (cles or [])])
    if not ks:
        return lambda t: defaut

    def f(t):
        if t <= ks[0][0]:
            return ks[0][1]
        for a, b in zip(ks, ks[1:]):
            if t <= b[0]:
                return a[1] + (b[1] - a[1]) * C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), a[2])
        return ks[-1][1]
    return f


# --------------------------------------------------------------------------
# La loge
# --------------------------------------------------------------------------

def loge(sc, p, G):
    ctx = sc.ctx
    d = p.get("miroir") or {}
    X, Y = d.get("position", [0.0, 1.45])
    W, H = float(d.get("largeur", 1.9)), float(d.get("hauteur", 2.6))
    z0 = float(d.get("bas", 0.06))
    zc = z0 + H / 2
    bord = 0.2
    m_or = mat_brillant("LogeOr", "#E2A940", rugosite=0.25, emission=0.05, vernis=0.5, metal=0.85)
    cadre = C.plaque_arrondie("MiroirCadre", W + 2 * bord, H + 2 * bord, 0.22, 0.12, 0.04, m_or)
    cadre.rotation_euler = (math.radians(90), 0, 0)
    cadre.location = (X, Y + 0.07, zc)
    C.visible_partout(cadre)
    m_g, nd = C._materiau("MiroirGlace")
    bg = C.principled(nd, base=C.couleur(d.get("teinte", "#1A0C1C")), metal=0.0, rugosite=0.03, speculaire=1.0,
                      vernis=1.0, vernis_rugosite=0.0)
    nd.sortie_materiau(bg.outputs[0])
    glace = C.surface_arrondie("MiroirGlace", W, H, 0.14, m_g)
    glace.rotation_euler = (math.radians(90), 0, 0)
    glace.location = (X, Y - 0.002, zc)
    C.visible_partout(glace, ombre=False)
    # pied du miroir (socle)
    C.visible_partout(C.boite_arrondie("MiroirSocle", (W + 2 * bord + 0.3, 0.5, 0.06), 0.02, m_or,
                                       position=(X, Y + 0.08, 0.03)))
    # ampoules tout autour du cadre (haut et côtés)
    a = p.get("ampoules") or {}
    pts = []
    n_h, n_c = int(a.get("haut", 5)), int(a.get("cotes", 6))
    xb, zb = W / 2 + bord * 0.5, H / 2 + bord * 0.5
    for i in range(n_c):                                   # côté gauche, de bas en haut
        pts.append((-xb, zc - zb * 0.8 + 1.6 * zb * 0.92 * i / (n_c - 1)))
    for i in range(n_h):                                   # en haut, de gauche à droite
        pts.append((-xb * 0.72 + 1.44 * xb * i / (n_h - 1), zc + zb))
    for i in range(n_c):                                   # côté droit, de haut en bas
        pts.append((xb, zc - zb * 0.8 + 1.6 * zb * 0.92 * (n_c - 1 - i) / (n_c - 1)))
    niveau = fonction_cles(a.get("niveau"), 1.0)
    ch = a.get("chenillard")
    flashs = [float(t) for t in a.get("flashs", [])]
    coul = a.get("couleur", "#FFD98A")
    m_douille = mat_brillant("Douille", "#B8862E", rugosite=0.3, metal=0.9, emission=0.0)
    me_d = maillage_bm("DouilleM", lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.045,
                                                                    radius2=0.045, depth=0.05), [m_douille])
    n_tot = len(pts)

    def etat(k, t):
        s = niveau(t)
        if ch:
            t0, t1 = float(ch[0]), float(ch[1])
            tk = t0 + (t1 - t0) * k / max(1, n_tot - 1)
            if t < tk:
                s = min(s, float(a.get("avant_chenillard", 0.04)))
        fl = 0.0
        for tf in flashs:
            u = t - tf
            if 0 <= u < 0.45:
                fl = max(fl, math.exp(-u / 0.12))
        return s, fl
    moy = [0.0] * len(sc.temps)
    for k, (x, z) in enumerate(pts):
        m_b, prise = mat_emission_anim("Ampoule%d" % k, coul, 6.0)
        me = maillage_bm("AmpouleM%d" % k, lambda bm: SP.bm_uv(bm, (0.058, 0.058, 0.058), u=12, v=8), [m_b])
        ob = sc.objet("Ampoule%d" % k, me)
        C.visible_partout(ob, ombre=False, reflets=True)
        ob.location = (X + x, Y - 0.06, z)
        dz = sc.objet("Douille%d" % k, me_d)
        dz.rotation_euler = (math.radians(90), 0, 0)
        dz.location = (X + x, Y - 0.005, z)
        vals = []
        for j, t in enumerate(sc.temps):
            s, fl = etat(k, t)
            v = 0.15 + 7.5 * s + 14.0 * fl
            vals.append(v)
            moy[j] += (s + 1.6 * fl) / n_tot
        C.cles_par_image(prise, "default_value", vals, sc.f_debut)
    # lumière chaude des ampoules (contre-jour sur les personnages, reflets sur le sol laqué)
    for i, sx in enumerate((-1, 1)):
        lo = C.lumiere("LogeAmpoules%d" % i, "POINT", (X + sx * (xb + 0.05), Y - 0.35, zc + 0.3), None,
                       energie=0.0, couleur_=C.couleur("#FFC46B"), taille=0.6, ombre=True, specular=0.0)
        C.cles_par_image(lo.data, "energy", [180.0 * v for v in moy], sc.f_debut)
    lh = C.lumiere("LogeHaut", "AREA", (X, Y - 0.4, z0 + H + 0.35), (X, Y - 1.2, 0.6), energie=0.0,
                   couleur_=C.couleur("#FFD7A0"), taille=W, taille_y=0.3, ombre=True)
    C.cles_par_image(lh.data, "energy", [260.0 * v for v in moy], sc.f_debut)
    # rideaux de velours de part et d'autre
    r = p.get("rideaux") or {}
    ecart = float(r.get("ecart", W / 2 + 1.25))
    m_v, nd = C._materiau("Velours")
    bv = C.principled(nd, base=C.couleur(r.get("couleur", "#6E0F33")), rugosite=0.75, speculaire=0.2)
    try:
        bv.inputs["Sheen Weight"].default_value = 1.0
        bv.inputs["Sheen Roughness"].default_value = 0.35
        bv.inputs["Sheen Tint"].default_value = C.couleur("#FF7AA8")
    except Exception:
        pass
    nd.sortie_materiau(bv.outputs[0])
    for i, sx in enumerate((-1, 1)):
        def tissu(bm, sx=sx):
            nx, nz, larg, haut = 48, 16, 1.5, 4.6
            vs = []
            for iz in range(nz + 1):
                z = haut * iz / nz
                ligne = []
                for ix in range(nx + 1):
                    u = ix / nx
                    x = (u - 0.5) * larg * (1 - 0.18 * (1 - z / haut))
                    y = 0.09 * math.sin(u * math.pi * 9 + sx) * (0.6 + 0.4 * z / haut)
                    ligne.append(bm.verts.new((x, y, z)))
                vs.append(ligne)
            for iz in range(nz):
                for ix in range(nx):
                    bm.faces.new((vs[iz][ix], vs[iz][ix + 1], vs[iz + 1][ix + 1], vs[iz + 1][ix]))
            for f in bm.faces:
                f.smooth = True
        me = maillage_bm("RideauM%d" % i, tissu, [m_v])
        ob = sc.objet("Rideau%d" % i, me)
        ob.location = (X + sx * ecart, Y + 0.25, 0.0)
        ob.rotation_euler = (0, 0, sx * math.radians(14))


def rouge_levres(sc, d, G):
    if not d:
        return
    fonte = bpy.data.fonts.load(d["police"], check_existing=True) if d.get("police") else C.police(None, "Black")
    me, w, h = SS.maillage_texte_3d(d["texte"], fonte, float(d.get("hauteur", 0.7)), 0.012, "RougeM")
    m, nd = C._materiau("RougeLevres")
    tc = nd.n("ShaderNodeTexCoord")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(tc.outputs["Object"], sep.inputs[0])
    rv = nd.valeur(-5.0)
    rv.label = "Revele"
    masque = nd.math("LESS_THAN", sep.outputs[0], rv.outputs[0])
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], C.couleur(d.get("couleur", "#F0457E")))
    nd._entree(e.inputs["Strength"], float(d.get("force", 3.2)))
    tr = nd.n("ShaderNodeBsdfTransparent")
    nd.sortie_materiau(nd.mix_shader(masque, tr.outputs[0], e.outputs[0]))
    m.surface_render_method = "BLENDED"
    me.materials.append(m)
    pos = d.get("position", [0.0, 1.43, 1.7])
    ob = sc.objet("Rouge", me)
    C.visible_partout(ob, ombre=False, reflets=False)
    ob.location = (pos[0], pos[1] - 0.008, pos[2] - h / 2)
    ob.rotation_euler = (0, 0, math.radians(float(d.get("inclinaison", 0))))
    ob.rotation_euler.y = math.radians(float(d.get("pente", -6)))
    t0, du = float(d["t"]), float(d.get("duree", 0.45))
    vals = []
    for t in sc.temps:
        u = (G.s(t) - G.s(t0)) / du
        vals.append(-w / 2 - 0.05 + (w + 0.1) * max(0.0, min(1.0, u)))
    C.cles_par_image(rv.outputs[0], "default_value", vals, sc.f_debut)


# --------------------------------------------------------------------------
# Les ballons-lettres
# --------------------------------------------------------------------------

def ballons(sc, liste, G):
    ctx = sc.ctx
    p = ctx.p
    m_fil = SP.mat_mat("Ficelle", C.couleur("#F3E6D8"), rugosite=0.5, emission=0.25)
    me_fil = maillage_bm("FicelleM", lambda bm: SP.bm_revolution(bm, [(0.0, 0.0), (0.005, 0.0), (0.005, 1.0), (0.0, 1.0)], 6),
                         [m_fil])
    for i, d in enumerate(liste or []):
        nom = "Ballon%d" % i
        fonte = C.police(d.get("police", p["police_3d"]), "Black")
        hb = float(d.get("hauteur", 0.55))
        me, w, h = SS.maillage_texte_3d(d["texte"], fonte, hb, float(d.get("epaisseur", 0.26)) * hb / 0.55, nom + "M")
        for pg in me.polygons:
            pg.use_smooth = True
        me.materials.append(mat_brillant(nom + "Mat", d.get("couleur", "#D6497F"), rugosite=0.16,
                                         emission=float(d.get("emission", 0.16)), vernis=1.0))
        racine = sc.objet(nom)
        corps = sc.objet(nom + "Corps", me, parent=racine)
        corps.location = (0, 0, -h / 2)
        pid = str(d["perso"])
        dec = Vector(d.get("decalage", [0.25, 0.05, 0.55]))
        ech_f = fonction_cles([[c[0], c[1], c[2] if len(c) > 2 else "back_out"] for c in d.get("cles", [[0, 1.0]])])
        te = d.get("eclate")
        te = float(te) if te is not None else None
        ph = random.Random(i * 17 + 3).uniform(0, 6.28)

        def ech(t, te=te, ech_f=ech_f):
            e = ech_f(G.s(t))
            if te is not None and t >= te:
                u = t - te
                return e * 1.18 if u < 1.0 / 30 else 0.0
            if te is not None and te - 0.6 < t < te:
                e *= 1 + 0.06 * math.sin(2 * math.pi * 16 * (t - te))       # il tremble avant d'éclater
            return max(0.0, e)

        def pos(t, pid=pid, dec=dec, ech=ech, h=h, ph=ph, te=te):
            s = G.s(t)
            base = sc.tete(pid, t)
            e = max(0.05, ech(min(t, te - 0.04) if te is not None and t >= te else t))
            return base + Vector((dec.x, dec.y, dec.z + h / 2 * e)) + Vector((0.03 * math.sin(1.3 * s + ph), 0.0,
                                                                               0.035 * math.sin(1.9 * s + ph)))

        def rot(t, ph=ph):
            s = G.s(t)
            return Quaternion((0, 1, 0), 0.06 * math.sin(1.1 * s + ph)) @ Quaternion((0, 0, 1), 0.12 * math.sin(0.7 * s + ph))
        sc.ajouter(racine, pos, rot, ech, groupe="ballons", ancre=nom, face=True)
        # ficelle : du bas du ballon à la main
        fil = sc.objet(nom + "Ficelle", me_fil)
        C.visible_partout(fil, ombre=False, reflets=True)
        locs, rots, scs = [], [], []
        for t in sc.temps:
            e = ech(t)
            haut = pos(t) - Vector((0, 0, h / 2 * e * 0.92))
            main = sc.tel(pid, t) + Vector((0.04, 0, 0.02))
            v = haut - main
            L = max(1e-3, v.length)
            locs.append(main)
            rots.append(Vector((0, 0, 1)).rotation_difference(v.normalized()))
            scs.append(Vector((1.0, 1.0, L if e > 0.02 else 1e-4)) if e > 0.02 else Vector((1e-4,) * 3))
        fil.rotation_mode = "QUATERNION"
        C.cles_par_image(fil, "location", locs, sc.f_debut)
        C.cles_par_image(fil, "rotation_quaternion", C.quaternions_continus(rots), sc.f_debut)
        C.cles_par_image(fil, "scale", scs, sc.f_debut)
        if te is not None:
            eclatement(sc, nom, pos(te - 0.04), hb * ech_f(G.s(te - 0.04)), d.get("couleur", "#D6497F"), te, G)


def eclatement(sc, nom, P, taille, hexa, te, G):
    ctx = sc.ctx
    rng = random.Random(len(nom) * 7 + 11)
    m_e = mat_brillant(nom + "Eclat", hexa, rugosite=0.25, emission=0.25, vernis=0.8)
    m_c = [mat_brillant(nom + "Conf%d" % k, c, rugosite=0.35, emission=0.6) for k, c in
           enumerate(("#FFD24A", "#FFFFFF", "#F59AC0"))]
    cam_dir = (sc.cam_pos(te) - P).normalized()
    for k in range(46):
        conf = k >= 28
        r = rng.uniform(0.03, 0.09) * (0.55 if conf else 1.0) * max(0.7, taille / 0.6)

        def forme(bm, r=r, conf=conf):
            n = 4 if conf else rng.randint(4, 6)
            vs = []
            for j in range(n):
                a = 2 * math.pi * j / n + rng.uniform(-0.3, 0.3)
                rr = r * (rng.uniform(0.55, 1.0) if not conf else 1.0)
                vs.append(bm.verts.new((rr * math.cos(a), 0.0, rr * math.sin(a) * (0.6 if conf else 1.0))))
            f = bm.faces.new(vs)
            bmesh.ops.solidify(bm, geom=[f], thickness=0.006)
        me = maillage_bm(nom + "EclatM%d" % k, forme, [m_c[k % 3] if conf else m_e])
        ob = sc.objet(nom + "Eclat%d" % k, me)
        dirv = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1) * 0.6, rng.uniform(-0.6, 1))).normalized()
        dirv = (dirv + cam_dir * 0.35).normalized()
        v0 = dirv * rng.uniform(1.6, 3.4) * max(0.8, taille / 0.6)
        off = Vector((rng.uniform(-0.5, 0.5) * taille, 0.0, rng.uniform(-0.3, 0.3) * taille))
        axe = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
        w = rng.uniform(8, 20)
        vie = rng.uniform(0.9, 1.5)

        def pos(t, v0=v0, off=off, conf=conf):
            u = max(0.0, t - te)
            drag = 2.4 if conf else 1.4
            k_ = (1 - math.exp(-drag * u)) / drag
            g = 2.6 if conf else 6.5
            z = P + off + v0 * k_ - Vector((0, 0, g * (u - k_) / drag))
            z.z = max(0.004, z.z)
            return z

        def rot(t, axe=axe, w=w):
            u = max(0.0, t - te)
            return Quaternion(axe, w * u)

        def ech(t, vie=vie):
            if t < te:
                return 0.0
            u = t - te
            return max(0.0, min(1.0, u / 0.05)) * (1 - lisse((u - vie * 0.7) / (vie * 0.3)))
        sc.ajouter(ob, pos, rot, ech, groupe="eclats")
    C.onde(ctx, C.couleur(hexa), ctx.f(te), duree=12, rayon=(0.1, 1.6 * max(0.7, taille / 0.6)), force=4.0,
           position=tuple(P), rotation=tuple(Vector((0, 0, 1)).rotation_difference(cam_dir).to_euler()),
           nom=nom + "Onde", finesse=0.08, interieur=0.25)
    fl = C.lumiere(nom + "Flash", "POINT", tuple(P + cam_dir * 0.4), None, energie=0.0,
                   couleur_=C.couleur("#FFE3EE"), taille=0.4, ombre=False, specular=0.3)
    C.cles_par_image(fl.data, "energy", [0.0 if t < te else 2400.0 * math.exp(-(t - te) / 0.08) for t in sc.temps],
                     sc.f_debut)


# --------------------------------------------------------------------------
# Le plateau
# --------------------------------------------------------------------------

def plateau(sc, p, G):
    ctx = sc.ctx
    d = p.get("podium") or {}
    X, Y = d.get("position", [0.0, 0.9])
    larg, prof = float(d.get("largeur", 1.0)), float(d.get("profondeur", 0.9))
    coul = d.get("couleurs", {"1": "#F5C542", "2": "#D6DEEE", "3": "#D9874A"})
    m_bloc = mat_brillant("PodiumBloc", d.get("couleur", "#1A2766"), rugosite=0.18, emission=0.06, vernis=1.0)
    fonte = C.police(p["police_3d"], "Black")
    m_num, prise_num = mat_emission_anim("PodiumNumero", d.get("couleur_numeros", "#FFE07A"), 3.0)
    m_led, prise_led = mat_emission_anim("PodiumLed", d.get("couleur_led", "#5BD8FF"), 4.0)
    flashs = [float(t) for t in d.get("flashs", [])]

    def flash(t):
        f = 0.0
        for tf in flashs:
            u = G.s(t) - G.s(tf)
            if 0 <= u < 0.5:
                f = max(f, math.exp(-u / 0.13))
        return f
    C.cles_par_image(prise_led, "default_value", [3.0 + 12.0 * flash(t) for t in sc.temps], sc.f_debut)
    C.cles_par_image(prise_num, "default_value", [2.6 + 5.0 * flash(t) for t in sc.temps], sc.f_debut)
    for mk in d.get("marches", []):
        rang, x, h = str(mk["rang"]), float(mk["x"]), float(mk["h"])
        ob = C.boite_arrondie("Marche%s" % rang, (larg, prof, h), 0.025, m_bloc, position=(X + x, Y, h / 2))
        C.visible_partout(ob)
        m_top = mat_brillant("MarcheDessus%s" % rang, coul.get(rang, "#F5C542"), rugosite=0.22, emission=0.08,
                             vernis=0.6, metal=0.8)
        ob = C.boite_arrondie("MarcheDessus%s" % rang, (larg + 0.02, prof + 0.02, 0.05), 0.012, m_top,
                              position=(X + x, Y, h + 0.01))
        C.visible_partout(ob)
        me, w, hh = SS.maillage_texte_3d(rang, fonte, min(0.42, h * 0.62), 0.05, "NumM%s" % rang)
        me.materials.append(m_num)
        ob = sc.objet("Numero%s" % rang, me)
        ob.location = (X + x, Y - prof / 2 - 0.02, h * 0.5 - hh / 2)
        led = C.boite_arrondie("Led%s" % rang, (larg, 0.025, 0.025), 0.008, m_led,
                               position=(X + x, Y - prof / 2 - 0.012, h - 0.015))
        C.visible_partout(led, ombre=False)
    # barres lumineuses en arc derrière le podium
    b = p.get("barres") or {}
    nb = int(b.get("nombre", 11))
    R = float(b.get("rayon", 3.6))
    fb = [float(t) for t in b.get("flashs", [])]
    cols = b.get("couleurs", ["#5BD8FF", "#FFD23F"])
    for k in range(nb):
        a = math.radians(-70 + 140 * k / max(1, nb - 1))
        m_b, prise = mat_emission_anim("Barre%d" % k, cols[k % len(cols)], 3.0)
        hb = float(b.get("hauteur", 3.4))
        ob = C.boite_arrondie("Barre%d" % k, (0.07, 0.07, hb), 0.02, m_b,
                              position=(X + R * math.sin(a), Y + R * math.cos(a) * 0.55 + 0.6, hb / 2 + 0.05))
        C.visible_partout(ob, ombre=False)
        vals = []
        for t in sc.temps:
            s = G.s(t)
            f = 0.0
            for j, tf in enumerate(fb):
                u = s - G.s(tf) - 0.03 * abs(k - nb // 2)
                if 0 <= u < 0.5:
                    f = max(f, math.exp(-u / 0.14))
            vals.append(2.2 + 9.0 * f + 0.6 * math.sin(2.1 * s + k))
        C.cles_par_image(prise, "default_value", vals, sc.f_debut)


def faisceaux(sc, liste, G):
    for i, d in enumerate(liste or []):
        P = Vector(d["position"])
        ang = math.radians(float(d.get("angle", 9)))
        L = float(d.get("longueur", 9.0))
        R = L * math.tan(ang)
        coul = C.couleur(d.get("couleur", "#FFE7A3"))
        m, nd = C._materiau("Faisceau%d" % i)
        tc = nd.n("ShaderNodeTexCoord")
        sep = nd.n("ShaderNodeSeparateXYZ")
        nd.lien(tc.outputs["Object"], sep.inputs[0])
        long_ = nd.math("POWER", nd.plage(sep.outputs[2], -L, 0.0, 0.0, 1.0), 1.6)
        lw = nd.n("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.5
        face = nd.math("POWER", nd.math("SUBTRACT", 1.0, lw.outputs["Facing"], borne=True), 2.0)
        fv = nd.valeur(float(d.get("force", 1.0)))
        force = nd.math("MULTIPLY", nd.math("MULTIPLY", long_, face), nd.math("MULTIPLY", fv.outputs[0], 1.4))
        e = nd.n("ShaderNodeEmission")
        nd._entree(e.inputs["Color"], coul)
        nd.lien(force, e.inputs["Strength"])
        add = nd.n("ShaderNodeAddShader")
        tr = nd.n("ShaderNodeBsdfTransparent")
        nd.lien(e.outputs[0], add.inputs[0])
        nd.lien(tr.outputs[0], add.inputs[1])
        nd.sortie_materiau(add.outputs[0])
        m.surface_render_method = "BLENDED"

        def cone(bm):
            bmesh.ops.create_cone(bm, cap_ends=False, segments=32, radius1=0.04, radius2=R, depth=L)
            bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, -L / 2))
            for f in bm.faces:
                f.smooth = True
        me = maillage_bm("FaisceauM%d" % i, cone, [m])
        ob = sc.objet("Faisceau%d" % i, me)
        C.visible_partout(ob, ombre=False, reflets=False)
        cibles = [(float(c[0]), Vector(c[1]), c[2] if len(c) > 2 else "sine_inout") for c in d["cles"]]

        def cible(t, cibles=cibles):
            s = G.s(t)
            if s <= G.s(cibles[0][0]):
                return cibles[0][1]
            for a, b in zip(cibles, cibles[1:]):
                if s <= G.s(b[0]):
                    u = C.ease((s - G.s(a[0])) / max(1e-6, G.s(b[0]) - G.s(a[0])), a[2])
                    return a[1].lerp(b[1], u)
            return cibles[-1][1]

        def rot(t, P=P, cible=cible):
            return Vector((0, 0, -1)).rotation_difference((cible(t) - P).normalized())
        sc.ajouter(ob, lambda t, P=P: P, rot, None, groupe="faisceaux")
        sp = C.lumiere("Poursuite%d" % i, "SPOT", tuple(P), None, energie=float(d.get("energie", 900.0)),
                       couleur_=coul, taille=0.08, ombre=True, specular=0.5)
        sp.data.spot_size = 2 * ang * 1.15
        sp.data.spot_blend = 0.35
        sc.ajouter(sp, lambda t, P=P: P, rot, None, groupe="faisceaux")
        if d.get("intensite"):
            fi = fonction_cles(d["intensite"])
            f0 = float(d.get("force", 1.0))
            e0 = sp.data.energy
            C.cles_par_image(fv.outputs[0], "default_value", [f0 * fi(t) for t in sc.temps], sc.f_debut)
            C.cles_par_image(sp.data, "energy", [e0 * fi(t) for t in sc.temps], sc.f_debut)


def sauts(sc, liste, G):
    sc.sauts = {}
    par = {}
    for d in liste or []:
        par.setdefault(str(d["perso"]), []).append(d)
    for pid, ds in par.items():
        spec = sc.specs.get(pid, {})
        X, Y = spec.get("position", [0, 0])
        piv = C.vide("Saut_" + pid)
        for nom in ("Perso_" + pid, "Perso_" + pid + "OmbreContact"):
            ob = bpy.data.objects.get(nom)
            if ob is not None:
                ob.parent = piv
                ob.matrix_parent_inverse = Matrix.Identity(4)
        ds = sorted(ds, key=lambda d: float(d["t"]))

        def decal(t, ds=ds, X=X, Y=Y):
            s = G.s(t)
            dep = ds[0].get("depart", [X, Y])
            cur = Vector((dep[0] - X, dep[1] - Y, float(ds[0].get("hauteur_depart", 0.0))))
            for d in ds:
                t0, du = G.s(float(d["t"])), float(d.get("duree", 0.5))
                arr = d.get("arrivee", [X, Y])
                fin = Vector((arr[0] - X, arr[1] - Y, float(d.get("hauteur", 0.0))))
                if s <= t0:
                    return cur
                if s < t0 + du:
                    u = (s - t0) / du
                    k = C.ease(u, "sine_inout")
                    P = cur.lerp(fin, k)
                    P.z += float(d.get("bond", 0.55)) * 4 * u * (1 - u)
                    return P
                cur = fin
            return cur
        vals = [decal(t) for t in sc.temps]
        C.cles_par_image(piv, "location", vals, sc.f_debut)
        sc.sauts[pid] = decal


def tete_monde(sc, pid, t):
    P = sc.tete(pid, t)
    f = getattr(sc, "sauts", {}).get(pid)
    return P + f(t) if f else P


def couronnes(sc, liste, G):
    if not liste:
        return
    m_or = mat_brillant("CouronneOr", "#F5C542", rugosite=0.2, emission=0.12, vernis=0.6, metal=0.9)
    m_pierre = mat_brillant("CouronnePierre", "#E0457E", rugosite=0.1, emission=0.4, vernis=1.0)

    def forme(bm):
        n = 10
        r0, r1, hb = 0.13, 0.15, 0.09
        bas = [bm.verts.new((r0 * math.cos(2 * math.pi * i / n), r0 * math.sin(2 * math.pi * i / n), 0.0)) for i in range(n)]
        haut = []
        for i in range(n):
            a = 2 * math.pi * i / n
            z = hb + (0.09 if i % 2 == 0 else 0.0)
            haut.append(bm.verts.new((r1 * math.cos(a), r1 * math.sin(a), z)))
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((bas[i], bas[j], haut[j], haut[i]))
        bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.018)
        for i in range(0, n, 2):
            a = 2 * math.pi * i / n
            SP.bm_ico(bm, (0.022,) * 3, (r1 * math.cos(a), r1 * math.sin(a), hb + 0.1), subdiv=1, mat=1)
        for f in bm.faces:
            f.smooth = False
    for i, d in enumerate(liste):
        pid = str(d["perso"])
        me = maillage_bm("CouronneM%d" % i, forme, [m_or, m_pierre])
        tete = bpy.data.objects.get("Perso_" + pid + "Tete")
        if tete is None:
            continue
        spec = sc.specs.get(pid, {})
        extra = SP.EXTRA_COIFFURE.get(spec.get("coiffure", "aucune"), 0.0)
        ob = bpy.data.objects.new("Couronne%d" % i, me)
        C.lier(ob)
        C.visible_partout(ob)
        ob.parent = tete
        z_r = SP.TETE_R[2] + extra * 0.7 - 0.03
        t0 = float(d["t"])
        locs, rots = [], []
        for t in sc.temps:
            u = G.s(t) - G.s(t0)
            if u < -0.35:
                z = z_r + 0.9
            elif u < 0:
                z = z_r + 0.9 * (u / -0.35) ** 2
            else:
                z = z_r + 0.06 * math.exp(-u / 0.12) * abs(math.sin(u * 22))
            locs.append(Vector((0.0, 0.01, z)))
            rots.append(Euler((0.12 + (0.3 * math.exp(-max(0, u) / 0.2) if u > 0 else 0.0), 0.0, 0.0)))
        C.cles_par_image(ob, "location", locs, sc.f_debut)
        ob.rotation_mode = "XYZ"
        C.cles_par_image(ob, "rotation_euler", rots, sc.f_debut)
        C.cles_par_image(ob, "scale", [Vector((1e-4,) * 3) if G.s(t) - G.s(t0) < -0.36 else Vector((1, 1, 1))
                                       for t in sc.temps], sc.f_debut)


def medailles(sc, liste, G):
    for i, d in enumerate(liste or []):
        pid = str(d["perso"])
        corps = bpy.data.objects.get("Perso_" + pid + "Corps")
        if corps is None:
            continue
        m_m = mat_brillant("Medaille%d" % i, d.get("couleur", "#F5C542"), rugosite=0.2, emission=0.12, metal=0.9)
        m_r = SP.mat_mat("Ruban%d" % i, C.couleur(d.get("ruban", "#2E6BF0")), rugosite=0.6, emission=0.1)

        def forme(bm):
            SP.bm_revolution(bm, [(0.0, -0.008), (0.062, -0.008), (0.066, 0.0), (0.062, 0.008), (0.0, 0.008)], 20,
                             matrice=Matrix.Rotation(math.radians(90), 4, "X"))
            for sx in (-1, 1):
                tmp = bmesh.new()
                bmesh.ops.create_cube(tmp, size=1.0)
                for v in tmp.verts:
                    v.co = Vector((v.co.x * 0.035, v.co.y * 0.006, v.co.z * 0.2))
                bmesh.ops.rotate(tmp, verts=tmp.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(sx * 0.42, 3, "Y"))
                bmesh.ops.translate(tmp, verts=tmp.verts, vec=(sx * 0.045, 0.004, 0.13))
                me_t = bpy.data.meshes.new("tmp")
                tmp.to_mesh(me_t)
                tmp.free()
                n0 = len(bm.faces)
                bm.from_mesh(me_t)
                bpy.data.meshes.remove(me_t)
                bm.faces.ensure_lookup_table()
                for f in bm.faces[n0:]:
                    f.material_index = 1
        me = maillage_bm("MedailleM%d" % i, forme, [m_m, m_r])
        ob = bpy.data.objects.new("Medaille%d" % i, me)
        C.lier(ob)
        C.visible_partout(ob)
        ob.parent = corps
        ob.location = (0.0, -0.205, 0.25)
        ob.rotation_euler = (math.radians(-8), 0, 0)
        t0 = float(d["t"])
        C.cles_par_image(ob, "scale", [Vector((max(1e-4, C.ease(min(1.0, max(0.0, (G.s(t) - G.s(t0)) / 0.3)), "back_out")),) * 3)
                                       for t in sc.temps], sc.f_debut)


def confettis(sc, liste, G):
    if not liste:
        return
    mats = {}
    me_cache = {}
    for i, d in enumerate(liste):
        rng = random.Random(100 + i)
        P0 = Vector(d.get("origine", [0, 0.8, 0.3]))
        t0 = float(d["t"])
        cols = d.get("couleurs", ["#FFD23F", "#FF5A7A", "#5BD8FF", "#FFFFFF", "#9B7BFF"])
        for k in range(int(d.get("nombre", 120))):
            c = cols[k % len(cols)]
            if c not in mats:
                mats[c] = mat_brillant("Confetti" + c.lstrip("#"), c, rugosite=0.35, emission=0.5, vernis=0.3)
            forme_k = k % 2
            cle = (c, forme_k)
            if cle not in me_cache:
                def f(bm, forme_k=forme_k):
                    w_, h_ = (0.028, 0.05) if forme_k == 0 else (0.018, 0.075)
                    vs = [bm.verts.new((x * w_ / 2, 0.0, z * h_ / 2)) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                    bm.faces.new(vs)
                me_cache[cle] = maillage_bm("ConfettiM%s%d" % (c.lstrip("#"), forme_k), f, [mats[c]])
            ob = sc.objet("Confetti%d_%d" % (i, k), me_cache[cle])
            C.visible_partout(ob, ombre=False, reflets=True)
            a = rng.uniform(0, 2 * math.pi)
            dirv = Vector((math.cos(a) * rng.uniform(0.2, 1.0), math.sin(a) * rng.uniform(0.2, 0.7) - 0.25, rng.uniform(0.9, 1.8)))
            v0 = dirv.normalized() * float(d.get("vitesse", 4.2)) * rng.uniform(0.6, 1.15)
            dep = P0 + Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.2, 0.2), 0))
            axe = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
            w = rng.uniform(6, 14)
            ph = rng.uniform(0, 6.28)
            tk = t0 + rng.uniform(0.0, 0.12)

            def pos(t, v0=v0, dep=dep, ph=ph, tk=tk):
                u = G.s(t) - G.s(tk)
                if u <= 0:
                    return dep
                dr = 2.2
                k_ = (1 - math.exp(-dr * u)) / dr
                g = 4.0
                Pt = dep + v0 * k_ - Vector((0, 0, g * (u - k_) / dr))
                Pt += Vector((0.12 * math.sin(3.1 * u + ph), 0.08 * math.cos(2.7 * u + ph), 0.0)) * min(1.0, u)
                Pt.z = max(0.004, Pt.z)
                return Pt

            def rot(t, axe=axe, w=w, tk=tk):
                u = max(0.0, G.s(t) - G.s(tk))
                return Quaternion(axe, w * u)

            def ech(t, tk=tk):
                return 0.0 if G.s(t) < G.s(tk) else 1.0
            sc.ajouter(ob, pos, rot, ech, groupe="confettis")


def poussiere(sc, p, G):
    if not p.get("poussiere", True):
        return
    rng = random.Random(77)
    m = SP.mat_mat("Poussiere", C.couleur(p.get("couleur_poussiere", "#C9A27A")), rugosite=0.95, speculaire=0.05,
                   emission=float(p.get("emission_poussiere", 0.25)))
    me = maillage_bm("PoussiereM", lambda bm: SP.bm_ico(bm, (1.0, 1.0, 0.8), subdiv=1), [m])
    for i, d in enumerate(p.get("textes3d") or []):
        for j, imp in enumerate(d.get("impacts", [])):
            ti = float(imp["t"])
            P = imp.get("position", [0, 0])
            ray = float(imp.get("rayon", 1.0))
            for k in range(int(imp.get("poussiere", 12))):
                ob = sc.objet("Poussiere%d_%d_%d" % (i, j, k), me)
                C.visible_partout(ob, ombre=False, reflets=False)
                a = 2 * math.pi * k / 12 + rng.uniform(-0.3, 0.3)
                v = rng.uniform(0.55, 1.05) * ray
                r0 = rng.uniform(0.07, 0.13) * ray ** 0.5
                vie = rng.uniform(0.8, 1.2)

                def pos(t, a=a, v=v, P=P, ti=ti):
                    u = max(0.0, G.s(t) - G.s(ti))
                    k_ = 1 - math.exp(-u / 0.22)
                    return Vector((P[0] + math.cos(a) * (0.25 * ray + v * 0.6 * k_), P[1] + math.sin(a) * 0.5 * (0.2 + v * 0.6 * k_),
                                   0.06 + 0.25 * k_ + 0.1 * u))

                def ech(t, r0=r0, vie=vie, ti=ti):
                    u = G.s(t) - G.s(ti)
                    if u < 0:
                        return 0.0
                    return r0 * (0.5 + 1.6 * (1 - math.exp(-u / 0.25))) * (1 - lisse(u / vie))
                sc.ajouter(ob, pos, None, ech, groupe="poussiere")


def lumieres_decor(sc, cles):
    if not cles:
        return
    fac = fonction_cles(cles)
    for ob in bpy.data.objects:
        if ob.type != "LIGHT":
            continue
        if not (ob.name in ("Plafond", "Cle", "Remplissage", "ContreRose", "ContreTeal") or ob.name.startswith("Decor")):
            continue
        e0 = ob.data.energy
        C.cles_par_image(ob.data, "energy", [e0 * fac(t) for t in sc.temps], sc.f_debut)
    w = sc.ctx.scene.world
    if w and w.node_tree:
        bg = next((n for n in w.node_tree.nodes if n.type == "BACKGROUND"), None)
        if bg:
            s0 = bg.inputs["Strength"].default_value
            C.cles_par_image(bg.inputs["Strength"], "default_value", [s0 * (0.25 + 0.75 * fac(t)) for t in sc.temps],
                             sc.f_debut)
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
            C.cles_par_image(mul.inputs[1], "default_value", [fac(t) for t in sc.temps], sc.f_debut)


def ecrire_avatars(sc):
    out = {"fps": sc.fps, "largeur": sc.LARG, "hauteur": sc.HAUT, "images": sc.ctx.n, "tetes": {}}
    for pid in sc.specs:
        pts = []
        for k in range(2, sc.ctx.n + 2):
            t = sc.temps[k]
            sc.proj.regler(*sc.cams[k])
            q = sc.proj(tete_monde(sc, pid, t) + Vector((0, 0, 0.08)))
            pts.append([round(q[0], 1), round(q[1], 1)] if q else None)
        out["tetes"][pid] = pts
    C.ecrire_annexe(sc.ctx, "avatars.json", out)


def construire(ctx):
    p = ctx.p
    SP.construire(ctx)
    sc = SS.Scene(ctx)
    G = Gel(p)
    SS.textes3d(sc, p.get("textes3d"))
    SS.bulles_tete(sc, p.get("bulles_tete"))
    if p.get("decor"):
        # décor sombre : les grandes lumières près de la caméra ne doivent pas se refléter en disques sur le sol laqué
        for nom in ("Cle", "Remplissage"):
            ob = bpy.data.objects.get(nom)
            if ob is not None:
                ob.data.specular_factor = float(p.get("speculaire_cle", 0.15))
    if p.get("decor") == "loge" and ctx.decor:
        loge(sc, p, G)
    if p.get("decor") == "plateau":
        plateau(sc, p, G)
    rouge_levres(sc, p.get("rouge"), G)
    sauts(sc, p.get("sauts"), G)
    ballons(sc, p.get("ballons"), G)
    couronnes(sc, p.get("couronnes"), G)
    medailles(sc, p.get("medailles"), G)
    faisceaux(sc, p.get("faisceaux"), G)
    confettis(sc, p.get("confettis"), G)
    poussiere(sc, p, G)
    sc.cuire()
    lumieres_decor(sc, p.get("lumieres"))
    SS.ecrire_ancres(sc)
    ecrire_avatars(sc)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
