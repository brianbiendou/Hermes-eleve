"""Gabarit tornade_aspiration : une tempête d'objets plats texturés (post-it
écrits à la main, tickets, petites cartes de code) fonce vers la caméra dès
la première image, puis tourbillonne en tornade au-dessus d'un bureau 3D ;
un téléphone posé sur le bureau monte au centre, ouvre l'œil de la tornade et
l'aspire en spirale dans son écran ; les notes réapparaissent rangées à
l'écran (la capture se dévoile de haut en bas au rythme des arrivées).

Quatre phases (durées dans `durees`, sous-ensemble à rendre dans `phases`) :
tempete, tornade, aspiration, rangement. Tout est précalculé à graine fixe.

Exemple de paramètres :
{"ecran": "C:/chemin/accueil.png", "accent": "#8B5CF6", "accent2": "#F5A524",
 "postits": ["Appeler Julie", "Anniv maman 23 juin"], "phases": ["tempete", "tornade"]}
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

ORDRE = ["tempete", "tornade", "aspiration", "rangement"]

DEFAUTS = {
    "ecran": "",
    "couleur_coque": "#E9E4F5",
    "accent": "#8B5CF6",
    "accent2": "#F5A524",
    "postits": ["Appeler Julie", "Anniv maman 23 juin", "Sortir les poubelles", "Idée d'appli !",
                "Clés chez Léa", "Acheter du pain", "Rendre le livre", "Payer la cantine",
                "Réserver le resto", "Arroser les plantes", "Mot de passe ?", "Rappel vaccin"],
    "tickets": [["RDV dentiste", "mardi 14h30"], ["Train pour Lyon", "voiture 14, place 62"],
                ["Pressing", "à récupérer jeudi"], ["Contrôle technique", "le 12 novembre"]],
    "codes": [["Wi-Fi maison", "Soleil42!"], ["Code porte", "4821B"], ["Casier sport", "0907"],
              ["Parking", "B2, place 47"]],
    "couleurs_postits": ["#FFD84D", "#FF9EC4", "#8FD8FF", "#A8E68A", "#FFB45C", "#C9B0FF"],
    "nombre": 170,
    "part_foncent": 0.4,                    # part des notes qui foncent vers la caméra au début
    "part_tickets": 0.2,
    "part_codes": 0.18,
    "police_postit": "Inkfree.ttf",          # écriture manuscrite (Windows), repli Montserrat
    "durees": {"tempete": 1.5, "tornade": 3.5, "aspiration": 2.8, "rangement": 1.2},
    "phases": [],
    "duree": 9.0,
    "couleur_haut": "#26173F",
    "couleur_bas": "#07040F",
    "bois": ["#1C0E07", "#5C3219"],         # veines sombre et claire du plateau
    "accessoires": True,                    # carnet, stylo, tasse sur le bureau
    "force_ecran": 1.15,
    "trainees": 1.0,
    "flou_mouvement": 0.6,
    "ouverture": 3.2,
    "bloom": 0.5,
    "vue": "Khronos PBR Neutral",
    "graine": 21,
}

AXE = Vector((0.0, 0.25, 0.0))       # axe vertical de la tornade (x, y)


def police_systeme(nom, repli="Montserrat-SemiBold.ttf"):
    for c in (nom, os.path.join(C.POLICES, nom), os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", nom),
              os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Fonts\\" + nom)):
        if c and os.path.isfile(c):
            return bpy.data.fonts.load(c, check_existing=True)
    return C.police(repli)


# --------------------------------------------------------------------------
# Notes : post-it, tickets, cartes de code (maillages plats partagés)
# --------------------------------------------------------------------------

def mat_papier(nom, coul, bande=0.12):
    """Papier mat, légèrement plus sombre en haut (bande adhésive du post-it)."""
    m, nd = C._materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(tc.outputs["Object"], sep.inputs[0])
    g = nd.plage(sep.outputs[2], 0.06, 0.085)
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd._entree(mix.inputs["Factor"], nd.math("MULTIPLY", g, bande))
    nd._entree(mix.inputs[6], coul)
    nd._entree(mix.inputs[7], C.melange(coul, (0.2, 0.15, 0.1, 1), 0.6))
    b = C.principled(nd, base=mix.outputs[2], rugosite=0.62, speculaire=0.35)
    nd.lien(mix.outputs[2], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 0.03
    nd.sortie_materiau(b.outputs[0])
    return m


def _plan(bm, pts, y, mat_index, sens=1):
    vs = [bm.verts.new((x, y, z)) for x, z in pts]
    f = bm.faces.new(vs if sens > 0 else list(reversed(vs)))
    f.material_index = mat_index
    return f


def _cercle(bm, centre, r, y, mat_index, n=14):
    pts = [(centre[0] + r * math.cos(a), centre[1] + r * math.sin(a))
           for a in (2 * math.pi * k / n for k in range(n))]
    return _plan(bm, pts, y, mat_index)


def _texte(bm, me_t, mn, mx, centre, largeur_max, hauteur_max, y, mat_index, align="centre"):
    """Pose un texte (maillage XZ) centré ou aligné à gauche, mis à l'échelle."""
    lt, ht = max(1e-4, mx.x - mn.x), max(1e-4, mx.z - mn.z)
    e = min(1.0, largeur_max / lt, hauteur_max / ht)
    if align == "gauche":
        dx = centre[0] - mn.x * e
    else:
        dx = centre[0] - (mn.x + mx.x) / 2 * e
    dz = centre[1] - (mn.z + mx.z) / 2 * e
    M = Matrix.Translation((dx, y, dz)) @ Matrix.Diagonal((e, e, e, 1.0))
    C.ajouter_maillage(bm, me_t, M, mat_index)


class Papeterie:
    """Fabrique les notes (maillages partagés entre les objets identiques)."""

    def __init__(self, p, acc, acc2):
        self.cache = {}
        self.f_main = police_systeme(p["police_postit"])
        self.f_bold = C.police("Montserrat-Bold.ttf", "Bold")
        self.f_med = C.police("Montserrat-Medium.ttf", "Medium")
        self.f_mono = police_systeme("consolab.ttf", "Montserrat-SemiBold.ttf")
        self.f_mono_l = police_systeme("consola.ttf", "Montserrat-Medium.ttf")
        self.encre = C.mat_plastique("Encre", C.couleur("#1C1838"), rugosite=0.5)
        self.papiers = {}
        self.ticket = mat_papier("Ticket", C.couleur("#F5EFE2"), bande=0.0)
        self.bande_ticket = C.mat_plastique("TicketBande", acc2, rugosite=0.5)
        self.gris = C.mat_plastique("TicketGris", C.couleur("#7A7290"), rugosite=0.6)
        self.carte = C.mat_plastique("Carte", C.couleur("#17131F"), rugosite=0.3, vernis=0.6)
        self.etiquette = C.mat_emission("CarteEtiquette", C.couleur("#9C96B8"), 0.9)
        self.valeurs = [C.mat_emission("CarteValA", C.eclaircir(acc2, 0.1), 1.6),
                        C.mat_emission("CarteValB", C.eclaircir(acc, 0.3), 1.8),
                        C.mat_emission("CarteValC", C.couleur("#4BE3B0"), 1.4)]
        self.pastilles = [C.mat_emission("PastR", C.couleur("#FF5F57"), 1.2),
                          C.mat_emission("PastJ", C.couleur("#FEBC2E"), 1.2),
                          C.mat_emission("PastV", C.couleur("#28C840"), 1.2)]

    def _finir(self, bm, nom, mats):
        me = bpy.data.meshes.new(nom)
        bm.to_mesh(me)
        bm.free()
        for m in mats:
            me.materials.append(m)
        return me

    def postit(self, texte, couleur_hex):
        cle = ("postit", texte, couleur_hex)
        if cle in self.cache:
            return self.cache[cle]
        if couleur_hex not in self.papiers:
            self.papiers[couleur_hex] = mat_papier("PostIt" + couleur_hex[1:], C.couleur(couleur_hex))
        w = 0.20
        bm = bmesh.new()
        # feuille légèrement recourbée en bas (vers la caméra)
        n = 10
        rangs = []
        for k in range(n + 1):
            z = -w / 2 + w * k / n
            t = max(0.0, ((-w / 2 + 0.36 * w) - z) / (0.36 * w))
            y = -0.16 * w * t * t
            rangs.append((bm.verts.new((-w / 2, y, z)), bm.verts.new((w / 2, y, z))))
        for k in range(n):
            a, b = rangs[k], rangs[k + 1]
            f = bm.faces.new((a[0], a[1], b[1], b[0]))
            f.material_index = 0
            f.smooth = True
        lignes = C.couper_lignes(texte, 11)
        tm, mn, mx = C.texte_en_maillage(lignes, self.f_main, taille=0.05, interligne=1.05, nom="TP")
        _texte(bm, tm, mn, mx, (0.0, 0.025), w * 0.82, w * 0.5, -0.0016, 1)
        bpy.data.meshes.remove(tm)
        me = self._finir(bm, "PostIt_" + texte[:12], [self.papiers[couleur_hex], self.encre])
        self.cache[cle] = me
        return me

    def ticket_(self, l1, l2):
        cle = ("ticket", l1, l2)
        if cle in self.cache:
            return self.cache[cle]
        W, H, rn = 0.30, 0.13, 0.017
        pts = [(-W / 2, -H / 2), (W / 2, -H / 2)]
        pts += [(W / 2 + rn * math.cos(a), rn * math.sin(a))
                for a in (math.radians(-90 - 180 * k / 10) for k in range(11))]
        pts += [(W / 2, H / 2), (-W / 2, H / 2)]
        pts += [(-W / 2 + rn * math.cos(a), rn * math.sin(a))
                for a in (math.radians(90 - 180 * k / 10) for k in range(11))]
        bm = bmesh.new()
        f = _plan(bm, pts, 0.0, 0)
        f.normal_update()
        if f.normal.y > 0:
            f.normal_flip()
        y = -0.0012
        _plan(bm, [(-W / 2, H / 2 - 0.022), (W / 2, H / 2 - 0.022), (W / 2, H / 2), (-W / 2, H / 2)], y, 1)
        for k in range(7):
            _cercle(bm, (W / 2 - 0.075, -0.045 + 0.015 * k), 0.0028, y, 2, n=8)
        t1, mn, mx = C.texte_en_maillage(l1, self.f_bold, taille=0.03, align="LEFT", nom="TT1")
        _texte(bm, t1, mn, mx, (-W / 2 + 0.018, 0.012), W - 0.115, 0.03, y, 3, align="gauche")
        t2, mn2, mx2 = C.texte_en_maillage(l2, self.f_med, taille=0.022, align="LEFT", nom="TT2")
        _texte(bm, t2, mn2, mx2, (-W / 2 + 0.018, -0.028), W - 0.115, 0.022, y, 2, align="gauche")
        bpy.data.meshes.remove(t1)
        bpy.data.meshes.remove(t2)
        me = self._finir(bm, "Ticket_" + l1[:12], [self.ticket, self.bande_ticket, self.gris, self.encre])
        self.cache[cle] = me
        return me

    def code(self, etiquette, valeur, k):
        cle = ("code", etiquette, valeur, k)
        if cle in self.cache:
            return self.cache[cle]
        W, H = 0.26, 0.15
        bm = bmesh.new()
        f = _plan(bm, C.rectangle_arrondi(W, H, 0.018, 8, depart=None), 0.0, 0)
        y = -0.0012
        for j in range(3):
            _cercle(bm, (-W / 2 + 0.022 + 0.017 * j, H / 2 - 0.02), 0.0055, y, 3 + j, n=12)
        t1, mn, mx = C.texte_en_maillage(etiquette, self.f_mono_l, taille=0.022, align="LEFT", nom="TC1")
        _texte(bm, t1, mn, mx, (-W / 2 + 0.02, 0.012), W - 0.04, 0.024, y, 1, align="gauche")
        t2, mn2, mx2 = C.texte_en_maillage(valeur, self.f_mono, taille=0.036, align="LEFT", nom="TC2")
        _texte(bm, t2, mn2, mx2, (-W / 2 + 0.02, -0.034), W - 0.04, 0.04, y, 2, align="gauche")
        bpy.data.meshes.remove(t1)
        bpy.data.meshes.remove(t2)
        me = self._finir(bm, "Code_" + etiquette[:12], [self.carte, self.etiquette, self.valeurs[k % 3]]
                         + self.pastilles)
        self.cache[cle] = me
        return me


# --------------------------------------------------------------------------
# Bureau
# --------------------------------------------------------------------------

def mat_bois(nom, sombre, clair):
    """Noyer sombre verni : veines fines et longues (le long de X), contraste doux."""
    m, nd = C._materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]
    nz = nd.n("ShaderNodeTexNoise", noise_dimensions="3D")
    nz.inputs["Scale"].default_value = 0.9
    nz.inputs["Detail"].default_value = 4.0
    nd.lien(nd.vmath("MULTIPLY", obj, (0.25, 1.0, 1.0)), nz.inputs["Vector"])
    vec = nd.vmath("ADD", nd.vmath("MULTIPLY", obj, (0.08, 1.0, 1.0)), nd.vmath("SCALE", nz.outputs["Color"], echelle=0.08))
    wv = nd.n("ShaderNodeTexWave", wave_type="BANDS", bands_direction="Y")
    wv.inputs["Scale"].default_value = 9.0
    wv.inputs["Distortion"].default_value = 2.2
    wv.inputs["Detail"].default_value = 4.0
    wv.inputs["Detail Scale"].default_value = 2.0
    nd.lien(vec, wv.inputs["Vector"])
    veines = nd.math("POWER", nd.plage(wv.outputs["Fac"], 0.25, 1.0), 2.0)
    fin = nd.n("ShaderNodeTexNoise", noise_dimensions="3D")
    fin.inputs["Scale"].default_value = 90.0
    fin.inputs["Detail"].default_value = 2.0
    nd.lien(nd.vmath("MULTIPLY", obj, (0.06, 3.0, 1.0)), fin.inputs["Vector"])
    taches = nd.n("ShaderNodeTexNoise", noise_dimensions="3D")
    taches.inputs["Scale"].default_value = 2.5
    nd.lien(obj, taches.inputs["Vector"])
    f = nd.math("ADD", nd.math("MULTIPLY", veines, 0.55), nd.math("MULTIPLY", fin.outputs["Fac"], 0.3))
    f = nd.math("ADD", f, nd.math("MULTIPLY", taches.outputs["Fac"], 0.25), borne=True)
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd._entree(mix.inputs["Factor"], f)
    nd._entree(mix.inputs[6], sombre)
    nd._entree(mix.inputs[7], clair)
    rug = nd.math("ADD", 0.3, nd.math("MULTIPLY", fin.outputs["Fac"], 0.15))
    b = C.principled(nd, base=mix.outputs[2], rugosite=rug, vernis=0.45, vernis_rugosite=0.06)
    nd.sortie_materiau(b.outputs[0])
    return m


def tore(nom, R, r, materiau, n=40, m=12):
    bm = bmesh.new()
    anneaux = []
    for i in range(n):
        a = 2 * math.pi * i / n
        c = Vector((R * math.cos(a), 0, R * math.sin(a)))
        d = Vector((math.cos(a), 0, math.sin(a)))
        anneaux.append([bm.verts.new(c + d * (r * math.cos(b)) + Vector((0, r * math.sin(b), 0)))
                        for b in (2 * math.pi * j / m for j in range(m))])
    for i in range(n):
        for j in range(m):
            a0, a1 = anneaux[i], anneaux[(i + 1) % n]
            f = bm.faces.new((a0[j], a1[j], a1[(j + 1) % m], a0[(j + 1) % m]))
            f.smooth = True
    return C.objet_mesh(nom, bm, materiau)


def bureau(ctx, p, acc, acc2, largeur=3.8, profondeur=2.4):
    sombre, clair = (C.couleur(c) for c in p["bois"])
    plateau = C.plaque_arrondie("Plateau", largeur, profondeur, 0.08, 0.08, biseau=0.02,
                                materiau=mat_bois("Bois", sombre, clair))
    plateau.location = (0, 1.45 - profondeur / 2, -0.04)          # bord arrière fixe, bord avant hors champ
    if not p["accessoires"]:
        return
    # carnet fermé, élastique couleur d'accent
    cuir = C.mat_plastique("Cuir", C.melange(acc, (0.02, 0.01, 0.03, 1), 0.72), rugosite=0.55, vernis=0.2)
    carnet = C.boite_arrondie("Carnet", (0.44, 0.31, 0.03), 0.008, cuir, position=(-1.05, 0.55, 0.015))
    carnet.rotation_euler.z = math.radians(16)
    tranche = C.boite_arrondie("CarnetPages", (0.43, 0.30, 0.022), 0.004,
                               C.mat_plastique("Pages", C.couleur("#EDE6D6"), 0.8), position=(0.004, 0, 0))
    tranche.parent = carnet
    el = C.boite_arrondie("Elastique", (0.014, 0.315, 0.032), 0.004,
                          C.mat_plastique("ElastiqueM", acc2, 0.4), position=(0.16, 0, 0))
    el.parent = carnet
    # stylo
    stylo = C.cylindre("Stylo", 0.0085, 0.27, C.mat_metal("StyloM", C.couleur("#2B2833"), 0.25), segments=24,
                       position=(-0.62, -0.2, 0.009))
    stylo.rotation_euler = (0, math.radians(90), math.radians(28))
    pointe = C.cylindre("StyloPointe", 0.0088, 0.04, C.mat_metal("Laiton", C.couleur("#C9A45C"), 0.2),
                        segments=24, position=(0, 0, 0.135))
    pointe.parent = stylo
    # tasse
    ceram = C.mat_plastique("Ceramique", C.couleur("#F1EEF6"), rugosite=0.18, vernis=0.8)
    tasse = C.cylindre("Tasse", 0.082, 0.17, ceram, segments=48, position=(1.05, 0.6, 0.085), biseau=0.006)
    cafe = C.cylindre("Cafe", 0.072, 0.004, C.mat_plastique("CafeM", C.couleur("#2A170D"), 0.08, vernis=1.0),
                      segments=48, position=(1.05, 0.6, 0.162))
    anse = tore("Anse", 0.045, 0.011, ceram)
    anse.location = (1.05 + 0.085, 0.6, 0.09)
    anse.rotation_euler = (0, 0, math.radians(-25))
    anse.location = (1.05 + 0.085 * math.cos(math.radians(-25)), 0.6 + 0.085 * math.sin(math.radians(-25)), 0.09)
    _ = cafe
    return plateau


# --------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    rng = random.Random(int(p["graine"]))
    acc = C.couleur(p["accent"])
    acc2 = C.couleur(p["accent2"])
    ctx.accent = acc
    ph = C.Phases(ctx, ORDRE, DEFAUTS["durees"])
    T1, T2, T3, T4 = (ph.fin[k] for k in ORDRE)
    ctx.scene.render.motion_blur_shutter = float(p["flou_mouvement"])
    images = ph.images()
    temps = [ph.t(fr) for fr in images]
    f_debut = images[0]

    def utile(fa, fb):
        return fb >= images[0] and fa <= images[-1]

    C.monde(ctx, fond="degrade", haut=p["couleur_haut"], bas=p["couleur_bas"], accent=acc, accent2=acc2,
            nebuleuse=0.0, eclairage=0.55)

    # ---- Téléphone : posé sur le bureau, il monte au centre de la tornade ----
    ecran = ctx.chemin(p["ecran"]) if p["ecran"] else None
    if ecran and not os.path.isfile(ecran):
        raise FileNotFoundError("capture d'écran introuvable : %s" % ecran)
    tel = C.telephone(ctx, ecran, p["couleur_coque"], float(p["force_ecran"]))
    rac = tel["racine"]
    W, H, D = tel["dims"]
    Ws, Hs = tel["ecran_dims"]
    z_e = tel["z_ecran"]
    fx = C.ecran_effets(tel, C.eclaircir(acc, 0.2), C.melange(acc, (0, 0, 0, 1), 0.55), mode="rideau")

    t_monte, d_monte = T2 + 0.05, 1.25
    pose = Vector((AXE.x, AXE.y - 0.12, D / 2 + 0.024))
    haut_tel = Vector((AXE.x, AXE.y - 0.05, 1.08))

    def loc_tel(t):
        s = C.ease((t - t_monte) / d_monte, "quart_out")
        flotte = 0.014 * math.sin(1.3 * (t - t_monte)) * C.ease((t - t_monte) / 1.5, "sine_inout")
        bond = 0.05 * math.sin(math.pi * min(1.0, max(0.0, (t - t_monte) / 0.35)))
        return pose.lerp(haut_tel, s) + Vector((0, 0, flotte + bond * (1 - s)))

    def rot_tel(t):
        s = C.ease((t - t_monte) / d_monte, "quart_out")
        sz = C.ease((t - t_monte) / (d_monte * 1.1), "cubic_out")     # vrille lisible, pas une traînée floue
        x = -90.0 + 80.0 * s + 1.2 * math.sin(0.9 * t) * s
        z = 9.0 + (360.0 - 9.0 + 2.5 * math.sin(0.7 * t)) * sz
        return Euler((math.radians(x), 0.0, math.radians(z)))

    def repere(t):
        M = rot_tel(t).to_matrix()
        c = loc_tel(t) + M @ Vector((0, -z_e - 0.004, 0))
        return c, M @ Vector((1, 0, 0)), M @ Vector((0, 0, 1)), M @ Vector((0, -1, 0))

    C.cles_par_image(rac, "location", [loc_tel(t) for t in temps], f_debut)
    C.cles_par_image(rac, "rotation_euler", [rot_tel(t) for t in temps], f_debut)

    # ---- Caméra ----
    lentille = 35.0
    d_tor = C.distance_pour(ctx, largeur=2.9, hauteur=3.1, lentille=lentille)
    d_fin = C.distance_pour(ctx, hauteur=H, lentille=lentille, marge=1 / 0.62)
    c_tor = Vector((AXE.x, AXE.y, 1.25))
    vw_tor = C.taille_visible(ctx, d_tor, lentille)[0]
    bureau(ctx, p, acc, acc2, largeur=max(3.8, vw_tor * 1.45), profondeur=4.4)
    c_tel = Vector(haut_tel)
    cam = C.parcours_camera([
        (0.0, 16, -3, 2.15, c_tor + Vector((0, 0, 0.05)), "sine_inout"),
        (0.45, 12, -1, 2.35, c_tor + Vector((0, 0, 0.05)), "sine_inout"),
        (T1 + 0.95, -10, 13, d_tor * 1.02, c_tor, "sine_inout"),
        (T2 - 0.1, 9, 17, d_tor, c_tor, "sine_inout"),
        (T2 + 1.15, -20, 9, d_fin * 1.75, c_tel, "sine_inout"),
        (T3, -7, 5, d_fin * 1.15, c_tel, "sine_inout"),
        (T4 + 0.2, 0, 3.5, d_fin, c_tel, "sine_inout"),
    ])
    camo, vise = C.camera(ctx, tuple(cam(0)[0]), tuple(cam(0)[1]), lentille, flou=float(p["ouverture"]))
    cams = [cam(t)[0] for t in temps]
    C.cles_par_image(camo, "location", cams, f_debut)
    C.cles_par_image(vise, "location", [cam(t)[1] for t in temps], f_debut)

    # ---- Notes : genre, contenu, place dans la tornade ----
    pap = Papeterie(p, acc, acc2)
    N = int(p["nombre"])
    postits = [t for t in p["postits"] if t.strip()] or ["Note"]
    tickets = [t for t in p["tickets"] if t] or [["Ticket", ""]]
    codes = [c for c in p["codes"] if c] or [["Code", "0000"]]
    couls = p["couleurs_postits"]

    def r_base(z):
        return 0.27 + 0.40 * (z - 0.35)

    def tempete(t):                      # rayon élargi au début : la caméra est dans la tempête
        return 1.0 + 1.5 * (1 - C.ease(t / (T1 + 0.6), "sine_inout"))

    def oeil(t):                         # la tornade s'ouvre quand le téléphone monte
        return 1.0 + 0.7 * C.ease((t - (t_monte - 0.15)) / 0.75, "sine_inout")

    notes = []
    for i in range(N):
        u = rng.random()
        if u < float(p["part_tickets"]):
            genre = "ticket"
        elif u < float(p["part_tickets"]) + float(p["part_codes"]):
            genre = "code"
        else:
            genre = "postit"
        z = rng.uniform(0.38, 2.75)
        r = r_base(z) * (1 + rng.gauss(0, 0.1))
        no = {"genre": genre, "z": z, "r": r, "th0": rng.uniform(0, 2 * math.pi),
              "om": 2.3 * (0.5 / r) ** 0.6, "ph": rng.uniform(0, 6.28),
              "s": min(1.2, max(0.82, rng.gauss(1.0, 0.1))),
              "ax": Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized(),
              "spin": rng.uniform(1.2, 3.4) * (1 if rng.random() < 0.5 else -1),
              "ang0": rng.uniform(-1.0, 1.0)}
        if genre == "postit":
            no["contenu"] = (rng.choice(postits), rng.choice(couls))
        elif genre == "ticket":
            no["contenu"] = tuple(rng.choice(tickets))
        else:
            no["contenu"] = tuple(rng.choice(codes)) + (rng.randrange(3),)
        notes.append(no)

    def tornade_fn(no):
        def f(t):
            m = tempete(t) * oeil(t)
            th = no["th0"] + no["om"] * t
            z = no["z"] + 0.07 * math.sin(1.3 * t + no["ph"])
            z = 1.4 + (z - 1.4) * (1 + 0.35 * (tempete(t) - 1) / 1.5)
            rr = no["r"] * m * (1 + 0.08 * math.sin(1.9 * t + no["ph"] * 2))
            return Vector((AXE.x + rr * math.cos(th), AXE.y + rr * math.sin(th), z))
        return f

    # sens de rotation du vortex cohérent avec celui de la tornade (vu depuis l'écran levé)
    n_haut = repere(T3)[3]
    sens = 1 if Vector((0, 0, 1)).dot(n_haut) >= 0 else -1
    if abs(Vector((0, 0, 1)).dot(n_haut)) < 0.3:
        sens = 1 if Vector((0, 0, 1)).dot(repere(T3)[2]) >= 0 else -1

    t_fin_max = T3 + 0.15
    ordre_arr = []
    for i, no in enumerate(notes):
        tr = C.Trajet(tornade_fn(no))
        # une part des notes fonce vers la caméra au tout début
        if rng.random() < float(p["part_foncent"]):
            b = rng.uniform(-0.45, 1.05)
            p0 = tornade_fn(no)(b)
            cible = cam(b + 0.35)[0]
            lat = Vector((rng.gauss(0, 1), 0, rng.gauss(0, 1))).normalized() * rng.uniform(0.35, 0.7)
            dir_ = (cible + lat - p0)
            L = dir_.length * rng.uniform(0.7, 0.9)
            dir_.normalize()
            tau = rng.uniform(0.22, 0.32)

            def fonce(t, p0=p0, dir_=dir_, L=L, b=b, tau=tau):
                return p0 + dir_ * (L * (1 - math.exp(-max(0.0, t - b) / tau)))
            tr.puis(b, fonce, raccord=0.12)
            tr.puis(b + 0.55, tornade_fn(no), raccord=0.9)
        hauteur = (no["z"] - 0.38) / 2.37
        t_s = t_monte + 0.45 + 1.15 * hauteur + rng.uniform(0, 0.25)
        t_e = min(t_s + rng.uniform(0.95, 1.35), t_fin_max - rng.uniform(0, 0.08))
        t_e = max(t_e, t_s + 0.55)
        no["ts"], no["te"], no["tr"] = t_s, t_e, tr
        ordre_arr.append(i)
    ordre_arr.sort(key=lambda i: notes[i]["te"])
    for rang, i in enumerate(ordre_arr):
        no = notes[i]
        frac = rang / max(1, N - 1)
        arr = (rng.uniform(-0.32, 0.32) * Ws, (0.40 - 0.80 * frac) * Hs)
        spi = C.spirale_aspiration(repere, no["tr"](no["ts"]), no["ts"], no["te"], tours=rng.uniform(0.9, 1.5),
                                   arrivee=arr, sens=sens)
        no["tr"].puis(no["ts"], spi, raccord=0.35)

    # ---- Échelle, orientation, objets ----
    def echelle(no, t):
        k = no["s"] * C.ease((t + 0.6) / 0.3, "quad_out")
        if t >= no["ts"]:
            pr = (t - no["ts"]) / max(1e-6, no["te"] - no["ts"])
            k *= (1 - 0.45 * C.ease(pr / 0.7, "sine_inout")) * (1 - C.ease((pr - 0.65) / 0.35, "quad_in"))
        return k if t < no["te"] else 0.0

    def orientation(no, t, pos, cpos):
        q = C.orientation_face(pos, cpos)
        ang = no["ang0"] + no["spin"] * t * 0.5 + 0.35 * math.sin(2.1 * t + no["ph"])
        roulis = 0.0
        if t >= no["ts"]:
            pr = min(1.0, (t - no["ts"]) / max(1e-6, no["te"] - no["ts"]))
            roulis = 4.0 * pr * pr * (1 if no["spin"] > 0 else -1)
            ang *= 1 - 0.6 * pr
        return q @ Quaternion(no["ax"], ang) @ Quaternion((0, 1, 0), roulis)

    def garde_camera(pos, cpos, mini=0.34):
        d = pos - cpos
        return pos if d.length >= mini else cpos + d.normalized() * mini

    coll = bpy.data.collections.new("Notes")
    ctx.scene.collection.children.link(coll)
    for i, no in enumerate(notes):
        ech = [echelle(no, t) for t in temps]
        if max(ech) <= 1e-4:
            continue
        if no["genre"] == "postit":
            me = pap.postit(*no["contenu"])
        elif no["genre"] == "ticket":
            me = pap.ticket_(*no["contenu"])
        else:
            me = pap.code(*no["contenu"])
        ob = bpy.data.objects.new("Note%03d" % i, me)
        coll.objects.link(ob)
        ob.rotation_mode = "QUATERNION"
        pos = [garde_camera(no["tr"](t), cams[k]) for k, t in enumerate(temps)]
        C.cles_par_image(ob, "location", pos, f_debut)
        C.cles_par_image(ob, "scale", [(max(k, 1e-4),) * 3 for k in ech], f_debut)
        qs = C.quaternions_continus([orientation(no, t, pos[k], cams[k]) for k, t in enumerate(temps)])
        C.cles_par_image(ob, "rotation_quaternion", qs, f_debut)

    # ---- Traînées : filets de vent dans la tornade, sillages de l'aspiration ----
    mult = float(p["trainees"])
    vent = C.eclaircir(acc, 0.55)
    for k in range(int(26 * mult)):
        no = {"z": rng.uniform(0.4, 2.8), "th0": rng.uniform(0, 6.28), "ph": rng.uniform(0, 6.28)}
        no["r"] = r_base(no["z"]) * rng.uniform(1.08, 1.3)
        no["om"] = 2.3 * (0.5 / no["r"]) ** 0.6
        f_tor = tornade_fn(no)
        t_s = t_monte + 0.4 + 1.2 * (no["z"] - 0.4) / 2.4
        spi = C.spirale_aspiration(repere, f_tor(t_s), t_s, min(t_s + 1.2, t_fin_max), tours=1.2,
                                   arrivee=(0, 0), sens=sens)
        tr = C.Trajet(f_tor).puis(t_s, spi, raccord=0.35)
        fa, fb = ph.fr(0.5 + rng.uniform(0, 0.8)), ph.fr(min(t_s + 1.2, t_fin_max) - 0.02)
        longueur = rng.uniform(9, 15)          # tiré même si la traînée n'est pas rendue (plans découpés)
        if utile(fa, fb + 14):
            C.trainee_trajet(ctx, lambda fr, tr=tr: tr(ph.t(fr)), fa, fb, vent, longueur=longueur,
                             epaisseur=0.0035, force=7.0, nom="Vent%02d" % k)
    ordre = list(range(N))
    rng.shuffle(ordre)
    for i in ordre[:int(45 * mult)]:
        no = notes[i]
        fa, fb = ph.fr(no["ts"] + 0.1), ph.fr(no["te"] - 0.02)
        coul = C.eclaircir(acc if rng.random() < 0.6 else acc2, 0.3)
        if fb - fa > 8 and utile(fa, fb + 9):
            C.trainee_trajet(ctx, lambda fr, tr=no["tr"]: tr(ph.t(fr)), fa, fb, coul,
                             longueur=8, epaisseur=0.004, force=14, nom="Sillage%03d" % i)

    # ---- Écran : éteint, puis s'allume en montant, capture dévoilée au rythme des arrivées ----
    arrivees = sorted(no["te"] for no in notes)
    fe = float(p["force_ecran"])

    def part_arrivee(t):
        import bisect
        return bisect.bisect_right(arrivees, t) / max(1, len(arrivees))

    def force_ecran(t):
        allume = C.ease((t - (t_monte - 0.05)) / 0.45, "sine_inout")
        v = 0.02 + 1.35 * allume + 0.6 * part_arrivee(t)
        fin = C.ease((t - (T3 + 0.05)) / 0.5, "sine_inout")
        return v * (1 - fin) + fe * fin
    C.cles_par_image(tel["force"], "default_value", [force_ecran(t) for t in temps], f_debut)
    rev = []
    for t in temps:
        a = part_arrivee(t - 0.05)
        rev.append(min(1.0, 0.04 + 0.96 * a) if t > t_monte + 0.6 else 0.0)
    lisse = [sum(rev[max(0, k - 3):k + 4]) / len(rev[max(0, k - 3):k + 4]) for k in range(len(rev))]
    C.cles_par_image(fx["revelation"], "default_value",
                     [max(v, C.ease((t - (T3 + 0.05)) / 0.4, "sine_out")) for v, t in zip(lisse, temps)], f_debut)
    C.pulsation_ecran(ctx, tel, ph.fr(T3 + 0.25), C.eclaircir(acc, 0.35), duree=10, force=10.0,
                      agrandissement=1.12, nom="Pulsation1")
    C.pulsation_ecran(ctx, tel, ph.fr(T3 + 0.38), C.eclaircir(acc2, 0.2), duree=12, force=5.0,
                      agrandissement=1.22, nom="Pulsation2")

    lum_e = C.lumiere("LumiereEcran", "POINT", (0, -0.4, 0), None, energie=0, couleur_=C.eclaircir(acc, 0.35),
                      taille=0.3, ombre=False, specular=0.0)
    lum_e.parent = rac
    C.cles_par_image(lum_e.data, "energy", [28 * force_ecran(t) * C.ease((t - t_monte) / 0.6) for t in temps],
                     f_debut)

    # ---- Lumières : lampe de bureau chaude, contre-jours colorés ----
    lampe = C.lumiere("Lampe", "SPOT", (-1.7, -0.6, 3.3), (0.1, 0.35, 0.9), energie=950,
                      couleur_=C.couleur("#FFD7A6"), taille=0.35)
    lampe.data.spot_size = math.radians(70)
    lampe.data.spot_blend = 0.7
    C.eclairage_studio(ctx, centre=(0, 0.25, 1.2), echelle=1.6, accent=acc, accent2=acc2, force=0.55)
    if ctx.decor:
        C.halo(ctx, (0, 4.5, 1.6), rayon=d_tor * 0.9, couleur_=acc, force=0.42, ecrasement=0.8)
        C.halo(ctx, (0.8, 4.0, 0.4), rayon=d_tor * 0.5, couleur_=acc2, force=0.12, ecrasement=0.6, nom="Halo2")
        C.poussieres(ctx, 30, boite=((-1.6, -0.6, 0.2), (1.6, 2.5, 2.8)), couleur_=C.eclaircir(acc2, 0.6),
                     force=2.0, taille=(0.003, 0.007))

    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=1.25, taille=0.6, vignette=0.28)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
