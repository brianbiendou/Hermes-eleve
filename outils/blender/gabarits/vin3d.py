"""Accessoires et décors « vin » pour les gabarits à personnages (scenes_tripo).

Échelle : les personnages Tripo mesurent environ 0,98 unité ; 1 cm réel vaut
ECH = 0,0056 unité (un personnage de 1,75 m). Toutes les mesures des profils sont
en centimètres réels, multipliées par `ech`.

- bouteille(...)     : Bordeaux 75 cl, verre teinté réfractant, capsule, étiquette (image)
- verre_vin(...)     : verre à pied, vin rouge dedans
- table_haute(...)   : mange-debout (plateau bois, pied métal)
- decor_soiree(...)  : salon chaleureux le soir (parquet, murs, fenêtre de nuit,
                       guirlandes floues, buffet, bougies, lampe, néon violet discret)
- decor_magasin(...) : caviste (murs d'étagères en bois remplis de bouteilles,
                       spots chauds, réglettes lumineuses sous les étagères)
"""

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402

ECH = 0.0056

# Profil extérieur d'une bordelaise (r, z) en cm
PROFIL_BORDEAUX = [(0.0, 0.0), (3.45, 0.0), (3.72, 0.25), (3.76, 0.8), (3.76, 19.0), (3.62, 20.4),
                   (3.20, 21.6), (2.45, 22.7), (1.80, 23.6), (1.52, 24.6), (1.46, 25.8), (1.46, 28.55),
                   (1.64, 28.75), (1.66, 29.75), (1.50, 30.0), (0.0, 30.0)]
PROFIL_CAPSULE = [(1.52, 24.4), (1.50, 25.8), (1.50, 28.5), (1.69, 28.7), (1.71, 29.8), (1.55, 30.06),
                  (0.0, 30.06)]


# --------------------------------------------------------------------------
# Géométrie de révolution
# --------------------------------------------------------------------------

def tour(nom, profil, ech, segments=48, materiau=None, uv=True, lisse=True, angles=None):
    """Surface de révolution autour de Z d'un profil [(r, z)] (cm, ou unités si ech=1).
    angles = (a0, a1) en radians pour une portion (0 = côté -Y) ; UV : u = angle, v = z."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap") if uv else None
    a0, a1 = angles if angles else (0.0, 2 * math.pi)
    ferme = angles is None
    n = segments if ferme else segments + 1
    zs = [z for _, z in profil]
    zmin, zmax = min(zs), max(zs)
    anneaux = []
    for r, z in profil:
        ring = []
        for i in range(n):
            a = a0 + (a1 - a0) * i / segments
            ring.append(bm.verts.new((r * ech * math.sin(a), -r * ech * math.cos(a), z * ech)))
        anneaux.append(ring)
    for j in range(len(anneaux) - 1):
        A, B = anneaux[j], anneaux[j + 1]
        for i in range(segments):
            i2 = (i + 1) % n if ferme else i + 1
            try:
                f = bm.faces.new((A[i], A[i2], B[i2], B[i]))
            except ValueError:
                continue
            f.smooth = lisse
            if uvl:
                for lp, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    lp[uvl].uv = (ii / segments, (profil[jj][1] - zmin) / max(1e-6, zmax - zmin))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return C.objet_mesh(nom, bm, materiau, lisse=lisse)


# --------------------------------------------------------------------------
# Matières
# --------------------------------------------------------------------------

def mat_verre_teinte(nom, teinte, rugosite=0.03, ior=1.5, sphere=True):
    m = C.mat_verre(nom, teinte=C.couleur(teinte) if isinstance(teinte, str) else teinte,
                    rugosite=rugosite, ior=ior)
    m.thickness_mode = "SPHERE" if sphere else "SLAB"
    return m


def mat_verre_sombre_rapide(nom, teinte="#0B1A10"):
    """Verre sombre sans réfraction (pour des centaines de bouteilles en rayon)."""
    m, nd = C._materiau(nom)
    b = C.principled(nd, base=C.couleur(teinte), rugosite=0.06, speculaire=0.9, vernis=1.0,
                     vernis_rugosite=0.02)
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_etiquette(nom, chemin, rugosite=0.55, eclat=0.0):
    """Papier : image en couleur de base (et un peu d'émission si `eclat`)."""
    m, nd = C._materiau(nom)
    img = bpy.data.images.load(chemin, check_existing=True)
    tex = nd.n("ShaderNodeTexImage", image=img, extension="EXTEND", interpolation="Cubic")
    b = C.principled(nd, rugosite=rugosite, speculaire=0.25)
    nd.lien(tex.outputs["Color"], b.inputs["Base Color"])
    if eclat:
        nd.lien(tex.outputs["Color"], b.inputs["Emission Color"])
        nd._entree(b.inputs["Emission Strength"], eclat)
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_bois(nom, clair="#A8743F", fonce="#6B4022", rugosite=0.42, echelle=18.0, vernis=0.15):
    """Bois : veines fines (bandes déformées par un bruit), contraste doux."""
    m, nd = C._materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    nz = nd.n("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 3.0
    nz.inputs["Detail"].default_value = 4.0
    nd.lien(tc.outputs["Object"], nz.inputs["Vector"])
    deform = nd.vmath("ADD", tc.outputs["Object"], nd.vmath("SCALE", nz.outputs["Color"], echelle=0.04))
    wv = nd.n("ShaderNodeTexWave", wave_type="BANDS", bands_direction="X")
    wv.inputs["Scale"].default_value = echelle * 0.35
    wv.inputs["Distortion"].default_value = 1.5
    wv.inputs["Detail"].default_value = 2.0
    nd.lien(deform, wv.inputs["Vector"])
    fac = nd.plage(wv.outputs["Fac"], 0.0, 1.0, 0.25, 0.75)
    ramp = nd.n("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = C.couleur(fonce)
    ramp.color_ramp.elements[1].color = C.couleur(clair)
    nd.lien(fac, ramp.inputs["Fac"])
    b = C.principled(nd, rugosite=rugosite, vernis=vernis, vernis_rugosite=0.12)
    nd.lien(ramp.outputs["Color"], b.inputs["Base Color"])
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_parquet(nom, clair="#B07E55", fonce="#7A5236", lame=0.09):
    """Parquet : lames (bruit par lame) + veines, satiné."""
    m, nd = C._materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(tc.outputs["Object"], sep.inputs[0])
    ix = nd.math("FLOOR", nd.math("DIVIDE", sep.outputs[0], lame))
    off = nd.math("MULTIPLY", nd.math("FRACT", nd.math("MULTIPLY", ix, 0.618)), 1.7)
    iy = nd.math("FLOOR", nd.math("DIVIDE", nd.math("ADD", sep.outputs[1], off), lame * 9))
    cell = nd.n("ShaderNodeCombineXYZ")
    nd.lien(ix, cell.inputs[0])
    nd.lien(iy, cell.inputs[1])
    wn = nd.n("ShaderNodeTexWhiteNoise", noise_dimensions="3D")
    nd.lien(cell.outputs[0], wn.inputs["Vector"])
    wv = nd.n("ShaderNodeTexWave", wave_type="BANDS", bands_direction="Y")
    wv.inputs["Scale"].default_value = 3.0
    wv.inputs["Distortion"].default_value = 8.0
    nd.lien(tc.outputs["Object"], wv.inputs["Vector"])
    mix = nd.math("ADD", nd.math("MULTIPLY", wn.outputs["Value"], 0.65), nd.math("MULTIPLY", wv.outputs["Fac"], 0.35))
    ramp = nd.n("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = C.couleur(fonce)
    ramp.color_ramp.elements[1].color = C.couleur(clair)
    nd.lien(mix, ramp.inputs["Fac"])
    # joints sombres entre lames
    jx = nd.math("FRACT", nd.math("DIVIDE", sep.outputs[0], lame))
    joint = nd.plage(nd.math("ABSOLUTE", nd.math("SUBTRACT", jx, 0.5)), 0.47, 0.5, 1.0, 0.55)
    col = nd.n("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
    col.inputs["Factor"].default_value = 1.0
    nd.lien(ramp.outputs["Color"], col.inputs[6])
    gris = nd.n("ShaderNodeCombineColor")
    nd.lien(joint, gris.inputs[0])
    nd.lien(joint, gris.inputs[1])
    nd.lien(joint, gris.inputs[2])
    nd.lien(gris.outputs[0], col.inputs[7])
    b = C.principled(nd, rugosite=0.32, vernis=0.35, vernis_rugosite=0.18)
    nd.lien(col.outputs[2], b.inputs["Base Color"])
    nd.sortie_materiau(b.outputs[0])
    return m


def mat_mur(nom, couleur_, rugosite=0.85, grain=0.04):
    m, nd = C._materiau(nom)
    tc = nd.n("ShaderNodeTexCoord")
    nz = nd.n("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 40.0
    nd.lien(tc.outputs["Object"], nz.inputs["Vector"])
    c = C.couleur(couleur_)
    col = nd.n("ShaderNodeMix", data_type="RGBA", blend_type="MIX")
    nd.lien(nd.plage(nz.outputs["Fac"], 0.3, 0.7, 0.0, 1.0), col.inputs["Factor"])
    col.inputs[6].default_value = C.melange(c, (0, 0, 0, 1), grain)
    col.inputs[7].default_value = C.eclaircir(c, grain)
    b = C.principled(nd, rugosite=rugosite, speculaire=0.2)
    nd.lien(col.outputs[2], b.inputs["Base Color"])
    nd.sortie_materiau(b.outputs[0])
    return m


# --------------------------------------------------------------------------
# Objets
# --------------------------------------------------------------------------

def bouteille(nom, etiquette=None, verre="#0E2316", capsule="#4A0F1E", liseré="#B08A3E", ech=ECH,
              rapide=False, segments=56, rose=False, collerette=None, eclat_etiquette=0.0):
    """Bordelaise posée sur son fond (origine = centre du fond). Renvoie la racine (vide)
    et un dict des parties (corps, etiquette, capsule)."""
    racine = C.vide(nom)
    if rapide:
        m_verre = mat_verre_sombre_rapide(nom + "Verre", verre)
    else:
        m_verre = mat_verre_teinte(nom + "Verre", verre, rugosite=0.02)
    corps = tour(nom + "Corps", PROFIL_BORDEAUX, ech, segments, m_verre)
    corps.parent = racine
    parts = {"corps": corps, "racine": racine}
    if not rapide:
        # vin à l'intérieur (léger retrait) : donne la masse sombre et rouge par transparence
        prof_vin = [(0.0, 0.5), (3.55, 0.5), (3.55, 18.9), (3.4, 20.3), (2.9, 21.6), (2.0, 22.8), (1.3, 23.8),
                    (1.25, 24.6), (0.0, 24.6)]
        vin = tour(nom + "Vin", prof_vin, ech, 40, mat_vin(nom + "VinM", "#3A0410" if not rose else "#E8708A",
                                                           rose=rose), uv=False)
        vin.parent = racine
    m_cap = C.mat_metal(nom + "Capsule", C.couleur(capsule), rugosite=0.32, vernis=0.6)
    cap = tour(nom + "Cap", PROFIL_CAPSULE, ech, segments, m_cap, uv=False)
    cap.parent = racine
    parts["capsule"] = cap
    # fin liseré doré en bas de capsule
    m_lis = C.mat_metal(nom + "Lisere", C.couleur(liseré), rugosite=0.25)
    lis = tour(nom + "Lis", [(1.535, 24.55), (1.535, 24.95)], ech, segments, m_lis, uv=False)
    lis.parent = racine
    if etiquette:
        span = math.radians(150)
        m_et = mat_etiquette(nom + "EtiquetteM", etiquette, eclat=eclat_etiquette)
        # étiquette : un léger cintrage à 3,79 cm, de 6,5 à 17,5 cm de haut
        prof_et = [(3.785, 6.4 + k * 11.2 / 12) for k in range(13)]
        et = tour(nom + "Etiquette", prof_et, ech, 64, m_et, angles=(-span / 2, span / 2))
        et.parent = racine
        parts["etiquette"] = et
    return racine, parts


def mat_vin(nom, couleur_="#3A0410", rose=False):
    m, nd = C._materiau(nom)
    c = C.couleur(couleur_)
    b = C.principled(nd, base=c, transmission=0.85 if rose else 0.3, rugosite=0.04, ior=1.34)
    nd.sortie_materiau(b.outputs[0])
    m.surface_render_method = "DITHERED"
    m.use_raytrace_refraction = True
    m.thickness_mode = "SPHERE"
    return m


def verre_vin(nom, ech=ECH, remplissage=0.38, vin="#7A0C24"):
    """Verre à pied (21 cm). Origine = centre du pied. `remplissage` = fraction du calice."""
    racine = C.vide(nom)
    ext = [(0.0, 0.0), (3.7, 0.0), (3.8, 0.12), (3.5, 0.3), (1.0, 0.55), (0.42, 1.2), (0.38, 3.0),
           (0.38, 7.6), (0.55, 8.6), (1.6, 9.4), (3.2, 10.6), (4.15, 12.4), (4.35, 14.2), (4.2, 16.4),
           (3.8, 18.6), (3.35, 21.0)]
    m = mat_verre_teinte(nom + "Verre", "#FFFFFF", rugosite=0.0, ior=1.45, sphere=False)
    ob = tour(nom + "Calice", ext, ech, 48, m, uv=False)
    sol = ob.modifiers.new("Epaisseur", "SOLIDIFY")
    sol.thickness = 0.12 * ech
    sol.offset = -1
    ob.parent = racine
    zf = 10.0 + 8.0 * remplissage
    prof = [(0.0, 9.6), (1.5, 9.75), (3.0, 10.8), (3.95, 12.4), (4.15, 14.2)]
    prof = [(r, z) for r, z in prof if z < zf]
    r_haut = 4.1 if zf > 14 else (3.95 if zf > 12.4 else 3.2)
    prof += [(r_haut - 0.06, zf), (0.0, zf)]
    liq = tour(nom + "Liquide", prof, ech, 40, mat_vin(nom + "VinM", vin), uv=False)
    liq.parent = racine
    return racine


def table_haute(nom, rayon=0.17, hauteur=0.6, bois=None):
    racine = C.vide(nom)
    m_bois = bois or mat_bois(nom + "Bois", "#B98454", "#94633B", echelle=24)
    m_noir = C.mat_metal(nom + "Pied", C.couleur("#1C1C20"), rugosite=0.35)
    C.cylindre(nom + "Plateau", rayon, 0.014, m_bois, segments=64, parent=racine,
               position=(0, 0, hauteur - 0.007), biseau=0.003)
    C.cylindre(nom + "Tige", 0.012, hauteur - 0.02, m_noir, segments=24, parent=racine,
               position=(0, 0, (hauteur - 0.02) / 2))
    C.cylindre(nom + "Socle", rayon * 0.62, 0.012, m_noir, segments=48, parent=racine,
               position=(0, 0, 0.006), biseau=0.003)
    return racine


def bougie(nom, position, hauteur=0.05, rayon=0.012):
    racine = C.vide(nom, position)
    C.cylindre(nom + "Cire", rayon, hauteur, C.mat_plastique(nom + "CireM", C.couleur("#F4EBDD"), 0.6),
               segments=24, parent=racine, position=(0, 0, hauteur / 2))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=rayon * 0.42)
    for v in bm.verts:
        v.co.z *= 2.1
    fl = C.objet_mesh(nom + "Flamme", bm, C.mat_emission(nom + "FlammeM", C.couleur("#FFB45A"), 24.0),
                      parent=racine, lisse=True)
    fl.location = (0, 0, hauteur + rayon * 0.9)
    C.visible_partout(fl, ombre=False)
    return racine


# --------------------------------------------------------------------------
# Décors
# --------------------------------------------------------------------------

def _plan(nom, taille, materiau, position, rotation=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=taille / 2)
    uvl = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for lp in f.loops:
            lp[uvl].uv = (lp.vert.co.x / taille + 0.5, lp.vert.co.y / taille + 0.5)
    ob = C.objet_mesh(nom, bm, materiau)
    ob.location = position
    ob.rotation_euler = rotation
    return ob


def guirlande(nom, a, b, creux, n, couleur_="#FFC27A", force=16.0, rayon=0.012, rng=None, ctx=None):
    """Ampoules sur une chaînette entre a et b (creux vers le bas)."""
    rng = rng or random.Random(3)
    amp = C.mat_emission(nom + "M", C.couleur(couleur_), force)
    a, b = Vector(a), Vector(b)
    obs = []
    for i in range(n):
        u = (i + 0.5) / n
        p = a.lerp(b, u)
        p.z -= creux * (1 - (2 * u - 1) ** 2)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rayon * rng.uniform(0.85, 1.15))
        o = C.objet_mesh("%s_%d" % (nom, i), bm, amp, lisse=True)
        o.location = p
        C.visible_partout(o, ombre=False)
        obs.append(o)
    return obs


def decor_soiree(ctx, p):
    """Salon chaleureux le soir. Les personnages sont autour de l'origine ; le fond est en +Y."""
    rng = random.Random(int(p.get("graine", 5)))
    d = p.get("soiree", {})
    sol = _plan("Parquet", 12, mat_parquet("ParquetM"), (0, 0, 0))
    sol.rotation_euler.z = math.radians(90)
    mur_fond = _plan("MurFond", 12, mat_mur("MurFondM", d.get("mur", "#E7CDB8")), (0, 1.75, 0),
                     (math.radians(90), 0, 0))
    mur_g = _plan("MurG", 12, mat_mur("MurGM", d.get("mur_cote", "#DDBFA8")), (-2.1, 0, 0),
                  (math.radians(90), 0, math.radians(90)))
    mur_d = _plan("MurD", 12, mat_mur("MurDM", d.get("mur_cote", "#DDBFA8")), (2.1, 0, 0),
                  (math.radians(90), 0, math.radians(-90)))
    mur_av = _plan("MurAv", 12, mat_mur("MurAvM", d.get("mur_cote", "#DDBFA8")), (0, -3.2, 0),
                   (math.radians(90), 0, math.radians(180)))
    _ = (sol, mur_fond, mur_g, mur_d, mur_av)
    # plinthe
    C.boite_arrondie("Plinthe", (4.2, 0.012, 0.05), 0.003, C.mat_plastique("PlintheM", C.couleur("#F3E7DA"), 0.5),
                     position=(0, 1.744, 0.025))
    # fenêtre de nuit sur le mur du fond (à gauche)
    nuit = C.mat_emission("NuitM", C.couleur("#22305E"), 0.9)
    _plan("Nuit", 1.0, nuit, (-1.05, 1.745, 0.95), (math.radians(90), 0, 0)).scale = (0.62, 0.9, 1)
    m_cadre = C.mat_plastique("CadreFenM", C.couleur("#F5EEE6"), 0.4)
    for (x, z, sx, sz) in ((-1.05, 1.40, 0.66, 0.03), (-1.05, 0.50, 0.66, 0.03), (-1.36, 0.95, 0.03, 0.93),
                           (-0.74, 0.95, 0.03, 0.93), (-1.05, 0.95, 0.018, 0.9)):
        C.boite_arrondie("CadreFen", (sx, 0.03, sz), 0.004, m_cadre, position=(x, 1.73, z))
    # petites lumières de la ville dans la fenêtre
    for i in range(18):
        o = C.cylindre("Ville%d" % i, rng.uniform(0.004, 0.009), 0.002,
                       C.mat_emission("VilleM%d" % (i % 3), C.couleur(("#FFD38A", "#FFF1C9", "#A9C4FF")[i % 3]),
                                      rng.uniform(3, 7)), segments=12, position=(rng.uniform(-1.32, -0.78), 1.744,
                                                                                  rng.uniform(0.55, 1.05)))
        o.rotation_euler.x = math.radians(90)
    # guirlandes (bokeh) : deux devant le mur, une plus proche au-dessus des têtes
    coul = d.get("guirlande", "#FFC27A")
    guirlande("GuirA", (-2.0, 1.6, 1.62), (2.0, 1.6, 1.62), 0.22, 26, coul, 16, rng=rng)
    guirlande("GuirB", (-2.0, 1.1, 1.78), (2.0, 1.1, 1.78), 0.28, 24, coul, 14, rng=rng)
    guirlande("GuirC", (-2.0, 0.35, 1.9), (2.0, 0.35, 1.9), 0.25, 20, coul, 12, rng=rng)
    guirlande("GuirD", (-2.0, -1.2, 1.95), (2.0, -1.2, 1.95), 0.3, 18, coul, 10, rng=rng)
    # buffet contre le mur du fond
    m_buffet = mat_bois("BuffetBois", "#8E6039", "#704626", echelle=14)
    C.boite_arrondie("Buffet", (1.5, 0.30, 0.42), 0.006, m_buffet, position=(0.55, 1.55, 0.21))
    for k, (x, et) in enumerate(((0.05, "#0E2316"), (0.16, "#1A0D08"), (0.95, "#0E2316"), (1.08, "#2A3A1A"))):
        bt, _ = bouteille("BuffetBout%d" % k, None, verre=et, rapide=True, segments=32)
        bt.location = (x, 1.52, 0.42)
    for k, x in enumerate((0.32, 0.42, 0.75)):
        g = verre_vin("BuffetVerre%d" % k, remplissage=0.0 if k == 1 else 0.3)
        g.location = (x, 1.47, 0.42)
    for k, x in enumerate((0.55, 0.63, 1.25)):
        bougie("Bougie%d" % k, (x, 1.50, 0.42), hauteur=0.035 + 0.02 * (k % 2))
    # plante (feuillage simple) et lampe chaude
    m_pot = C.mat_plastique("PotM", C.couleur("#C9B8A6"), 0.5)
    C.cylindre("Pot", 0.08, 0.16, m_pot, segments=32, position=(1.55, 1.45, 0.08))
    m_f = C.mat_plastique("FeuilleM", C.couleur("#3F6B3A"), 0.55)
    for i in range(14):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.06)
        for v in bm.verts:
            v.co.x *= 0.35
            v.co.z *= 1.6
        f = C.objet_mesh("Feuille%d" % i, bm, m_f, lisse=True)
        a = rng.uniform(0, 2 * math.pi)
        f.location = (1.55 + 0.05 * math.cos(a), 1.45 + 0.05 * math.sin(a), rng.uniform(0.25, 0.45))
        f.rotation_euler = (rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), a)
    C.cylindre("LampePied", 0.008, 1.0, C.mat_metal("LampeM", C.couleur("#2A2420"), 0.4), segments=16,
               position=(-1.7, 1.2, 0.5))
    abat = tour("Abat", [(0.10, 1.0), (0.14, 1.18)], 1.0, 32, C.mat_emission("AbatM", C.couleur("#FFD9A0"), 2.4),
                uv=False)
    abat.location = (-1.7, 1.2, 0.0)
    C.lumiere("LampeL", "POINT", (-1.7, 1.2, 1.08), (0, 0, 0), energie=18.0, couleur_=C.couleur("#FFB870"),
              taille=0.1)
    # néon violet discret le long du plafond (couleur de l'appli)
    if d.get("neon", True):
        C.boite_arrondie("Neon", (4.0, 0.012, 0.012), 0.005, C.mat_emission("NeonM", C.couleur("#8A48FC"), 7.0),
                         position=(0, 1.73, 2.05))
    # éclairage
    cible = (0, 0, 0.55)
    C.lumiere("Cle", "AREA", (1.2, -1.9, 1.9), cible, energie=float(d.get("cle", 95.0)),
              couleur_=C.couleur("#FFE3C4"), taille=1.4)
    C.lumiere("Rempl", "AREA", (-1.8, -1.4, 1.0), cible, energie=float(d.get("remplissage", 28.0)),
              couleur_=C.couleur("#D9E2FF"), taille=2.0, ombre=False)
    C.lumiere("ContreChaud", "AREA", (0.9, 1.3, 1.6), cible, energie=float(d.get("contre", 70.0)),
              couleur_=C.couleur("#FFB36B"), taille=1.0)
    C.lumiere("ContreViolet", "AREA", (-1.0, 1.2, 1.4), cible, energie=float(d.get("contre_violet", 45.0)),
              couleur_=C.couleur("#9A5CFF"), taille=0.9, specular=0.6)
    C.lumiere("Plafond", "AREA", (0, 0.2, 2.6), (0, 0.2, 0), energie=float(d.get("plafond", 40.0)),
              couleur_=C.couleur("#FFE8CF"), taille=3.0, ombre=False)
    w = bpy.data.worlds.new("Monde")
    ctx.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = C.couleur("#3A2A22")
    bg.inputs[1].default_value = 0.6


def decor_magasin(ctx, p, etiquettes, speciale=None):
    """Caviste : mur d'étagères en +Y (et sur les côtés), bouteilles debout, étiquettes
    tirées de `etiquettes`. `speciale` = {"etiquette", "position": [x, rang]} : bouteille
    mise en avant (renvoyée pour l'animer)."""
    rng = random.Random(int(p.get("graine", 5)) + 11)
    d = p.get("magasin", {})
    _plan("SolMag", 12, mat_parquet("SolMagM", "#8A6A52", "#5A4030", lame=0.14), (0, 0, 0))
    _plan("MurMag", 12, mat_mur("MurMagM", "#3B2A22"), (0, 0.95, 0), (math.radians(90), 0, 0))
    _plan("MurMagAv", 12, mat_mur("MurMagAvM", "#3B2A22"), (0, -3.0, 0), (math.radians(90), 0, math.radians(180)))
    m_bois = mat_bois("EtagereBois", "#9A6A3C", "#7A4E2B", echelle=20)
    m_led = C.mat_emission("LedM", C.couleur("#FFD7A0"), 6.0)
    m_et = {}
    for k, e in enumerate(etiquettes):
        m_et[k] = mat_etiquette("EtR%d" % k, e)
    variantes = []
    for k in range(len(etiquettes)):
        verre = ("#0E2316", "#1A0D08", "#0F1F12", "#2A3A1A", "#16120E")[k % 5]
        bt, parts = bouteille("Modele%d" % k, etiquettes[k], verre=verre, rapide=True, segments=28)
        bt.location = (0, 0, -50)
        variantes.append(parts)
    speciale_ob = None
    hauts = [0.06, 0.30, 0.54, 0.78, 1.02, 1.26, 1.50]
    exclus = (speciale["position"][0], speciale["position"][2]) if speciale else None

    def rayonnage(nom, x0, x1, y, rot=0.0):
        larg = x1 - x0
        cx = (x0 + x1) / 2
        racine = C.vide(nom, (0, 0, 0))
        C.boite_arrondie(nom + "Fond", (larg, 0.02, 1.75), 0.004, m_bois, parent=racine, position=(cx, y + 0.16, 0.875))
        for z in hauts:
            C.boite_arrondie(nom + "Planche", (larg, 0.30, 0.022), 0.004, m_bois, parent=racine, position=(cx, y, z - 0.011))
            C.boite_arrondie(nom + "Led", (larg, 0.006, 0.004), 0.001, m_led, parent=racine,
                             position=(cx, y - 0.13, z + 0.205))
        for xm in (x0, x1):
            C.boite_arrondie(nom + "Montant", (0.03, 0.30, 1.75), 0.004, m_bois, parent=racine, position=(xm, y, 0.875))
        bouts = []
        for z in hauts[:-1]:
            x = x0 + 0.04
            while x < x1 - 0.03:
                k = rng.randrange(len(variantes))
                if exclus and abs(x - exclus[0]) < 0.055 and abs(z - exclus[1]) < 0.05 and rot == 0.0:
                    x += 0.047
                    continue
                pv = variantes[k]
                for part in ("corps", "capsule", "etiquette"):
                    src = pv.get(part)
                    if src is None:
                        continue
                    o = src.copy()
                    o.parent = racine
                    bpy.context.scene.collection.objects.link(o)
                    o.location = (x, y - 0.02 + rng.uniform(-0.01, 0.01), z)
                    o.rotation_euler.z = rng.uniform(-0.25, 0.25)
                bouts.append((x, z))
                x += 0.047 + rng.uniform(0.0, 0.006)
        racine.rotation_euler.z = rot
        return racine, bouts

    rayonnage("RayonFond", -2.0, 2.0, float(d.get("y_fond", 0.78)))
    if d.get("cotes", True):
        rayonnage("RayonG", -1.8, 1.8, float(d.get("x_cote", 1.6)), rot=math.radians(90))
        rayonnage("RayonD", -1.8, 1.8, float(d.get("x_cote", 1.6)), rot=math.radians(-90))
    if speciale:
        bt, parts = bouteille("Speciale", speciale["etiquette"], verre="#0E2316", rapide=False)
        bt.location = tuple(speciale.get("position", (0.3, 0.74, 0.78)))
        speciale_ob = bt
    # éclairage du caviste : spots chauds, remplissage froid faible
    cible = (0, 0.3, 0.6)
    C.lumiere("SpotA", "SPOT", (-0.6, -0.8, 2.2), (-0.3, 0.7, 0.7), energie=float(d.get("spot", 120.0)),
              couleur_=C.couleur("#FFD2A0"), taille=0.2)
    C.lumiere("SpotB", "SPOT", (0.7, -0.8, 2.2), (0.5, 0.7, 0.7), energie=float(d.get("spot", 120.0)),
              couleur_=C.couleur("#FFD2A0"), taille=0.2)
    C.lumiere("CleMag", "AREA", (1.0, -1.8, 1.6), cible, energie=float(d.get("cle", 70.0)),
              couleur_=C.couleur("#FFE6CC"), taille=1.2)
    C.lumiere("ContreMag", "AREA", (-0.8, 0.5, 1.8), cible, energie=float(d.get("contre", 50.0)),
              couleur_=C.couleur("#9A5CFF"), taille=0.8, specular=0.5)
    C.lumiere("RemplMag", "AREA", (-1.5, -1.5, 1.0), cible, energie=float(d.get("remplissage", 18.0)),
              couleur_=C.couleur("#CCD8FF"), taille=2.0, ombre=False)
    w = bpy.data.worlds.new("MondeMag")
    ctx.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = C.couleur("#2A1E18")
    bg.inputs[1].default_value = 0.5
    return speciale_ob
