"""Gabarit scenes_tripo : mises en situation avec les personnages Tripo riggés
(FBX, squelette Mixamo complet), pour les pubs d’applis.

Ce qui s'ajoute à personnages_tripo :
- des bras en IK : chaque main suit une cible (position du poignet + orientation
  de la main donnée par la direction des doigts et la normale de la paume, dans
  le repère du personnage) ; le coude suit une cible de pôle ;
- des accessoires tenus en main (téléphone avec écran image ou vidéo, verre de
  vin, bouteille) collés à la main, doigts refermés autour ;
- une bibliothèque de poses jouées sur une ligne de temps (`actions`) avec
  fondus entre poses ;
- des décors : « soiree » (salon chaleureux, guirlande floue, table, bouteilles,
  verres) et « magasin » (caviste : murs de bouteilles) ;
- une bouteille de Bordeaux modélisée (verre sombre, réfraction, capsule,
  étiquette en image) et un verre à vin ;
- des cartes volantes (plans texturés PNG) qui volent vers un point, vers le
  corps d'un personnage ou entrent dans l'écran d'un téléphone ;
- une caméra par clés sphériques (az, el, d, cible, lentille, ease) ;
- les positions à l'écran (pixels) des points utiles, image par image
  (`<nom>_ancres.json`) pour poser des éléments HyperFrames dessus.

Repère : Z vertical ; un personnage regarde -Y (vers la caméra à az 0) ; sa
gauche est +X. Tous les temps du JSON sont en secondes du plan.

v2 (15/10/2026) : capture de mouvement Mixamo au lieu des poses à la main.
- `animations` dans un personnage remplace `actions` (pas d'IK) : liste d'extraits
  {t, anim, de, a, vitesse, fondu, boucle: fige|boucle|aller-retour, tourne, bassin,
   corrections: {os: [rx, ry, rz]}, chaines: {os: [rx, ry, rz]}, doigts: {d|g: {anim, image, force}}}
  `de` / `a` = images de la capture (30 i/s) ; l'extrait commence à `t` (secondes du plan) ;
  `fondu` = fondu enchaîné (s) depuis l'extrait précédent (qui continue de jouer pendant le
  fondu) ; `corrections` tourne un os seul (ses enfants gardent leur direction), `chaines`
  tourne l'os et tout ce qui en dépend (le bras entier pivote à l'épaule) ; angles en degrés
  autour des axes du personnage (X = sa gauche, Y = son dos, Z = haut). `corrections` et
  `chaines` existent aussi au niveau du personnage (s'appliquent à tous les extraits).
  `doigts` remplace la pose des doigts d'une main par celle d'une autre capture (prise).
- les accessoires d'un personnage animé sont enfants de l'os de la main
  (mixamorig:RightHand / LeftHand) : ils suivent la main sans jamais glisser.
- `cartes_face_camera` (ou `face_camera` par carte) : la carte reste parallèle à l'image
  pendant tout le vol et après (aucune carte de profil), `inclinaison` = angle dans le plan
  de l'image à l'arrivée, `tours` = tours dans le plan de l'image pendant le vol.
"""

import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commun as C  # noqa: E402
import mixamo as M  # noqa: E402
import personnages_tripo as PT  # noqa: E402
import vin3d as V  # noqa: E402

DEFAUTS = {
    "duree": 4.0,
    "decor": "soiree",
    "personnages": [],
    "camera": [{"t": 0, "az": 0, "el": 6, "d": 2.2, "cible": [0, 0, 0.6], "lentille": 40}],
    "flou": 2.8,
    "objets": [],
    "cartes": [],
    "lettres": [],
    "vue": "AgX",
    "look": "AgX - Medium High Contrast",
    "exposition": 0.0,
    "echantillons": 32,
    "bloom": 0.25,
    "seuil_bloom": 1.2,
    "vignette": 0.18,
    "graine": 5,
    "ancres": [],
    "plage": None,
    "eclairs": [],
}

# --------------------------------------------------------------------------
# Personnages : chargement, IK, poses
# --------------------------------------------------------------------------

DOIGTS = ("Index", "Middle", "Ring", "Pinky")


def norm(v):
    v = Vector(v)
    return v.normalized() if v.length > 1e-9 else Vector((0, 0, 1))


class Perso:
    """Un personnage riggé dans le repère de sa racine (position, rotation Z)."""

    def __init__(self, ctx, spec):
        self.spec = spec
        self.id = spec["id"]
        self.arm, self.meshes = PT.charger(ctx, spec["fbx"])
        self.racine = C.vide("Racine_" + self.id, (spec.get("position", [0, 0])[0],
                                                   spec.get("position", [0, 0])[1], 0))
        self.racine.rotation_euler.z = math.radians(float(spec.get("tourne", 0.0)))
        self.arm.parent = self.racine
        bpy.context.view_layer.update()
        zs = [(m.matrix_world @ Vector(c)).z for m in self.meshes for c in m.bound_box]
        self.arm.location.z -= min(zs)
        self.h = max(zs) - min(zs)
        for m in self.meshes:
            for mat in m.data.materials:
                self._adoucir(mat)
        bpy.context.view_layer.update()
        self.os = {b.name.replace("mixamorig:", ""): b for b in self.arm.data.bones}
        # repos des mains (dans le repère de l'armature = repère de la racine)
        self.repos = {}
        for cote, nom in (("d", "Right"), ("g", "Left")):
            b = self.os[nom + "Hand"]
            ml = b.matrix_local
            dir_ = (ml.to_3x3() @ Vector((0, 1, 0))).normalized()
            idx = self.os[nom + "HandIndex1"].head_local
            pky = self.os[nom + "HandPinky1"].head_local
            jointures = (pky - idx).normalized()
            paume = dir_.cross(jointures).normalized()
            if cote == "g":
                paume = -paume
            self.repos[cote] = {"rot": ml.to_3x3().normalized(), "pos": Vector(b.head_local),
                                "dir": dir_, "paume": paume, "jointures": jointures,
                                "epaule": Vector(self.os[nom + "Arm"].head_local)}
        self.cibles = {}
        self.poles = {}
        self.accessoires = {}
        self.rot_os = {}
        self.mixamo = bool(spec.get("animations"))
        if self.mixamo:
            self.anim = AnimMixamo(self)
            return
        for cote, nom in (("d", "Right"), ("g", "Left")):
            cib = C.vide("Main%s_%s" % (cote.upper(), self.id), parent=self.racine)
            cib.rotation_mode = "QUATERNION"
            pole = C.vide("Coude%s_%s" % (cote.upper(), self.id), parent=self.racine)
            self.cibles[cote], self.poles[cote] = cib, pole
            pb = self.arm.pose.bones["mixamorig:" + nom + "ForeArm"]
            ik = pb.constraints.new("IK")
            ik.target = cib
            ik.pole_target = pole
            ik.pole_angle = math.radians(float(spec.get("angle_pole", -90.0)))
            ik.chain_count = 2
            ik.use_tail = True
            ik.use_stretch = False
            ph = self.arm.pose.bones["mixamorig:" + nom + "Hand"]
            cr = ph.constraints.new("COPY_ROTATION")
            cr.target = cib
            cr.target_space = "WORLD"
            cr.owner_space = "WORLD"
        self.accessoires = {}

    @staticmethod
    def _adoucir(mat):
        """Peau et tissus Tripo : un peu moins brillants, sans métal."""
        if not mat.use_nodes:
            return
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                n.inputs["Metallic"].default_value = 0.0
                if not n.inputs["Roughness"].is_linked:
                    n.inputs["Roughness"].default_value = max(0.55, n.inputs["Roughness"].default_value)
                n.inputs["Specular IOR Level"].default_value = 0.35

    # -- orientation d'une main ------------------------------------------------
    def rot_main(self, cote, doigts, paume):
        """Rotation (repère racine) de l'os de la main pour que les doigts pointent
        vers `doigts` et que la paume regarde `paume`."""
        r = self.repos[cote]
        d1 = norm(doigts)
        p1 = norm(paume)
        p1 = (p1 - d1 * p1.dot(d1)).normalized()
        a0 = Matrix((r["dir"], r["paume"], r["dir"].cross(r["paume"]))).transposed()
        a1 = Matrix((d1, p1, d1.cross(p1))).transposed()
        delta = a1 @ a0.inverted()
        return delta @ r["rot"]

    def appliquer(self, pose, fr):
        """pose = dict calculé par `etat()` ; pose les clés de l'image fr."""
        self.racine.rotation_euler.z = math.radians(float(self.spec.get("tourne", 0.0)) + pose.get("tourne", 0.0))
        self.racine.keyframe_insert("rotation_euler", frame=fr, index=2)
        PT.poser(self.arm, pose["corps"])
        for pb in self.arm.pose.bones:
            pb.keyframe_insert("rotation_quaternion", frame=fr)
        for cote in ("d", "g"):
            m = pose["mains"][cote]
            cib = self.cibles[cote]
            cib.location = Vector(m["pos"])
            q = self.rot_main(cote, m["doigts"], m["paume"]).to_quaternion()
            if cib.rotation_quaternion.dot(q) < 0:
                q = -q
            cib.rotation_quaternion = q
            cib.keyframe_insert("location", frame=fr)
            cib.keyframe_insert("rotation_quaternion", frame=fr)
            pole = self.poles[cote]
            pole.location = Vector(pose["coudes"][cote])
            pole.keyframe_insert("location", frame=fr)

    # -- capture Mixamo : clés posées en bloc ------------------------------------
    def appliquer_mixamo(self, images):
        """Pose une clé par image (liste d'images consécutives) sur tous les os, le bassin et
        la rotation de la racine, d'après la ligne de temps `animations`."""
        images = sorted(images)
        fps = 30.0
        par_os, bassin, tourne = {}, [], []
        for fr in images:
            q, loc, tr = self.anim.etat((fr - 1) / fps)
            for n, v in q.items():
                par_os.setdefault(n, []).append(v)
            bassin.append(loc if loc is not None else Vector((0, 0, 0)))
            tourne.append(math.radians(float(self.spec.get("tourne", 0.0)) + tr))
        f0 = images[0]
        for pb in self.arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
        for n, qs in par_os.items():
            pb = self.arm.pose.bones[n]
            C.cles_par_image(pb, "rotation_quaternion", [tuple(q) for q in C.quaternions_continus(qs)], f0)
        racine = self.arm.pose.bones[self.anim.racine]
        C.cles_par_image(racine, "location", [tuple(v) for v in bassin], f0)
        C.cles_par_image(self.racine, "rotation_euler", [(0.0, 0.0, a) for a in tourne], f0)

    # -- accessoire collé à une main ---------------------------------------------
    def tenir(self, objet, cote, centre, ecran, haut):
        if self.mixamo:
            return self.tenir_os(objet, cote, centre, ecran, haut)
        """Colle `objet` (racine construite face -Y, haut +Z) à la cible de la main :
        centre / ecran / haut sont donnés dans le repère de la MAIN AU REPOS
        (doigts = r['dir'], paume = r['paume'], jointures = r['jointures']) :
        centre = (le long des doigts, vers la paume, le long des jointures)."""
        r = self.repos[cote]
        base = (r["dir"], r["paume"], r["jointures"])
        def vers(v):
            return base[0] * v[0] + base[1] * v[1] + base[2] * v[2]
        pos = r["pos"] + vers(centre)
        n = norm(vers(ecran))
        u = norm(vers(haut))
        u = (u - n * u.dot(n)).normalized()
        x = u.cross(n)
        rot = Matrix((x, -n, u)).transposed()
        monde_repos = Matrix.Translation(pos) @ rot.to_4x4()
        cible_repos = Matrix.Translation(r["pos"]) @ r["rot"].to_4x4()
        objet.parent = self.cibles[cote]
        objet.matrix_parent_inverse = Matrix.Identity(4)
        echelle = objet.scale.copy()
        objet.matrix_basis = cible_repos.inverted() @ monde_repos
        objet.scale = echelle

    def tenir_os(self, objet, cote, centre, ecran, haut):
        """Même convention que `tenir` (repère de la main au repos : le long des doigts, vers
        la paume, le long des jointures), mais l'objet devient enfant de l'OS de la main
        (parent_type BONE) : il suit exactement la capture de mouvement."""
        r = self.repos[cote]
        base = (r["dir"], r["paume"], r["jointures"])

        def vers(v):
            return base[0] * v[0] + base[1] * v[1] + base[2] * v[2]
        pos = r["pos"] + vers(centre)
        n = norm(vers(ecran))
        u = norm(vers(haut))
        u = (u - n * u.dot(n)).normalized()
        x = u.cross(n)
        rot = Matrix((x, -n, u)).transposed()
        voulu = Matrix.Translation(pos) @ rot.to_4x4()          # repère de l'armature, pose de repos
        nom_os = "mixamorig:" + ("Right" if cote == "d" else "Left") + "Hand"
        b = self.arm.data.bones[nom_os]
        self._coller_os(objet, nom_os, b.matrix_local, voulu)

    def _coller_os(self, objet, nom_os, mat_os, voulu):
        """Rend `objet` enfant de l'os `nom_os` ; `voulu` = sa matrice (repère de l'armature) quand
        l'os a la matrice `mat_os` (repère de l'armature)."""
        b = self.arm.data.bones[nom_os]
        echelle = objet.scale.copy()
        objet.parent = self.arm
        objet.parent_type = "BONE"
        objet.parent_bone = nom_os
        objet.matrix_parent_inverse = Matrix.Identity(4)
        # enfant d'os : monde = armature @ os(pose) @ Translation(0, longueur, 0) @ base
        objet.matrix_basis = (mat_os @ Matrix.Translation((0, b.length, 0))).inverted() @ voulu
        objet.scale = echelle
        self.rot_os[objet.name] = objet.matrix_basis.to_3x3().normalized()

    def main_pose(self, cote):
        """Repère de la main dans la pose courante (repère de l'armature) : centre de la paume,
        doigts, paume (normale sortante), jointures (index -> auriculaire)."""
        nom = "Right" if cote == "d" else "Left"
        pb = self.arm.pose.bones["mixamorig:" + nom + "Hand"]
        m = pb.matrix
        d = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
        idx = self.arm.pose.bones["mixamorig:" + nom + "HandIndex1"].head
        pky = self.arm.pose.bones["mixamorig:" + nom + "HandPinky1"].head
        j = (pky - idx).normalized()
        p = d.cross(j).normalized()
        if cote == "g":
            p = -p
        centre = (pb.head + (idx + pky) / 2) / 2
        return {"pb": pb, "m": m.copy(), "centre": centre, "d": d, "p": p, "j": j}

    @staticmethod
    def _axe_main(mn, v):
        """Vecteur du repère du personnage, ou axe de la main : "doigts", "paume", "jointures"
        (index -> auriculaire), précédé de "-" pour l'opposé."""
        if isinstance(v, str):
            sg = -1.0 if v.startswith("-") else 1.0
            return (mn[{"doigts": "d", "paume": "p", "jointures": "j"}[v.lstrip("-")]] * sg).normalized()
        return norm(v)

    def tenir_prise(self, objet, cote, prise):
        """Cale un accessoire sur la pose réelle de la capture à l'instant prise['t'] :
        centre = paume de la main qui tient (`centre`: "main") ou milieu des deux paumes
        ("mains"), + `decal` (repère du personnage) + `decal_main` (repère de la main :
        doigts, paume, jointures) ; face avant (écran, étiquette) tournée vers `ecran_vers`
        ("yeux" ou un vecteur du repère du personnage), haut de l'objet vers `haut`. L'objet est
        ensuite collé à l'os de la main : il suit la capture image par image."""
        t = float(prise.get("t", 0.0))
        q, loc, _ = self.anim.etat(t)
        pbs = self.arm.pose.bones
        sauve = {pb.name: (pb.rotation_mode, pb.rotation_quaternion.copy(), pb.location.copy()) for pb in pbs}
        for pb in pbs:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = q.get(pb.name, Quaternion())
        if loc is not None:
            pbs[self.anim.racine].location = loc
        bpy.context.view_layer.update()
        mn = self.main_pose(cote)
        if prise.get("centre", "main") == "mains":
            autre = self.main_pose("g" if cote == "d" else "d")
            centre = (mn["centre"] + autre["centre"]) / 2
            print("PRISE_MAINS tient=%s paume=%s autre=%s paume_autre=%s ecart=%.3f" % (
                tuple(round(v, 3) for v in mn["centre"]), tuple(round(v, 2) for v in mn["p"]),
                tuple(round(v, 3) for v in autre["centre"]), tuple(round(v, 2) for v in autre["p"]),
                (mn["centre"] - autre["centre"]).length))
        else:
            centre = mn["centre"].copy()
        dm = prise.get("decal_main", (0, 0, 0))
        centre += mn["d"] * dm[0] + mn["p"] * dm[1] + mn["j"] * dm[2]
        centre += Vector(prise.get("decal", (0, 0, 0)))
        ev = prise.get("ecran_vers", "yeux")
        if ev == "yeux":
            ph = pbs["mixamorig:Head"]
            b = ph.bone
            delta = ph.matrix.to_3x3() @ b.matrix_local.to_3x3().inverted()
            yeux = ph.head + delta @ Vector(prise.get("yeux", (0.0, -0.06, 0.075)))
            n = (yeux - centre).normalized()
        else:
            n = self._axe_main(mn, ev)
        u = self._axe_main(mn, prise.get("haut", (0, -1, 1)))
        u = (u - n * u.dot(n)).normalized()
        incl = float(prise.get("roulis", 0.0))
        if incl:
            u = (Quaternion(n, math.radians(incl)) @ u).normalized()
        x = u.cross(n)
        rot = Matrix((x, -n, u)).transposed()
        # `point_objet` : point de l'objet (repère local, à l'échelle de l'objet) qui vient au centre de
        # la prise (ex. la tige d'un verre, le col d'une bouteille)
        po = Vector(prise.get("point_objet", (0, 0, 0)))
        po = Vector((po.x * objet.scale.x, po.y * objet.scale.y, po.z * objet.scale.z))
        voulu = Matrix.Translation(centre - rot @ po) @ rot.to_4x4()
        self._coller_os(objet, mn["pb"].name, mn["m"], voulu)
        nomc = "Right" if cote == "d" else "Left"
        k1 = pbs["mixamorig:%sHandIndex1" % nomc].head
        k3 = pbs["mixamorig:%sHandIndex3" % nomc].tail
        print("PRISE %s %s t=%.2f centre=%s ecran=%s paume=%s doigts=%s courbure_index=%.2f" % (
            self.id, objet.name, t, tuple(round(v, 3) for v in centre), tuple(round(v, 2) for v in n),
            tuple(round(v, 2) for v in mn["p"]), tuple(round(v, 2) for v in mn["d"]), (k3 - k1).normalized().dot(mn["p"])))
        for pb in pbs:
            mode, rq, lo = sauve[pb.name]
            pb.rotation_quaternion = rq
            pb.location = lo
            pb.rotation_mode = mode
        bpy.context.view_layer.update()


# --- poses -----------------------------------------------------------------
# Une pose est une fonction (perso, t) -> dict partiel :
#   corps : {os: (rx, ry, rz)} en degrés (axes du monde au repos portés par le parent)
#   mains : {"d"|"g": {pos, doigts, paume}} dans le repère du personnage
#   coudes : {"d"|"g": position du pôle}
#   serre : {"d"|"g": 0..1} fermeture des doigts ; pouce : {"d"|"g": 0..1}

def _bras_bas(p, cote, t=0.0, ecart=0.0):
    """Bras le long du corps, presque tendu (poignet sous l'épaule, un peu dehors)."""
    r = p.repos[cote]
    sg = -1 if cote == "d" else 1
    e = r["epaule"]
    pos = e + Vector((sg * (0.042 + ecart), -0.012 + 0.004 * math.sin(t * 1.7 + sg), -0.256))
    return {"pos": pos, "doigts": Vector((sg * 0.10, -0.08, -1)), "paume": Vector((-sg, 0.2, 0))}


def _coude(p, cote, dx=0.06, dy=0.25, dz=-0.13):
    """Pôle du coude : par défaut derrière et un peu dehors (coude qui plie vers l'arrière)."""
    sg = -1 if cote == "d" else 1
    e = p.repos[cote]["epaule"]
    return e + Vector((sg * dx, dy, dz))


def _base(p, t, resp=3.4, amp=1.0):
    s = math.sin
    r = 2 * math.pi
    b = s(t * r / resp)
    return {
        "Spine": (0.6 * amp * b, 0, 0),
        "Spine1": (0.8 * amp * b, 0, 0),
        "Spine2": (0.6 * amp * b, 0.4 * s(t * 0.9), 0),
        "Hips": (0, 1.2 * s(t * 0.7), 1.5 * s(t * 0.45)),
        "LeftShoulder": (0, 0, 0), "RightShoulder": (0, 0, 0),
    }


def pose_debout(p, t, o):
    c = _base(p, t)
    c["Head"] = (1.5 * math.sin(t * 1.1), 0, 4 * math.sin(t * 0.6))
    return {"corps": c, "mains": {"d": _bras_bas(p, "d", t), "g": _bras_bas(p, "g", t)},
            "coudes": {"d": _coude(p, "d"), "g": _coude(p, "g")}, "serre": {"d": 0.25, "g": 0.25},
            "pouce": {"d": 0.2, "g": 0.2}}


def _tel_devant(p, t, haut=0.60, avance=0.14, cote="d", lateral=0.03, incline=55.0):
    """Main qui tient le téléphone devant la poitrine, écran vers le visage."""
    sg = -1 if cote == "d" else 1
    pos = Vector((sg * lateral, -avance, haut))
    a = math.radians(incline)
    # paume vers le haut et vers le visage ; doigts vers le côté opposé
    paume = Vector((0, math.sin(a) * 0.9, math.cos(a)))
    doigts = Vector((-sg * 1.0, -0.35, 0.15))
    return {"pos": pos, "doigts": doigts, "paume": paume}


def pose_tape(p, t, o):
    """Tape frénétiquement sur son téléphone, tête baissée, nerveux."""
    s = math.sin
    c = _base(p, t, resp=1.8, amp=1.6)
    vite = o.get("vitesse", 1.0)
    c["Spine2"] = (6, 0, 3 * s(t * 2.3))
    c["Neck"] = (12, 0, 6 * math.tanh(2 * s(t * 2.1 * vite)))
    c["Head"] = (16 + 2 * s(t * 9 * vite), 2 * s(t * 3.7), 8 * math.tanh(2 * s(t * 1.7 * vite)))
    md = _tel_devant(p, t, haut=0.585 + 0.004 * s(t * 11 * vite), cote="d", lateral=0.025)
    mg = {"pos": Vector((0.055, -0.13, 0.565 + 0.006 * s(t * 13 * vite + 1))),
          "doigts": Vector((-1.0, -0.4, 0.25)), "paume": Vector((0.1, 0.55, 0.8))}
    return {"corps": c, "mains": {"d": md, "g": mg},
            "coudes": {"d": _coude(p, "d", 0.12, 0.12, -0.28), "g": _coude(p, "g", 0.12, 0.12, -0.28)},
            "serre": {"d": 0.62, "g": 0.35}, "pouce": {"d": 0.4 + 0.35 * (0.5 + 0.5 * s(t * 17 * vite)),
                                                     "g": 0.4 + 0.35 * (0.5 + 0.5 * s(t * 15 * vite + 2))}}


def pose_scrolle(p, t, o):
    """Fait défiler sa galerie : une main, pouce qui balaie, tête penchée vers l'écran."""
    s = math.sin
    vite = o.get("vitesse", 1.0)
    c = _base(p, t, resp=2.0, amp=1.3)
    c["Spine2"] = (5, 0, 2 * s(t * 1.9))
    c["Neck"] = (10, 0, 0)
    c["Head"] = (14 + 1.5 * s(t * 7), 3 * s(t * 1.3), 4 * s(t * 0.9))
    md = _tel_devant(p, t, haut=float(o.get("haut", 0.655)), avance=float(o.get("avance", 0.17)), cote="d",
                     lateral=0.02, incline=float(o.get("incline", 40)))
    mg = _bras_bas(p, "g", t)
    balaye = 0.5 + 0.5 * s(t * 2 * math.pi * 3.2 * vite)
    return {"corps": c, "mains": {"d": md, "g": mg},
            "coudes": {"d": _coude(p, "d", 0.12, 0.10, -0.28), "g": _coude(p, "g")},
            "serre": {"d": 0.62, "g": 0.25}, "pouce": {"d": 0.25 + 0.6 * balaye, "g": 0.2}}


def pose_hausse(p, t, o):
    """« Rien. » : haussement d'épaules, mains ouvertes paumes vers le ciel."""
    c = _base(p, t, resp=2.0, amp=1.0)
    c["LeftShoulder"] = (0, -12, 0)
    c["RightShoulder"] = (0, 12, 0)
    c["Neck"] = (4, 0, 0)
    c["Head"] = (6, 8, -4)
    md = {"pos": Vector((-0.24, -0.10, 0.52)), "doigts": Vector((-0.6, -0.8, 0.05)),
          "paume": Vector((0, 0, 1))}
    mg = {"pos": Vector((0.24, -0.10, 0.52)), "doigts": Vector((0.6, -0.8, 0.05)),
          "paume": Vector((0, 0, 1))}
    return {"corps": c, "mains": {"d": md, "g": mg},
            "coudes": {"d": _coude(p, "d", 0.30, 0.15, -0.15), "g": _coude(p, "g", 0.30, 0.15, -0.15)},
            "serre": {"d": 0.1, "g": 0.1}, "pouce": {"d": 0.0, "g": 0.0}}


def _main_verre(p, t):
    """Main gauche qui tient un verre à pied devant la poitrine."""
    s = math.sin
    return {"pos": Vector((0.11, -0.13, 0.575 + 0.004 * s(t * 1.3))), "doigts": Vector((-0.8, -0.55, 0.0)),
            "paume": Vector((-0.35, 0.9, 0.0))}


def pose_tient(p, t, o):
    """Serein : téléphone dans la main droite devant le ventre (ou levé pour le
    regarder si `regarde`), verre dans la main gauche, regarde la caméra."""
    s = math.sin
    c = _base(p, t, resp=3.6, amp=1.0)
    regarde = bool(o.get("regarde", False))
    if regarde:
        c["Neck"] = (8, 0, 0)
        c["Head"] = (10 + 1.5 * s(t * 1.1), 0, 2 * s(t * 0.7))
        md = _tel_devant(p, t, haut=0.60, avance=0.15, cote="d", lateral=0.035, incline=50)
        coude_d = _coude(p, "d", 0.12, 0.12, -0.27)
    else:
        c["Head"] = (2 * s(t * 0.8), -3, float(o.get("tete", -5)) + 3 * s(t * 0.5))
        c["Neck"] = (0, 0, 0)
        md = _tel_devant(p, t, haut=0.55, avance=0.14, cote="d", lateral=0.06, incline=48)
        coude_d = _coude(p, "d", 0.10, 0.14, -0.26)
    if o.get("verre", True):
        mg = _main_verre(p, t)
        coude_g = _coude(p, "g", 0.12, 0.10, -0.26)
        serre_g = 0.78
    else:
        mg = _bras_bas(p, "g", t)
        coude_g = _coude(p, "g")
        serre_g = 0.25
    return {"corps": c, "mains": {"d": md, "g": mg}, "coudes": {"d": coude_d, "g": coude_g},
            "serre": {"d": 0.62, "g": serre_g}, "pouce": {"d": 0.45, "g": 0.5}}


def pose_photo(p, t, o):
    """Lève le téléphone devant lui, bras presque tendus, écran vers son visage, pour
    photographier ce qui est devant (main droite qui tient, main gauche qui soutient)."""
    s = math.sin
    c = _base(p, t, resp=3.2, amp=0.5)
    c["Spine2"] = (2, 0, 0)
    c["Neck"] = (3, 0, 0)
    c["Head"] = (5, 0, 0)
    haut = float(o.get("haut", 0.72))
    avance = float(o.get("avance", 0.25))
    md = {"pos": Vector((-0.035, -avance, haut)), "doigts": Vector((1.0, -0.15, 0.35)),
          "paume": Vector((0.0, 1.0, 0.12))}
    if o.get("verre", False):
        mg = _main_verre(p, t)
        coude_g, serre_g = _coude(p, "g", 0.12, 0.10, -0.26), 0.78
    else:
        mg = {"pos": Vector((0.05, -avance + 0.02, haut - 0.07)), "doigts": Vector((-0.5, -0.2, 0.85)),
              "paume": Vector((-0.2, 0.9, 0.1))}
        coude_g, serre_g = _coude(p, "g", 0.14, 0.05, -0.26), 0.45
    return {"corps": c, "mains": {"d": md, "g": mg},
            "coudes": {"d": _coude(p, "d", 0.14, 0.05, -0.26), "g": coude_g},
            "serre": {"d": 0.62, "g": serre_g}, "pouce": {"d": 0.45, "g": 0.3}}


def pose_demande(p, t, o):
    """Téléphone levé près de la bouche (il parle à l'appli), l'autre main sur la hanche."""
    s = math.sin
    c = _base(p, t, resp=3.0, amp=0.8)
    c["Head"] = (4 + 2 * s(t * 3.1), 0, 0)
    md = {"pos": Vector((-0.07, -0.15, 0.72)), "doigts": Vector((0.5, -0.3, 0.8)),
          "paume": Vector((0.3, 0.9, -0.1))}
    mg = _bras_bas(p, "g", t)
    return {"corps": c, "mains": {"d": md, "g": mg},
            "coudes": {"d": _coude(p, "d", 0.15, 0.05, -0.25), "g": _coude(p, "g")},
            "serre": {"d": 0.62, "g": 0.25}, "pouce": {"d": 0.45, "g": 0.2}}


def pose_brandit(p, t, o):
    """Présente fièrement une bouteille vers la caméra, à hauteur d'épaule (main droite),
    l'autre poing sur la hanche, menton levé."""
    s = math.sin
    c = _base(p, t, resp=2.6, amp=1.2)
    c["Spine2"] = (-3, 0, -6)
    c["Neck"] = (-3, 0, 0)
    c["Head"] = (-7, -5, -6 + 2 * s(t * 2))
    md = {"pos": Vector((-0.13, -0.24, 0.74 + 0.008 * s(t * 3.5))), "doigts": Vector((0.55, -0.75, 0.1)),
          "paume": Vector((0.8, 0.45, 0.25))}
    mg = {"pos": Vector((0.16, -0.03, 0.47)), "doigts": Vector((-0.4, 0.2, -0.8)),
          "paume": Vector((-0.8, 0.0, 0.3))}
    return {"corps": c, "mains": {"d": md, "g": mg},
            "coudes": {"d": _coude(p, "d", 0.18, 0.08, -0.22), "g": _coude(p, "g", 0.30, 0.0, -0.05)},
            "serre": {"d": 0.8, "g": 0.6}, "pouce": {"d": 0.6, "g": 0.4}}


POSES = {"debout": pose_debout, "tape": pose_tape, "scrolle": pose_scrolle, "hausse": pose_hausse,
         "tient": pose_tient, "photo": pose_photo, "demande": pose_demande, "brandit": pose_brandit}


def _melanger(a, b, s):
    """Mélange de deux poses (s = 0 -> a, 1 -> b)."""
    out = {"corps": {}, "mains": {}, "coudes": {}, "serre": {}, "pouce": {}}
    for nom in set(a["corps"]) | set(b["corps"]):
        va = a["corps"].get(nom, (0, 0, 0))
        vb = b["corps"].get(nom, (0, 0, 0))
        out["corps"][nom] = tuple(va[i] + (vb[i] - va[i]) * s for i in range(3))
    for cote in ("d", "g"):
        ma, mb = a["mains"][cote], b["mains"][cote]
        out["mains"][cote] = {
            "pos": Vector(ma["pos"]).lerp(Vector(mb["pos"]), s),
            "doigts": norm(Vector(norm(ma["doigts"])).lerp(norm(mb["doigts"]), s)),
            "paume": norm(Vector(norm(ma["paume"])).lerp(norm(mb["paume"]), s)),
        }
        out["coudes"][cote] = Vector(a["coudes"][cote]).lerp(Vector(b["coudes"][cote]), s)
        out["serre"][cote] = a["serre"][cote] + (b["serre"][cote] - a["serre"][cote]) * s
        out["pouce"][cote] = a["pouce"][cote] + (b["pouce"][cote] - a["pouce"][cote]) * s
    return out


def _doigts(pose, reglages):
    """Ajoute au dict corps les rotations des doigts (fermeture) et des pouces."""
    for cote, nom, sg in (("d", "Right", -1), ("g", "Left", 1)):
        f = pose["serre"][cote]
        for k, d in enumerate(DOIGTS):
            base = f * (1.0 + 0.08 * k)
            for i, part in ((1, 0.75), (2, 1.0), (3, 0.8)):
                pose["corps"][nom + "Hand" + d + str(i)] = (0, sg * base * 70 * part, 0)
        th = pose["pouce"][cote]
        rp = reglages.get("pouce", {})
        ax = rp.get("axe", [0.0, 0.0, 1.0])
        amp = rp.get("amplitude", 40.0)
        pose["corps"][nom + "HandThumb1"] = tuple(-sg * amp * th * a * 0.5 for a in ax)
        pose["corps"][nom + "HandThumb2"] = (0, sg * 25 * th, 0)
        pose["corps"][nom + "HandThumb3"] = (0, sg * 20 * th, 0)
    return pose


def etat(perso, t):
    """Pose du personnage à l'instant t (fondu entre actions successives)."""
    acts = sorted(perso.spec.get("actions", [{"t": 0, "pose": "debout"}]), key=lambda a: a["t"])
    def calc(a, tt):
        return POSES[a["pose"]](perso, tt, a)
    cour = acts[0]
    prec = None
    for a in acts:
        if a["t"] <= t:
            prec, cour = cour, a
    if cour is acts[0]:
        prec = None
    pose = calc(cour, t)
    pose["tourne"] = float(cour.get("tourne", 0.0))
    if prec is not None:
        fondu = float(cour.get("fondu", 0.3))
        s = (t - cour["t"]) / max(1e-6, fondu)
        if s < 1:
            pa = calc(prec, t)
            e = C.ease(s, cour.get("ease", "sine_inout"))
            pose = _melanger(pa, pose, e)
            pose["tourne"] = float(prec.get("tourne", 0.0)) + (float(cour.get("tourne", 0.0)) -
                                                                float(prec.get("tourne", 0.0))) * e
    return _doigts(pose, perso.spec.get("doigts", {}))


# --------------------------------------------------------------------------
# Capture de mouvement Mixamo : ligne de temps d'extraits, fondus enchaînés
# --------------------------------------------------------------------------

DOIGTS_OS = ("Thumb", "Index", "Middle", "Ring", "Pinky")


def _matrices(d):
    return {n: M.rotation_monde(a) for n, a in (d or {}).items()}


GROUPES_OS = {
    "bras_d": lambda c: c.startswith("Right") and any(k in c for k in ("Shoulder", "Arm", "Hand")),
    "bras_g": lambda c: c.startswith("Left") and any(k in c for k in ("Shoulder", "Arm", "Hand")),
    "main_d": lambda c: c.startswith("RightHand"),
    "main_g": lambda c: c.startswith("LeftHand"),
    "tete": lambda c: c in ("Neck", "Head"),
    "buste": lambda c: c in ("Spine", "Spine1", "Spine2"),
    "jambes": lambda c: any(k in c for k in ("UpLeg", "Leg", "Foot", "Toe")),
}


def groupe_os(spec, noms):
    """Noms complets des os d'un groupe ("bras_d", "tete"...) ou d'une liste de noms courts."""
    if isinstance(spec, str):
        spec = [spec]
    out = []
    for s in spec:
        f = GROUPES_OS.get(s)
        for n in noms:
            c = n.replace("mixamorig:", "")
            if (f and f(c)) or (not f and c == s):
                out.append(n)
    return out


class AnimMixamo:
    """Pose d'un personnage à l'instant t d'après ses extraits de capture (`animations`)."""

    def __init__(self, perso):
        self.p = perso
        spec = perso.spec
        self.clips = sorted(spec["animations"], key=lambda c: float(c["t"]))
        self.tr = {}
        self.corr = spec.get("corrections", {})
        self.chaines = spec.get("chaines", {})
        tr0 = self.transfert(self.clips[0]["anim"])
        self.racine = tr0.racine

    def transfert(self, nom):
        if nom not in self.tr:
            self.tr[nom] = M.Transfert(self.p.arm, nom, repere=self.p.arm.matrix_basis.copy())
        return self.tr[nom]

    def image_source(self, clip, t):
        s = self.transfert(clip["anim"]).s
        de = float(clip.get("de", s.f0))
        a = float(clip.get("a", s.f1))
        x = de + (t - float(clip["t"])) * 30.0 * float(clip.get("vitesse", 1.0))
        lg = a - de
        mode = clip.get("boucle", "fige")
        if x > a and lg > 0:
            if mode == "boucle":
                x = de + (x - de) % lg
            elif mode == "aller-retour":
                k = (x - de) % (2 * lg)
                x = de + (k if k <= lg else 2 * lg - k)
            else:
                x = a
        return max(de, x) if t >= float(clip["t"]) else de

    def pose_clip(self, clip, t):
        tr = self.transfert(clip["anim"])
        corr = dict(self.corr)
        corr.update(clip.get("corrections", {}))
        ch = dict(self.chaines)
        ch.update(clip.get("chaines", {}))
        bassin = clip.get("bassin", self.p.spec.get("bassin", True))
        q, loc = tr.pose(self.image_source(clip, t), _matrices(corr), _matrices(ch), bassin)
        # `calques` : certains os viennent d'une autre capture (rotations locales, donc relatives au
        # parent : un bras d'une capture se pose sur le buste d'une autre)
        for cq in clip.get("calques", []):
            cq = dict(cq)
            cq.setdefault("t", clip["t"])
            trc = self.transfert(cq["anim"])
            qc, _ = trc.pose(self.image_source(cq, t), _matrices(cq.get("corrections")), _matrices(cq.get("chaines")),
                             False)
            force = float(cq.get("force", 1.0))
            for n in groupe_os(cq.get("os", "bras_d"), q):
                if n in qc:
                    a, b = q[n], qc[n]
                    if a.dot(b) < 0:
                        b = -b
                    q[n] = a.slerp(b, force)
        for cote, d in (clip.get("doigts") or self.p.spec.get("doigts") or {}).items():
            tr_d = self.transfert(d["anim"])
            qd, _ = tr_d.pose(float(d["image"]))
            force = float(d.get("force", 1.0))
            prefixe = "mixamorig:" + ("Right" if cote == "d" else "Left") + "Hand"
            for n in q:
                if n.startswith(prefixe) and any(x in n for x in DOIGTS_OS) and n in qd:
                    q[n] = q[n].slerp(qd[n], force) if q[n].dot(qd[n]) >= 0 else q[n].slerp(-qd[n], force)
        # `viser` : tourne la main (et ses doigts, autour du poignet) pour que l'objet tenu présente sa
        # face avant (écran) vers `ecran_vers` et son haut vers `haut` (repère du personnage)
        for v in ([clip["viser"]] if isinstance(clip.get("viser"), dict) else clip.get("viser", [])):
            self._viser(q, v)
        # `ouvrir` : {d|g: f | {doigts: f, pouce: f}} desserre les doigts vers la pose de repos (main
        # ouverte) de f (0..1), pour qu'un objet tienne dans la main sans que les doigts le traversent
        for cote, f in (clip.get("ouvrir") or self.p.spec.get("ouvrir") or {}).items():
            fd, fp = (float(f), 0.0) if not isinstance(f, dict) else (float(f.get("doigts", 0.0)),
                                                                    float(f.get("pouce", 0.0)))
            prefixe = "mixamorig:" + ("Right" if cote == "d" else "Left") + "Hand"
            for n in q:
                if not n.startswith(prefixe) or not any(x in n for x in DOIGTS_OS):
                    continue
                k = fp if "Thumb" in n else fd
                if k:
                    q[n] = q[n].slerp(Quaternion(), k) if q[n].w >= 0 else (-q[n]).slerp(Quaternion(), k)
        return q, loc, float(clip.get("tourne", 0.0))

    def _rot_arm(self, q, nom):
        """Rotation (repère de l'armature) de l'os `nom` d'après les rotations locales `q`."""
        b = self.p.arm.data.bones[nom]
        chaine = []
        while b is not None:
            chaine.append(b)
            b = b.parent
        R = Matrix.Identity(3)
        for b in reversed(chaine):
            rest = b.matrix_local.to_3x3() if b.parent is None else \
                b.parent.matrix_local.to_3x3().inverted() @ b.matrix_local.to_3x3()
            R = R @ rest @ q.get(b.name, Quaternion()).to_matrix()
        return R

    def _viser(self, q, v):
        acc = self.p.accessoires.get(v.get("objet", "telephone"))
        if not acc:
            return
        ob = acc["racine"]
        rel = self.p.rot_os.get(ob.name)
        if rel is None:
            return
        nom = ob.parent_bone
        H = self._rot_arm(q, nom)
        O = H @ rel
        nc, uc = O @ Vector((0, -1, 0)), O @ Vector((0, 0, 1))
        n = norm(v.get("ecran_vers", (0, 1, 0)))
        u = norm(v.get("haut", (0, 0, 1)))
        u = (u - n * u.dot(n)).normalized()
        Fc = Matrix((uc.cross(nc), nc, uc)).transposed()
        Fv = Matrix((u.cross(n), n, u)).transposed()
        R = (Fv @ Fc.transposed()).to_quaternion()
        R = Quaternion().slerp(R, float(v.get("force", 1.0))).to_matrix()
        H2 = R @ H
        b = self.p.arm.data.bones[nom]
        P = self._rot_arm(q, b.parent.name)
        rest = b.parent.matrix_local.to_3x3().inverted() @ b.matrix_local.to_3x3()
        q[nom] = (rest.inverted() @ P.inverted() @ H2).to_quaternion()

    def etat(self, t):
        cour, prec = self.clips[0], None
        for c in self.clips:
            if float(c["t"]) <= t:
                prec, cour = cour, c
        if cour is self.clips[0]:
            prec = None
        q, loc, tourne = self.pose_clip(cour, t)
        if prec is not None:
            fondu = float(cour.get("fondu", 0.25))
            s = (t - float(cour["t"])) / max(1e-6, fondu)
            if s < 1:
                e = C.ease(s, cour.get("ease", "sine_inout"))
                qa, la, ta = self.pose_clip(prec, t)
                for n in q:
                    a = qa.get(n)
                    if a is None:
                        continue
                    if a.dot(q[n]) < 0:
                        a = -a
                    q[n] = a.slerp(q[n], e)
                if la is not None and loc is not None:
                    loc = la.lerp(loc, e)
                tourne = ta + (tourne - ta) * e
        return q, loc, tourne


def controle_prises(ctx, persos, images):
    """Diagnostic (`controle_prise`: true) : pour chaque téléphone tenu, enfoncement maximal des
    doigts et de la paume dans le boîtier (cm réels, 1 cm = 0,0056) et écart paume-téléphone,
    image par image. Rayons approximatifs des doigts et de la paume du modèle Tripo."""
    sc = ctx.scene
    cm = 0.0056
    for fr in images:
        sc.frame_set(fr)
        for pe in persos:
            for k, acc in pe.accessoires.items():
                if not k.startswith("telephone"):
                    continue
                rac = acc["racine"]
                if rac.hide_render:
                    continue
                e = acc.get("echelle", 1.0)
                demi = Vector((C.TEL["largeur"] * e / 2, C.TEL["epaisseur"] * e / 2, C.TEL["hauteur"] * e / 2))
                inv = rac.matrix_world.inverted_safe()
                pires, ecart = [], 9.0
                for nom, rayon in (("Thumb", 0.0065), ("Index", 0.0065), ("Middle", 0.0065), ("Ring", 0.006),
                                   ("Pinky", 0.0055), ("", 0.012)):
                    for cote in ("Right", "Left"):
                        if nom:
                            chaine = ["mixamorig:%sHand%s%d" % (cote, nom, i) for i in (1, 2, 3)]
                        else:
                            chaine = ["mixamorig:%sHand" % cote]
                        for bn in chaine:
                            pb = pe.arm.pose.bones.get(bn)
                            if pb is None:
                                continue
                            a = pe.arm.matrix_world @ pb.head
                            b = pe.arm.matrix_world @ pb.tail
                            for s in (0.0, 0.33, 0.66, 1.0):
                                pl = (inv @ a.lerp(b, s)) * e      # repère du téléphone, à l'échelle de la scène
                                q = Vector((max(abs(pl[i]) - demi[i], 0.0) for i in range(3)))
                                dehors = q.length
                                dedans = min(demi[i] - abs(pl[i]) for i in range(3))
                                dist = dehors if dehors > 0 else -dedans
                                pen = rayon - dist
                                if pen > 0.0005:
                                    pires.append((pen / cm, bn.replace("mixamorig:", "")))
                                if not nom and cote == ("Right" if acc.get("main", "d") == "d" else "Left"):
                                    ecart = min(ecart, max(0.0, dist - rayon) / cm)
                pires.sort(reverse=True)
                print("PRISE_CTRL %s %s image %d enfoncement %s ecart_paume %.1f cm" % (
                    pe.id, k, fr, ", ".join("%s %.1f" % (n, p) for p, n in pires[:4]) or "aucun", ecart))


# --------------------------------------------------------------------------
# Accessoires tenus en main
# --------------------------------------------------------------------------

def _tous(ob):
    yield ob
    for c in ob.children:
        yield from _tous(c)


def visibilite(ctx, racine, fenetres):
    """fenetres = [[t0, t1], ...] : visible seulement pendant ces fenêtres."""
    if not fenetres:
        return
    def vis(t):
        return any(a <= t < b for a, b in fenetres)
    for ob in _tous(racine):
        etat_prec = None
        for fr in range(1, ctx.n + 1):
            v = vis((fr - 1) / ctx.fps)
            if v != etat_prec:
                ob.hide_render = not v
                ob.keyframe_insert("hide_render", frame=fr)
                ob.hide_viewport = not v
                ob.keyframe_insert("hide_viewport", frame=fr)
                etat_prec = v
        for fc in C.fcurves(ob):
            if fc.data_path in ("hide_render", "hide_viewport"):
                for kp in fc.keyframe_points:
                    kp.interpolation = "CONSTANT"


def ecran_multiple(ctx, tel, liste, force=1.0, nom="EcranMulti"):
    """Remplace la matière de l'écran par une suite d'images/vidéos qui se succèdent :
    liste = [{"t": secondes, "fichier": chemin, "fondu": 0.0, "decalage": 0.0, "boucle": false}]
    (la première vaut dès le début). Recadrage « cover » calé en haut. Renvoie la prise de force."""
    ob = tel["ecran"]
    Ws, Hs = tel["ecran_dims"]
    rapport = Hs / Ws
    m, nd = C._materiau(nom + "_" + ob.name)
    tc = nd.n("ShaderNodeTexCoord")
    couleur = None
    for k, e in enumerate(liste):
        chemin = ctx.chemin(e["fichier"])
        ext = os.path.splitext(chemin)[1].lower()
        video = ext in (".mp4", ".mov", ".webm", ".mkv")
        img = bpy.data.images.load(chemin, check_existing=False)
        if video:
            img.source = "MOVIE"
        larg, haut = img.size[0] or 1, img.size[1] or 1
        r_img = haut / larg
        sx, sy = 1.0, 1.0
        if r_img > rapport:
            sy = rapport / r_img
        else:
            sx = r_img / rapport
        mp = nd.n("ShaderNodeMapping", vector_type="POINT")
        mp.inputs["Scale"].default_value = (sx, sy, 1)
        mp.inputs["Location"].default_value = ((1 - sx) / 2, 1 - sy, 0)
        nd.lien(tc.outputs["UV"], mp.inputs["Vector"])
        tex = nd.n("ShaderNodeTexImage", image=img, extension="EXTEND", interpolation="Cubic")
        if video:
            iu = tex.image_user
            iu.frame_duration = max(1, int(img.frame_duration or 1))
            iu.frame_start = ctx.f(float(e.get("t", 0.0)))
            iu.frame_offset = int(round(float(e.get("decalage", 0.0)) * ctx.fps))
            iu.use_auto_refresh = True
            iu.use_cyclic = bool(e.get("boucle", False))
        nd.lien(mp.outputs["Vector"], tex.inputs["Vector"])
        if couleur is None:
            couleur = tex.outputs["Color"]
            continue
        fac = nd.valeur(0.0)
        t0 = float(e.get("t", 0.0))
        fo = float(e.get("fondu", 0.0))
        fv = fac.outputs[0]
        fv.default_value = 0.0
        fv.keyframe_insert("default_value", frame=max(1, ctx.f(t0) - 1))
        if fo > 0:
            fv.default_value = 1.0
            fv.keyframe_insert("default_value", frame=ctx.f(t0 + fo))
        else:
            fv.default_value = 1.0
            fv.keyframe_insert("default_value", frame=ctx.f(t0))
        mx = nd.n("ShaderNodeMix", data_type="RGBA", blend_type="MIX")
        nd.lien(fv, mx.inputs["Factor"])
        nd.lien(couleur, mx.inputs[6])
        nd.lien(tex.outputs["Color"], mx.inputs[7])
        couleur = mx.outputs[2]
    fvf = nd.valeur(force)
    fvf.label = "Force"
    b = C.principled(nd, base=(0, 0, 0, 1), rugosite=0.05, speculaire=0.5, vernis=0.5, vernis_rugosite=0.03)
    nd.lien(couleur, b.inputs["Emission Color"])
    nd.lien(fvf.outputs[0], b.inputs["Emission Strength"])
    nd.sortie_materiau(b.outputs[0])
    ob.data.materials.clear()
    ob.data.materials.append(m)
    return fvf.outputs[0]


def telephone_tenu(ctx, perso, spec):
    hauteur = float(spec.get("hauteur", 0.12))
    nom = "Tel_" + perso.id + spec.get("suffixe", "")
    ecrans = spec.get("ecrans")
    un = spec.get("ecran", "")
    tel = C.telephone(ctx, ecran=(ctx.chemin(un) if (un and not ecrans) else None),
                      couleur_coque=spec.get("couleur", "#2B2B30"), force_ecran=float(spec.get("force", 1.0)),
                      nom=nom, ecran_couleur=C.couleur(spec.get("ecran_couleur", "#101018")))
    if ecrans:
        tel["force"] = ecran_multiple(ctx, tel, ecrans, float(spec.get("force", 1.0)), nom)
    ech = hauteur / C.TEL["hauteur"]
    tel["racine"].scale = (ech, ech, ech)
    tel["echelle"] = ech
    cote = spec.get("main", "d")
    if perso.mixamo and spec.get("prise"):
        perso.tenir_prise(tel["racine"], cote, spec["prise"])
    else:
        perso.tenir(tel["racine"], cote, spec.get("centre", [0.045, 0.012, 0.0]), spec.get("ecran_vers", [0, 1, 0]),
                    spec.get("haut", [0, 0, -1]))
    visibilite(ctx, tel["racine"], spec.get("visible"))
    tel["main"] = cote
    perso.accessoires["telephone" + spec.get("suffixe", "")] = tel
    # éclats de l'écran (pulsations d'émission quand une carte entre)
    pulses = sorted(float(x) for x in spec.get("pulsations", []))
    if pulses and tel.get("force") is not None:
        f0 = float(spec.get("force", 1.0))
        prise = tel["force"]
        cles = [(1, f0, "lineaire")]
        for tp in pulses:
            a = ctx.f(tp)
            for c in ((a - 1, f0, "lineaire"), (a + 1, f0 * 2.6, "expo_out"), (a + 10, f0, "lineaire")):
                if c[0] > cles[-1][0]:
                    cles.append(c)
        C.anim(prise, "default_value", cles)
    return tel


def objet_tenu(ctx, perso, spec, genre):
    """Verre ou bouteille dans une main."""
    nom = "%s_%s%s" % (genre.capitalize(), perso.id, spec.get("suffixe", ""))
    if genre == "verre":
        rac = V.verre_vin(nom, remplissage=float(spec.get("remplissage", 0.35)))
        centre = spec.get("centre", [0.032, 0.016, 0.022])
    else:
        rac, _ = V.bouteille(nom, ctx.chemin(spec.get("etiquette", "")) or None, verre=spec.get("verre", "#0E2316"),
                             capsule=spec.get("capsule", "#4A0F1E"), liseré=spec.get("lisere", "#B08A3E"),
                             rose=bool(spec.get("rose", False)), eclat_etiquette=float(spec.get("eclat", 0.0)))
        centre = spec.get("centre", [0.035, 0.03, 0.055])
    if perso.mixamo and spec.get("prise"):
        perso.tenir_prise(rac, spec.get("main", "g"), spec["prise"])
    else:
        perso.tenir(rac, spec.get("main", "g"), centre, spec.get("ecran_vers", [1, 0, 0]), spec.get("haut", [0, 0, -1]))
    visibilite(ctx, rac, spec.get("visible"))
    perso.accessoires[genre + spec.get("suffixe", "")] = {"racine": rac}
    return rac


def lueur_bouteille(ctx, ob, spec):
    """La bouteille s'allume : un spot chaud tombe dessus (le halo est fait dans HyperFrames)."""
    t0 = float(spec.get("t", 1.0))
    pos = ob.matrix_world.translation
    spot = C.lumiere("SpotBouteille", "SPOT", (pos.x - 0.1, pos.y - 0.6, pos.z + 0.6), (pos.x, pos.y, pos.z + 0.09),
                     energie=0.0, couleur_=C.couleur("#FFE2B8"), taille=0.05)
    spot.data.spot_size = math.radians(14)
    spot.data.spot_blend = 0.6
    C.anim(spot.data, "energy", [(1, 0.0, "constant"), (ctx.f(t0), 0.0, "expo_out"),
                                 (ctx.f(t0 + 0.35), float(spec.get("energie", 25.0)), "lineaire")])


# --------------------------------------------------------------------------
# Relevé : matrices monde image par image (os, téléphones, accessoires)
# --------------------------------------------------------------------------

class Releve:
    def __init__(self, ctx, persos, images):
        self.ctx = ctx
        self.m = {}
        sc = ctx.scene
        cles = {}
        for pe in persos:
            for nom_os in ("Head", "Neck", "Spine2", "Spine1", "Spine", "Hips", "RightHand", "LeftHand",
                           "RightArm", "LeftArm", "RightForeArm", "LeftForeArm", "RightUpLeg", "LeftUpLeg"):
                cles["os:%s:%s" % (pe.id, nom_os)] = ("os", pe, nom_os)
            for k, acc in pe.accessoires.items():
                if k.startswith("telephone"):
                    cles["tel%s:%s" % (k[len("telephone"):], pe.id)] = ("ob", acc["ecran"])
                else:
                    cles["%s:%s" % (k, pe.id)] = ("ob", acc["racine"])
            # raccourcis
            cles["tete:" + pe.id] = ("os", pe, "Head")
            cles["torse:" + pe.id] = ("os", pe, "Spine2")
        self.noms = cles
        for n in cles:
            self.m[n] = {}
        images = sorted(set(max(1, min(ctx.n, f)) for f in images))
        for fr in images:
            sc.frame_set(fr)
            for n, desc in cles.items():
                if desc[0] == "os":
                    pb = desc[1].arm.pose.bones["mixamorig:" + desc[2]]
                    self.m[n][fr] = (desc[1].arm.matrix_world @ pb.matrix).copy()
                else:
                    self.m[n][fr] = desc[1].matrix_world.copy()
        sc.frame_set(1)
        self.images = images

    def mat(self, nom, fr):
        d = self.m[nom]
        if fr in d:
            return d[fr]
        ks = self.images
        if fr <= ks[0]:
            return d[ks[0]]
        if fr >= ks[-1]:
            return d[ks[-1]]
        import bisect
        i = bisect.bisect_left(ks, fr)
        a, b = ks[i - 1], ks[i]
        s = (fr - a) / (b - a)
        la, ra, sa = d[a].decompose()
        lb, rb, sb = d[b].decompose()
        return Matrix.LocRotScale(la.lerp(lb, s), ra.slerp(rb, s), sa.lerp(sb, s))

    def point(self, nom, fr, local=(0, 0, 0)):
        return self.mat(nom, fr) @ Vector(local)


# --------------------------------------------------------------------------
# Cartes volantes
# --------------------------------------------------------------------------

def mat_carte(nom, chemin, emission=0.3):
    """Plan texturé PNG (alpha) ; dos blanc mat (pas d'image en miroir)."""
    m, nd = C._materiau(nom)
    img = bpy.data.images.load(chemin, check_existing=True)
    tex = nd.n("ShaderNodeTexImage", image=img, extension="CLIP", interpolation="Cubic")
    geo = nd.n("ShaderNodeNewGeometry")
    face = C.principled(nd, rugosite=0.45, speculaire=0.3)
    nd.lien(tex.outputs["Color"], face.inputs["Base Color"])
    nd.lien(tex.outputs["Color"], face.inputs["Emission Color"])
    nd._entree(face.inputs["Emission Strength"], emission)
    dos = C.principled(nd, base=(0.92, 0.92, 0.9, 1), rugosite=0.6)
    sh = nd.mix_shader(geo.outputs["Backfacing"], face.outputs[0], dos.outputs[0])
    tr = nd.n("ShaderNodeBsdfTransparent")
    final = nd.mix_shader(tex.outputs["Alpha"], tr.outputs[0], sh)
    nd.sortie_materiau(final)
    m.surface_render_method = "DITHERED"
    return m, img


_MAILLAGES_CARTE = {}


def carte_objet(ctx, nom, chemin, hauteur, emission=0.3):
    """Plan à la taille de l'image (hauteur donnée), face avant -Y, haut +Z."""
    cle = (chemin, round(hauteur, 5), emission)
    if cle not in _MAILLAGES_CARTE:
        m, img = mat_carte(nom + "M", chemin, emission)
        w, h = img.size[0] or 1, img.size[1] or 1
        larg = hauteur * w / h
        bm = bmesh.new()
        uvl = bm.loops.layers.uv.new("UVMap")
        vs = [bm.verts.new((x * larg / 2, 0, z * hauteur / 2)) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        f = bm.faces.new(vs)
        for lp, uv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            lp[uvl].uv = uv
        me = bpy.data.meshes.new(nom + "Me")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(m)
        _MAILLAGES_CARTE[cle] = me
    ob = bpy.data.objects.new(nom, _MAILLAGES_CARTE[cle])
    C.lier(ob)
    ob.rotation_mode = "QUATERNION"
    return ob


def _quat_face(normale, haut=(0, 0, 1)):
    """Quaternion qui tourne la face -Y d'un plan vers `normale` (haut proche de `haut`)."""
    n = norm(normale)
    u = Vector(haut)
    if abs(u.dot(n)) > 0.98:
        u = Vector((0, 1, 0)) if abs(n.y) < 0.9 else Vector((1, 0, 0))
    u = (u - n * u.dot(n)).normalized()
    x = u.cross(n)
    return Matrix((x, -n, u)).transposed().to_quaternion()


def _pose_point(ctx, rel, arr, fr):
    """Position et orientation d'arrivée d'une carte à l'image fr."""
    t = arr["type"]
    if t == "point":
        return Vector(arr["position"]), _quat_face(arr.get("normale", (0, -1, 0)), arr.get("haut", (0, 0, 1)))
    if t == "os":
        m = rel.mat("os:%s:%s" % (arr["perso"], arr.get("os", "Spine2")), fr)
        if "repos" in arr:
            # point donné dans le repère du personnage AU REPOS (ex. sur le devant du sweat), qui suit l'os
            pe = ctx.persos_par_id[arr["perso"]]
            b = pe.arm.data.bones["mixamorig:" + arr.get("os", "Spine2")]
            local = b.matrix_local.inverted() @ (pe.arm.matrix_basis.inverted() @ Vector(arr["repos"]))
            pos = m @ local
        else:
            pos = m @ Vector(arr.get("local", (0, 0, 0)))
        n = (m.to_3x3() @ Vector(arr.get("normale_locale", (0, 0, -1)))).normalized()
        hl = arr.get("haut_local")
        haut = (m.to_3x3() @ Vector(hl)).normalized() if hl else Vector(arr.get("haut", (0, 0, 1)))
        q = _quat_face(n, haut)
        q = q @ Quaternion((0, 1, 0), math.radians(float(arr.get("roulis", 0.0))))
        return pos, q
    if t == "ecran":
        m = rel.mat("tel%s:%s" % (arr.get("suffixe", ""), arr["perso"]), fr)
        pos = m @ Vector((0, 0, 0.004))
        n = (m.to_3x3() @ Vector((0, 0, 1))).normalized()
        up = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
        return pos, _quat_face(n, up)
    if t == "suivre":
        m = rel.mat(arr["nom"], fr)
        pos = m @ Vector(arr.get("local", (0, 0, 0)))
        return pos, _quat_face(arr.get("normale", (0, -1, 0)))
    raise ValueError(t)


def _quat_billboard(traj_cam, fr, inclinaison=0.0):
    """Orientation d'un plan parallèle à l'image (face avant -Y vers l'objectif, haut = haut de
    l'image), tourné de `inclinaison` degrés dans le plan de l'image."""
    if fr not in traj_cam:
        fr = min(traj_cam, key=lambda k: abs(k - fr))
    pos, cib, _ = traj_cam[fr]
    f = (Vector(cib) - Vector(pos)).normalized()
    up = Vector((0, 0, 1))
    up = (up - f * up.dot(f)).normalized()
    return _quat_face(-f, up) @ Quaternion((0, 1, 0), math.radians(inclinaison))


def cartes(ctx, specs, rel, traj_cam=None):
    """Chaque carte : {image, hauteur, t0, t1, depart, arrivee, tours, roulis, arc, controle, fin?,
    echelle_depart?, normale_depart?, ease?, ecrase?, emission?, face_camera?, inclinaison?}
    depart : [x, y, z] | {"suivre": nom du relevé, "local": [..]}
    arrivee : {"type": "point", "position", "normale", "haut"}
            | {"type": "os", "perso", "os", "local", "normale_locale", "haut_local"?, "roulis"} (collée, suit l'os)
            | {"type": "ecran", "perso", "suffixe"?} (rentre dans l'écran et disparaît)
    face_camera (ou `cartes_face_camera` global) : parallèle à l'image du départ à la fin (billboard) ;
    `inclinaison` = angle final dans le plan de l'image, `tours` = tours dans ce plan pendant le vol.
    """
    rng = random.Random(int(ctx.p.get("graine", 5)) + 101)
    fa, fb = ctx.scene.frame_start, ctx.scene.frame_end
    for k, c in enumerate(specs):
        t0, t1 = float(c["t0"]), float(c["t1"])
        f0, f1 = ctx.f(t0), ctx.f(t1)
        fin = c.get("fin")
        tours = float(c.get("tours", rng.uniform(-0.8, 0.8)))
        roulis = float(c.get("roulis", rng.uniform(-25, 25)))
        face = bool(c.get("face_camera", ctx.p.get("cartes_face_camera", False))) and bool(traj_cam) \
            and c["arrivee"]["type"] != "ecran"
        incl = float(c.get("inclinaison", 0.0))
        if f0 > fb + 1 or (fin is not None and ctx.f(float(fin)) < fa - 1):
            continue
        if c["arrivee"]["type"] == "ecran" and f1 < fa - 1:
            continue
        ob = carte_objet(ctx, "Carte%d" % k, ctx.chemin(c["image"]), float(c.get("hauteur", 0.06)),
                         float(c.get("emission", 0.3)))
        arr = c["arrivee"]
        d = c["depart"]
        if isinstance(d, dict):
            p_dep = rel.point(d["suivre"], f0, d.get("local", (0, 0, 0)))
        else:
            p_dep = Vector(d)
        ctrl = Vector(c.get("controle", (0, 0, 0)))
        haut_vol = float(c.get("arc", 0.12))
        q_dep = _quat_face(c.get("normale_depart", (0, -1, 0)))
        ech0 = float(c.get("echelle_depart", 1.0))
        g0, g1 = max(1, fa - 1), min(ctx.n, fb + 1)
        locs, rots, echs = [], [], []
        app = c.get("apparait")
        f_app = ctx.f(float(app)) if app is not None else None
        bob = float(c.get("flotte", 0.008))
        ph = rng.uniform(0, 6.28)
        for fr in range(g0, g1 + 1):
            if fr < f0:
                if f_app is not None and fr >= f_app:
                    u = min(1.0, (fr - f_app) / 8.0)
                    tt = (fr - 1) / ctx.fps
                    e_app = C.ease(u, "back_out")
                    locs.append(p_dep + Vector((0, 0, bob * math.sin(tt * 2.4 + ph))))
                    if face:
                        rots.append(_quat_billboard(traj_cam, fr, incl + 3.4 * math.sin(tt * 1.9 + ph)))
                    else:
                        rots.append(q_dep @ Quaternion((0, 1, 0), 0.06 * math.sin(tt * 1.9 + ph)))
                    echs.append((ech0 * e_app,) * 3)
                else:
                    locs.append(p_dep)
                    rots.append(_quat_billboard(traj_cam, fr, incl) if face else q_dep)
                    echs.append((0.0, 0.0, 0.0))
                continue
            pa, qa = _pose_point(ctx, rel, arr, min(fr, f1) if arr["type"] == "point" else fr)
            if face:
                qa = _quat_billboard(traj_cam, fr, incl)
            if fr <= f1:
                s = (fr - f0) / max(1, f1 - f0)
                e = C.ease(s, c.get("ease", "quart_out"))
                mil = p_dep.lerp(pa, 0.5) + Vector((0, 0, haut_vol)) + ctrl
                pos = p_dep * (1 - e) ** 2 + mil * (2 * e * (1 - e)) + pa * (e * e)
                if face:
                    q = _quat_billboard(traj_cam, fr, incl + (360.0 * tours + roulis) * (1 - e))
                else:
                    tour = Quaternion((0, 0, 1), 2 * math.pi * tours * (1 - e)) @ \
                        Quaternion((0, 1, 0), math.radians(roulis) * (1 - e))
                    q = q_dep.slerp(qa, min(1.0, max(0.0, e))) @ tour
                if arr["type"] == "ecran":
                    sc_ = ech0 * (1 - C.ease(max(0.0, (s - 0.5) / 0.5), "quad_in"))
                else:
                    sc_ = ech0 + (1 - ech0) * e
                    if c.get("ecrase", True) and s > 0.85:
                        sc_ *= 1 + 0.1 * math.sin((s - 0.85) / 0.15 * math.pi)
                locs.append(pos)
                rots.append(q)
                echs.append((sc_, sc_, sc_))
                continue
            vis = 1.0
            if arr["type"] == "ecran" or (fin is not None and (fr - 1) / ctx.fps >= float(fin)):
                vis = 0.0
            locs.append(pa)
            rots.append(qa)
            echs.append((vis, vis, vis))
        rots = C.quaternions_continus(rots)
        C.cles_par_image(ob, "location", [tuple(v) for v in locs], g0)
        C.cles_par_image(ob, "rotation_quaternion", [tuple(q) for q in rots], g0)
        C.cles_par_image(ob, "scale", echs, g0)


# --------------------------------------------------------------------------
# Lettres qui se décollent d'une étiquette et entrent dans un écran
# --------------------------------------------------------------------------

def lettres_volantes(ctx, specs, rel, nommes):
    """{texte, police, taille, t0, t1, depart: {"objet": nom, "local": [x, y, z]}, vers: {"perso", "suffixe"?},
        couleur, force, decolle}"""
    for k, l in enumerate(specs):
        chemin_p = l.get("police", "GARABD.TTF")
        if not os.path.isfile(chemin_p):
            chemin_p = os.path.join(r"C:\Windows\Fonts", chemin_p)
        fonte = C.police(chemin_p)
        m, _ = C.mat_texte_emissif("LettreM%d" % k, C.couleur(l.get("couleur", "#B98BFF")), float(l.get("force", 3.0)))
        me, mn, mx = C.texte_en_maillage(l["texte"], fonte, taille=float(l.get("taille", 0.012)), nom="Lettre%d" % k)
        centre = (mn + mx) / 2
        me.transform(Matrix.Translation(-centre))
        me.materials.append(m)
        ob = bpy.data.objects.new("Lettre%d" % k, me)
        C.lier(ob)
        C.visible_partout(ob, ombre=False)
        ob.rotation_mode = "QUATERNION"
        t0, t1 = float(l["t0"]), float(l["t1"])
        f0, f1 = ctx.f(t0), ctx.f(t1)
        src = nommes[l["depart"]["objet"]]
        rot_src = src.matrix_world.to_3x3().normalized()
        p0 = src.matrix_world @ Vector(l["depart"].get("local", (0, -0.022, 0.07)))
        q0 = _quat_face(rot_src @ Vector(l.get("normale_depart", (0, -1, 0))))
        decolle = float(l.get("decolle", 0.3))
        fa, fb = ctx.scene.frame_start, ctx.scene.frame_end
        g0, g1 = max(1, fa - 1), min(ctx.n, fb + 1)
        locs, rots, echs = [], [], []
        avance = rot_src @ Vector(l.get("avance", (0, -0.035, 0.008)))
        for fr in range(g0, g1 + 1):
            if fr < f0:
                locs.append(p0)
                rots.append(q0)
                echs.append((0, 0, 0))
                continue
            m_tel = rel.mat("tel%s:%s" % (l["vers"].get("suffixe", ""), l["vers"]["perso"]), min(fr, f1))
            pa = m_tel @ Vector((0, 0, 0.004))
            na = (m_tel.to_3x3() @ Vector((0, 0, 1))).normalized()
            ua = (m_tel.to_3x3() @ Vector((0, 1, 0))).normalized()
            if fr <= f1:
                s = (fr - f0) / max(1, f1 - f0)
                gros = float(l.get("grossit", 2.8))
                if s < decolle:
                    u = C.ease(s / decolle, "back_out")
                    pos = p0 + avance * u
                    q = q0
                    sc_ = 0.7 + (gros - 0.7) * u
                else:
                    u = C.ease((s - decolle) / (1 - decolle), "cubic_in")
                    a = p0 + avance
                    mil = a.lerp(pa, 0.5) + Vector(l.get("controle", (0, -0.02, 0.06)))
                    pos = a * (1 - u) ** 2 + mil * 2 * u * (1 - u) + pa * u * u
                    q = q0.slerp(_quat_face(na, ua), min(1.0, max(0.0, u)))
                    sc_ = gros * (1 - 0.95 * u)
                locs.append(pos)
                rots.append(q)
                echs.append((sc_, sc_, sc_))
            else:
                locs.append(pa)
                rots.append(_quat_face(na, ua))
                echs.append((0, 0, 0))
        rots = C.quaternions_continus(rots)
        C.cles_par_image(ob, "location", [tuple(v) for v in locs], g0)
        C.cles_par_image(ob, "rotation_quaternion", [tuple(q) for q in rots], g0)
        C.cles_par_image(ob, "scale", echs, g0)


# --------------------------------------------------------------------------
# Projection (ancres pour HyperFrames)
# --------------------------------------------------------------------------

def interp_cles(cles, t, eases):
    """cles = [(t, valeur)] ; interpolation avec l'ease de la clé de départ."""
    if t <= cles[0][0]:
        return cles[0][1]
    for i, (a, b) in enumerate(zip(cles, cles[1:])):
        if t <= b[0]:
            s = C.ease((t - a[0]) / max(1e-6, b[0] - a[0]), eases[i] if i < len(eases) else "sine_inout")
            return a[1] + (b[1] - a[1]) * s
    return cles[-1][1]


def projeter(ctx, cam_pos, cam_cible, lens, point):
    d = (Vector(cam_cible) - Vector(cam_pos)).normalized()
    q = d.to_track_quat("-Z", "Y")
    rinv = q.to_matrix().inverted()
    pc = rinv @ (Vector(point) - Vector(cam_pos))
    if pc.z >= -1e-6:
        return None
    W, H = ctx.largeur, ctx.hauteur
    if H >= W:
        tv = 18.0 / lens
        th = tv * W / H
    else:
        th = 18.0 / lens
        tv = th * H / W
    x = (0.5 + (pc.x / -pc.z) / (2 * th)) * W
    y = (0.5 - (pc.y / -pc.z) / (2 * tv)) * H
    return [round(x, 1), round(y, 1)]


# --------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------

def construire(ctx):
    p = ctx.p
    ctx.objets_nommes = {}
    persos = []
    plage = p.get("plage")
    if plage:
        ctx.scene.frame_start = max(1, ctx.f(float(plage[0])))
        ctx.scene.frame_end = min(ctx.n, ctx.f(float(plage[1])))
    fa, fb = ctx.scene.frame_start, ctx.scene.frame_end
    for spec in p["personnages"]:
        pe = Perso(ctx, spec)
        persos.append(pe)
        acc = spec.get("accessoires", {})
        tels = acc.get("telephones") or ([acc["telephone"]] if "telephone" in acc else [])
        for ts in tels:
            telephone_tenu(ctx, pe, ts)
        for vs in acc.get("verres", [acc["verre"]] if "verre" in acc else []):
            objet_tenu(ctx, pe, vs, "verre")
        for bs in acc.get("bouteilles", [acc["bouteille"]] if "bouteille" in acc else []):
            objet_tenu(ctx, pe, bs, "bouteille")
    # animation des personnages : une clé toutes les 2 images (dans la plage + marge)
    marge = 14
    images_cles = [fr for fr in range(1, ctx.n + 1, 2) if fa - marge <= fr <= fb + marge]
    images_cles += [max(1, fa - marge), min(ctx.n, fb + marge)]
    for fr in sorted(set(images_cles)):
        t = (fr - 1) / ctx.fps
        for pe in persos:
            if not pe.mixamo:
                pe.appliquer(etat(pe, t), fr)
    # capture Mixamo : une clé à chaque image (mouvements rapides des pouces, des têtes)
    for pe in persos:
        if pe.mixamo:
            pe.appliquer_mixamo(range(max(1, fa - marge), min(ctx.n, fb + marge) + 1))
    # décor et objets
    decor = p.get("decor", "soiree")
    if decor == "soiree":
        V.decor_soiree(ctx, p)
    elif decor == "magasin":
        et = [ctx.chemin(e) for e in p.get("etiquettes_rayon", [])]
        sp = p.get("speciale")
        if sp:
            sp = dict(sp)
            sp["etiquette"] = ctx.chemin(sp["etiquette"])
        speciale = V.decor_magasin(ctx, p, et, sp)
        if speciale is not None:
            ctx.objets_nommes["speciale"] = speciale
            visibilite(ctx, speciale, sp.get("visible"))
            if sp.get("lueur"):
                lueur_bouteille(ctx, speciale, sp["lueur"])
    for k, o in enumerate(p.get("objets", [])):
        nom = o.get("nom", "Objet%d" % k)
        if o["type"] == "table":
            ob = V.table_haute(nom, float(o.get("rayon", 0.17)), float(o.get("hauteur", 0.6)))
        elif o["type"] == "bouteille":
            ob, _ = V.bouteille(nom, ctx.chemin(o.get("etiquette", "")) or None, verre=o.get("verre", "#0E2316"),
                                capsule=o.get("capsule", "#4A0F1E"), rose=bool(o.get("rose", False)),
                                rapide=bool(o.get("rapide", False)), eclat_etiquette=float(o.get("eclat", 0.0)))
        elif o["type"] == "verre":
            ob = V.verre_vin(nom, remplissage=float(o.get("remplissage", 0.35)))
        elif o["type"] == "bougie":
            ob = V.bougie(nom, (0, 0, 0))
        else:
            continue
        pos = o.get("position", [0, 0, 0])
        ob.location = (pos[0], pos[1], pos[2] if len(pos) > 2 else 0.0)
        ob.rotation_euler.z = math.radians(float(o.get("rotation", 0.0)))
        ctx.objets_nommes[nom] = ob
        visibilite(ctx, ob, o.get("visible"))
    bpy.context.view_layer.update()
    # relevé des matrices (caméra, cartes, lettres, ancres)
    besoin = set(range(max(1, fa - 2), min(ctx.n, fb + 2) + 1, 2)) | {fa, fb}
    for c in p.get("cartes", []):
        f0c, f1c = ctx.f(float(c["t0"])), ctx.f(float(c["t1"]))
        if f0c <= fb + 1:
            besoin |= {f0c, f1c}
    for l in p.get("lettres", []):
        f0c, f1c = ctx.f(float(l["t0"])), ctx.f(float(l["t1"]))
        if f0c <= fb + 1:
            besoin |= set(range(f0c, f1c + 2, 2)) | {f1c}
    rel = Releve(ctx, persos, besoin)
    par_id = {pe.id: pe for pe in persos}
    ctx.persos_par_id = par_id
    # caméra
    cles = p["camera"]
    k0 = cles[0]

    def cible_cle(k, fr):
        c = k["cible"]
        if isinstance(c, dict):
            nom = c["suivre"]
            if nom.startswith("objet:"):
                base = ctx.objets_nommes[nom[6:]].matrix_world @ Vector(c.get("local", (0, 0, 0)))
            else:
                base = rel.point(nom, fr, c.get("local", (0, 0, 0)))
            return tuple(Vector(base) + Vector(c.get("decal", (0, 0, 0))))
        return tuple(c)
    cam, vise = C.camera(ctx, (0, -2, 0.6), (0, 0, 0.6), float(k0.get("lentille", 40)), flou=p.get("flou") or None)
    eases = [k.get("ease", "sine_inout") for k in cles]
    lentilles = [(float(k["t"]), float(k.get("lentille", k0.get("lentille", 40)))) for k in cles]
    ouvertures = [(float(k["t"]), float(k.get("flou", p.get("flou") or 4.0))) for k in cles]
    traj_cam = {}
    for fr in range(max(1, fa - 1), min(ctx.n, fb + 1) + 1):
        t = (fr - 1) / ctx.fps
        cl = [(float(k["t"]), float(k["az"]), float(k["el"]), float(k["d"]), cible_cle(k, fr),
               k.get("ease", "sine_inout")) for k in cles]
        pos, cib = C.parcours_camera(cl, tremble=float(p.get("tremble", 1.0)))(t)
        lens = interp_cles(lentilles, t, eases)
        cam.location = tuple(pos)
        cam.keyframe_insert("location", frame=fr)
        vise.location = tuple(cib)
        vise.keyframe_insert("location", frame=fr)
        cam.data.lens = lens
        cam.data.keyframe_insert("lens", frame=fr)
        if p.get("flou"):
            cam.data.dof.aperture_fstop = interp_cles(ouvertures, t, eases)
            cam.data.dof.keyframe_insert("aperture_fstop", frame=fr)
        traj_cam[fr] = (tuple(pos), tuple(cib), lens)
    for fc in C.fcurves(cam) + C.fcurves(vise) + C.fcurves(cam.data):
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
    # cartes et lettres
    if p.get("cartes"):
        cartes(ctx, p["cartes"], rel, traj_cam)
    if p.get("lettres"):
        lettres_volantes(ctx, p["lettres"], rel, ctx.objets_nommes)
    # ancres
    if p.get("ancres"):
        out = {"fps": ctx.fps, "largeur": ctx.largeur, "hauteur": ctx.hauteur, "premiere": fa, "points": {}}
        for nom in p["ancres"]:
            serie = []
            for fr in range(fa, fb + 1):
                pos, cib, lens = traj_cam[fr]
                if nom.startswith("tel"):
                    m = rel.mat(nom, fr)
                    pe_id = nom.split(":")[1]
                    tel = par_id[pe_id].accessoires["telephone" + nom.split(":")[0][3:]]
                    Ws, Hs = tel["ecran_dims"]
                    serie.append([projeter(ctx, pos, cib, lens, m @ Vector((x * Ws / 2, y * Hs / 2, 0)))
                                  for x, y in ((-1, 1), (1, 1), (1, -1), (-1, -1))])
                elif nom.startswith("objet:"):
                    ob = ctx.objets_nommes[nom[6:]]
                    serie.append(projeter(ctx, pos, cib, lens, ob.matrix_world @ Vector((0, 0, 0.07))))
                else:
                    base, _, loc = nom.partition("@")
                    local = tuple(float(v) for v in loc.split(",")) if loc else (0, 0.08, 0)
                    serie.append(projeter(ctx, pos, cib, lens, rel.point(base, fr, local)))
            out["points"][nom] = serie
        C.ecrire_annexe(ctx, "ancres.json", out)
    if p.get("controle_prise"):
        controle_prises(ctx, persos, range(fa, fb + 1, max(1, int(p.get("controle_pas", 6)))))
    if p.get("flou_mouvement") is False:
        # images de coupe : sans flou de mouvement, sinon les deux images de part et d'autre d'une coupe
        # mélangent les deux plans (la caméra « saute » entre deux clés d'image)
        ctx.scene.render.use_motion_blur = False
    C.compositeur(ctx, bloom=float(p.get("bloom", 0.25)), seuil=float(p.get("seuil_bloom", 1.2)),
                  vignette=float(p.get("vignette", 0.18)))


if __name__ == "__main__":
    C.lancer(construire, DEFAUTS)
