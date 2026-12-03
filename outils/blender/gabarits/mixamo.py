"""Transfert d'animations Mixamo (outils/blender/animations/*.fbx, « Without Skin »)
sur les personnages Tripo (squelette aux noms Mixamo, pose A).

Principe : les deux squelettes ont les mêmes noms d'os mais pas la même pose
de repos (T pour Mixamo, A pour Tripo) ni les mêmes proportions. Pour chaque os,
on aligne d'abord la direction de repos du personnage sur celle de la source,
puis on applique à chaque image la rotation monde de l'os source :
    monde_cible = monde_source(image) @ repos_source^-1 @ alignement @ repos_cible
Les directions des membres sont donc celles de la capture, la vrille aussi.
Le bassin suit le déplacement de la source, mis à l'échelle de la hauteur.

    import mixamo as M
    action = M.appliquer(arm, "Texting While Standing", debut=1, vitesse=1.0)

    # ou, pour mélanger des extraits image par image (scenes_tripo, champ `animations`) :
    tr = M.Transfert(arm, "Texting")          # une fois par (armature, capture)
    quats, bassin = tr.pose(120.5)            # rotations locales des os à l'image 120,5 de la source
"""

import os

import bpy
from mathutils import Matrix, Vector

ICI = os.path.dirname(os.path.abspath(__file__))
ANIMATIONS = os.path.join(os.path.dirname(ICI), "animations")
_CACHE = {}


def _nom_court(n):
    return n.split(":")[-1]


def _ordre(arm):
    """Os triés parents d'abord."""
    out = []
    def visite(b):
        out.append(b)
        for c in b.children:
            visite(c)
    for b in arm.data.bones:
        if b.parent is None:
            visite(b)
    return out


def chemin_anim(nom):
    p = nom if nom.lower().endswith(".fbx") and os.path.isfile(nom) else os.path.join(ANIMATIONS, nom + ".fbx")
    if not os.path.isfile(p):
        dispo = sorted(os.path.splitext(f)[0] for f in os.listdir(ANIMATIONS) if f.lower().endswith(".fbx"))
        raise FileNotFoundError("animation inconnue : %s (disponibles : %s)" % (nom, ", ".join(dispo)))
    return p


def _charger_source(nom):
    """Importe l'armature Mixamo une seule fois, cachée du rendu."""
    if nom in _CACHE:
        return _CACHE[nom]
    avant = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=chemin_anim(nom), automatic_bone_orientation=False)
    neufs = [o for o in bpy.data.objects if o not in avant]
    src = next(o for o in neufs if o.type == "ARMATURE")
    for o in neufs:
        o.hide_render = True          # pas hide_viewport : la source ne serait plus évaluée
        if o.type == "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    act = src.animation_data.action
    f0, f1 = (int(round(x)) for x in act.frame_range)
    _CACHE[nom] = (src, act, f0, f1)
    return _CACHE[nom]


def _monde_os(arm, pb):
    return arm.matrix_world @ pb.matrix


def _repos_monde(arm, b):
    return arm.matrix_world @ b.matrix_local


def _rot(m):
    return m.to_3x3().normalized()


def _direction(m, b):
    """Direction monde d'un os (axe Y local) à partir de sa matrice monde."""
    return (_rot(m) @ Vector((0, 1, 0))).normalized()


def appliquer(arm, nom, debut=1, vitesse=1.0, de=None, a=None, bassin=True, action_nom=None,
              corrections=None):
    """Cuit l'animation `nom` sur l'armature `arm` à partir de l'image `debut`.
    de / a : plage d'images de la source à utiliser (défaut : toute l'animation).
    vitesse : 1.0 = vitesse réelle (30 i/s des deux côtés).
    corrections : {os: Matrix 3x3 monde} rotation ajoutée après transfert (ex. écarter
    les bras d'un sweat épais). Renvoie (action, derniere_image)."""
    src, act, f0, f1 = _charger_source(nom)
    de = f0 if de is None else de
    a = f1 if a is None else a
    sc = bpy.context.scene

    # alignement des poses de repos (source au repos, sans animation) ;
    # Blender 5 : l'action a des emplacements, il faut remettre le même au retour
    emplacement = src.animation_data.action_slot
    src.animation_data.action = None
    for pb in src.pose.bones:
        pb.matrix_basis = Matrix()
    bpy.context.view_layer.update()
    os_cible = [b for b in _ordre(arm) if src.pose.bones.get(b.name) is not None
                and not b.name.endswith(("_End", "4"))]
    corr = {}
    for b in os_cible:
        sb = src.data.bones[b.name]
        rs = _rot(_repos_monde(src, sb))
        rt = _rot(_repos_monde(arm, b))
        ds, dt = (rs @ Vector((0, 1, 0))).normalized(), (rt @ Vector((0, 1, 0))).normalized()
        align = dt.rotation_difference(ds).to_matrix()
        corr[b.name] = rs.inverted() @ align @ rt
    # hauteur du bassin pour l'échelle des déplacements
    hs = _repos_monde(src, src.data.bones[os_cible[0].name]).to_translation()
    ht = _repos_monde(arm, os_cible[0]).to_translation()
    sol_s = min((_repos_monde(src, b).to_translation().z for b in src.data.bones), default=0.0)
    sol_t = min((_repos_monde(arm, b).to_translation().z for b in arm.data.bones), default=0.0)
    echelle = (ht.z - sol_t) / max(1e-6, (hs.z - sol_s))
    src.animation_data.action = act
    if emplacement is not None:
        src.animation_data.action_slot = emplacement

    aw = _rot(arm.matrix_world)
    aw_inv = aw.inverted()
    if arm.animation_data is None:
        arm.animation_data_create()
    if arm.animation_data.action is None:
        arm.animation_data.action = bpy.data.actions.new(action_nom or ("anim_" + arm.name))
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"

    n = int((a - de) / vitesse) + 1
    racine = os_cible[0].name
    for i in range(n):
        fs = de + i * vitesse
        sc.frame_set(int(fs), subframe=fs - int(fs))
        mondes = {}
        for b in os_cible:
            m = _rot(_monde_os(src, src.pose.bones[b.name])) @ corr[b.name]
            if corrections and b.name in corrections:
                m = corrections[b.name] @ m
            mondes[b.name] = m
        fr = debut + i
        for b in os_cible:
            pb = arm.pose.bones[b.name]
            m_arm = aw_inv @ mondes[b.name]                       # rotation voulue, espace armature
            if b.parent is not None and b.parent.name in mondes:
                parent_arm = aw_inv @ mondes[b.parent.name]
                rel_repos = _rot(b.parent.matrix_local).inverted() @ _rot(b.matrix_local)
                local = rel_repos.inverted() @ parent_arm.inverted() @ m_arm
            else:
                local = _rot(b.matrix_local).inverted() @ m_arm
            pb.rotation_quaternion = local.to_quaternion()
            pb.keyframe_insert("rotation_quaternion", frame=fr)
        if bassin:
            pb = arm.pose.bones[racine]
            ps = _monde_os(src, src.pose.bones[racine]).to_translation()
            delta = (ps - hs) * echelle
            delta.z = (ps.z - sol_s) * echelle + sol_t - ht.z
            loc_arm = arm.matrix_world.inverted().to_3x3() @ delta
            pb.location = _rot(arm.data.bones[racine].matrix_local).inverted() @ loc_arm
            pb.keyframe_insert("location", frame=fr)
    return arm.animation_data.action, debut + n - 1


def liste():
    return sorted(os.path.splitext(f)[0] for f in os.listdir(ANIMATIONS) if f.lower().endswith(".fbx"))


# ---------------------------------------------------------------------------
# Échantillonnage sans frame_set, dans le repère du personnage (v2, 15/10/2026)
# ---------------------------------------------------------------------------
# `Transfert(arm, nom).pose(image_source)` renvoie les rotations locales de chaque os
# (et le déplacement du bassin) pour n'importe quelle image (fractionnaire) de la
# capture, sans toucher à la scène : on peut ainsi mélanger deux extraits image par
# image (fondus) et poser les clés en bloc. Différences avec `appliquer` :
# - la source est évaluée directement depuis ses f-courbes (rapide, déterministe) ;
# - tout est calculé dans le repère de l'armature du personnage (`repere`), donc la
#   rotation du personnage au sol (`tourne`) n'est pas annulée par le transfert ;
# - seuls les membres (épaules, bras, mains, doigts, jambes, pieds) sont alignés sur
#   la pose de repos de la source (T contre A) ; bassin, colonne, cou et tête gardent
#   le repos du personnage et reçoivent la rotation de la source telle quelle (sinon
#   la tête Tripo, penchée de 14 degrés vers l'avant au repos, part en arrière : menton
#   en l'air).

import re  # noqa: E402

from mathutils import Quaternion  # noqa: E402

_SOURCES = {}
MEMBRES = ("Shoulder", "Arm", "Hand", "Leg", "Foot", "Toe")


def a_aligner(nom):
    n = _nom_court(nom)
    return any(k in n for k in MEMBRES)


def rotation_monde(angles):
    """[rx, ry, rz] en degrés autour des axes du repère du personnage -> Matrix 3x3
    (appliquée dans l'ordre z, y, x comme personnages_tripo.poser)."""
    import math
    rx, ry, rz = (float(a) for a in angles)
    return (Matrix.Rotation(math.radians(rx), 3, "X") @ Matrix.Rotation(math.radians(ry), 3, "Y")
            @ Matrix.Rotation(math.radians(rz), 3, "Z"))


class Source:
    """Capture Mixamo évaluée depuis ses f-courbes (matrices monde de chaque os)."""

    def __init__(self, nom):
        from bpy_extras import anim_utils
        self.nom = nom
        self.src, self.act, self.f0, self.f1 = _charger_source(nom)
        cb = anim_utils.action_get_channelbag_for_slot(self.act, self.src.animation_data.action_slot)
        fcs = cb.fcurves if cb else self.act.fcurves
        self.canaux = {}
        for fc in fcs:
            m = re.match(r'pose\.bones\["(.+?)"\]\.(location|rotation_quaternion|scale)$', fc.data_path)
            if m:
                self.canaux.setdefault(m.group(1), {}).setdefault(m.group(2), {})[fc.array_index] = fc
        self.ordre = [b.name for b in _ordre(self.src)]
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in self.src.data.bones}
        self.rel = {b.name: ((b.parent.matrix_local.inverted() @ b.matrix_local) if b.parent else b.matrix_local.copy())
                    for b in self.src.data.bones}
        self.mw = self.src.matrix_world.copy()
        self._cache = {}

    def _val(self, ch, nom, i, defaut, fs):
        fc = ch.get(nom, {}).get(i)
        return fc.evaluate(fs) if fc is not None else defaut

    def mondes(self, fs):
        """{os: matrice monde 4x4} à l'image source fs (fractionnaire permise)."""
        cle = round(float(fs), 3)
        if cle in self._cache:
            return self._cache[cle]
        fs = max(self.f0, min(self.f1, float(fs)))
        arm = {}
        for n in self.ordre:
            ch = self.canaux.get(n, {})
            loc = Vector([self._val(ch, "location", i, 0.0, fs) for i in range(3)])
            q = Quaternion([self._val(ch, "rotation_quaternion", i, 1.0 if i == 0 else 0.0, fs) for i in range(4)])
            q.normalize()
            s = Vector([self._val(ch, "scale", i, 1.0, fs) for i in range(3)])
            base = Matrix.LocRotScale(loc, q, s)
            p = self.parent[n]
            arm[n] = (arm[p] @ self.rel[n] @ base) if p else (self.rel[n] @ base)
        out = {n: self.mw @ m for n, m in arm.items()}
        if len(self._cache) > 4000:
            self._cache.clear()
        self._cache[cle] = out
        return out


def source(nom):
    if nom not in _SOURCES:
        _SOURCES[nom] = Source(nom)
    return _SOURCES[nom]


class Transfert:
    """Transfert d'une capture sur l'armature `arm` ; `repere` = matrice de l'armature dans
    le repère du personnage (défaut : arm.matrix_basis, l'armature étant enfant de la racine)."""

    def __init__(self, arm, nom, repere=None, aligner=a_aligner):
        self.arm = arm
        self.s = source(nom)
        src = self.s.src
        mw = (repere if repere is not None else arm.matrix_basis).copy()
        self.mw = mw
        self.rw_inv = _rot(mw).inverted()
        self.os = [b for b in _ordre(arm) if src.data.bones.get(b.name) is not None
                   and not b.name.endswith(("_End", "4"))]
        noms = {b.name for b in self.os}
        self.corr, self.rel_inv, self.repos_inv = {}, {}, {}
        for b in self.os:
            sb = src.data.bones[b.name]
            rs = _rot(self.s.mw @ sb.matrix_local)
            rt = _rot(mw @ b.matrix_local)
            if aligner(b.name):
                ds, dt = (rs @ Vector((0, 1, 0))).normalized(), (rt @ Vector((0, 1, 0))).normalized()
                align = dt.rotation_difference(ds).to_matrix()
            else:
                align = Matrix.Identity(3)
            self.corr[b.name] = rs.inverted() @ align @ rt
            if b.parent is not None and b.parent.name in noms:
                self.rel_inv[b.name] = (_rot(b.parent.matrix_local).inverted() @ _rot(b.matrix_local)).inverted()
            else:
                self.repos_inv[b.name] = _rot(b.matrix_local).inverted()
        self.enfants = {}
        for b in self.os:
            self.enfants[b.name] = [c.name for c in b.children_recursive if c.name in noms]
        r0 = self.os[0]
        self.racine = r0.name
        self.hs = (self.s.mw @ src.data.bones[r0.name].matrix_local).to_translation()
        self.ht = (mw @ r0.matrix_local).to_translation()
        self.sol_s = min((self.s.mw @ b.matrix_local).to_translation().z for b in src.data.bones)
        self.sol_t = min((mw @ b.matrix_local).to_translation().z for b in arm.data.bones)
        self.echelle = (self.ht.z - self.sol_t) / max(1e-6, (self.hs.z - self.sol_s))
        self.racine_inv = _rot(arm.data.bones[self.racine].matrix_local).inverted()

    def pose(self, fs, corrections=None, chaines=None, bassin=True):
        """Rotations locales {os: Quaternion} et location locale du bassin (ou None) à l'image fs.
        corrections / chaines : {nom court ou complet: Matrix 3x3} dans le repère du personnage ;
        une correction ne tourne que l'os (ses enfants gardent leur direction), une chaîne
        tourne l'os et tous ses descendants (le membre entier pivote autour de l'articulation)."""
        ms = self.s.mondes(fs)
        mondes = {b.name: _rot(ms[b.name]) @ self.corr[b.name] for b in self.os}
        def complet(n):
            return n if n in mondes else "mixamorig:" + n
        for n, R in (chaines or {}).items():
            n = complet(n)
            if n in mondes:
                for d in [n] + self.enfants.get(n, []):
                    mondes[d] = R @ mondes[d]
        for n, R in (corrections or {}).items():
            n = complet(n)
            if n in mondes:
                mondes[n] = R @ mondes[n]
        quats = {}
        for b in self.os:
            m_arm = self.rw_inv @ mondes[b.name]
            if b.name in self.rel_inv:
                parent_arm = self.rw_inv @ mondes[b.parent.name]
                local = self.rel_inv[b.name] @ parent_arm.inverted() @ m_arm
            else:
                local = self.repos_inv[b.name] @ m_arm
            quats[b.name] = local.to_quaternion()
        loc = None
        if bassin:
            ps = ms[self.racine].to_translation()
            delta = (ps - self.hs) * self.echelle
            delta.z = (ps.z - self.sol_s) * self.echelle + self.sol_t - self.ht.z
            if bassin == "z":
                delta.x = delta.y = 0.0
            loc = self.racine_inv @ (self.mw.inverted().to_3x3() @ delta)
        return quats, loc
