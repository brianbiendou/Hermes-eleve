"""Gabarit salle_scenes : la salle blanche de salle_personnages + des mises en scène de pub.

Pensé pour des pubs d’appli comme « C'est quoi, une remise en question ? » et « Top 3 des habitudes
qui te sabotent ». Tout ce que sait faire salle_personnages (personnages low poly, messages,
flux, gel, téléphone de l’appli, caméra) reste disponible avec les mêmes paramètres ; ce
gabarit ajoute (tous les temps en secondes de vidéo) :

- deux états de personnage : `acquiesce` (hoche la tête et sautille sur chaque temps) et `fier`
  (penché en arrière, menton levé, regarde la caméra) ;
- `gradins` : `[{ids, hauteur, boite: {position, taille, couleur}}]` ; ces personnages sont montés
  sur une estrade (un deuxième rang qu'on voit au-dessus du premier) ;
- `textes3d` : gros caractères 3D épais au liseré encre (« ? », « TOP 3 », « ok »), animés par
  clés `cles: [{t, pos, rot (degrés), ech, ease}]`, avec `impacts: [{t, position, rayon}]` (onde au
  sol) et `secousses: [t]` ;
- `bulles_tete` : `[{perso, hauteur, items: [{texte, debut, fin, couleur, echelle, vers?, vol?}]}]`
  bulles de messages qui apparaissent au-dessus de la tête d'un personnage (elles le suivent
  quand il sautille), face caméra ; `vers` = point où la bulle s'envole à `fin` ;
- `bulle_feu` : `{texte, couleur, cles, glace, taille_texte}` une bulle qui part en flammes,
  flotte devant la caméra puis gèle d'un coup (glace, cristaux, lumière froide) à `glace` ;
- `tour` : `{position, base, pas, textes: [[cote, texte]], debut, cadence, surlignes: [[i, t]]}`
  toute la conversation empilée en colonne ; les bulles surlignées passent au rose ;
- `vibreur` : `{position, rotation, couleur_coque, couleur_ecran, de, arrivees: [{texte, t}],
  vol, pile}` un grand téléphone posé au sol qui vibre à chaque message reçu (saut, onde au sol,
  écran qui s'allume) ; les bulles partent du téléphone du personnage `de` et s'empilent au-dessus ;
- `orage` : `{position, rayon, debut, eclairs: [t], pluie: [t0, t1], cible_z}` nuage low poly
  sombre, éclairs (bolt lumineux + flash), pluie ;
- `lumieres` : `[[t, facteur, ease]]` multiplie toutes les lumières de la salle (assombrir) ;
- `aspiration_accessoires` : `{t0, t1, groupes: [...], duree}` le téléphone de l’appli (paramètre
  `telephone`, sans `aspiration`) avale les accessoires de ces groupes en spirale.

Écrit aussi <nom>_accessoires.json : position à l'écran (pixels du cadre final) du centre de
chaque accessoire nommé, image par image.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import salle_personnages as SP  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Euler, Matrix, Quaternion, Vector  # noqa: E402

DEFAUTS = dict(SP.DEFAUTS)
DEFAUTS.update({
    "gradins": [],
    "textes3d": [],
    "bulles_tete": [],
    "bulle_feu": None,
    "tour": None,
    "vibreur": None,
    "orage": None,
    "lumieres": [],
    "aspiration_accessoires": None,
    "police_3d": "Inter_900Black.ttf",
})

ENCRE = "#241019"


# --------------------------------------------------------------------------
# États supplémentaires des personnages
# --------------------------------------------------------------------------

_pose_orig = SP.Personnage._pose_etat


def _pose_etat(self, etat, s, tau):
    if etat == "acquiesce":
        P = _pose_orig(self, "neutre", s, tau)
        u, k = self.beat(self.v_de(s))
        P["hop"] = 0.06 * math.sin(math.pi * u)
        P["sq"] = (1 + 0.04 * abs(math.cos(math.pi * u))
                   - 0.11 * (math.exp(-(u / 0.07) ** 2) + math.exp(-((1 - u) / 0.07) ** 2)))
        P["hp"] = 0.02 + 0.34 * (0.5 - 0.5 * math.cos(2 * math.pi * u))
        P["hy"] = 0.10 * math.sin(math.pi * k * 0.5 + self.phase)
        P["pitch"] = 0.03
        P["ph"] = Vector((0.0, -0.29, 0.30))
        P["pt"] = 40.0
        return P
    if etat == "fier":
        P = _pose_orig(self, "calme", s, tau)
        P["hy"] = 0.12 * math.sin(2 * math.pi * s / 6.0 + self.phase)
        P["hp"] = -0.20 + 0.03 * math.sin(2 * math.pi * s / 4.0)
        P["hr"] = 0.06
        P["pitch"] = -0.13
        return P
    return _pose_orig(self, etat, s, tau)


SP.Personnage._pose_etat = _pose_etat


# --------------------------------------------------------------------------
# Outils
# --------------------------------------------------------------------------

def lisse(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def bruit(t, graine):
    """Bruit doux déterministe (somme de sinus)."""
    g = graine * 1.618
    return (math.sin(t * 7.3 + g) * 0.5 + math.sin(t * 13.1 + 2.3 * g) * 0.3 + math.sin(t * 23.7 + 4.1 * g) * 0.2)


class Piste:
    """Clés [{t, pos, rot (degrés), ech, ease}] ; une valeur absente reprend la clé précédente."""

    def __init__(self, cles, pos0=(0, 0, 0)):
        prec = {"pos": list(pos0), "rot": [0.0, 0.0, 0.0], "ech": 1.0}
        self.k = []
        for c in sorted(cles, key=lambda c: float(c["t"])):
            v = {x: c.get(x, prec[x]) for x in prec}
            prec = v
            ech = v["ech"]
            ech = Vector(ech) if isinstance(ech, (list, tuple)) else Vector((ech, ech, ech))
            self.k.append((float(c["t"]), Vector(v["pos"]), Vector([math.radians(a) for a in v["rot"]]), ech,
                           c.get("ease", "sine_inout")))

    def __call__(self, t):
        k = self.k
        if t <= k[0][0]:
            return k[0][1:4]
        for a, b in zip(k, k[1:]):
            if t <= b[0]:
                s = C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), a[4])
                return a[1].lerp(b[1], s), a[2].lerp(b[2], s), a[3].lerp(b[3], s)
        return k[-1][1:4]


def mat_encre_contour(nom):
    m = SP.mat_mat(nom, C.couleur(ENCRE), rugosite=0.6, speculaire=0.1)
    m.use_backface_culling = True
    if hasattr(m, "use_backface_culling_shadow"):
        m.use_backface_culling_shadow = True
    return m


def mat_anim(nom, c0, c1, rugosite=0.4, em0=0.12, em1=0.6):
    """Matière dont la couleur passe de c0 à c1 (prise Fac à animer)."""
    m, nd = C._materiau(nom)
    fv = nd.valeur(0.0)
    fv.label = "Fac"
    mix = nd.n("ShaderNodeMix", data_type="RGBA")
    nd.lien(fv.outputs[0], mix.inputs["Factor"])
    nd._entree(mix.inputs[6], C.couleur(c0) if isinstance(c0, str) else c0)
    nd._entree(mix.inputs[7], C.couleur(c1) if isinstance(c1, str) else c1)
    b = C.principled(nd, base=mix.outputs[2], rugosite=rugosite, vernis=0.35, vernis_rugosite=0.06, speculaire=0.45)
    nd.lien(mix.outputs[2], b.inputs["Emission Color"])
    em = nd.math("ADD", em0, nd.math("MULTIPLY", fv.outputs[0], em1 - em0))
    nd.lien(em, b.inputs["Emission Strength"])
    nd.sortie_materiau(b.outputs[0])
    return m, fv.outputs[0]


def maillage_texte_3d(texte, fonte, hauteur, epaisseur, nom):
    """Texte épais (extrudé, biseauté) converti en maillage, debout dans le plan XZ, face -Y,
    centré en x et y, posé sur z = 0. Renvoie (maillage, largeur, hauteur)."""
    cu = bpy.data.curves.new(nom, "FONT")
    cu.body = texte
    cu.font = fonte
    cu.size = 1.0
    cu.align_x = "CENTER"
    cu.resolution_u = 6
    ob = bpy.data.objects.new(nom, cu)
    C.lier(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me0 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ys = [v.co.y for v in me0.vertices] or [0.0, 1.0]
    h1 = max(1e-3, max(ys) - min(ys))
    bpy.data.meshes.remove(me0)
    k = hauteur / h1
    cu.size = k
    bev = epaisseur * 0.22
    cu.extrude = max(0.0, epaisseur / 2 - bev)
    cu.bevel_depth = bev
    cu.bevel_resolution = 3
    cu.offset = -bev * 0.5
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.curves.remove(cu)
    me.name = nom
    me.transform(Matrix.Rotation(math.radians(90), 4, "X"))
    xs = [v.co.x for v in me.vertices]
    yy = [v.co.y for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    me.transform(Matrix.Translation((-(min(xs) + max(xs)) / 2, -(min(yy) + max(yy)) / 2, -min(zs))))
    for pg in me.polygons:
        pg.use_smooth = False
    return me, max(xs) - min(xs), max(zs) - min(zs)


class Scene:
    """Accès aux données de la scène construite par salle_personnages."""

    def __init__(self, ctx):
        self.ctx = ctx
        p = ctx.p
        self.fps = ctx.fps
        self.images = list(range(-1, ctx.n + 3))
        self.temps = [(fr - 1) / ctx.fps for fr in self.images]
        self.f_debut = self.images[0]
        self.cam_f = SP.fonction_camera(p["camera"], float(p["tremble"]), float(p["derive"]))
        self.cams = [self.cam_f(t) for t in self.temps]
        self.LARG, self.HAUT = C.FORMATS[ctx.format]
        self.proj = SP.Projecteur(self.LARG, self.HAUT)
        bt = p.get("battement") or {}
        self.b_t0, self.b_per = float(bt.get("t0", 0.0)), max(0.05, float(bt.get("periode", 0.5)))
        self.atelier = SP.Atelier(p)
        self.coll = bpy.data.collections.new("Scenes")
        ctx.scene.collection.children.link(self.coll)
        self.entrees = []          # objets animés image par image
        self.ancres = {}           # nom -> fonction(t) -> point monde
        self.decalages = {}        # id personnage -> hauteur d'estrade
        self.specs = {str(s.get("id")): s for s in (p.get("personnages") or [])}

    def k(self, t):
        return max(0, min(len(self.temps) - 1, int(round(t * self.fps)) + 1))

    def cam_pos(self, t):
        return self.cams[self.k(t)][0]

    # -- personnages (lus dans les clés posées par salle_personnages) --
    def _fc(self, nom, chemin):
        ob = bpy.data.objects.get(nom)
        if ob is None:
            return None, {}
        return ob, {fc.array_index: fc for fc in C.fcurves(ob) if fc.data_path == chemin}

    def perso(self, pid):
        if hasattr(self, "_cache_p") and pid in self._cache_p:
            return self._cache_p[pid]
        self._cache_p = getattr(self, "_cache_p", {})
        ob, fl = self._fc("Perso_" + pid, "location")
        _, fr = self._fc("Perso_" + pid, "rotation_euler")
        _, fs = self._fc("Perso_" + pid, "scale")
        dz = self.decalages.get(pid, 0.0)
        locs, yaws, sqs = [], [], []
        for fr_ in self.images:
            locs.append(Vector([fl[i].evaluate(fr_) if i in fl else ob.location[i] for i in range(3)]) + Vector((0, 0, dz)))
            yaws.append(fr[2].evaluate(fr_) if 2 in fr else ob.rotation_euler[2])
            sqs.append(fs[2].evaluate(fr_) if 2 in fs else 1.0)
        d = {"locs": locs, "yaws": yaws, "sqs": sqs, "T": float(self.specs.get(pid, {}).get("taille", 1.0)),
             "coiffure": self.specs.get(pid, {}).get("coiffure", "aucune")}
        self._cache_p[pid] = d
        return d

    def tete(self, pid, t, dz=0.0):
        d = self.perso(pid)
        k = self.k(t)
        extra = SP.EXTRA_COIFFURE.get(d["coiffure"], 0.0)
        return d["locs"][k] + Vector((0, 0, (SP.HAUT_TETE + extra) * d["sqs"][k] + dz))

    def tel(self, pid, t):
        d = self.perso(pid)
        k = self.k(t)
        R = Matrix.Rotation(d["yaws"][k], 3, "Z")
        return d["locs"][k] + R @ Vector((0.0, -0.29 * d["T"], 0.42 * d["T"] * d["sqs"][k]))

    # -- objets animés --
    def ajouter(self, ob, pos, rot=None, ech=None, groupe=None, ancre=None, face=False):
        """pos(t) -> Vector ; rot(t) -> Quaternion (ou None) ; ech(t) -> float ou Vector.
        face=True : l'objet se tourne vers la caméra (rot = rotation en plus)."""
        e = {"ob": ob, "pos": pos, "rot": rot, "ech": ech, "groupe": groupe, "face": face}
        self.entrees.append(e)
        if ancre:
            self.ancres[ancre] = e
        return e

    def cuire(self):
        for e in self.entrees:
            ob = e["ob"]
            locs, rots, scs = [], [], []
            for k, t in enumerate(self.temps):
                pos = e["pos"](t)
                locs.append(pos)
                q = e["rot"](t) if e["rot"] else Quaternion()
                if e["face"]:
                    q = C.orientation_face(pos, self.cams[k][0]) @ q
                rots.append(q)
                s = e["ech"](t) if e["ech"] else 1.0
                if not hasattr(s, "__len__"):
                    s = Vector((s, s, s))
                scs.append(Vector([max(1e-4, x) for x in s]))
            ob.rotation_mode = "QUATERNION"
            C.cles_par_image(ob, "location", locs, self.f_debut)
            C.cles_par_image(ob, "rotation_quaternion", C.quaternions_continus(rots), self.f_debut)
            C.cles_par_image(ob, "scale", scs, self.f_debut)
            e["locs"], e["scs"] = locs, scs

    def objet(self, nom, me=None, parent=None):
        ob = bpy.data.objects.new(nom, me)
        self.coll.objects.link(ob)
        if parent:
            ob.parent = parent
        if me is not None:
            C.visible_partout(ob, ombre=True, reflets=True)
        return ob


# --------------------------------------------------------------------------
# Accessoires
# --------------------------------------------------------------------------

def gradins(sc, liste):
    for i, g in enumerate(liste or []):
        h = float(g.get("hauteur", 0.4))
        piv = C.vide("Estrade%d" % i, (0, 0, h))
        for pid in g.get("ids", []):
            for nom in ("Perso_" + pid, "Perso_" + pid + "OmbreContact"):
                ob = bpy.data.objects.get(nom)
                if ob is not None:
                    ob.parent = piv
            sc.decalages[pid] = h
        bx = g.get("boite")
        if bx:
            m = SP.mat_mat("Estrade%dM" % i, C.couleur(bx.get("couleur", "#EAE6F4")), rugosite=0.5)
            tx, ty, tz = bx["taille"]
            ob = C.boite_arrondie("Estrade%dB" % i, (tx, ty, tz), 0.06, m, position=tuple(bx["position"]))
            C.visible_partout(ob, ombre=True, reflets=True)


def textes3d(sc, liste):
    ctx = sc.ctx
    p = ctx.p
    m_encre = mat_encre_contour("Encre3D")
    for i, d in enumerate(liste or []):
        nom = d.get("nom", "T3D%d" % i)
        fonte = C.police(d.get("police", p["police_3d"]), "Black")
        me, w, h = maillage_texte_3d(d["texte"], fonte, float(d.get("hauteur", 1.0)), float(d.get("epaisseur", 0.24)), nom)
        m = SP.mat_mat(nom + "M", C.couleur(d.get("couleur", "#E6E0FB")), rugosite=0.42, speculaire=0.45,
                       emission=float(d.get("emission", 0.08)), vernis=0.4)
        me.materials.append(m)
        me.materials.append(m_encre)
        racine = sc.objet(nom)
        ob = sc.objet(nom + "Corps", me, parent=racine)
        # le pivot est au centre du caractère (rotations naturelles), la position vise sa base
        ob.location = (0, 0, -h / 2)
        ct = float(d.get("contour", 0.03))
        if ct > 0:
            mod = ob.modifiers.new("Contour", "SOLIDIFY")
            mod.thickness = ct
            mod.offset = 1.0
            mod.use_flip_normals = True
            mod.use_rim = False
            mod.material_offset = 1
            mod.use_even_offset = True
        piste = Piste(d.get("cles") or [{"t": 0, "pos": [0, 0, 0]}])
        secousses = [float(t) for t in d.get("secousses", [])]

        def pos(t, piste=piste, h=h, secousses=secousses, gr=i):
            P = piste(t)[0] + Vector((0, 0, h / 2))
            for ts in secousses:
                u = t - ts
                if 0 <= u < 0.5:
                    a = math.exp(-u / 0.12)
                    P = P + Vector((0.035 * a * math.sin(2 * math.pi * 17 * u), 0, 0.02 * a * math.sin(2 * math.pi * 11 * u + 1)))
            return P

        def rot(t, piste=piste):
            r = piste(t)[1]
            return Euler((r.x, r.y, r.z), "XYZ").to_quaternion()

        def ech(t, piste=piste):
            return piste(t)[2]
        sc.ajouter(racine, pos, rot, ech, groupe=d.get("groupe", nom), ancre=nom)
        for j, imp in enumerate(d.get("impacts", [])):
            P = imp.get("position", [0, 0])
            C.onde(ctx, C.couleur(imp.get("couleur", "#D6497F")), ctx.f(float(imp["t"])), duree=16,
                   rayon=(0.15, float(imp.get("rayon", 1.4))), force=2.2, position=(P[0], P[1], 0.004),
                   nom="%sOnde%d" % (nom, j), finesse=0.07, interieur=0.12)


def bulles_tete(sc, liste):
    for i, d in enumerate(liste or []):
        pid = str(d["perso"])
        dz = float(d.get("hauteur", 0.32))
        for j, it in enumerate(d.get("items", [])):
            hexa = it.get("couleur", "#DCE9FD")
            ts = float(sc.ctx.p["taille_texte"]) * float(it.get("echelle", 1.0))
            me, w, h, ep, _l = sc.atelier.message(it["texte"], hexa, ts, int(it.get("queue", -1)),
                                                  float(it.get("largeur_max", 1.3)), "BT%d_%d" % (i, j))
            ob = sc.objet("BulleTete%d_%d" % (i, j), me)
            t0, t1 = float(it["debut"]), float(it["fin"])
            vers = it.get("vers")
            vol = float(it.get("vol", 0.7))
            ph = random.Random(i * 31 + j).uniform(0, 6.28)

            def base(t, pid=pid, dz=dz, h=h, ph=ph):
                return sc.tete(pid, t, dz + h / 2) + Vector((0, 0, 0.012 * math.sin(2.1 * t + ph)))

            def pos(t, base=base, t1=t1, vers=vers, vol=vol):
                if vers is None or t <= t1:
                    return base(t)
                u = C.ease((t - t1) / vol, "quad_in")
                P0 = base(t1)
                P1 = Vector(vers)
                C1 = P0.lerp(P1, 0.5) + Vector((0, 0, 0.6))
                a = 1 - u
                return P0 * a * a + C1 * 2 * a * u + P1 * u * u

            def ech(t, t0=t0, t1=t1, vers=vers, vol=vol):
                if t < t0:
                    return 0.0
                k = 0.1 + 0.9 * C.ease(min(1.0, (t - t0) / 0.2), "back_out")
                if vers is None:
                    if t > t1:
                        k *= 1 - C.ease(min(1.0, (t - t1) / 0.1), "quad_in")
                else:
                    if t > t1 + vol * 0.85:
                        k *= 1 - C.ease(min(1.0, (t - t1 - vol * 0.85) / (vol * 0.15)), "quad_in")
                return k

            def rot(t, t0=t0):
                return Quaternion((0, 1, 0), 0.10 * math.exp(-max(0.0, t - t0) / 0.15) * math.sin(25 * max(0.0, t - t0)))
            sc.ajouter(ob, pos, rot, ech, groupe=d.get("groupe", "bulles_tete"), ancre="tete%d_%d" % (i, j), face=True)


def bulle_feu(sc, d):
    if not d:
        return
    ctx = sc.ctx
    ts = float(d.get("taille_texte", 0.12))
    me, w, h, ep, _l = sc.atelier.message(d["texte"], "#FFD9C2", ts, int(d.get("queue", -1)),
                                          float(d.get("largeur_max", 1.25)), "BulleFeu")
    m_fond, fac = mat_anim("BulleFeuFond", d.get("couleur_chaud", "#FF9A62"), d.get("couleur_froid", "#CDEBFF"),
                           em0=0.55, em1=0.35)
    me.materials[0] = m_fond
    racine = sc.objet("BulleFeu")
    ob = sc.objet("BulleFeuCorps", me, parent=racine)
    piste = Piste(d["cles"])
    t_g = float(d["glace"])
    t_l = float(d["cles"][0]["t"])

    def pos(t):
        P = piste(t)[0]
        if t > t_g:
            u = t - t_g
            P = P + Vector((0.02 * math.exp(-u / 0.1) * math.sin(60 * u), 0, 0))
        return P

    def rot(t):
        r = piste(t)[1]
        q = Euler((r.x, r.y, r.z), "XYZ").to_quaternion()
        if t < t_g:
            q = q @ Quaternion((0, 1, 0), 0.04 * bruit(t, 3))
        return q

    def ech(t):
        e = piste(t)[2]
        return e
    sc.ajouter(racine, pos, rot, ech, groupe="feu", ancre="bulle_feu", face=True)
    C.anim(fac, "default_value", [(ctx.f(t_g) - 1, 0.0, "constant"), (ctx.f(t_g), 0.0, "quad_out"),
                                  (ctx.f(t_g) + 8, 1.0)])
    # flammes
    rng = random.Random(5)
    m_or = C.mat_emission("FlammeOrange", C.couleur(d.get("couleur_flamme", "#FF3D0A")), 2.0)
    m_ja = C.mat_emission("FlammeJaune", C.couleur("#FFB21A"), 3.4)
    m_rg = C.mat_emission("FlammeRouge", C.couleur("#E01E10"), 1.6)
    flammes = []
    nb = int(d.get("flammes", 22))

    def goutte(bm, r, hf):
        prof = [(0.0, 0.0), (0.62 * r, 0.07 * hf), (r, 0.26 * hf), (0.82 * r, 0.5 * hf), (0.42 * r, 0.76 * hf),
                (0.0, hf)]
        SP.bm_revolution(bm, prof, 7, ech_y=0.75)
    for k in range(nb):
        u = rng.random()
        # sur le bord haut surtout, quelques-unes sur les côtés
        if k < int(nb * 0.72):
            x = -w / 2 + 0.03 + (w - 0.06) * (k + rng.uniform(-0.3, 0.3)) / (nb * 0.72)
            z = h / 2 - 0.05
            hf = rng.uniform(0.12, 0.30) * (1.25 if abs(x) < w * 0.3 else 0.85)
        else:
            side = -1 if k % 2 else 1
            x = side * (w / 2 - 0.03)
            z = rng.uniform(-h / 3, h / 2 - 0.05)
            hf = rng.uniform(0.09, 0.17)
        tilt = rng.uniform(-0.25, 0.25) + (0.0 if abs(x) < w / 2 - 0.05 else (-0.5 if x > 0 else 0.5))
        for couche, mat, kr in ((0, m_rg if u < 0.3 else m_or, 1.0), (1, m_ja, 0.58)):
            bm = bmesh.new()
            goutte(bm, hf * 0.36 * kr, hf * kr)
            me_f = bpy.data.meshes.new("Flamme%d_%d" % (k, couche))
            bm.to_mesh(me_f)
            bm.free()
            me_f.materials.append(mat)
            fl = sc.objet("Flamme%d_%d" % (k, couche), me_f, parent=ob)
            C.visible_partout(fl, ombre=False, reflets=True)
            fl.location = (x, -ep * (0.15 + 0.35 * couche), z)
            flammes.append((fl, k, couche, tilt))
    for fl, k, couche, tilt in flammes:
        scs, rots = [], []
        for t in sc.temps:
            if t < t_l:
                e = 0.0
            else:
                e = C.ease(min(1.0, (t - t_l) / 0.25), "back_out")
            if t > t_g:
                e *= 1 - C.ease(min(1.0, (t - t_g) / 0.22), "quad_in")
            fl_ = 0.8 + 0.4 * bruit(t * 2.6, k * 3 + couche)
            scs.append(Vector((e * (0.9 + 0.18 * bruit(t * 2.0, k + 9)), e, max(1e-4, e * fl_))))
            rots.append(Euler((0.0, tilt + 0.22 * bruit(t * 1.4, k + 20), 0.0), "XYZ"))
        C.cles_par_image(fl, "scale", [Vector([max(1e-4, x) for x in s]) for s in scs], sc.f_debut)
        fl.rotation_mode = "XYZ"
        C.cles_par_image(fl, "rotation_euler", rots, sc.f_debut)
    # braises
    m_br = C.mat_emission("Braise", C.couleur("#FFB347"), 8.0)
    for k in range(14):
        bm = bmesh.new()
        SP.bm_ico(bm, (0.011,) * 3, subdiv=1)
        me_b = bpy.data.meshes.new("Braise%d" % k)
        bm.to_mesh(me_b)
        bm.free()
        me_b.materials.append(m_br)
        br = sc.objet("Braise%d" % k, me_b, parent=ob)
        C.visible_partout(br, ombre=False, reflets=False)
        x0 = rng.uniform(-w / 2, w / 2)
        ph = rng.uniform(0, 1)
        vit = rng.uniform(0.5, 0.9)
        locs, scs = [], []
        for t in sc.temps:
            cyc = ((t - t_l) * vit + ph) % 1.0
            locs.append(Vector((x0 + 0.08 * math.sin(6 * cyc + k), -ep, h / 2 + 0.05 + 0.6 * cyc)))
            e = 1.0 if t_l < t < t_g else 0.0
            e *= math.sin(math.pi * cyc)
            scs.append(Vector((max(1e-4, e),) * 3))
        C.cles_par_image(br, "location", locs, sc.f_debut)
        C.cles_par_image(br, "scale", scs, sc.f_debut)
    # lumières : chaude (flamme) puis froide (glace)
    lf = C.lumiere("FeuLumiere", "POINT", (0, -0.25, h / 2 + 0.15), None, energie=0.0, couleur_=C.couleur("#FF8A3D"),
                   taille=0.15, ombre=False, specular=0.2)
    lf.parent = racine
    C.cles_par_image(lf.data, "energy", [0.0 if t < t_l else (0.0 if t > t_g + 0.2 else
                                         (60 + 25 * bruit(t, 4)) * (1 - C.ease((t - t_g) / 0.2) if t > t_g else 1.0))
                                         for t in sc.temps], sc.f_debut)
    lg = C.lumiere("GlaceLumiere", "POINT", (0, -0.45, 0.0), None, energie=0.0, couleur_=C.couleur("#9FD8FF"),
                   taille=0.3, ombre=False, specular=0.4)
    lg.parent = racine
    C.cles_par_image(lg.data, "energy", [0.0 if t < t_g else 55.0 * C.ease((t - t_g) / 0.25, "expo_out")
                                         for t in sc.temps], sc.f_debut)
    # cristaux de glace sur les bords
    m_gl = SP.mat_mat("Glace", C.couleur("#D8F0FF"), rugosite=0.12, speculaire=0.8, emission=0.35, vernis=1.0)
    for k in range(int(d.get("cristaux", 18))):
        u = k / 18.0
        ang = 2 * math.pi * u
        x = math.cos(ang) * w / 2 * 0.98
        z = math.sin(ang) * h / 2 * 0.98
        bm = bmesh.new()
        L = rng.uniform(0.08, 0.17)
        SP.bm_ico(bm, (L * 0.28, L * 0.22, L), (0, 0, L * 0.6), subdiv=0)
        me_c = bpy.data.meshes.new("Cristal%d" % k)
        bm.to_mesh(me_c)
        bm.free()
        me_c.materials.append(m_gl)
        cr = sc.objet("Cristal%d" % k, me_c, parent=ob)
        cr.location = (x, -ep * 0.1, z)
        cr.rotation_mode = "XYZ"
        cr.rotation_euler = (rng.uniform(-0.5, 0.5), -ang + math.pi / 2 + rng.uniform(-0.4, 0.4), 0)
        tk = t_g + 0.03 * (k % 6)
        C.anim(cr, "scale", [(1, (1e-4,) * 3, "constant"), (ctx.f(tk), (1e-4,) * 3, "back_out"),
                             (ctx.f(tk) + 7, (1, 1, 1))])


def tour(sc, d):
    if not d:
        return
    ctx = sc.ctx
    X, Y = d.get("position", [0.6, 0.3])
    base = float(d.get("base", 1.35))
    pas = float(d.get("pas", 0.3))
    t0 = float(d.get("debut", 0.0))
    cad = float(d.get("cadence", 0.08))
    surl = {int(i): float(t) for i, t in d.get("surlignes", [])}
    ts = float(d.get("taille_texte", 0.1))
    rng = random.Random(9)
    for i, (cote, txt) in enumerate(d["textes"]):
        moi = cote == "moi"
        hexa = d.get("couleur_moi", "#DCE9FD") if moi else d.get("couleur_eux", "#E6E0FB")
        me, w, h, ep, _l = sc.atelier.message(txt, hexa, ts, 1 if moi else -1, 1.15, "Tour%02d" % i)
        if i in surl:
            m, fac = mat_anim("TourSurl%02d" % i, hexa, d.get("couleur_surligne", "#F59AC0"), em0=0.12, em1=0.9)
            me.materials[0] = m
            fs = ctx.f(surl[i])
            C.anim(fac, "default_value", [(fs - 1, 0.0, "constant"), (fs, 0.0, "expo_out"), (fs + 6, 1.0)])
        ob = sc.objet("Tour%02d" % i, me)
        dx = (0.30 if moi else -0.30) + rng.uniform(-0.05, 0.05)
        z = base + i * pas
        ti = t0 + i * cad
        tsurl = surl.get(i)

        def pos(t, dx=dx, z=z, i=i):
            return Vector((X + dx, Y + 0.02 * math.sin(1.3 * t + i), z + 0.01 * math.sin(1.7 * t + i)))

        def ech(t, ti=ti, tsurl=tsurl):
            if t < ti:
                return 0.0
            e = 0.1 + 0.9 * C.ease(min(1.0, (t - ti) / 0.22), "back_out")
            if tsurl is not None and t > tsurl:
                e *= 1 + 0.18 * math.exp(-(t - tsurl) / 0.25)
            return e
        sc.ajouter(ob, pos, None, ech, groupe="tour", ancre="tour%02d" % i, face=True)


def vibreur(sc, d):
    if not d:
        return
    ctx = sc.ctx
    X, Y = d.get("position", [0.3, -0.5])
    rz = math.radians(float(d.get("rotation", 12)))
    tel = C.telephone(ctx, None, d.get("couleur_coque", "#1B1B26"), force_ecran=0.3, nom="Vibreur",
                      ecran_couleur=C.couleur(d.get("couleur_ecran", "#B7A6FF")))
    rac = tel["racine"]
    for ob in rac.children_recursive:
        try:
            C.visible_partout(ob, ombre=True, reflets=True)
        except Exception:
            pass
    W, H, D = tel["dims"]
    arrivees = d.get("arrivees", [])
    buzz = [float(a["t"]) for a in arrivees] + [float(t) for t in d.get("buzz", [])]

    def secousse(t):
        rot, z = 0.0, 0.0
        for tb in buzz:
            u = t - tb
            if 0 <= u < 0.5:
                a = math.exp(-u / 0.13)
                rot += 0.075 * a * math.sin(2 * math.pi * 21 * u)
                z += 0.05 * a * abs(math.sin(2 * math.pi * 10.5 * u))
        return rot, z

    def pos(t):
        r, z = secousse(t)
        return Vector((X, Y, D / 2 + z))

    def rot(t):
        r, z = secousse(t)
        return Euler((math.radians(-90), 0.0, rz + r), "XYZ").to_quaternion()
    sc.ajouter(rac, pos, rot, None, groupe="vibreur", ancre="vibreur")

    def force(t):
        f = 0.25
        for tb in buzz:
            if t >= tb:
                f = max(f, 0.75 + 2.4 * math.exp(-(t - tb) / 0.22))
        return f
    C.cles_par_image(tel["force"], "default_value", [force(t) for t in sc.temps], sc.f_debut)
    lum = C.lumiere("VibreurLumiere", "POINT", (X, Y, 0.45), None, energie=0.0, couleur_=C.couleur("#B7A6FF"),
                    taille=0.5, ombre=False, specular=0.0)
    C.cles_par_image(lum.data, "energy", [25.0 * (force(t) - 0.25) for t in sc.temps], sc.f_debut)
    for j, tb in enumerate(buzz):
        C.onde(ctx, C.couleur(d.get("couleur_onde", "#8E7BF5")), ctx.f(tb), duree=14, rayon=(0.35, 1.5),
               force=2.4, position=(X, Y, 0.004), nom="VibreurOnde%d" % j, finesse=0.06, interieur=0.1)
    # bulles qui arrivent et s'empilent au-dessus du téléphone
    de = str(d.get("de", "a"))
    vol = float(d.get("vol", 0.55))
    pile0 = float(d.get("pile", 0.42))
    ts = float(d.get("taille_texte", 0.12))
    for j, a in enumerate(arrivees):
        hexa = a.get("couleur", "#DCE9FD")
        me, w, h, ep, _l = sc.atelier.message(a["texte"], hexa, ts, -1, 1.2, "Vib%d" % j)
        ob = sc.objet("VibBulle%d" % j, me)
        ta = float(a["t"])
        t_dep = ta - vol
        cible = Vector((X + 0.10 * (j % 2 * 2 - 1) * 0.5, Y + 0.05, pile0 + j * float(d.get("ecart", 0.36))))

        def pos(t, ta=ta, t_dep=t_dep, cible=cible, j=j):
            if t >= ta:
                return cible + Vector((0, 0, 0.012 * math.sin(2 * t + j)))
            P0 = sc.tel(de, t_dep)
            u = C.ease(max(0.0, (t - t_dep) / vol), "quad_out")
            C1 = P0.lerp(cible, 0.5) + Vector((0, 0, 0.9))
            a_ = 1 - u
            return P0 * a_ * a_ + C1 * 2 * a_ * u + cible * u * u

        def ech(t, ta=ta, t_dep=t_dep):
            if t < t_dep:
                return 0.0
            e = 0.15 + 0.85 * C.ease(min(1.0, (t - t_dep) / (vol * 0.6)), "back_out")
            u = t - ta
            if 0 <= u < 0.3:
                e *= 1 + 0.2 * math.exp(-u / 0.08)
            return e
        sc.ajouter(ob, pos, None, ech, groupe="vibreur_bulles", ancre="vib%d" % j, face=True)


def orage(sc, d):
    if not d:
        return
    ctx = sc.ctx
    Pc = Vector(d.get("position", [0, 0.4, 2.0]))
    R = float(d.get("rayon", 0.7))
    t0 = float(d.get("debut", 0.0))
    rng = random.Random(21)
    m_n = SP.mat_mat("Nuage", C.couleur(d.get("couleur", "#4A4560")), rugosite=0.9, speculaire=0.1)
    # flash : émission du nuage pilotée
    bsdf = next(n for n in m_n.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Emission Color"].default_value = C.couleur("#E9E2FF")
    em = bsdf.inputs["Emission Strength"]
    racine = sc.objet("Orage")
    bm = bmesh.new()
    boules = [(0, 0, 0, 1.0), (-0.55, 0.05, -0.05, 0.75), (0.55, -0.05, -0.04, 0.8), (-0.25, 0.1, 0.22, 0.75),
              (0.28, 0.12, 0.2, 0.7), (-0.85, 0.0, -0.12, 0.5), (0.85, 0.05, -0.1, 0.55), (0.0, -0.22, -0.1, 0.7),
              (0.05, 0.25, 0.08, 0.7)]
    for (x, y, z, r) in boules:
        SP.bm_ico(bm, (r * R * 0.52, r * R * 0.45, r * R * 0.40), (x * R, y * R, z * R), subdiv=1,
                  rotation=Euler((rng.uniform(0, 1), rng.uniform(0, 1), rng.uniform(0, 1))))
    me = bpy.data.meshes.new("NuageM")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m_n)
    nuage = sc.objet("NuageCorps", me, parent=racine)
    t_fin = float(d.get("fin", 1e9))

    def pos(t):
        return Pc + Vector((0.05 * math.sin(1.1 * t), 0.0, 0.04 * math.sin(1.7 * t)))

    def rot(t):
        return Euler((0.0, 0.0, 0.15 * math.sin(0.6 * t)), "XYZ").to_quaternion()

    def ech(t):
        if t < t0:
            return 0.0
        e = C.ease(min(1.0, (t - t0) / 0.35), "back_out")
        return e * (1 + 0.04 * math.sin(2 * math.pi * (t - t0) / 0.573))
    sc.ajouter(racine, pos, rot, ech, groupe="orage", ancre="orage")
    eclairs = [float(t) for t in d.get("eclairs", [])]

    def flash(t):
        f = 0.0
        for te in eclairs:
            u = t - te
            if 0 <= u < 0.3:
                f = max(f, math.exp(-u / 0.06) + 0.6 * math.exp(-max(0.0, u - 0.1) / 0.04) * (u > 0.1))
        return f
    C.cles_par_image(em, "default_value", [3.5 * flash(t) for t in sc.temps], sc.f_debut)
    lum = C.lumiere("OrageFlash", "POINT", tuple(Pc + Vector((0, -0.6, -0.3))), None, energie=0.0,
                    couleur_=C.couleur("#EDE6FF"), taille=0.6, ombre=True, specular=0.3)
    C.cles_par_image(lum.data, "energy", [2600.0 * flash(t) for t in sc.temps], sc.f_debut)
    # éclairs : zigzag lumineux visible quelques images
    m_e = C.mat_emission("Eclair", C.couleur("#FFF4B8"), 28.0)
    cz = float(d.get("cible_z", 0.9))
    for j, te in enumerate(eclairs):
        x0 = Pc.x + rng.uniform(-0.3, 0.3)
        pts = [Vector((x0, Pc.y - 0.25, Pc.z - R * 0.3))]
        n = 6
        for s in range(1, n + 1):
            z = Pc.z - R * 0.3 - (Pc.z - R * 0.3 - cz) * s / n
            pts.append(Vector((x0 + rng.uniform(-0.16, 0.16), Pc.y - 0.25 + rng.uniform(-0.05, 0.05), z)))
        ob = C._courbe_poly("Eclair%d" % j, pts, 0.014, m_e)
        branche = [pts[2], pts[2] + Vector((rng.choice((-1, 1)) * 0.22, 0, -0.18)),
                   pts[2] + Vector((rng.choice((-1, 1)) * 0.3, 0, -0.36))]
        ob2 = C._courbe_poly("EclairB%d" % j, branche, 0.009, m_e)
        f0 = ctx.f(te)
        for o in (ob, ob2):
            C.anim(o, "hide_render", [(1, True, "constant"), (f0, False, "constant"), (f0 + 3, True, "constant"),
                                      (f0 + 4, False, "constant"), (f0 + 5, True, "constant")])
            C.anim(o, "hide_viewport", [(1, True, "constant"), (f0, False, "constant"), (f0 + 5, True, "constant")])
    # pluie
    pl = d.get("pluie")
    if pl:
        p0, p1 = float(pl[0]), float(pl[1])
        m_p = SP.mat_mat("Pluie", C.couleur("#9DB4DE"), rugosite=0.2, emission=0.5)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.006, radius2=0.006, depth=0.16)
        me_p = bpy.data.meshes.new("Goutte")
        bm.to_mesh(me_p)
        bm.free()
        me_p.materials.append(m_p)
        for k in range(int(d.get("gouttes", 70))):
            g = sc.objet("Goutte%d" % k, me_p)
            C.visible_partout(g, ombre=False, reflets=True)
            a = rng.uniform(0, 2 * math.pi)
            r = R * 0.95 * math.sqrt(rng.random())
            gx, gy = Pc.x + r * math.cos(a), Pc.y + 0.55 * r * math.sin(a)
            ph = rng.uniform(0, 1)
            ztop = Pc.z - R * 0.25
            locs, scs = [], []
            for t in sc.temps:
                cyc = ((t * 4.2 / max(0.5, ztop)) + ph) % 1.0
                locs.append(Vector((gx, gy, ztop - ztop * cyc)))
                e = 1.0 if p0 <= t <= p1 else 0.0
                scs.append(Vector((max(1e-4, e),) * 3))
            C.cles_par_image(g, "location", locs, sc.f_debut)
            C.cles_par_image(g, "scale", scs, sc.f_debut)


def lumieres(sc, cles):
    if not cles:
        return
    ks = sorted([(float(c[0]), float(c[1]), c[2] if len(c) > 2 else "sine_inout") for c in cles])

    def fac(t):
        if t <= ks[0][0]:
            return ks[0][1]
        for a, b in zip(ks, ks[1:]):
            if t <= b[0]:
                return a[1] + (b[1] - a[1]) * C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), a[2])
        return ks[-1][1]
    for nom in ("Plafond", "Cle", "Remplissage", "ContreRose", "ContreTeal"):
        ob = bpy.data.objects.get(nom)
        if ob is None or ob.type != "LIGHT":
            continue
        e0 = ob.data.energy
        C.cles_par_image(ob.data, "energy", [e0 * fac(t) for t in sc.temps], sc.f_debut)
    w = sc.ctx.scene.world
    if w and w.node_tree:
        bg = next((n for n in w.node_tree.nodes if n.type == "BACKGROUND"), None)
        if bg:
            s0 = bg.inputs["Strength"].default_value
            C.cles_par_image(bg.inputs["Strength"], "default_value", [s0 * (0.35 + 0.65 * fac(t)) for t in sc.temps],
                             sc.f_debut)
    cyc = bpy.data.materials.get("Cyclorama")
    if cyc:
        b = next((n for n in cyc.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        lien = b.inputs["Emission Strength"].links[0] if b and b.inputs["Emission Strength"].links else None
        if lien:
            # on intercale un multiplicateur animé sur la lueur du mur
            nt = cyc.node_tree
            mul = nt.nodes.new("ShaderNodeMath")
            mul.operation = "MULTIPLY"
            nt.links.new(lien.from_socket, mul.inputs[0])
            nt.links.new(mul.outputs[0], b.inputs["Emission Strength"])
            C.cles_par_image(mul.inputs[1], "default_value", [fac(t) for t in sc.temps], sc.f_debut)


def aspiration(sc, d):
    if not d:
        return
    tp = sc.ctx.p.get("telephone") or {}
    X, Y = tp.get("position", [0, 0])
    zt = float(tp.get("hauteur", 1.55))
    cible = Vector((X, Y, zt))
    groupes = set(d.get("groupes", []))
    t0, t1 = float(d["t0"]), float(d["t1"])
    D = float(d.get("duree", 0.75))
    liste = [e for e in sc.entrees if e["groupe"] in groupes]
    # les plus proches partent d'abord
    liste.sort(key=lambda e: (e["pos"](t0) - cible).length)
    n = max(1, len(liste) - 1)
    for r, e in enumerate(liste):
        ts = t0 + (t1 - t0 - D) * r / n
        pos0, ech0 = e["pos"], e["ech"]
        P0 = pos0(ts)
        v = P0 - cible
        r0 = math.hypot(v.x, v.y)
        th0 = math.atan2(v.y, v.x)
        z0 = P0.z
        sens = 1 if r % 2 == 0 else 1

        def pos(t, pos0=pos0, ts=ts, r0=r0, th0=th0, z0=z0, sens=sens):
            if t <= ts:
                return pos0(t)
            u = min(1.0, (t - ts) / D)
            k = C.ease(u, "quad_in")
            rr = r0 * (1 - k) ** 1.1
            th = th0 + sens * 2 * math.pi * 1.1 * k
            return Vector((cible.x + rr * math.cos(th), cible.y + rr * math.sin(th) - 0.15 * k,
                           z0 + (cible.z - z0) * C.ease(u, "sine_inout")))

        def ech(t, ech0=ech0, ts=ts):
            e0 = ech0(min(t, ts)) if ech0 else 1.0
            if t <= ts:
                return ech0(t) if ech0 else 1.0
            u = min(1.0, (t - ts) / D)
            f = (1 - C.ease(u, "quad_in")) ** 0.8
            if hasattr(e0, "__len__"):
                return Vector(e0) * f
            return e0 * f
        e["pos"], e["ech"] = pos, ech


def ecrire_ancres(sc):
    out = {"fps": sc.fps, "largeur": sc.LARG, "hauteur": sc.HAUT, "images": sc.ctx.n, "objets": {}}
    for nom, e in sc.ancres.items():
        pts = []
        for k in range(2, sc.ctx.n + 2):
            sc.proj.regler(*sc.cams[k])
            if e["scs"][k].x < 0.05:
                pts.append(None)
                continue
            q = sc.proj(e["locs"][k])
            pts.append([round(q[0], 1), round(q[1], 1)] if q else None)
        out["objets"][nom] = pts
    C.ecrire_annexe(sc.ctx, "accessoires.json", out)


def construire(ctx):
    p = ctx.p
    SP.construire(ctx)
    sc = Scene(ctx)
    gradins(sc, p.get("gradins"))
    textes3d(sc, p.get("textes3d"))
    bulles_tete(sc, p.get("bulles_tete"))
    bulle_feu(sc, p.get("bulle_feu"))
    tour(sc, p.get("tour"))
    vibreur(sc, p.get("vibreur"))
    orage(sc, p.get("orage"))
    aspiration(sc, p.get("aspiration_accessoires"))
    sc.cuire()
    lumieres(sc, p.get("lumieres"))
    ecrire_ancres(sc)


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
