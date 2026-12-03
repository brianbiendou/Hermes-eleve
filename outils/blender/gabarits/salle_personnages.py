"""Gabarit salle_personnages : des personnages low poly dans une salle blanche (pubs d’appli).

Une salle blanche lumineuse (cyclorama lavande très clair dont le sol remonte en courbe
douce vers le mur, grande lumière douce du dessus, ombres de contact, sol satiné, deux
contre-jours rose et teal qui suivent la caméra). Dedans, des personnages cartoon low
poly (corps en haricot à facettes, tête en icosphère, deux yeux en points, téléphone
tenu à deux mains, petits pieds, coiffure optionnelle) qui vivent selon des états :
neutre, tape, impatient (rebondit sur la grille rythmique), calme, surpris.

Des bulles de messages 3D (plaques arrondies, liseré encre, texte Inter) sortent du
téléphone de l'expéditeur, volent en arc vers le destinataire face à la caméra puis
rentrent dans son téléphone (ou restent en l'air, empilées au-dessus de lui). Un
déluge de centaines de bulles peut jaillir de tous les téléphones (une partie fonce
vers la caméra), le temps de la scène peut se figer (`gel`) pendant que la caméra
continue, des drapeaux rouges se plantent sur des bulles, et le téléphone de l’appli
peut monter du sol en vrillant, avaler toutes les bulles en spirale et s'allumer sur
la capture de l'appli.

Tous les temps du JSON sont en secondes de VIDÉO. Le temps de la scène s'arrête entre
gel[0] et gel[1] (personnages, bulles, téléphone) ; la caméra et les drapeaux suivent
le temps vidéo. Tout est précalculé en Python à graine fixe puis posé en clés (une
par image) : chaque image se rend seule.

Écrit aussi <nom>_ancres.json (via rendu.py) : pour chaque image, le sommet de la tête
et la boîte écran de chaque personnage, la boîte de chaque message, la pointe de
chaque drapeau et les quatre coins de l'écran du téléphone (pixels du cadre final).

Exemples : outils/blender/exemples/salle_personnages_duo.json et _foule.json.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import scanner_messages as S  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Quaternion, Vector  # noqa: E402

DEFAUTS = {
    "duree": 6.0,
    "graine": 5,
    "echantillons": 32,
    "vue": "Khronos PBR Neutral",
    "exposition": 0.0,
    "bloom": 0.25,
    "seuil_bloom": 1.6,
    "salle": {
        "couleur": "#F4F2F8",        # cyclorama (blanc légèrement lavande)
        "rose": "#D6497F",           # contre-jour gauche
        "teal": "#3EA5A0",           # contre-jour droit
        "contre_jours": 1.0,         # force des contre-jours colorés
        "lumiere": 1.0,              # multiplicateur de toutes les lumières
        "brillance_sol": 0.3,        # rugosité du sol (bas = reflet plus net)
        "plafond": 1.0,              # grande lumière douce du dessus
        "cle": 1.0,                  # lumière principale (avant gauche, suit la caméra)
        "ambiance": 1.0,             # lumière du monde (remplit les ombres)
        "lueur_mur": 1.0,            # le mur s'éclaircit doucement vers le haut (pas de gris)
    },
    "personnages": [
        {"id": "a", "position": [-0.55, -0.25], "regarde": [0.5, -1.3], "couleur": "#D6497F",
         "coiffure": "chignon"},
        {"id": "b", "position": [0.6, 0.45], "regarde": [-0.6, -0.8], "couleur": "#3EA5A0",
         "coiffure": "bonnet"},
    ],
    "etats": [],                     # [{id, t, etat}] neutre|tape|impatient|calme|surpris
    "battement": {"t0": 0.1323, "periode": 0.572993},
    "messages": [],                  # [{de, vers, t, texte, type, vol, reste, drapeau, echelle}]
    "flux": [],                      # [{de, vers, debut, fin, cadence}]
    "textes": ["t'es où ?", "réponds", "ok.", "tu dors ?", "mdr", "on s'appelle ?", "vu",
               "t'es fâché ?", "bonne nuit", "j'arrive", "allô ?", "c'est qui ?", "tu m'en veux ?",
               "on se voit ?"],
    "deluge": None,                  # {debut, fin, nombre, vers_camera, avance, taille}
    "drapeaux_deluge": [],           # [{t, n}]
    "gel": None,                     # [t0, t1]
    "telephone": None,               # {apparition, position, taille, couleur_coque, ecran, aspiration, revelation, accent, accent2}
    "camera": [],                    # [{t, az, el, d, cible, lentille, ease}]
    "tremble": 0.6,
    "derive": 1.0,                   # dérive douce de la caméra entre les clés
    "ouverture": 0.0,                # f/ du flou de profondeur (0 = net partout)
    "obturateur": 0.5,               # flou de mouvement (fraction d'image)
    "taille_texte": 0.1,             # corps du texte des messages (unités ; un personnage fait 1,1)
    "largeur_max_bulle": 1.3,        # largeur max du texte d'un message (unités, avant échelle)
    "police": "Inter_600SemiBold.ttf",
    "police_bulles": "Inter_700Bold.ttf",
    "encre": "#241019",
    "couleurs_bulles": ["#DCE9FD", "#E6E0FB", "#FBE3EC", "#DDF1EE", "#FCE6DA", "#E9F0FF"],
    "couleurs_corps": ["#D6497F", "#3EA5A0", "#7BA8F5", "#E0784A", "#8E6FD8", "#2E8B84"],
    "cheveux": ["#3B0F2E", "#241019", "#E0784A"],
    "vol": 0.9,                      # durée par défaut du vol d'un message (s)
    "couleur_drapeau": "#D0342C",
    "dispersion": 0.3,               # après le déluge, les bulles s'écartent (unités/s)
    "reflets": "SCREEN",             # "SCREEN" (reflets du sol) ou "PROBE" (plus économe)
}

# --------------------------------------------------------------------------
# Proportions d'un personnage (taille 1 : environ 1,1 unité avec la coiffure)
# --------------------------------------------------------------------------
Z_HANCHE = 0.07                       # pivot du corps au-dessus du sol
Z_COU = 0.45                          # cou (repère du corps)
TETE_DZ = 0.215                       # centre de la tête au-dessus du cou
R_TETE = 0.25
TETE_R = (R_TETE * 1.06, R_TETE * 0.97, R_TETE * 0.92)
EPAULE = (0.148, -0.012, 0.365)
TEL_P = (0.104, 0.018, 0.19)         # téléphone tenu : largeur, épaisseur, hauteur
MAIN = (0.064, 0.004, -0.03)         # main dans le repère du téléphone (x signé)
PROFIL_CORPS = [(0.0, 0.0), (0.15, 0.012), (0.214, 0.07), (0.234, 0.17), (0.226, 0.27),
                (0.204, 0.355), (0.165, 0.43), (0.105, 0.495), (0.0, 0.53)]
HAUT_TETE = Z_HANCHE + Z_COU + TETE_DZ + TETE_R[2]
EXTRA_COIFFURE = {"aucune": 0.0, "meche": 0.04, "chignon": 0.1, "bonnet": 0.13}


def lisse(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def bosse(x):
    return math.sin(math.pi * x) if 0.0 < x < 1.0 else 0.0


# --------------------------------------------------------------------------
# Géométrie low poly
# --------------------------------------------------------------------------

def bm_revolution(bm, profil, segments, ech_y=1.0, matrice=None, mat=0):
    """Surface de révolution facettée (profil [(r, z)] de bas en haut, r = 0 aux pôles).
    Une face (et non une arête) regarde l'avant (-Y)."""
    pas = 2 * math.pi / segments
    a0 = -math.pi / 2 + pas / 2
    M = matrice or Matrix.Identity(4)
    anneaux = []
    for r, z in profil:
        if r < 1e-6:
            anneaux.append([bm.verts.new(M @ Vector((0.0, 0.0, z)))])
        else:
            anneaux.append([bm.verts.new(M @ Vector((r * math.cos(a0 + k * pas), r * math.sin(a0 + k * pas) * ech_y, z)))
                            for k in range(segments)])
    faces = []
    for A, B in zip(anneaux, anneaux[1:]):
        for k in range(segments):
            k2 = (k + 1) % segments
            if len(A) == 1 and len(B) == 1:
                continue
            if len(A) == 1:
                vs = (A[0], B[k2], B[k])
            elif len(B) == 1:
                vs = (A[k], A[k2], B[0])
            else:
                vs = (A[k], A[k2], B[k2], B[k])
            f = bm.faces.new(vs)
            f.material_index = mat
            faces.append(f)
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return faces


def bm_ico(bm, rayons, centre=(0, 0, 0), subdiv=1, rotation=None, mat=0):
    """Icosphère facettée (ellipsoïde de demi-axes `rayons`)."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdiv, radius=1.0)
    R = rotation.to_matrix() if rotation is not None else Matrix.Identity(3)
    for v in tmp.verts:
        v.co = Vector(centre) + R @ Vector((v.co.x * rayons[0], v.co.y * rayons[1], v.co.z * rayons[2]))
    _fusionner(bm, tmp, mat)


def bm_uv(bm, rayons, centre=(0, 0, 0), u=8, v=6, rotation=None, mat=0):
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=u, v_segments=v, radius=1.0)
    R = rotation.to_matrix() if rotation is not None else Matrix.Identity(3)
    for vt in tmp.verts:
        vt.co = Vector(centre) + R @ Vector((vt.co.x * rayons[0], vt.co.y * rayons[1], vt.co.z * rayons[2]))
    _fusionner(bm, tmp, mat)


def bm_tore(bm, R, r, centre, rotation, ech=(1, 1), seg=16, seg_r=5, mat=0):
    """Tore facetté : grand rayon R (étiré en ellipse par ech), tube de rayon r."""
    tmp = bmesh.new()
    anneaux = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        ca, sa = math.cos(a), math.sin(a)
        ring = []
        for j in range(seg_r):
            b = 2 * math.pi * j / seg_r
            ring.append(tmp.verts.new(((R * ech[0] + r * math.cos(b)) * ca, (R * ech[1] + r * math.cos(b)) * sa,
                                       r * math.sin(b))))
        anneaux.append(ring)
    for i in range(seg):
        A, B = anneaux[i], anneaux[(i + 1) % seg]
        for j in range(seg_r):
            j2 = (j + 1) % seg_r
            tmp.faces.new((A[j], B[j], B[j2], A[j2]))
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    M = rotation.to_matrix()
    for v in tmp.verts:
        v.co = Vector(centre) + M @ v.co
    _fusionner(bm, tmp, mat)


def bm_calotte(bm, rayons, a, b, ech=1.0, decalage=(0, 0, 0), subdiv=2, mat=0, net=False):
    """Calotte de cheveux ou de bonnet : icosphère gardée au-dessus de la lisière
    z > a + b * y (sphère unité ; y = -1 devant, +1 derrière), un peu plus grande que
    la tête. net=False : bord en dents de scie (frange) ; net=True : coupe droite (bonnet)."""
    tmp = bmesh.new()
    bmesh.ops.create_icosphere(tmp, subdivisions=subdiv, radius=1.0)
    if net:
        bmesh.ops.bisect_plane(tmp, geom=list(tmp.verts) + list(tmp.edges) + list(tmp.faces),
                               plane_co=(0.0, 0.0, a), plane_no=Vector((0.0, -b, 1.0)).normalized(),
                               clear_inner=True)
    else:
        a_suppr = [v for v in tmp.verts if v.co.z < a + b * v.co.y]
        bmesh.ops.delete(tmp, geom=a_suppr, context="VERTS")
    for v in tmp.verts:
        v.co = Vector((v.co.x * rayons[0] * ech, v.co.y * rayons[1] * ech, v.co.z * rayons[2] * ech)) + Vector(decalage)
    # épaisseur : la calotte est une coque, on la double vers l'intérieur
    bmesh.ops.solidify(tmp, geom=list(tmp.faces), thickness=0.012)
    _fusionner(bm, tmp, mat)


def _fusionner(bm, tmp, mat):
    me = bpy.data.meshes.new("_tmp")
    tmp.to_mesh(me)
    tmp.free()
    n0 = len(bm.faces)
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    bm.faces.ensure_lookup_table()
    for i in range(n0, len(bm.faces)):
        bm.faces[i].material_index = mat


def objet_bm(nom, bm, mats, parent=None, lisse_=False):
    me = bpy.data.meshes.new(nom)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    if lisse_:
        me.shade_smooth()
    ob = bpy.data.objects.new(nom, me)
    C.lier(ob)
    if parent:
        ob.parent = parent
    return ob


def mat_mat(nom, coul, rugosite=0.62, speculaire=0.35, emission=0.0, vernis=0.0):
    m, nd = C._materiau(nom)
    b = C.principled(nd, base=coul, rugosite=rugosite, speculaire=speculaire, vernis=vernis,
                     vernis_rugosite=0.08)
    if emission > 0:
        nd._entree(b.inputs["Emission Color"], coul)
        b.inputs["Emission Strength"].default_value = emission
    nd.sortie_materiau(b.outputs[0])
    return m


# --------------------------------------------------------------------------
# Bulles : formes et matières
# --------------------------------------------------------------------------

def decaler(pts, e):
    """Polygone fermé (sens direct) décalé de e vers l'extérieur (onglets limités)."""
    propres = []
    for p in pts:
        if not propres or (abs(p[0] - propres[-1][0]) + abs(p[1] - propres[-1][1])) > 1e-7:
            propres.append(p)
    if len(propres) > 2 and abs(propres[0][0] - propres[-1][0]) + abs(propres[0][1] - propres[-1][1]) < 1e-7:
        propres.pop()
    n = len(propres)
    out = []
    for i in range(n):
        p0, p1, p2 = Vector(propres[i - 1]), Vector(propres[i]), Vector(propres[(i + 1) % n])
        e1, e2 = (p1 - p0).normalized(), (p2 - p1).normalized()
        n1, n2 = Vector((e1.y, -e1.x)), Vector((e2.y, -e2.x))
        m = n1 + n2
        m = m.normalized() if m.length > 1e-6 else n1
        c = max(0.45, m.dot(n1))
        q = p1 + m * (e / c)
        out.append((q.x, q.y))
    return out


class Atelier:
    """Fabrique les maillages de bulles (partagés quand la forme se répète).
    Matières : 0 = fond pastel, 1 = encre (liseré, texte), 2 = barres ou points."""

    def __init__(self, p):
        self.p = p
        self.encre = C.couleur(p["encre"])
        self.m_encre = mat_mat("BulleEncre", self.encre, rugosite=0.4)
        self.m_texte = C.mat_emission("BulleTexte", self.encre, 1.0)
        self.m_fonds = {}
        self.m_barre = mat_mat("BulleBarre", C.couleur("#B3ABC6"), rugosite=0.5, emission=0.15)
        self.m_barre_claire = mat_mat("BulleBarreClaire", C.couleur("#FFFFFF"), rugosite=0.5, emission=0.4)
        self.m_points, self.horloge = self._mat_points()
        self.fonte = C.police(p["police"], "SemiBold")
        self.fonte_gen = C.police(p["police_bulles"], "Bold")
        self.cache = {}

    def _mat_points(self):
        """Points « en train d'écrire » : chaque point s'assombrit à son tour
        (phase = horloge de la scène + rang du point, porté par l'UV)."""
        m, nd = C._materiau("PointsEcrire")
        horloge = nd.valeur(0.0)
        horloge.label = "Horloge"
        tc = nd.n("ShaderNodeTexCoord")
        sep = nd.n("ShaderNodeSeparateXYZ")
        nd.lien(tc.outputs["UV"], sep.inputs[0])
        info = nd.n("ShaderNodeObjectInfo")
        phase = nd.math("ADD", nd.math("MULTIPLY", horloge.outputs[0], 2.3),
                        nd.math("ADD", nd.math("MULTIPLY", sep.outputs[0], -0.27), nd.math("MULTIPLY", info.outputs["Random"], 3.0)))
        onde = nd.math("POWER", nd.math("ADD", 0.5, nd.math("MULTIPLY", 0.5, nd.math("SINE", nd.math("MULTIPLY", phase, 2 * math.pi)))), 2.0)
        mix = nd.n("ShaderNodeMix", data_type="RGBA")
        nd.lien(onde, mix.inputs["Factor"])
        nd._entree(mix.inputs[6], C.couleur("#C9C1D9"))
        nd._entree(mix.inputs[7], self.encre)
        e = nd.n("ShaderNodeEmission")
        nd.lien(mix.outputs[2], e.inputs["Color"])
        e.inputs["Strength"].default_value = 1.0
        nd.sortie_materiau(e.outputs[0])
        return m, horloge.outputs[0]

    def fond(self, hexa):
        if hexa not in self.m_fonds:
            c = C.couleur(hexa)
            m, nd = C._materiau("BulleFond_" + hexa.lstrip("#"))
            tc = nd.n("ShaderNodeTexCoord")
            sep = nd.n("ShaderNodeSeparateXYZ")
            nd.lien(tc.outputs["Generated"], sep.inputs[0])
            g = nd.plage(sep.outputs[2], 0.0, 1.0)
            mix = nd.n("ShaderNodeMix", data_type="RGBA")
            nd._entree(mix.inputs["Factor"], g)
            nd._entree(mix.inputs[6], C.melange(c, (0, 0, 0, 1), 0.10))
            nd._entree(mix.inputs[7], c)
            b = C.principled(nd, base=mix.outputs[2], rugosite=0.36, vernis=0.35, vernis_rugosite=0.06,
                             speculaire=0.45)
            nd.lien(mix.outputs[2], b.inputs["Emission Color"])
            b.inputs["Emission Strength"].default_value = 0.12
            nd.sortie_materiau(b.outputs[0])
            self.m_fonds[hexa] = m
        return self.m_fonds[hexa]

    @staticmethod
    def sature(hexa):
        c = C.couleur(hexa)
        return max(c[:3]) - min(c[:3]) > 0.35

    def _plaque(self, pts, ep, h, nom):
        """Plaque pastel (biseau rond) + liseré encre : une plaque encre un peu plus
        grande, plus fine et entièrement arrondie, cachée derrière la plaque pastel
        partout à l'intérieur du contour (sinon elle perce le biseau : trait sombre)."""
        me = C.contour_en_maillage(pts, ep, biseau=ep * 0.28, nom=nom)
        bm = bmesh.new()
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        liser = max(0.0045, h * 0.032)
        me2 = C.contour_en_maillage(decaler(pts, liser), ep * 0.38, biseau=ep * 0.188, nom=nom + "L")
        C.ajouter_maillage(bm, me2, None, 1)
        bpy.data.meshes.remove(me2)
        return bm

    def _finir(self, bm, nom, hexa, troisieme=None):
        me = bpy.data.meshes.new(nom)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(self.fond(hexa))
        me.materials.append(self.m_encre)
        me.materials.append(troisieme or self.m_texte)
        return me

    def message(self, texte, hexa, ts, queue, larg_max, nom):
        """Bulle de message lisible (texte Inter, encre, coupé en lignes)."""
        lignes = S.couper_texte(texte, self.fonte, ts, larg_max)
        lh = ts * 1.30
        pv, ph = ts * 0.62, ts * 0.82
        r_coin = ts * 0.64
        ep = ts * 0.44
        tm, mn, mx = C.texte_en_maillage("\n".join(lignes), self.fonte, taille=ts, align="LEFT",
                                         interligne=lh / ts / 1.17, nom="T" + nom)
        lt, ht = mx.x - mn.x, mx.z - mn.z
        w = max(ts * 2.6, lt + 2 * ph)
        h = max(ts * 1.0 + 2 * pv, ht + 2 * pv)
        pts = S.contour_bulle(w, h, r_coin, queue)
        bm = self._plaque(pts, ep, h, nom)
        dx = -w / 2 + ph - mn.x + (w - 2 * ph - lt) / 2
        dz = -(mn.z + mx.z) / 2
        C.ajouter_maillage(bm, tm, Matrix.Translation((dx, -ep / 2 - 0.0009, dz)), 2)
        bpy.data.meshes.remove(tm)
        me = self._finir(bm, nom, hexa, self.m_texte)
        return me, w, h, ep, lignes

    def vide(self, hexa, w, h, lignes, queue):
        cle = ("vide", hexa, round(w, 3), round(h, 3), lignes, queue)
        if cle in self.cache:
            return self.cache[cle]
        nom = "BulleV_%s_%d_%d" % (hexa.lstrip("#"), int(w * 100), lignes)
        ep = h * 0.24
        bm = self._plaque(S.contour_bulle(w, h, h * 0.42, queue), ep, h, nom)
        rr = random.Random(int(w * 1000) + lignes * 7 + queue)
        y = -ep / 2 - 0.0009
        hb = h * 0.15
        marge = h * 0.34
        for k in range(lignes):
            lb = (w - 2 * marge) * (rr.uniform(0.55, 0.92) if k == lignes - 1 else 0.98)
            zc = 0.0 if lignes == 1 else (h * 0.15 if k == 0 else -h * 0.15)
            pts = C.rectangle_arrondi(lb, hb, hb / 2, 6, depart=None)
            x0 = -(w - 2 * marge) / 2 + lb / 2
            vs = [bm.verts.new((x0 + x, y, zc + z)) for x, z in pts]
            f = bm.faces.new(vs)
            f.material_index = 2
            f.normal_update()
            if f.normal.y > 0:
                f.normal_flip()
        res = (self._finir(bm, nom, hexa, self.m_barre_claire if self.sature(hexa) else self.m_barre), w, h, ep)
        self.cache[cle] = res
        return res

    def ecrit(self, hexa, txt, h, queue):
        cle = ("texte", hexa, txt, round(h, 3), queue)
        if cle in self.cache:
            return self.cache[cle]
        taille = h * 0.44
        tm, mn, mx = C.texte_en_maillage(txt, self.fonte_gen, taille=taille, nom="TG")
        lt = mx.x - mn.x
        w = max(h * 1.5, lt + h * 0.78)
        nom = "BulleT_%s_%s" % (hexa.lstrip("#"), txt[:10])
        ep = h * 0.24
        bm = self._plaque(S.contour_bulle(w, h, h * 0.42, queue), ep, h, nom)
        dx = -(mn.x + mx.x) / 2
        dz = -(mn.z + mx.z) / 2
        C.ajouter_maillage(bm, tm, Matrix.Translation((dx, -ep / 2 - 0.0009, dz)), 2)
        bpy.data.meshes.remove(tm)
        res = (self._finir(bm, nom, hexa, self.m_texte), w, h, ep)
        self.cache[cle] = res
        return res

    def points(self, hexa, h, queue):
        cle = ("points", hexa, round(h, 3), queue)
        if cle in self.cache:
            return self.cache[cle]
        w = h * 1.9
        ep = h * 0.24
        nom = "BulleP_%s_%d" % (hexa.lstrip("#"), int(h * 1000))
        bm = self._plaque(S.contour_bulle(w, h, h * 0.42, queue), ep, h, nom)
        uvl = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
        for f in bm.faces:
            for lp in f.loops:
                lp[uvl].uv = (0.0, 0.0)
        y = -ep / 2 - 0.0012
        for k in (-1, 0, 1):
            centre = Vector((k * h * 0.31, y, 0))
            res = bmesh.ops.create_circle(bm, cap_ends=True, segments=14, radius=h * 0.105)
            for v in res["verts"]:
                v.co = Vector((v.co.x, 0, v.co.y)) + centre
            for f in {f for v in res["verts"] for f in v.link_faces}:
                f.material_index = 2
                f.normal_update()
                if f.normal.y > 0:
                    f.normal_flip()
                for lp in f.loops:
                    lp[uvl].uv = (k + 1.0, 0.0)
        res = (self._finir(bm, nom, hexa, self.m_points), w, h, ep)
        self.cache[cle] = res
        return res


# --------------------------------------------------------------------------
# Drapeau rouge
# --------------------------------------------------------------------------

def planter_drapeau(ctx, bulle_ob, w, h, ep, t_video, couleur_, m_encre, nom):
    """Petit drapeau (mât encre, tissu rouge qui ondule) planté sur le coin haut
    droit d'une bulle, à l'instant vidéo t_video. Renvoie le point du sommet du
    mât dans le repère de la bulle (pour les ancres)."""
    hd = max(h, 0.17)
    coin = Vector((w / 2 - 0.30 * h, -ep * 0.05, h / 2 - 0.08 * h))
    H_m = 1.08 * hd
    rac = C.vide(nom, coin, parent=bulle_ob)
    rac.rotation_euler = (0.0, 0.3, 0.0)        # penché vers l'extérieur : ne se confond pas avec la bulle du dessus
    # mât + boule
    bm = bmesh.new()
    bm_revolution(bm, [(0.0, -0.05 * hd), (0.026 * hd, -0.05 * hd), (0.022 * hd, H_m), (0.0, H_m)], 6)
    bm_ico(bm, (0.058 * hd,) * 3, (0, 0, H_m), subdiv=1)
    mat_mat_ = m_encre
    mat_ = objet_bm(nom + "Mat", bm, [mat_mat_], parent=rac)
    # tissu : grille dans le plan XZ, l'onde part du mât
    L = 0.8 * hd
    m_t = mat_mat(nom + "Tissu", couleur_, rugosite=0.5, emission=0.32)
    bm = bmesh.new()
    cols, rangs = 7, 3
    grille = []
    for i in range(cols + 1):
        u = i / cols
        zt = H_m - 0.03 * hd - 0.26 * hd * u
        zb = H_m - 0.56 * hd + 0.27 * hd * u
        grille.append([bm.verts.new((L * u, 0.0, zb + (zt - zb) * j / rangs)) for j in range(rangs + 1)])
    for i in range(cols):
        for j in range(rangs):
            bm.faces.new((grille[i][j], grille[i + 1][j], grille[i + 1][j + 1], grille[i][j + 1]))
    tissu = objet_bm(nom + "Tissu", bm, [m_t], parent=rac)
    vg = tissu.vertex_groups.new(name="Onde")
    for v in tissu.data.vertices:
        vg.add([v.index], min(1.0, (v.co.x / L) ** 1.1), "REPLACE")
    onde = tissu.modifiers.new("Onde", "WAVE")
    onde.use_x, onde.use_y = True, False
    onde.use_normal = True
    onde.use_normal_x, onde.use_normal_y, onde.use_normal_z = False, True, False
    onde.use_cyclic = True
    onde.height = 0.07 * hd
    onde.width = 0.32 * hd
    onde.narrowness = 1.2
    onde.speed = 0.045 * hd
    onde.start_position_x = 0.0
    onde.time_offset = -200.0
    onde.vertex_group = "Onde"
    for ob in (mat_, tissu):
        C.visible_partout(ob, ombre=True, reflets=True)
    fp = ctx.f(t_video)
    C.anim(rac, "scale", [(1, (1e-4,) * 3, "constant"), (fp, (1e-4,) * 3, "back_out"), (fp + 9, (1, 1, 1))])
    C.anim(rac, "location", [(1, coin + Vector((0, 0, 0.55 * hd)), "constant"),
                             (fp, coin + Vector((0, 0, 0.55 * hd)), "quart_out"), (fp + 7, coin)])
    for ob in (mat_, tissu):
        C.anim(ob, "hide_render", [(1, True, "constant"), (fp, False, "constant")])
    C.onde(ctx, couleur_, fp + 5, duree=13, rayon=(0.03, 0.85 * hd), force=2.6, parent=bulle_ob,
           position=(coin.x, -ep / 2 - 0.004, coin.z), rotation=(math.radians(90), 0, 0),
           nom=nom + "Onde", finesse=0.10, interieur=0.12)
    return coin + Vector((math.sin(0.3) * H_m, 0, math.cos(0.3) * H_m)), fp


# --------------------------------------------------------------------------
# Personnage
# --------------------------------------------------------------------------

class Personnage:
    def __init__(self, ctx, spec, idx, p, graine):
        self.ctx = ctx
        self.idx = idx
        self.id = str(spec.get("id", chr(97 + idx)))
        pos = spec.get("position", [0, 0])
        self.x, self.y = float(pos[0]), float(pos[1])
        rg = spec.get("regarde") or [self.x, self.y - 1.0]
        dx, dy = float(rg[0]) - self.x, float(rg[1]) - self.y
        self.yaw0 = math.atan2(dx, -dy) if math.hypot(dx, dy) > 1e-6 else 0.0
        self.T = float(spec.get("taille", 1.0))
        palette = p["couleurs_corps"]
        self.hexa = spec.get("couleur") or palette[idx % len(palette)]
        self.c_corps = C.couleur(self.hexa)
        self.c_tete = C.couleur(spec["tete"]) if spec.get("tete") else C.eclaircir(self.c_corps, 0.72)
        self.coiffure = spec.get("coiffure", "aucune")
        if self.coiffure not in EXTRA_COIFFURE:
            self.coiffure = "aucune"
        ch = p["cheveux"]
        self.c_cheveux = C.couleur(spec.get("cheveux") or ch[idx % len(ch)])
        self.c_bonnet = C.couleur(spec.get("couleur_coiffure") or
                                  ("#3EA5A0" if self.hexa.upper() in ("#D6497F", "#E0784A") else "#D6497F"))
        cb = p["couleurs_bulles"]
        self.bulle = spec.get("bulle") or cb[idx % len(cb)]
        rr = random.Random(graine * 1009 + idx * 131)
        self.phase = rr.uniform(0, 2 * math.pi)
        self.clignements = []
        t = rr.uniform(0.2, 2.2)
        while t < 120.0:
            self.clignements.append(t)
            t += rr.uniform(2.2, 4.8)
        self.etats = [(-1e9, "neutre")]
        self.envois = []
        self.receptions = []
        self.detour = 1.0
        self.regard = None          # (s0, fonction(s) -> point à regarder)
        self._s_courant = 0.0
        self.beat = None
        self.v_de = None

    def definir_etats(self, liste):
        """liste = [(s, etat)] en temps de scène."""
        liste = sorted(liste, key=lambda e: e[0])
        initial = "neutre"
        reste = []
        for s, e in liste:
            if s <= 0.0:
                initial = e
            else:
                reste.append((s, e))
        self.etats = [(-1e9, initial)] + reste

    # ---- pose ----
    def _pose_etat(self, etat, s, tau):
        A = self.phase
        tp = 2 * math.pi
        P = {"hop": 0.0, "sq": 1.0, "pitch": 0.0, "roll": 0.0, "yaw": 0.0, "hp": 0.30, "hy": 0.0,
             "hr": 0.0, "ph": Vector((0.0, -0.29, 0.34)), "pt": 34.0, "vib": 0.0, "yeux": 1.0, "souffle": 1.0}
        if etat == "tape":
            P["pitch"] = 0.04 + 0.015 * math.sin(tp * s / 2.1 + A)
            P["roll"] = 0.02 * math.sin(tp * s / 3.3 + A)
            P["hp"] = 0.24 + 0.05 * math.sin(tp * s * 1.25 + A)
            P["hr"] = 0.13 + 0.03 * math.sin(tp * s / 2.7 + A)
            P["hy"] = 0.05 * math.sin(tp * s / 3.1 + A)
            P["ph"] = Vector((0.0, -0.28, 0.41))
            P["pt"] = 30.0
            P["vib"] = 1.0
        elif etat == "impatient":
            u, k = self.beat(self.v_de(s))
            P["hop"] = 0.05 * math.sin(math.pi * u)
            P["sq"] = (1 + 0.045 * abs(math.cos(math.pi * u))
                       - 0.12 * (math.exp(-(u / 0.07) ** 2) + math.exp(-((1 - u) / 0.07) ** 2)))
            sg = 1 if k % 2 == 0 else -1
            e = C.ease(min(1.0, u / 0.3), "quart_out")
            P["hy"] = 0.34 * sg * (2 * e - 1)
            P["hp"] = 0.34
            P["pitch"] = 0.05
            P["roll"] = -0.03 * sg * (2 * e - 1)
            P["ph"] = Vector((0.0, -0.29, 0.38))
            P["pt"] = 32.0
            P["vib"] = 0.5
        elif etat == "calme":
            P["pitch"] = -0.11
            P["roll"] = 0.05 * math.sin(tp * s / 6.0 + A)
            P["yaw"] = 0.07 * math.sin(tp * s / 7.3 + A)
            P["hp"] = -0.10 + 0.04 * math.sin(tp * s / 5.3 + A)
            P["hy"] = self.detour * 0.62 + 0.07 * math.sin(tp * s / 5.1 + A)
            P["hr"] = -self.detour * 0.08
            P["ph"] = Vector((0.03, -0.26, 0.18))
            P["pt"] = 62.0
            P["souffle"] = 0.75
        elif etat == "surpris":
            if tau < 0.08:
                P["sq"] = 1 - 0.12 * C.ease(tau / 0.08, "quad_out")
            elif tau < 0.44:
                x = (tau - 0.08) / 0.36
                P["hop"] = 0.17 * math.sin(math.pi * x)
                if x < 0.2:
                    P["sq"] = 0.88 + 0.22 * C.ease(x / 0.2, "quad_out")
                else:
                    P["sq"] = 1.10 - 0.10 * C.ease((x - 0.2) / 0.5, "sine_inout")
            elif tau < 0.64:
                y = (tau - 0.44) / 0.2
                P["sq"] = 1 - 0.12 * math.sin(math.pi * y) * (1 - 0.4 * y)
            P["hp"] = -0.38 * C.ease((tau - 0.04) / 0.3, "quart_out") - 0.04 * math.sin(tp * s / 2.3 + A)
            P["pitch"] = -0.07
            P["roll"] = 0.025 * math.sin(tp * s * 2.4) * math.exp(-max(0.0, tau - 0.6) / 0.6)
            P["ph"] = Vector((0.0, -0.30, 0.43))
            P["pt"] = 22.0
            P["yeux"] = 1.0 + 0.32 * C.ease(tau / 0.12, "back_out")
        else:   # neutre
            P["roll"] = 0.035 * math.sin(tp * s / 3.6 + A)
            P["yaw"] = 0.05 * math.sin(tp * s / 5.3 + A * 1.3)
            P["hp"] = 0.30 + 0.05 * math.sin(tp * s / 4.1 + A)
            P["hy"] = 0.12 * math.sin(tp * s / 4.7 + A)
            P["hr"] = 0.05 * math.sin(tp * s / 3.9 + A)
        return P

    def pose(self, s):
        k = 0
        for j, (sj, _nom) in enumerate(self.etats):
            if sj <= s:
                k = j
            else:
                break
        sk, nom = self.etats[k]
        P = self._pose_etat(nom, s, s - sk)
        if k > 0:
            duree = 0.12 if nom == "surpris" else 0.25
            w = lisse((s - sk) / duree)
            if w < 1.0:
                sp, nom_p = self.etats[k - 1]
                Q = self._pose_etat(nom_p, s, s - sp)
                for cle in P:
                    a, b = Q[cle], P[cle]
                    P[cle] = a.lerp(b, w) if isinstance(a, Vector) else a + (b - a) * w
        # regard vers le grand téléphone
        if self.regard is not None:
            s_r, cible = self.regard
            w = lisse((s - s_r - 0.1) / 0.5)
            if w > 0:
                c = cible(s)
                yd = math.atan2(c.x - self.x, -(c.y - self.y))
                hy = (yd - self.yaw0 - P["yaw"] + math.pi) % (2 * math.pi) - math.pi
                hy = max(-1.15, min(1.15, hy))
                P["hy"] = P["hy"] + (hy - P["hy"]) * w * 0.9
                P["hp"] = P["hp"] + (-0.22 - P["hp"]) * w * 0.7
        # gestes : envoi (le téléphone part en avant), réception (il vibre)
        kick = sum(bosse((s - se) / 0.28) for se in self.envois)
        P["ph"] = P["ph"] + Vector((0.0, -0.04, 0.035)) * kick
        buzz = 0.0
        for sr in self.receptions:
            d = s - sr
            if 0.0 < d < 0.4:
                buzz += math.exp(-d / 0.09) * math.sin(2 * math.pi * 26 * d)
        P["ph"] = P["ph"] + Vector((0.009 * buzz, 0.0, 0.0))
        if P["vib"] > 0:
            v = P["vib"]
            P["ph"] = P["ph"] + Vector((0.006 * math.sin(2 * math.pi * 8.7 * s + self.phase), 0.0,
                                        0.007 * math.sin(2 * math.pi * 11.3 * s + 2 * self.phase))) * v
        # clignement
        bl = 1.0
        for tb in self.clignements:
            if tb <= s < tb + 0.14:
                bl = 1 - 0.9 * math.sin(math.pi * (s - tb) / 0.14)
                break
            if tb > s:
                break
        P["cligne"] = bl
        return P

    def matrices(self, P):
        T = self.T
        sq = P["sq"]
        sx = 1 / math.sqrt(sq)
        M_root = (Matrix.Translation((self.x, self.y, P["hop"] * T))
                  @ Matrix.Rotation(self.yaw0 + P["yaw"], 4, "Z")
                  @ Matrix.Diagonal((sx * T, sx * T, sq * T, 1.0)))
        M_corps = Matrix.Translation((0, 0, Z_HANCHE)) @ Euler((P["pitch"], P["roll"], 0.0), "XYZ").to_matrix().to_4x4()
        M_tete = (Matrix.Translation((0, 0, Z_COU + 0.006 * self._souffle(P)))
                  @ Euler((P["hp"], P["hr"], P["hy"]), "YXZ").to_matrix().to_4x4())
        M_tel = Matrix.Translation(P["ph"]) @ Euler((-math.radians(P["pt"]), 0.0, math.pi), "XYZ").to_matrix().to_4x4()
        return M_root, M_corps, M_tete, M_tel

    def _souffle(self, P):
        return math.sin(2 * math.pi * self._s_courant / 3.0 + self.phase) * P["souffle"]

    def tel_monde(self, s):
        self._s_courant = s
        P = self.pose(s)
        R, Co, _Te, Tl = self.matrices(P)
        return (R @ Co @ Tl).translation.copy()

    # ---- construction ----
    def construire(self, mats_communs):
        nom = "Perso_" + self.id
        m_corps = mat_mat(nom + "Corps", self.c_corps)
        m_tete = mat_mat(nom + "Tete", self.c_tete, rugosite=0.55)
        m_pieds = mat_mat(nom + "Pieds", C.melange(self.c_corps, C.couleur("#241019"), 0.5), rugosite=0.5)
        m_joues = mat_mat(nom + "Joues", C.couleur("#F39DB8"), rugosite=0.6)
        m_cheveux = mat_mat(nom + "Cheveux", self.c_cheveux, rugosite=0.5)
        m_bonnet = mat_mat(nom + "Bonnet", self.c_bonnet, rugosite=0.75)
        m_bonnet2 = mat_mat(nom + "Bonnet2", C.melange(self.c_bonnet, C.couleur("#241019"), 0.14), rugosite=0.8)

        self.racine = C.vide(nom)
        self.pivot = C.vide(nom + "_Bassin", parent=self.racine)
        self.pivot.location = (0, 0, Z_HANCHE)
        # corps en haricot (9 facettes)
        bm = bmesh.new()
        bm_revolution(bm, PROFIL_CORPS, 9, ech_y=0.88)
        self.corps = objet_bm(nom + "Corps", bm, [m_corps], parent=self.pivot)
        # pieds
        bm = bmesh.new()
        for sx in (-1, 1):
            bm_uv(bm, (0.072, 0.105, 0.048), (sx * 0.1, -0.07, 0.036), u=8, v=5,
                  rotation=Euler((0, 0, -sx * 0.18)))
        self.pieds = objet_bm(nom + "Pieds", bm, [m_pieds], parent=self.racine)
        # tête : icosphère + joues + coiffure (un seul maillage)
        self.cou = C.vide(nom + "_Cou", parent=self.pivot)
        self.cou.rotation_mode = "YXZ"
        bm = bmesh.new()
        bm_ico(bm, TETE_R, subdiv=2, mat=0)
        for sx in (-1, 1):
            d = self._dir(sx * 0.66, -0.30)
            bm_uv(bm, (0.042, 0.012, 0.026), self._surface(d, 0.985), u=8, v=5,
                  rotation=Vector((0, -1, 0)).rotation_difference(self._normale(d)), mat=1)
        self._coiffure(bm)
        self.tete = objet_bm(nom + "Tete", bm, [m_tete, m_joues, m_cheveux, m_bonnet, m_bonnet2], parent=self.cou)
        self.tete.location = (0, 0, TETE_DZ)
        # yeux (objets à part : clignent)
        me_oeil = mats_communs["oeil"]
        self.yeux = []
        for sx in (-1, 1):
            d = self._dir(sx * 0.34, -0.05)
            ob = bpy.data.objects.new(nom + "Oeil", me_oeil)
            C.lier(ob)
            ob.parent = self.cou
            ob.location = Vector((0, 0, TETE_DZ)) + self._surface(d, 0.975)
            ob.rotation_mode = "QUATERNION"
            ob.rotation_quaternion = Vector((0, -1, 0)).rotation_difference(self._normale(d))
            self.yeux.append(ob)
        # téléphone tenu + mains
        bm = bmesh.new()
        w, e, h = TEL_P
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        for v in tmp.verts:
            v.co = Vector((v.co.x * w, v.co.y * e, v.co.z * h))
        bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=0.006, segments=1, affect="EDGES")
        _fusionner(bm, tmp, 0)
        ecran = [bm.verts.new((x * (w / 2 - 0.007), -e / 2 - 0.0012, z * (h / 2 - 0.009)))
                 for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        f = bm.faces.new(ecran)
        f.material_index = 1
        f.normal_update()
        if f.normal.y > 0:
            f.normal_flip()
        for sx in (-1, 1):
            bm_ico(bm, (0.037, 0.034, 0.04), (sx * MAIN[0], MAIN[1], MAIN[2]), subdiv=1, mat=2)
        self.tel = objet_bm(nom + "Tel", bm, [mats_communs["tel"], mats_communs["ecran"], m_tete], parent=self.pivot)
        # épaules rondes (dans le maillage du corps) et bras (cylindres effilés, origine à
        # l'épaule, axe +Z vers la main, étirés à la longueur du bras)
        bm = bmesh.new()
        bm.from_mesh(self.corps.data)
        for sx in (-1, 1):
            bm_ico(bm, (0.05, 0.048, 0.05), (sx * EPAULE[0], EPAULE[1], EPAULE[2]), subdiv=1)
        bm.to_mesh(self.corps.data)
        bm.free()
        self.bras = []
        for sx in (-1, 1):
            ob = bpy.data.objects.new(nom + "Bras", mats_communs["bras_me"].copy())
            C.lier(ob)
            ob.data.materials.clear()
            ob.data.materials.append(m_corps)
            ob.parent = self.pivot
            ob.location = (sx * EPAULE[0], EPAULE[1], EPAULE[2])
            ob.rotation_mode = "QUATERNION"
            self.bras.append(ob)
        # ombre de contact (disque sombre doux)
        self.ombre = bpy.data.objects.new(nom + "OmbreContact", mats_communs["ombre_me"])
        C.lier(self.ombre)
        C.visible_partout(self.ombre, ombre=False, reflets=False)
        self.racine.rotation_mode = "XYZ"
        self.pivot.rotation_mode = "XYZ"
        self.tel.rotation_mode = "XYZ"
        for ob in [self.corps, self.pieds, self.tete, self.tel] + self.yeux + self.bras:
            C.visible_partout(ob, ombre=True, reflets=True)

    def _dir(self, az, el):
        return Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))

    def _surface(self, d, k=1.0):
        return Vector((d.x * TETE_R[0], d.y * TETE_R[1], d.z * TETE_R[2])) * k

    def _normale(self, d):
        p = self._surface(d)
        return Vector((p.x / TETE_R[0] ** 2, p.y / TETE_R[1] ** 2, p.z / TETE_R[2] ** 2)).normalized()

    def _coiffure(self, bm):
        c = self.coiffure
        if c == "aucune":
            return
        if c in ("meche", "chignon"):
            bm_calotte(bm, TETE_R, -0.02, -0.47, ech=1.06, decalage=(0, 0.004, 0.006), mat=2)
        if c == "meche":
            d = self._dir(0.42, 0.62)
            pt = self._surface(d, 1.06)
            bm_ico(bm, (0.12, 0.06, 0.05), pt + Vector((0, -0.01, 0.01)), subdiv=1,
                   rotation=Euler((0.35, -0.5, 0.55)), mat=2)
            d2 = self._dir(-0.1, 0.78)
            bm_ico(bm, (0.09, 0.055, 0.045), self._surface(d2, 1.07), subdiv=1,
                   rotation=Euler((0.6, 0.3, -0.3)), mat=2)
        elif c == "chignon":
            d = self._dir(math.pi, 0.62)        # haut arrière
            pt = self._surface(d, 1.0)
            bm_ico(bm, (0.095, 0.09, 0.088), pt + self._normale(d) * 0.07, subdiv=1, mat=2)
            bm_tore(bm, 0.062, 0.016, pt + self._normale(d) * 0.012,
                    Vector((0, 0, 1)).rotation_difference(self._normale(d)), seg=10, seg_r=4, mat=3)
        elif c == "bonnet":
            ech_b = 1.085
            bm_calotte(bm, TETE_R, -0.05, -0.36, ech=ech_b, decalage=(0, 0, 0.008), mat=3, net=True)
            # revers côtelé posé sur la coupe du bonnet (même plan)
            tilt = math.atan(0.36 * TETE_R[2] / TETE_R[1])
            z0 = -0.05 * TETE_R[2] * ech_b + 0.008 + 0.012
            bm_tore(bm, 1.0, 0.03, Vector((0, 0, z0)), Euler((-tilt, 0, 0)),
                    ech=(TETE_R[0] * 1.03, TETE_R[1] * 1.03), seg=18, seg_r=5, mat=4)
            # pompon
            bm_ico(bm, (0.062,) * 3, Vector((0, 0.02, TETE_R[2] * 1.085 + 0.05)), subdiv=1, mat=3)


def mats_communs_personnages(encre):
    m_tel = mat_mat("TelPerso", C.couleur("#2A2233"), rugosite=0.3, speculaire=0.5)
    m_ecran = C.mat_emission("TelPersoEcran", C.couleur("#EDE6FF"), 1.4)
    m_oeil = mat_mat("Oeil", C.couleur("#120810"), rugosite=0.32, speculaire=0.22)
    m_reflet = C.mat_emission("OeilReflet", (1, 1, 1, 1), 1.6)
    bm = bmesh.new()
    bm_uv(bm, (0.028, 0.016, 0.044), u=8, v=6)
    bm_ico(bm, (0.0068, 0.004, 0.0075), (0.0095, -0.0142, 0.016), subdiv=1, mat=1)     # petit reflet
    me_oeil = bpy.data.meshes.new("Oeil")
    bm.to_mesh(me_oeil)
    bm.free()
    me_oeil.materials.append(m_oeil)
    me_oeil.materials.append(m_reflet)
    # bras : cylindre effilé de z = -0.08 à 1 (l'objet est étiré à la longueur du bras)
    bm = bmesh.new()
    bm_revolution(bm, [(0.0, 0.0), (0.042, 0.0), (0.042, 0.5), (0.036, 0.97), (0.0, 1.0)], 7)
    me_bras = bpy.data.meshes.new("Bras")
    bm.to_mesh(me_bras)
    bm.free()
    # ombre de contact
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=40, radius=1.0)
    me_ombre = bpy.data.meshes.new("OmbreContact")
    bm.to_mesh(me_ombre)
    bm.free()
    m, nd = C._materiau("OmbreContact")
    tc = nd.n("ShaderNodeTexCoord")
    d = nd.vmath("LENGTH", nd.vmath("MULTIPLY", tc.outputs["Object"], (1.0, 1.0, 0.0)))
    a = nd.math("MULTIPLY", nd.math("POWER", nd.plage(d, 0.0, 1.0, 1.0, 0.0), 1.5), 0.55)
    e = nd.n("ShaderNodeEmission")
    nd._entree(e.inputs["Color"], C.melange(C.couleur("#3B2A4A"), (0, 0, 0, 1), 0.6))
    e.inputs["Strength"].default_value = 1.0
    tr = nd.n("ShaderNodeBsdfTransparent")
    nd.sortie_materiau(nd.mix_shader(a, tr.outputs[0], e.outputs[0]))
    m.surface_render_method = "BLENDED"
    me_ombre.materials.append(m)
    return {"tel": m_tel, "ecran": m_ecran, "oeil": me_oeil, "bras_me": me_bras, "ombre_me": me_ombre}


# --------------------------------------------------------------------------
# Salle (cyclorama), lumières, caméra
# --------------------------------------------------------------------------

def cyclorama(ctx, couleur_, rugosite_sol, centre=(0, 0), rayon_sol=10.0, rayon_courbe=3.2, hauteur=22.0,
              segments=128, lueur_mur=0.3):
    bm = bmesh.new()
    profil = [(0.0, 0.0)] + [(r, 0.0) for r in (0.6, 1.5, 2.6, 3.8, 5.2, 6.8, 8.4, rayon_sol)]
    for i in range(1, 15):
        a = math.radians(90 * i / 14)
        profil.append((rayon_sol + rayon_courbe * math.sin(a), rayon_courbe - rayon_courbe * math.cos(a)))
    for z in (rayon_courbe + 1.5, rayon_courbe + 4.0, 9.0, 14.0, hauteur):
        profil.append((rayon_sol + rayon_courbe, z))
    anneaux = []
    for r, z in profil:
        if r < 1e-6:
            anneaux.append([bm.verts.new((0, 0, z))])
        else:
            anneaux.append([bm.verts.new((r * math.cos(2 * math.pi * k / segments),
                                          r * math.sin(2 * math.pi * k / segments), z)) for k in range(segments)])
    for A, B in zip(anneaux, anneaux[1:]):
        for k in range(segments):
            k2 = (k + 1) % segments
            vs = (A[0], B[k], B[k2]) if len(A) == 1 else (A[k], A[k2], B[k2], B[k])
            f = bm.faces.new(vs)
            f.normal_update()
            cf = f.calc_center_median()
            if f.normal.dot(Vector((0, 0, 3.0)) - cf) < 0:
                f.normal_flip()
    m, nd = C._materiau("Cyclorama")
    geo = nd.n("ShaderNodeNewGeometry")
    sep = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(geo.outputs["Position"], sep.inputs[0])
    mur = nd.plage(sep.outputs[2], 0.05, 2.5)
    rug = nd.math("ADD", rugosite_sol, nd.math("MULTIPLY", mur, 0.75 - rugosite_sol))
    spec = nd.math("SUBTRACT", 0.4, nd.math("MULTIPLY", mur, 0.2))
    b = C.principled(nd, base=couleur_, rugosite=rug, speculaire=spec)
    # le mur, loin des lumières, s'assombrirait en gris : une lueur douce qui croît avec la hauteur
    nd._entree(b.inputs["Emission Color"], couleur_)
    sepn = nd.n("ShaderNodeSeparateXYZ")
    nd.lien(geo.outputs["Normal"], sepn.inputs[0])
    pos_sol = nd.vmath("SUBTRACT", geo.outputs["Position"], (centre[0], centre[1], 0.0))
    r_sol = nd.vmath("LENGTH", nd.vmath("MULTIPLY", pos_sol, (1.0, 1.0, 0.0)))
    vertical = nd.math("POWER", nd.math("SUBTRACT", 1.0, nd.math("MAXIMUM", sepn.outputs[2], 0.0), borne=True), 0.85)
    loin = nd.math("MULTIPLY", nd.plage(r_sol, 3.0, rayon_sol + 0.5), 0.75)
    haut = nd.plage(sep.outputs[2], 1.0, 9.0, 0.0, 0.35)
    lueur = nd.math("ADD", nd.math("MAXIMUM", vertical, loin), haut)
    nd.lien(nd.math("MULTIPLY", lueur, lueur_mur), b.inputs["Emission Strength"])
    nd.sortie_materiau(b.outputs[0])
    ob = objet_bm("Cyclorama", bm, [m], lisse_=True)
    ob.location = (centre[0], centre[1], 0.0)
    C.visible_partout(ob, ombre=True, reflets=True)
    return ob


def fonction_camera(cles, tremble, derive):
    ks = []
    prec = {"az": 0.0, "el": 8.0, "d": 6.0, "cible": [0.0, 0.0, 0.6], "lentille": 35.0}
    for k in sorted(cles, key=lambda k: float(k.get("t", 0))):
        # une valeur absente reprend celle de la clé précédente
        v = {c: k.get(c, prec[c]) for c in prec}
        prec = v
        ks.append((float(k.get("t", 0)), float(v["az"]), float(v["el"]), float(v["d"]), Vector(v["cible"]),
                   float(v["lentille"]), k.get("ease", "sine_inout")))

    def etat(t):
        if t <= ks[0][0]:
            return ks[0][1:6]
        for a, b in zip(ks, ks[1:]):
            if t <= b[0]:
                s = C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), a[6])
                return (a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s,
                        a[4].lerp(b[4], s), a[5] + (b[5] - a[5]) * s)
        return ks[-1][1:6]

    def f(t):
        az, el, d, cible, lens = etat(t)
        az += derive * (1.5 * math.sin(0.37 * t + 0.4) + 0.6 * math.sin(0.83 * t + 2.1))
        el += derive * (0.8 * math.sin(0.29 * t + 1.3) + 0.3 * math.sin(0.71 * t))
        d *= 1 + derive * 0.014 * math.sin(0.41 * t + 0.7)
        cible = cible + derive * Vector((0.025 * math.sin(0.33 * t), 0.0, 0.02 * math.sin(0.47 * t + 1.0)))
        a, e = math.radians(az), math.radians(el)
        bouge = Vector((0.006 * math.sin(2.3 * t + 1.0) + 0.003 * math.sin(5.1 * t), 0.0,
                        0.005 * math.sin(1.9 * t + 2.0) + 0.003 * math.sin(4.3 * t + 0.4))) * tremble
        pos = cible + Vector((d * math.sin(a) * math.cos(e), -d * math.cos(a) * math.cos(e), d * math.sin(e))) + bouge
        return pos, cible, lens
    return f


class Projecteur:
    """Projection écran (pixels du cadre final) identique à la caméra Blender
    (TRACK_TO, haut = Z, capteur 36 mm ajusté sur la grande dimension)."""

    def __init__(self, largeur, hauteur):
        self.W, self.H = largeur, hauteur
        if hauteur >= largeur:
            self.hh, self.hw = 18.0, 18.0 * largeur / hauteur
        else:
            self.hw, self.hh = 18.0, 18.0 * hauteur / largeur

    def regler(self, pos, cible, lens):
        self.pos = Vector(pos)
        self.f = (Vector(cible) - self.pos).normalized()
        self.r = self.f.cross(Vector((0, 0, 1))).normalized()
        self.u = self.r.cross(self.f)
        self.lens = lens

    def __call__(self, pt):
        d = Vector(pt) - self.pos
        z = d.dot(self.f)
        if z <= 1e-3:
            return None
        x = d.dot(self.r) * self.lens / z
        y = d.dot(self.u) * self.lens / z
        return (self.W / 2 + x / self.hw * self.W / 2, self.H / 2 - y / self.hh * self.H / 2, z)


# --------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    sc = ctx.scene
    fps = ctx.fps
    n = ctx.n
    graine = int(p["graine"])
    rng = random.Random(graine)
    salle = p["salle"]
    images = list(range(-1, n + 3))
    temps = [(fr - 1) / fps for fr in images]
    f_debut = images[0]
    LARG, HAUT = C.FORMATS[ctx.format]
    proj = Projecteur(LARG, HAUT)

    sc.render.motion_blur_shutter = float(p["obturateur"])
    try:
        sc.render.motion_blur_position = "CENTER"
    except Exception:
        pass
    ee = sc.eevee
    ee.ray_tracing_method = p["reflets"]
    ee.ray_tracing_options.resolution_scale = "2"
    ee.ray_tracing_options.trace_max_roughness = 0.5
    ee.fast_gi_method = "GLOBAL_ILLUMINATION"
    ee.fast_gi_distance = 1.2
    ee.shadow_ray_count = 2
    ee.shadow_step_count = 6

    # ---- Temps : vidéo -> scène (gel) ----
    gel = p.get("gel")
    if gel:
        g0, g1 = float(gel[0]), float(gel[1])
    else:
        g0 = g1 = 1e9
    dg = max(0.0, g1 - g0)

    def s_de(t):
        return t if t <= g0 else (g0 if t < g1 else t - dg)

    def v_de(s):
        return s if s <= g0 else s + dg

    scenes = [s_de(t) for t in temps]
    bt = p.get("battement") or {}
    b_t0, b_per = float(bt.get("t0", 0.0)), max(0.05, float(bt.get("periode", 0.5)))

    def battement(v):
        x = (v - b_t0) / b_per
        k = math.floor(x)
        return x - k, int(k)

    # ---- Personnages ----
    persos = [Personnage(ctx, spec, i, p, graine) for i, spec in enumerate(p.get("personnages") or [])]
    par_id = {pe.id: pe for pe in persos}
    for pe in persos:
        pe.beat = battement
        pe.v_de = v_de
        autres = [q for q in persos if q is not pe]
        if autres:
            q = min(autres, key=lambda q: math.hypot(q.x - pe.x, q.y - pe.y))
            yd = math.atan2(q.x - pe.x, -(q.y - pe.y))
            rel = (yd - pe.yaw0 + math.pi) % (2 * math.pi) - math.pi
            pe.detour = -1.0 if rel > 0 else 1.0
    centre_salle = Vector((0.0, 0.0, 0.0))
    if persos:
        centre_salle = Vector((sum(pe.x for pe in persos) / len(persos), sum(pe.y for pe in persos) / len(persos), 0.0))

    # ---- Caméra ----
    cles = p.get("camera") or []
    if not cles:
        ext = max([math.hypot(pe.x - centre_salle.x, pe.y - centre_salle.y) for pe in persos] + [0.8])
        d = 3.2 + 1.6 * ext
        cles = [{"t": 0, "az": -12, "el": 10, "d": d, "cible": [centre_salle.x, centre_salle.y, 0.9]},
                {"t": ctx.duree, "az": 12, "el": 14, "d": d * 0.92, "cible": [centre_salle.x, centre_salle.y, 0.9]}]
    cam_f = fonction_camera(cles, float(p["tremble"]), float(p["derive"]))
    cams = [cam_f(t) for t in temps]
    ouv = float(p["ouverture"])
    cam, vise = C.camera(ctx, tuple(cams[0][0]), tuple(cams[0][1]), cams[0][2], flou=ouv if ouv > 0 else None)
    C.cles_par_image(cam, "location", [c[0] for c in cams], f_debut)
    C.cles_par_image(vise, "location", [c[1] for c in cams], f_debut)
    C.cles_par_image(cam.data, "lens", [c[2] for c in cams], f_debut)

    def cam_oriente(t):
        """Point vers lequel les bulles se tournent : la caméra, figée pendant le gel."""
        if t < g0:
            return cam_f(t)[0]
        if t < g1:
            return cam_f(g0)[0]
        k = C.ease((t - g1) / 0.7, "sine_inout")
        return cam_f(g0)[0].lerp(cam_f(t)[0], k)
    cam_or = [cam_oriente(t) for t in temps]

    # ---- Téléphone de l’appli (repère en temps de scène) ----
    tp = p.get("telephone")
    tel = None
    if tp:
        t_app = float(tp.get("apparition", 0.0))
        s_app = s_de(t_app)
        asp = tp.get("aspiration")
        a0 = s_de(float(asp[0])) if asp else None
        a1 = s_de(float(asp[1])) if asp else None
        t_rev = float(tp.get("revelation", (float(asp[1]) - 0.4) if asp else t_app + 1.2))
        s_rev = s_de(t_rev)
        pos_t = tp.get("position", [0.0, 0.0])
        X, Y = float(pos_t[0]), float(pos_t[1])
        sc_tel = 1.1 * float(tp.get("taille", 1.0))
        H_tel = C.TEL["hauteur"] * sc_tel
        z_c = 0.3 + H_tel / 2
        if "hauteur" in tp:
            z_c = float(tp["hauteur"])
        cpv = cam_f(t_rev)[0]
        yaw_f = math.atan2(cpv.x - X, -(cpv.y - Y))
        el_c = math.atan2(cpv.z - z_c, max(0.3, math.hypot(cpv.x - X, cpv.y - Y)))
        tilt_f = -0.45 * el_c
        d_monte = 1.15

        def tel_etat(s):
            k = C.ease((s - s_app) / d_monte, "quart_out") if s > s_app else 0.0
            z = (-H_tel / 2 - 0.15) + (z_c + H_tel / 2 + 0.15) * k + 0.025 * math.sin(1.3 * s) * k
            yaw = yaw_f - 2 * math.pi * 1.25 * (1 - k) + 0.035 * math.sin(0.6 * s + 0.5)
            tilt = tilt_f * k + 0.02 * math.sin(0.8 * s)
            return Vector((X, Y, z)), Euler((tilt, 0.0, yaw), "XYZ")

        ecran = ctx.chemin(tp.get("ecran", "")) if tp.get("ecran") else None
        if ecran and not os.path.isfile(ecran):
            raise FileNotFoundError("capture d'écran introuvable : %s" % ecran)
        acc = C.couleur(tp.get("accent", "#D6497F"))
        acc2 = C.couleur(tp.get("accent2", "#3EA5A0"))
        fe = float(tp.get("force_ecran", 1.0))
        tel = C.telephone(ctx, ecran, tp.get("couleur_coque", "#1B1B26"), fe)
        fx = C.ecran_effets(tel, C.eclaircir(acc, 0.15), C.melange(acc2, (0, 0, 0, 1), 0.45))
        rac_t = tel["racine"]
        rac_t.rotation_mode = "XYZ"
        rac_t.scale = (sc_tel,) * 3
        z_e = tel["z_ecran"] * sc_tel

        def repere(s):
            loc, rot = tel_etat(s)
            M = rot.to_matrix()
            c = loc + M @ Vector((0, -z_e - 0.004, 0))
            return c, M @ Vector((1, 0, 0)), M @ Vector((0, 0, 1)), M @ Vector((0, -1, 0))
        etats_tel = [tel_etat(s) for s in scenes]
        C.cles_par_image(rac_t, "location", [e[0] for e in etats_tel], f_debut)
        C.cles_par_image(rac_t, "rotation_euler", [e[1] for e in etats_tel], f_debut)
        for pe in persos:
            pe.regard = (s_app, lambda s: tel_etat(s)[0] + Vector((0, 0, 0)))

    # ---- États des personnages (temps de scène) ----
    for pe in persos:
        liste = [(s_de(float(e["t"])), e.get("etat", "neutre")) for e in (p.get("etats") or [])
                 if str(e.get("id")) == pe.id]
        if tel is not None and a0 is not None and tp.get("surpris_aspiration", True):
            liste.append((a0, "surpris"))
        pe.definir_etats(liste)

    # ---- Matières communes, personnages ----
    mc = mats_communs_personnages(p["encre"])
    for pe in persos:
        pe.construire(mc)
    atelier = Atelier(p)
    C.cles_par_image(atelier.horloge, "default_value", scenes, f_debut)

    def pose_et_matrices(pe, s):
        pe._s_courant = s
        P = pe.pose(s)
        return P, pe.matrices(P)

    def ecran_x(pt, t):
        c = cam_f(t)
        proj.regler(*c)
        q = proj(pt)
        return q[0] if q else LARG / 2

    # ---- Bulles ----
    bulles = []          # dicts : me, w, h, ep, pos(s), ech(s), extra(s), naissance, mort, ombre, ...
    UP = Vector((0, 0, 1))

    def arc(P0, P1, H1, H2, vers_cam):
        C1 = P0 + Vector((0, 0, H1)) + (P1 - P0) * 0.12 + vers_cam
        C2 = P1 + Vector((0, 0, H2)) - (P1 - P0) * 0.12

        def f(u):
            a = 1 - u
            return P0 * a ** 3 + C1 * (3 * u * a * a) + C2 * (3 * u * u * a) + P1 * u ** 3
        return f

    def horiz_cam(t, P):
        c = cam_f(t)[0] - P
        c.z = 0
        return c.normalized() if c.length > 1e-6 else Vector((0, -1, 0))

    # -- messages --
    messages = p.get("messages") or []
    piles = {}
    infos_msg = []
    for i, m in enumerate(messages):
        de, vers = par_id.get(str(m.get("de"))), par_id.get(str(m.get("vers")))
        if de is None:
            raise ValueError("message %d : personnage inconnu %r" % (i, m.get("de")))
        t_m = float(m["t"])
        s0 = s_de(t_m)
        vol = max(0.35, float(m.get("vol", p["vol"])))
        s1 = s0 + vol
        ech = float(m.get("echelle", 1.0))
        ts = float(p["taille_texte"]) * ech
        type_ = m.get("type", "texte")
        txt = (m.get("texte") or "").strip()
        reste = bool(m.get("reste", False)) or vers is None
        P0 = de.tel_monde(s0) + Vector((0, 0, 0.05 * de.T))
        cible_x = ecran_x(Vector((vers.x, vers.y, 0.6)) if vers else P0 + Vector((1, 0, 0)), t_m)
        queue = -1 if ecran_x(P0, t_m) < cible_x else 1
        lignes = [txt]
        if type_ == "points":
            me, w, h, ep = atelier.points(de.bulle, ts * 2.2, queue)
        elif txt:
            me, w, h, ep, lignes = atelier.message(txt, de.bulle, ts, queue, float(p["largeur_max_bulle"]) * ech,
                                                   "Msg%02d" % i)
        else:
            me, w, h, ep = atelier.vide(de.bulle, ts * 9.0, ts * 2.24, 1, queue)
        b = {"me": me, "w": w, "h": h, "ep": ep, "naissance": s0, "mort": None if reste else s1,
             "ombre": True, "genre": "message", "index": i, "texte": txt, "type": type_, "de": de.id,
             "vers": vers.id if vers else None, "t": t_m, "reste": reste, "s0": s0, "s1": s1, "vol": vol,
             "drapeau": m.get("drapeau"), "P0": P0, "phase": rng.uniform(0, 6.28)}
        de.envois.append(s0)
        if reste:
            cle = vers.id if vers else de.id
            piles.setdefault(cle, []).append(b)
        else:
            vers.receptions.append(s1)
        bulles.append(b)
        infos_msg.append(b)

    def fabrique_vol(b, P1_fn, doux):
        """Trajectoire d'un vol de bulle entre deux téléphones (temps de scène)."""
        s0, s1, vol = b["s0"], b["s1"], b["vol"]
        P0 = b["P0"]
        P1 = P1_fn(s1)
        dist = (P1 - P0).length
        vc = horiz_cam(v_de(s0), P0) * 0.4
        if doux:
            # monte d'abord près de l'expéditeur, puis glisse de côté jusqu'à sa place sous
            # la pile (qui monte pour lui faire place) : ne passe pas devant le destinataire
            lat = Vector((P0.x - P1.x, P0.y - P1.y, 0.0))
            lat = lat.normalized() if lat.length > 1e-6 else Vector((-1, 0, 0))
            C1 = P0 + Vector((0, 0, max(0.2, (P1.z - P0.z) * 0.95))) + vc
            C2 = P1 + lat * 0.45 * min(1.0, dist) + Vector((0, 0, -0.04))

            def courbe(u, P0=P0, C1=C1, C2=C2, P1=P1):
                a_ = 1 - u
                return P0 * a_ ** 3 + C1 * (3 * u * a_ * a_) + C2 * (3 * u * u * a_) + P1 * u ** 3
        else:
            # l'arc passe au-dessus des têtes (sommet environ 1 unité au-dessus des téléphones)
            courbe = arc(P0, P1, 0.8 + 0.25 * dist, 0.72 + 0.22 * dist, vc)
        k = 0.66          # ralentit au sommet de l'arc : le texte reste lisible en vol

        def u_de(s):
            tau = max(0.0, min(1.0, (s - s0) / vol))
            if doux:
                return 1 - (1 - tau) ** 2.4
            # vitesse 1 + k cos(2 pi tau) : rapide au départ et à l'arrivée, lente au sommet
            return tau + k * math.sin(2 * math.pi * tau) / (2 * math.pi)

        def vol_fn(s):
            return courbe(u_de(s))
        dirx = 1.0 if ecran_x(P1, v_de(s0)) > ecran_x(P0, v_de(s0)) else -1.0
        return vol_fn, dirx

    def ech_vol(b, entre):
        s0, vol = b["s0"], b["vol"]

        def f(s):
            if s < s0:
                return 0.0
            tau = (s - s0) / vol
            k = 0.1 + 0.9 * C.ease(min(1.0, tau / 0.3), "back_out")
            if entre:
                if tau >= 1.0:
                    return 0.0
                if tau > 0.82:
                    k *= 1 - C.ease((tau - 0.82) / 0.18, "quad_in")
            return k
        return f

    # piles des bulles qui restent en l'air, au-dessus du destinataire
    for cle, pile in piles.items():
        pe = par_id[cle]
        pile.sort(key=lambda b: b["s1"])
        expe = par_id[pile[0]["de"]]
        dxy = Vector((expe.x - pe.x, expe.y - pe.y, 0))
        dxy = dxy.normalized() if dxy.length > 1e-6 else Vector((1, 0, 0))
        base = Vector((pe.x, pe.y, 0)) + dxy * 0.42 * pe.T + Vector((0, 0, HAUT_TETE * pe.T + 0.28))
        gap = 0.07
        for j, b in enumerate(pile):
            plus_recentes = pile[j + 1:]

            def place(s, b=b, plus=plus_recentes):
                z = base.z + b["h"] / 2
                for q in plus:
                    # la pile monte pendant que la nouvelle bulle approche : jamais de chevauchement
                    d0 = max(q["s0"] + 0.3 * q["vol"], q["s1"] - 0.45)
                    z += (q["h"] + gap) * C.ease((s - d0) / max(0.2, q["s1"] - d0), "sine_inout")
                return Vector((base.x, base.y, z))
            b["place"] = place

    for b in infos_msg:
        if b["reste"]:
            vol_fn, dirx = fabrique_vol(b, b["place"], True)
            ph = b["phase"]

            def flotte(s, b=b, ph=ph):
                return b["place"](s) + Vector((0, 0, 0.014 * math.sin(1.8 * s + ph)))
            b["pos"] = C.Trajet(vol_fn).puis(b["s1"], flotte, raccord=0.3)
            b["ech"] = ech_vol(b, False)
        else:
            vers = par_id[b["vers"]]
            vol_fn, dirx = fabrique_vol(b, lambda s, v=vers: v.tel_monde(s) + Vector((0, 0, 0.03 * v.T)), False)
            b["pos"] = vol_fn
            b["ech"] = ech_vol(b, True)

        def extra(s, b=b, dirx=dirx):
            tau = (s - b["s0"]) / b["vol"]
            ang = 0.11 * dirx * bosse(tau) if tau < 1 else 0.0
            if b["reste"] and tau >= 1:
                ang = 0.03 * math.sin(1.3 * s + b["phase"])
            return Quaternion((0, 1, 0), ang)
        b["extra"] = extra

    # -- flux de bulles génériques --
    textes = [t for t in p["textes"] if t.strip()] or ["..."]
    for fi, fl in enumerate(p.get("flux") or []):
        de, vers = par_id.get(str(fl.get("de"))), par_id.get(str(fl.get("vers")))
        if de is None or vers is None:
            raise ValueError("flux %d : personnage inconnu" % fi)
        t_a, t_b = float(fl.get("debut", 0)), float(fl.get("fin", 1))
        cad = max(0.2, float(fl.get("cadence", 4)))
        nb = max(1, int(round((t_b - t_a) * cad)))
        hgen = 0.17 * float(fl.get("echelle", 1.0))
        for k in range(nb):
            t_k = t_a + (k + rng.uniform(-0.3, 0.3)) / cad
            u = rng.random()
            genre = "points" if u < 0.08 else ("texte" if u < 0.4 else "vide")
            txt = rng.choice(textes)
            wv = rng.choice((1.6, 2.0, 2.5)) * hgen
            lat = rng.uniform(-0.25, 0.25)
            vol = rng.uniform(0.75, 1.05)
            hh = rng.uniform(0.85, 1.2)
            t_k = max(t_a, min(t_b, t_k))
            s0 = s_de(t_k)
            P0 = de.tel_monde(s0) + Vector((0, 0, 0.05 * de.T))
            queue = -1 if ecran_x(P0, t_k) < ecran_x(Vector((vers.x, vers.y, 0.6)), t_k) else 1
            if genre == "points":
                me, w, h, ep = atelier.points(de.bulle, hgen, queue)
            elif genre == "texte":
                me, w, h, ep = atelier.ecrit(de.bulle, txt, hgen, queue)
            else:
                me, w, h, ep = atelier.vide(de.bulle, wv, hgen, 1, queue)
            b = {"me": me, "w": w, "h": h, "ep": ep, "naissance": s0, "mort": s0 + vol, "ombre": True,
                 "genre": "flux", "s0": s0, "s1": s0 + vol, "vol": vol, "P0": P0, "reste": False,
                 "phase": rng.uniform(0, 6.28)}
            de.envois.append(s0)
            vers.receptions.append(s0 + vol)
            perp = Vector((-(vers.y - de.y), vers.x - de.x, 0))
            perp = perp.normalized() if perp.length > 1e-6 else Vector((1, 0, 0))

            def cible_fn(s, v=vers):
                return v.tel_monde(s) + Vector((0, 0, 0.03 * v.T))
            vol_fn, dirx = fabrique_vol(b, cible_fn, False)

            def pos(s, vol_fn=vol_fn, b=b, perp=perp, lat=lat, hh=hh):
                tau = max(0.0, min(1.0, (s - b["s0"]) / b["vol"]))
                base = vol_fn(s)
                return base + perp * lat * bosse(tau) + Vector((0, 0, 0.25 * (hh - 1) * bosse(tau)))
            b["pos"] = pos
            b["ech"] = ech_vol(b, True)

            def extra(s, b=b, dirx=dirx):
                tau = (s - b["s0"]) / b["vol"]
                return Quaternion((0, 1, 0), 0.16 * dirx * bosse(tau) if tau < 1 else 0.0)
            b["extra"] = extra
            bulles.append(b)

    # -- déluge --
    dl = p.get("deluge")
    deluge = []
    if dl and persos:
        d0, d1 = s_de(float(dl.get("debut", 0.0))), s_de(float(dl.get("fin", 1.3)))
        N = int(dl.get("nombre", 200))
        fc = float(dl.get("vers_camera", 0.5))
        avance = float(dl.get("avance", 0.6))
        H0 = float(dl.get("taille", 0.19))
        s_disp = d1 + 0.25
        disp = float(p["dispersion"])
        palette_d = [(h, w) for h, w in (("#DCE9FD", 0.32), ("#E6E0FB", 0.28), ("#FFFFFF", 0.1), ("#FBE3EC", 0.1),
                                         ("#DDF1EE", 0.06), ("#D6497F", 0.08), ("#2E8B84", 0.06))]
        r_min, r_max = float(dl.get("rayon_min", 0.7)), float(dl.get("rayon_max", 3.8))
        z_min, z_max = float(dl.get("hauteur_min", 1.35)), float(dl.get("hauteur_max", 4.6))
        for i in range(N):
            u = rng.random()
            genre = "points" if u < 0.07 else ("texte" if u < 0.32 else "vide")
            hexa = rng.choices([c for c, _ in palette_d], [w for _, w in palette_d])[0]
            pe = persos[rng.randrange(len(persos))]
            b0 = d0 - avance + (d1 - d0 + avance) * rng.random()
            vers_cam = rng.random() < fc
            sz = min(1.3, max(0.75, rng.lognormvariate(0.0, 0.16)))
            wv = rng.choice((1.6, 2.0, 2.5)) * H0
            lignes = 2 if rng.random() < 0.28 else 1
            txt = rng.choice(textes)
            queue = rng.choice((-1, 1))
            ax = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
            A = rng.uniform(1.0, 2.6) * (1 if rng.random() < 0.5 else -1)
            ph = rng.uniform(0, 6.28)
            lat = rng.uniform(0.35, 1.9) * (1 if rng.random() < 0.5 else -1)
            latz = rng.uniform(-1.5, 1.2)
            T_c = rng.uniform(0.55, 1.0)
            r_pl = math.sqrt(rng.uniform(r_min ** 2, r_max ** 2))
            th = rng.uniform(0, 2 * math.pi)
            z_pl = rng.uniform(z_min, z_max)
            T_r = rng.uniform(0.7, 1.3)
            om = rng.uniform(0.05, 0.12) * (1 if rng.random() < 0.5 else -1)
            if Atelier.sature(hexa):
                genre = "vide"
            if genre == "points":
                me, w, h, ep = atelier.points(hexa, H0, queue)
            elif genre == "texte":
                me, w, h, ep = atelier.ecrit(hexa, txt, H0, queue)
            else:
                me, w, h, ep = atelier.vide(hexa, wv, H0 * (1.45 if lignes == 2 else 1.0), lignes, queue)
            S0 = pe.tel_monde(b0) + Vector((0, 0, 0.05 * pe.T))
            b = {"me": me, "w": w, "h": h, "ep": ep, "naissance": b0, "ombre": False, "genre": "deluge",
                 "sz": sz, "index": i, "phase": ph}
            if vers_cam:
                def cible_cam(b0_):
                    cp, cc, _l = cam_f(v_de(b0_ + T_c))
                    fw = (cc - cp).normalized()
                    rt = fw.cross(UP).normalized()
                    upv = rt.cross(fw)
                    return cp + rt * lat + upv * latz
                Tg = cible_cam(b0)
                # figée tout près de l'objectif pendant le gel, elle masquerait le cadre :
                # elle part alors plus tôt et a déjà dépassé la caméra quand tout s'arrête
                if gel and b0 < g0 < b0 + 1.35 * T_c:
                    tau_g = (g0 - b0) / T_c
                    p_g = S0 + (Tg - S0) * (tau_g * (1.12 - 0.12 * min(tau_g, 2.0)))
                    if (p_g - cam_f(g0)[0]).length < 2.6:
                        b0 = g0 - 1.36 * T_c
                        S0 = pe.tel_monde(b0) + Vector((0, 0, 0.05 * pe.T))
                        Tg = cible_cam(b0)
                        b["naissance"] = b0
                b["mort"] = b0 + T_c * 1.35

                def pos(s, S0=S0, Tg=Tg, b0=b0, T_c=T_c):
                    tau = max(0.0, (s - b0) / T_c)
                    g = tau * (1.12 - 0.12 * min(tau, 2.0))
                    return S0 + (Tg - S0) * g + Vector((0, 0, 0.45 * tau * max(0.0, 1 - tau)))
                b["pos"] = pos
                b["camera"] = True
            else:
                Pl = centre_salle + Vector((r_pl * math.cos(th), r_pl * math.sin(th), z_pl))
                kexp = 3.2
                norme = 1 - math.exp(-kexp)

                def jet(s, S0=S0, Pl=Pl, b0=b0, T_r=T_r):
                    tau = max(0.0, (s - b0) / T_r)
                    return S0 + (Pl - S0) * ((1 - math.exp(-kexp * tau)) / norme)

                def derive_(s, Pl=Pl, om=om, t_ref=b0 + T_r, ph=ph):
                    rel = Pl - centre_salle
                    a = om * (s - t_ref)
                    x = rel.x * math.cos(a) - rel.y * math.sin(a)
                    y = rel.x * math.sin(a) + rel.y * math.cos(a)
                    e = max(0.0, s - s_disp)
                    r = math.hypot(x, y)
                    k = (r + 0.5 * disp * e) / max(r, 1e-3)
                    return centre_salle + Vector((x * k, y * k, rel.z + 0.05 * math.sin(0.9 * s + ph)
                                                  + 0.75 * disp * e))
                b["pos"] = C.Trajet(jet).puis(b0 + T_r * 0.75, derive_, raccord=0.55)
                b["mort"] = None
                b["camera"] = False

            def ech(s, b0=b0, sz=sz):
                if s < b0:
                    return 0.0
                return sz * (0.2 + 0.8 * C.ease((s - b0) / 0.14, "quad_out"))
            b["ech"] = ech

            def extra(s, b0=b0, ax=ax, A=A, ph=ph):
                ang = A * math.exp(-max(0.0, s - b0) / 0.5) + 0.18 * math.sin(1.4 * s + ph)
                return Quaternion(ax, ang)
            b["extra"] = extra
            bulles.append(b)
            deluge.append(b)

    # ---- Aspiration dans le téléphone ----
    asp_fins = []
    if tel is not None and a0 is not None:
        c_tel = repere(a0)[0]
        candidats = []
        for b in bulles:
            if b["naissance"] <= a0 and (b["mort"] is None or b["mort"] > a0 + 0.05):
                candidats.append(b)
        dists = sorted((b["pos"](a0) - c_tel).length for b in candidats) or [1.0]
        dmax = max(dists[-1], 1e-3)
        sens = 1
        for b in candidats:
            u1, u2, u3 = rng.random(), rng.random(), rng.random()
            dd = (b["pos"](a0) - c_tel).length / dmax
            t_s = a0 + (a1 - a0) * 0.28 * u1
            t_e = min(t_s + (a1 - a0) * (0.42 + 0.42 * dd), a1 - 0.04 * u2)
            t_e = max(t_e, t_s + 0.45)
            depart = b["pos"](t_s)
            arr = (rng.uniform(-0.3, 0.3) * tel["ecran_dims"][0] * sc_tel,
                   rng.uniform(-0.32, 0.32) * tel["ecran_dims"][1] * sc_tel)
            spi = C.spirale_aspiration(repere, depart, t_s, t_e, tours=1.0 + 0.7 * u3, arrivee=arr, sens=sens)
            b["pos"] = C.Trajet(b["pos"]).puis(t_s, spi, raccord=0.3)
            ech0, ext0 = b["ech"], b["extra"]

            def ech(s, ech0=ech0, t_s=t_s, t_e=t_e):
                k = ech0(min(s, t_s))
                if s >= t_s:
                    pr = (s - t_s) / max(1e-6, t_e - t_s)
                    if pr >= 1:
                        return 0.0
                    k *= (1 - 0.5 * C.ease(pr / 0.7, "sine_inout")) * (1 - C.ease((pr - 0.68) / 0.32, "quad_in"))
                return k
            b["ech"] = ech

            def extra(s, ext0=ext0, t_s=t_s, t_e=t_e, sg=(1 if u3 > 0.5 else -1)):
                q = ext0(s)
                if s > t_s:
                    pr = min(1.0, (s - t_s) / max(1e-6, t_e - t_s))
                    q = q @ Quaternion((0, 1, 0), 4.0 * pr * pr * sg)
                return q
            b["extra"] = extra
            b["mort"] = t_e
            asp_fins.append(t_e)

    # ---- Objets bulles : une clé par image ----
    coll = bpy.data.collections.new("Bulles")
    sc.collection.children.link(coll)
    cam_pos = [c[0] for c in cams]
    for i, b in enumerate(bulles):
        locs, scs, rots = [], [], []
        for k, s in enumerate(scenes):
            pos = b["pos"](s)
            e = b["ech"](s)
            if b["mort"] is not None and s >= b["mort"]:
                e = 0.0
            if e > 0:
                dc = (pos - cam_pos[k]).length
                # près de l'objectif, une bulle disparaît (celles qui flottent plus tôt)
                e *= lisse((dc - 0.45) / 0.7) if b.get("camera", True) else lisse((dc - 0.9) / 1.0)
            locs.append(pos)
            scs.append(max(e, 1e-4))
            rots.append(C.orientation_face(pos, cam_or[k]) @ b["extra"](s))
        b["locs"], b["scs"], b["rots"] = locs, scs, C.quaternions_continus(rots)
        if max(scs) <= 2e-4:
            b["ob"] = None
            continue
        ob = bpy.data.objects.new("Bulle%03d" % i, b["me"])
        coll.objects.link(ob)
        C.visible_partout(ob, ombre=b["ombre"], reflets=True)
        ob.rotation_mode = "QUATERNION"
        C.cles_par_image(ob, "location", locs, f_debut)
        C.cles_par_image(ob, "scale", [(e, e, e) for e in scs], f_debut)
        C.cles_par_image(ob, "rotation_quaternion", b["rots"], f_debut)
        b["ob"] = ob

    if deluge:
        bilan = []
        for fr in (1, 10, 20, int(round(g0 * fps)) + 1 if gel else n // 2):
            k = min(len(images) - 1, fr + 1)
            proj.regler(*cams[k])
            nb_in = 0
            for b in deluge:
                if b.get("ob") is None or b["scs"][k] < 0.05:
                    continue
                q = proj(b["locs"][k])
                if q and 0 <= q[0] <= LARG and 0 <= q[1] <= HAUT:
                    nb_in += 1
            bilan.append("image %d : %d" % (fr, nb_in))
        print("DELUGE : bulles dans le cadre, " + ", ".join(bilan))

    def matrice_bulle(b, k):
        e = b["scs"][k]
        return Matrix.Translation(b["locs"][k]) @ b["rots"][k].to_matrix().to_4x4() @ Matrix.Diagonal((e, e, e, 1))

    # ---- Drapeaux ----
    c_dr = C.couleur(p["couleur_drapeau"])
    drapeaux = []
    for b in infos_msg:
        if b.get("drapeau") is not None and b.get("ob") is not None:
            pt, fp = planter_drapeau(ctx, b["ob"], b["w"], b["h"], b["ep"], float(b["drapeau"]), c_dr,
                                     atelier.m_encre, "DrapeauM%02d" % b["index"])
            drapeaux.append({"t": float(b["drapeau"]), "source": "message", "index": b["index"], "b": b, "pt": pt,
                             "fp": fp})
    deja = set()
    for di, dd in enumerate(p.get("drapeaux_deluge") or []):
        t_d = float(dd.get("t", 0))
        nb = int(dd.get("n", 3))
        pas = float(dd.get("ecart", 0.08))
        choix = choisir_bulles(deluge, deja, t_d, nb, s_de, cam_f, proj, LARG, HAUT, g0, g1, rng)
        for j, b in enumerate(choix):
            deja.add(id(b))
            t_j = t_d + j * pas
            pt, fp = planter_drapeau(ctx, b["ob"], b["w"], b["h"], b["ep"], t_j, c_dr, atelier.m_encre,
                                     "DrapeauD%02d_%d" % (di, j))
            drapeaux.append({"t": round(t_j, 3), "source": "deluge", "index": b["index"], "b": b, "pt": pt,
                             "fp": fp})

    # ---- Personnages : une clé par image ----
    poses = {}
    for pe in persos:
        r_loc, r_rot, r_sc, c_rot, b_sc, t_loc, t_rot, y_sc, ph_loc, ph_rot = ([] for _ in range(10))
        bras_q = [[], []]
        bras_s = [[], []]
        o_loc, o_sc = [], []
        mats_pe = []
        for s in scenes:
            P, (M_root, M_corps, M_tete, M_tel) = pose_et_matrices(pe, s)
            mats_pe.append((M_root, M_corps, M_tete, M_tel))
            sq = P["sq"]
            sx = 1 / math.sqrt(sq)
            r_loc.append((pe.x, pe.y, P["hop"] * pe.T))
            r_rot.append((0.0, 0.0, pe.yaw0 + P["yaw"]))
            r_sc.append((sx * pe.T, sx * pe.T, sq * pe.T))
            c_rot.append((P["pitch"], P["roll"], 0.0))
            sf = pe._souffle(P)
            b_sc.append((1 + 0.009 * sf, 1 + 0.009 * sf, 1 + 0.016 * sf))
            t_loc.append((0.0, 0.0, Z_COU + 0.006 * sf))
            t_rot.append((P["hp"], P["hr"], P["hy"]))
            ky = P["yeux"]
            y_sc.append((ky, ky, ky * P["cligne"] * (1 + 0.25 * (ky - 1))))
            ph_loc.append(tuple(P["ph"]))
            ph_rot.append((-math.radians(P["pt"]), 0.0, math.pi))
            for j, sxs in enumerate((-1, 1)):
                A = Vector((sxs * EPAULE[0], EPAULE[1], EPAULE[2]))
                B = M_tel @ Vector((sxs * MAIN[0], MAIN[1], MAIN[2]))
                d = B - A
                bras_q[j].append(Vector((0, 0, 1)).rotation_difference(d))
                bras_s[j].append((1.0, 1.0, max(0.05, d.length)))
            hop = P["hop"] * pe.T
            o_loc.append((pe.x, pe.y, 0.003))
            k = 1.0 / (1.0 + 3.0 * hop)
            o_sc.append((0.40 * pe.T * k, 0.36 * pe.T * k, 1.0))
        poses[pe.id] = mats_pe
        C.cles_par_image(pe.racine, "location", r_loc, f_debut)
        C.cles_par_image(pe.racine, "rotation_euler", r_rot, f_debut)
        C.cles_par_image(pe.racine, "scale", r_sc, f_debut)
        C.cles_par_image(pe.pivot, "rotation_euler", c_rot, f_debut)
        C.cles_par_image(pe.corps, "scale", b_sc, f_debut)
        C.cles_par_image(pe.cou, "location", t_loc, f_debut)
        C.cles_par_image(pe.cou, "rotation_euler", t_rot, f_debut)
        for oe in pe.yeux:
            C.cles_par_image(oe, "scale", y_sc, f_debut)
        C.cles_par_image(pe.tel, "location", ph_loc, f_debut)
        C.cles_par_image(pe.tel, "rotation_euler", ph_rot, f_debut)
        for j in range(2):
            C.cles_par_image(pe.bras[j], "rotation_quaternion", C.quaternions_continus(bras_q[j]), f_debut)
            C.cles_par_image(pe.bras[j], "scale", bras_s[j], f_debut)
        C.cles_par_image(pe.ombre, "location", o_loc, f_debut)
        C.cles_par_image(pe.ombre, "scale", o_sc, f_debut)

    # ---- Téléphone : écran, lueur, révélation, pulsations ----
    if tel is not None:
        n_fins = max(1, len(asp_fins))
        asp_fins.sort()

        def force_ecran(s):
            if s < s_app:
                return 0.0
            base = 0.55 * C.ease((s - s_app) / 0.6, "sine_out")
            if a0 is not None and s > a0:
                entrees = sum(1 for c in asp_fins if c <= s) / n_fins
                base = 0.55 + 1.3 * entrees
            if s >= s_rev:
                return fe + (max(base, 1.4) - fe) * math.exp(-(s - s_rev) / 0.18)
            return base
        C.cles_par_image(tel["force"], "default_value", [force_ecran(s) for s in scenes], f_debut)
        C.cles_par_image(fx["revelation"], "default_value",
                         [C.ease((s - s_rev) / 0.3, "sine_out") for s in scenes], f_debut)
        lum_e = C.lumiere("LumiereEcran", "POINT", (0, -0.5, 0), None, energie=0.0,
                          couleur_=C.eclaircir(acc, 0.3), taille=0.4, ombre=False, specular=0.0)
        lum_e.parent = rac_t
        C.cles_par_image(lum_e.data, "energy", [14.0 * force_ecran(s) * (1 - 0.6 * C.ease((s - s_rev) / 0.4))
                                                for s in scenes], f_debut)
        f_rev = ctx.f(t_rev)
        C.pulsation_ecran(ctx, tel, f_rev, C.eclaircir(acc2, 0.15), duree=11, force=9.0,
                          agrandissement=1.12, nom="Pulsation1")
        C.pulsation_ecran(ctx, tel, f_rev + 5, C.eclaircir(acc, 0.2), duree=13, force=5.0,
                          agrandissement=1.22, nom="Pulsation2")
        if s_app > 0.05:
            C.onde(ctx, acc, ctx.f(t_app) + 2, duree=20, rayon=(0.2, 1.7 * sc_tel), force=1.6,
                   position=(X, Y, 0.004), nom="OndeSol", finesse=0.06, interieur=0.12)

    # ---- Salle, lumières ----
    coul_salle = C.couleur(salle["couleur"])
    if ctx.decor:
        cyclorama(ctx, coul_salle, float(salle["brillance_sol"]), centre=(centre_salle.x, centre_salle.y),
                  lueur_mur=0.68 * float(salle["lueur_mur"]))
    w = bpy.data.worlds.new("Salle")
    sc.world = w
    w.use_nodes = True
    w.probe_resolution = "1024" if ctx.apercu else "2048"
    ndw = C.Noeuds(w.node_tree)
    bg = ndw.n("ShaderNodeBackground")
    ndw._entree(bg.inputs["Color"], coul_salle)
    bg.inputs["Strength"].default_value = 0.34 * float(salle["lumiere"]) * float(salle["ambiance"])
    out = ndw.n("ShaderNodeOutputWorld")
    ndw.lien(bg.outputs[0], out.inputs["Surface"])

    L = float(salle["lumiere"])
    cr = float(salle["contre_jours"])
    rig = C.vide("Eclairage")
    cib = C.vide("EclairageCible", (0, 0, 0.7), parent=rig)
    # grande lumière douce du dessus, un peu en arrière des sujets : le sol s'assombrit
    # doucement vers l'objectif, le fond reste clair (dégradé « studio produit »)
    cib_p = C.vide("PlafondCible", (0, 1.4, 0.0), parent=rig)
    C.lumiere("Plafond", "AREA", (0, 1.4, 6.5), cib_p, energie=870 * L * float(salle["plafond"]),
              couleur_=C.couleur("#FFFDFB"), taille=7.0, taille_y=7.0, parent=rig)
    C.lumiere("Cle", "AREA", (-3.0, -4.0, 4.4), cib, energie=300 * L * float(salle["cle"]), couleur_=C.couleur("#FFF4EA"),
              taille=3.0, parent=rig)
    C.lumiere("Remplissage", "AREA", (3.6, -3.4, 1.5), cib, energie=90 * L, couleur_=C.couleur("#EEF0FF"),
              taille=3.0, ombre=False, specular=0.3, parent=rig)
    for nom_l, coul_l, pos_l in (("ContreRose", salle["rose"], (-3.1, 2.9, 2.3)),
                                 ("ContreTeal", salle["teal"], (3.2, 2.7, 2.6))):
        lo = C.lumiere(nom_l, "AREA", pos_l, cib, energie=150 * L * cr, couleur_=C.couleur(coul_l),
                       taille=0.6, taille_y=3.0, ombre=False, parent=rig)
        lo.data.spread = math.radians(50)
    rig_loc, rig_rot = [], []
    prec = None
    for pos, cible, _l in cams:
        az = math.atan2(pos.x - cible.x, -(pos.y - cible.y))
        if prec is not None:
            while az - prec > math.pi:
                az -= 2 * math.pi
            while az - prec < -math.pi:
                az += 2 * math.pi
        prec = az
        rig_loc.append((cible.x, cible.y, 0.0))
        rig_rot.append((0.0, 0.0, az))
    rig.rotation_mode = "XYZ"
    C.cles_par_image(rig, "location", rig_loc, f_debut)
    C.cles_par_image(rig, "rotation_euler", rig_rot, f_debut)

    C.compositeur(ctx, bloom=float(p["bloom"]), seuil=float(p["seuil_bloom"]), taille=0.55, vignette=0.10)

    # ---- Ancres à l'écran (pour HyperFrames) ----
    ancres = {"fps": fps, "largeur": LARG, "hauteur": HAUT, "images": n, "duree": round(ctx.duree, 3),
              "gel": [g0, g1] if gel else None, "personnages": [], "messages": [], "drapeaux": [],
              "telephone": None}

    def r1(v):
        return round(v, 1)
    trames = range(2, n + 2)          # indices dans `images` des images 1..n
    tetes = {pe.id: [] for pe in persos}
    boites_p = {pe.id: [] for pe in persos}
    boites_m = {b["index"]: [] for b in infos_msg}
    pointes = [[] for _ in drapeaux]
    coins_tel = []
    for k in trames:
        proj.regler(*cams[k])
        for pe in persos:
            M_root, M_corps, M_tete, _Mt = poses[pe.id][k]
            top = M_root @ M_corps @ M_tete @ Vector((0, 0, TETE_DZ + TETE_R[2] + EXTRA_COIFFURE[pe.coiffure]))
            q = proj(top)
            tetes[pe.id].append([r1(q[0]), r1(q[1])] if q else None)
            xs, ys = [], []
            for cx_ in (-0.3, 0.3):
                for cy_ in (-0.36, 0.25):
                    for cz_ in (0.0, HAUT_TETE + EXTRA_COIFFURE[pe.coiffure]):
                        q = proj(M_root @ Vector((cx_, cy_, cz_)))
                        if q:
                            xs.append(q[0])
                            ys.append(q[1])
            boites_p[pe.id].append([r1(min(xs)), r1(min(ys)), r1(max(xs)), r1(max(ys))] if len(xs) == 8 else None)
        for b in infos_msg:
            if b.get("ob") is None or b["scs"][k] < 0.05:
                boites_m[b["index"]].append(None)
                continue
            M = matrice_bulle(b, k)
            pts = [proj(M @ Vector((cx_ * b["w"] / 2, -b["ep"] / 2, cz_ * b["h"] / 2)))
                   for cx_ in (-1, 1) for cz_ in (-1, 1)]
            if any(q is None for q in pts):
                boites_m[b["index"]].append(None)
                continue
            boites_m[b["index"]].append([r1(min(q[0] for q in pts)), r1(min(q[1] for q in pts)),
                                         r1(max(q[0] for q in pts)), r1(max(q[1] for q in pts))])
        for j, dr in enumerate(drapeaux):
            b = dr["b"]
            if images[k] < dr["fp"] + 4 or b["scs"][k] < 0.05:
                pointes[j].append(None)
                continue
            q = proj(matrice_bulle(b, k) @ dr["pt"])
            pointes[j].append([r1(q[0]), r1(q[1])] if q else None)
        if tel is not None:
            loc, rot = etats_tel[k]
            if scenes[k] < s_app + 0.2:
                coins_tel.append(None)
                continue
            M = Matrix.Translation(loc) @ rot.to_matrix().to_4x4() @ Matrix.Diagonal((sc_tel,) * 3 + (1.0,))
            Ws, Hs = tel["ecran_dims"]
            ze = tel["z_ecran"]
            cs = [proj(M @ Vector((x * Ws / 2, -ze, z * Hs / 2))) for x, z in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
            coins_tel.append([[r1(q[0]), r1(q[1])] for q in cs] if all(cs) else None)
    for pe in persos:
        ancres["personnages"].append({"id": pe.id, "tete": tetes[pe.id], "boite": boites_p[pe.id]})
    for b in infos_msg:
        ancres["messages"].append({"index": b["index"], "de": b["de"], "vers": b["vers"], "t": b["t"],
                                   "texte": b["texte"], "type": b["type"], "drapeau": b.get("drapeau"),
                                   "boite": boites_m[b["index"]]})
    for j, dr in enumerate(drapeaux):
        ancres["drapeaux"].append({"t": dr["t"], "source": dr["source"], "index": dr["index"], "pointe": pointes[j]})
    if tel is not None:
        ancres["telephone"] = {"ordre": "haut_gauche, haut_droit, bas_droit, bas_gauche", "coins": coins_tel,
                               "revelation": t_rev}
    C.ecrire_annexe(ctx, "ancres.json", ancres)

    # contrôle : la projection Python doit tomber sur celle de Blender
    if ctx.args.images and persos:
        from bpy_extras.object_utils import world_to_camera_view
        ecart = 0.0
        for tok in ctx.args.images.split(","):
            fr = int(tok)
            if not 1 <= fr <= n:
                continue
            sc.frame_set(fr)
            ref = persos[0].tete
            pt = ref.matrix_world @ Vector((0, 0, TETE_R[2] + EXTRA_COIFFURE[persos[0].coiffure]))
            q = world_to_camera_view(sc, cam, pt)
            a = tetes[persos[0].id][fr - 1]
            if a:
                ecart = max(ecart, abs(q.x * LARG - a[0]), abs((1 - q.y) * HAUT - a[1]))
        print("ANCRES : écart max projection Python / Blender = %.2f px" % ecart)
        sc.frame_set(1)


def choisir_bulles(deluge, deja, t_d, nb, s_de, cam_f, proj, LARG, HAUT, g0, g1, rng):
    """Choisit nb bulles du déluge bien visibles à l'instant vidéo t_d (et encore
    visibles un peu après) : dans le cadre, assez grandes, non masquées, espacées.
    Si les critères stricts n'en donnent pas assez, ils sont relâchés par paliers."""
    instants = [t_d, t_d + 0.6]
    if g0 <= t_d < g1:
        instants.append(max(t_d, g1 - 0.05))
    hasard = {id(b): rng.random() for b in deluge}      # tirages faits pour chaque bulle, toujours
    niveaux = [
        {"hmin": 30, "x": (0.14, 0.84), "y": (0.16, 0.70), "esp": 0.17, "masque": True},
        {"hmin": 22, "x": (0.10, 0.88), "y": (0.12, 0.74), "esp": 0.13, "masque": True},
        {"hmin": 15, "x": (0.07, 0.90), "y": (0.10, 0.78), "esp": 0.09, "masque": False},
    ]
    s = s_de(t_d)
    proj.regler(*cam_f(t_d))
    visibles = []
    for b in deluge:
        if b.get("ob") is None:
            continue
        e = b["ech"](s)
        if e < 0.05:
            continue
        q = proj(b["pos"](s))
        if q is None:
            continue
        k_px = e * proj.lens / q[2] / proj.hh * HAUT / 2
        visibles.append((q, b["w"] * k_px / 2, b["h"] * k_px / 2, b))

    def candidats(nv):
        out = []
        for b in deluge:
            if id(b) in deja or b.get("ob") is None:
                continue
            ok, score = True, 0.0
            for t in instants:
                st = s_de(t)
                e = b["ech"](st)
                if e < 0.6 * b["sz"]:
                    ok = False
                    break
                proj.regler(*cam_f(t))
                q = proj(b["pos"](st))
                if q is None or not (1.4 < q[2] < 10.0):
                    ok = False
                    break
                hpx = b["h"] * e * proj.lens / q[2] / proj.hh * HAUT / 2
                if not (nv["x"][0] * LARG < q[0] < nv["x"][1] * LARG and nv["y"][0] * HAUT < q[1] < nv["y"][1] * HAUT
                        and hpx > nv["hmin"]):
                    ok = False
                    break
                if t == t_d:
                    score = hpx + 25 * hasard[id(b)]
            if not ok:
                continue
            proj.regler(*cam_f(t_d))
            q = proj(b["pos"](s))
            if nv["masque"]:
                e = b["ech"](s)
                k_px = e * proj.lens / q[2] / proj.hh * HAUT / 2
                coin = (q[0] + (b["w"] / 2 - 0.36 * b["h"]) * k_px, q[1] - b["h"] * 1.1 * k_px)
                masque = False
                for (q2, dw, dh, b2) in visibles:
                    if b2 is b or q2[2] >= q[2]:
                        continue
                    if (abs(q2[0] - coin[0]) < dw and abs(q2[1] - coin[1]) < dh * 1.2) or                             (abs(q2[0] - q[0]) < dw and abs(q2[1] - q[1]) < dh):
                        masque = True
                        break
                if masque:
                    continue
            out.append((score, b, q))
        return sorted(out, key=lambda c: -c[0])

    choix = []
    for nv in niveaux:
        if len(choix) >= nb:
            break
        pris = {id(b) for _, b, _ in choix}
        for score, b, q in candidats(nv):
            if id(b) in pris:
                continue
            if all(math.hypot(q[0] - q2[0], q[1] - q2[1]) > nv["esp"] * LARG for _, _, q2 in choix):
                choix.append((score, b, q))
                pris.add(id(b))
            if len(choix) >= nb:
                break
    choix.sort(key=lambda c: (c[2][1], c[2][0]))
    return [b for _, b, _ in choix]


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
