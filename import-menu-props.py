#!/usr/bin/env python3
"""Import the 3D menu scenes of the Escape from Tarkov main menu.

Each menu background in the game is a small 3D scene: the background video
mapped on a big box or curved screen, and in front of it a prop lit by the
scene's own lights: the ending's dog tag on its ball chain, the Lightkeeper's
amulet, the drone, the radio on its cord, the Labs keycard. Around it are the
scene's own extras: the blurred foreground of the ending skylines, the cultist
sign, the lens flares, the dust in the server room, the logo. This script
copies all of that out of a game install, with the props' own animations and
lights, so the wallpaper can draw the scene over its backgrounds:

    pip install UnityPy Pillow texture2ddecoder
    python import-menu-props.py "E:\\Battlestate Games\\EscapeFromTarkov"

It writes props/<scene>.js for each scene (meshes, materials, textures as AVIF
inside the file so they load the same way everywhere, animation curves and
lights, all packed small: see "Packing" below) and props/scenes.js, the small
index the wallpaper loads up front: each scene's camera, the surface its
video plays on and the camera effects. The scenes are listed in SCENES below;
after a game update that adds a menu background, add its level file there.

Writing AVIF needs Pillow 11.2 or newer. To pack scene files written by an
older version of this script, without the game:

    python import-menu-props.py --repack
"""

import argparse
import base64
import io
import json
import math
import os
import re
import struct
import sys
import zlib

try:
    from PIL import Image, features
except ImportError:
    sys.exit("This script needs Pillow: pip install Pillow")
try:
    import UnityPy
    from UnityPy.helpers.MeshHelper import MeshHandler
except ImportError:
    UnityPy = None  # only --repack works without it

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "props")

# Each menu scene: the level file it lives in and the node(s) under the
# scene's layout that make up its prop. The prop alone is what the wallpaper
# hangs in front of its own night skyline.
SCENES = [
    {"id": "for-humanity", "level": 695, "prop": ["DogtagContainer"]},
    {"id": "and-survived", "level": 693, "prop": ["DogtagContainer"]},
    {"id": "in-the-darkness", "level": 696, "prop": ["DogtagContainer"]},
    {"id": "didnt-escape", "level": 694, "prop": ["DogtagContainer"]},
    {"id": "unheard", "level": 513, "prop": ["AmuletContainer"]},
    {"id": "cyberpunk", "level": 543, "prop": ["QuadcopterContainer"]},
    {"id": "server-room", "level": 713, "prop": ["Portable_Radio", "Light"]},
    {"id": "halloween-2026", "level": 772, "prop": ["Badge_Card", "Light"]},
    # The older menus have no video: the background is a panorama mesh with
    # the picture in its emission map.
    {"id": "factory", "level": 178, "prop": ["LampContainer"], "static": True},
    {"id": "woods", "level": 179, "prop": ["BranchContainer"], "static": True},
    {"id": "labs", "level": 180, "prop": ["CameraContainer"], "static": True},
    # The game hangs one of three masks here (a bird, a rabbit or a fox),
    # picked in its compiled code; the level's renderer holds the bird. The
    # wallpaper uses the fox, the one in the menu screenshots it's matched to.
    {"id": "miami", "level": 690, "prop": ["MaskContainer"], "static": True,
     "swap": {"mm_miami-mask": "mm_miami-mask3"}},
]

# Nodes whose own renderers are the background itself (the video plays there,
# and the wallpaper shows the video), or that the main menu camera never sees.
BACKGROUND_PREFIXES = ("panorama", "Plane_Panorama")
SKIP_RENDERERS = ("Fake_Shadow", "Plane_Shadow", "Normal", "OffScreen", "Shit")
SKIP_NODES = ("Video", "Genius Camera", "AudioSources", "Shading")

MAX_TEXTURE = 1024
MAX_BACKGROUND = 2048  # the panorama pictures fill the screen
TEXTURE_SLOTS = ("_MainTex", "_BumpMap", "_SpecMap", "_Cube", "_EmissionMap")
COLOR_PARAMS = ("_Color", "_SpecColor", "_ReflectColor", "_EmissionColor", "_TintColor", "_SpecVals", "_DefVals")
FLOAT_PARAMS = ("_Glossness", "_Specularness", "_Glossiness", "_Cutoff", "_Shininess", "_BumpScale", "_NormalIntensity",
                "_FresPow", "_FresAdd", "_Specular", "_Gloss")

# Visible area of the main menu camera in its own normalized coordinates at
# 16:9, widened for wider screens and for the camera's mouse movement.
VIEW_X, VIEW_Y = 1.9, 1.35


# ---- Loading ------------------------------------------------------------------

def load_level(data_dir, level):
    """Load a level file with every .assets file it needs, recursively."""
    wanted = [f"level{level}"]
    loaded = set()
    paths = []
    while wanted:
        name = wanted.pop()
        if name in loaded:
            continue
        loaded.add(name)
        path = os.path.join(data_dir, name)
        if not os.path.isfile(path):
            continue
        paths.append(path)
        with open(path, "rb") as f:
            blob = f.read()
        for ref in set(re.findall(rb"(sharedassets\d+\.assets|resources\.assets|globalgamemanagers\.assets)", blob)):
            wanted.append(ref.decode())
    env = UnityPy.load(*paths)
    level_file = None
    for f in env.files.values():
        if getattr(f, "name", "") == f"level{level}":
            level_file = f
    return env, level_file


def safe_read(ptr):
    try:
        if ptr is None or getattr(ptr, "path_id", 0) == 0:
            return None
        return ptr.read()
    except Exception:
        return None


def components(go):
    out = []
    for c in go.m_Component:
        ptr = getattr(c, "component", None) or (c[1] if isinstance(c, (tuple, list)) else c)
        try:
            out.append(ptr.deref())
        except Exception:
            pass
    return out


def crc(text):
    return zlib.crc32(text.encode()) & 0xFFFFFFFF


def obj_key(obj):
    """A key that tells two assets apart even when they share a name."""
    reader = getattr(obj, "object_reader", None)
    if reader is not None:
        return (reader.assets_file.name, reader.path_id)
    return getattr(obj, "m_Name", id(obj))


# ---- Math -------------------------------------------------------------------

def trs_matrix(t, r, s):
    x, y, z, w = r
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    m = [
        [1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy)],
        [2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx)],
        [2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy)],
    ]
    return [
        [m[0][0] * s[0], m[0][1] * s[1], m[0][2] * s[2], t[0]],
        [m[1][0] * s[0], m[1][1] * s[1], m[1][2] * s[2], t[1]],
        [m[2][0] * s[0], m[2][1] * s[1], m[2][2] * s[2], t[2]],
        [0, 0, 0, 1],
    ]


def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def transform_point(m, p):
    return [m[r][0] * p[0] + m[r][1] * p[1] + m[r][2] * p[2] + m[r][3] for r in range(3)]


def rigid_inverse(m):
    """Inverse of a rotation + translation matrix (the camera has no scale)."""
    rt = [[m[c][r] for c in range(3)] for r in range(3)]
    t = [m[0][3], m[1][3], m[2][3]]
    out = [[rt[r][0], rt[r][1], rt[r][2], -sum(rt[r][k] * t[k] for k in range(3))] for r in range(3)]
    out.append([0, 0, 0, 1])
    return out


IDENTITY = [[1 if i == j else 0 for j in range(4)] for i in range(4)]


def column_major(m):
    return [round(m[r][c], 6) for c in range(4) for r in range(4)]


def unity_matrix(m):
    """UnityPy Matrix4x4f -> row-major nested list."""
    return [[getattr(m, f"e{r}{c}") for c in range(4)] for r in range(4)]


# ---- Scene graph --------------------------------------------------------------

class Node:
    def __init__(self, transform_obj):
        self.obj = transform_obj
        self.data = transform_obj.read()
        self.go = self.data.m_GameObject.read()
        self.name = self.go.m_Name
        self.active = bool(self.go.m_IsActive)
        p, r, s = self.data.m_LocalPosition, self.data.m_LocalRotation, self.data.m_LocalScale
        self.t = (p.x, p.y, p.z)
        self.r = (r.x, r.y, r.z, r.w)
        self.s = (s.x, s.y, s.z)
        self.children = []
        self.parent = None
        self.comps = None

    def local(self):
        return trs_matrix(self.t, self.r, self.s)

    def components(self):
        if self.comps is None:
            self.comps = components(self.go)
        return self.comps

    def component(self, type_name):
        return next((c for c in self.components() if c.type.name == type_name), None)


def build_tree(level_file):
    nodes = {}
    for obj in level_file.objects.values():
        if obj.type.name in ("Transform", "RectTransform"):
            try:
                nodes[obj.path_id] = Node(obj)
            except Exception:
                pass
    for node in nodes.values():
        for ch in node.data.m_Children:
            child = nodes.get(ch.path_id)
            if child:
                child.parent = node
                node.children.append(child)
    return [n for n in nodes.values() if n.parent is None]


def find(node, name):
    if node.name == name:
        return node
    for ch in node.children:
        hit = find(ch, name)
        if hit:
            return hit
    return None


def world(node, stop):
    """Matrix of node relative to the `stop` node (the scene root)."""
    chain = []
    while node is not None and node is not stop:
        chain.append(node)
        node = node.parent
    m = IDENTITY
    for n in reversed(chain):
        m = mat_mul(m, n.local())
    return m


def descendant_paths(node):
    """Animation binding path hash -> node, for the animator on `node`."""
    out = {0: node}

    def walk(n, prefix):
        for ch in n.children:
            path = f"{prefix}/{ch.name}" if prefix else ch.name
            out[crc(path)] = ch
            walk(ch, path)

    walk(node, "")
    return out


# ---- Camera ---------------------------------------------------------------------

class View:
    """The main menu camera, for culling what it can't see."""

    def __init__(self, cam_world, fov):
        self.inv = rigid_inverse(cam_world)
        self.tan_v = math.tan(math.radians(fov) / 2)
        self.tan_h = self.tan_v * 16 / 9

    def to_view(self, p):
        return transform_point(self.inv, p)

    def ndc(self, p):
        v = self.to_view(p)
        if v[2] <= 0.01:
            return None
        return (v[0] / v[2] / self.tan_h, v[1] / v[2] / self.tan_v)

    def sees(self, points):
        """True if any part of the box spanned by `points` is in view."""
        front = [self.ndc(p) for p in points]
        front = [q for q in front if q is not None]
        if not front:
            return False
        if len(front) < len(points):
            return True  # straddles the camera plane
        xs, ys = [q[0] for q in front], [q[1] for q in front]
        return max(xs) > -VIEW_X and min(xs) < VIEW_X and max(ys) > -VIEW_Y and min(ys) < VIEW_Y


def box_points(lo, hi):
    return [(x, y, z) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]


# ---- Textures ---------------------------------------------------------------

def is_dxt5nm(img):
    r = img.getchannel("R")
    lo, hi = r.getextrema()
    return lo > 240


def normal_map(img):
    img = img.convert("RGBA")
    if is_dxt5nm(img):
        x, y = img.getchannel("A"), img.getchannel("G")
    else:
        x, y = img.getchannel("R"), img.getchannel("G")
    # Rebuild z so the map works as a plain RGB normal map.
    xs, ys = x.load(), y.load()
    w, h = img.size
    zimg = Image.new("L", (w, h))
    zs = zimg.load()
    for j in range(h):
        for i in range(w):
            nx = xs[i, j] / 127.5 - 1
            ny = ys[i, j] / 127.5 - 1
            zs[i, j] = int(127.5 + 127.5 * math.sqrt(max(0.0, 1 - nx * nx - ny * ny)))
    return Image.merge("RGB", (x, y, zimg))


def encode_image(img, lossless=False, quality=90, limit=MAX_TEXTURE, exact=False):
    """WebP, for the film grain (noise keeps best as it is)."""
    buf = io.BytesIO()
    if max(img.size) > limit:
        scale = limit / max(img.size)
        img = img.resize((max(1, int(img.size[0] * scale)), max(1, int(img.size[1] * scale))), Image.LANCZOS)
    img.save(buf, "WEBP", lossless=lossless, quality=quality, method=6, exact=exact)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()


# The scene textures are AVIF: about half the size of WebP at the same look.
# Normal maps keep full colour resolution (4:4:4), since each channel is a
# direction. AVIF keeps the colour under alpha 0, where the props store their
# reflection mask.
AVIF_QUALITY = {"color": 80, "background": 80, "cube": 80, "normal": 85}


def encode_avif(img, kind="color", limit=MAX_TEXTURE):
    if max(img.size) > limit:
        scale = limit / max(img.size)
        img = img.resize((max(1, int(img.size[0] * scale)), max(1, int(img.size[1] * scale))), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, "AVIF", quality=AVIF_QUALITY[kind], speed=4,
             subsampling="4:4:4" if kind == "normal" else "4:2:0")
    return "data:image/avif;base64," + base64.b64encode(buf.getvalue()).decode()


DATA_DIR = None  # set by main()


def stream_bytes(tex):
    """A texture's pixel data, read from its .resS stream file when it has one."""
    data = bytes(tex.image_data or b"")
    sd = getattr(tex, "m_StreamData", None)
    if sd is not None and sd.path and sd.size and len(data) < sd.size:
        path = os.path.join(DATA_DIR, os.path.basename(sd.path))
        with open(path, "rb") as f:
            f.seek(sd.offset)
            data = f.read(sd.size)
    return data


def cubemap_faces(tex):
    """The six faces of a Cubemap as images (+X, -X, +Y, -Y, +Z, -Z), each
    face's rows in the order the GPU takes them."""
    import texture2ddecoder

    w, h = tex.m_Width, tex.m_Height
    data = stream_bytes(tex)
    if not data:
        raise ValueError("no pixel data")
    # Each face is stored with its whole mip chain; only the top level is used.
    face_bytes = len(data) // 6
    fmt = int(tex.m_TextureFormat)
    faces = []
    for i in range(6):
        chunk = data[i * face_bytes: (i + 1) * face_bytes]
        if fmt == 10:  # DXT1
            raw = texture2ddecoder.decode_bc1(chunk, w, h)
        elif fmt == 12:  # DXT5
            raw = texture2ddecoder.decode_bc3(chunk, w, h)
        elif fmt == 4:  # RGBA32
            faces.append(Image.frombytes("RGBA", (w, h), chunk[: w * h * 4]))
            continue
        elif fmt == 5:  # ARGB32
            faces.append(Image.frombytes("RGBA", (w, h), chunk[: w * h * 4], "raw", "ARGB"))
            continue
        elif fmt == 3:  # RGB24
            faces.append(Image.frombytes("RGB", (w, h), chunk[: w * h * 3]).convert("RGBA"))
            continue
        else:
            raise ValueError(f"cubemap format {fmt}")
        faces.append(Image.frombytes("RGBA", (w, h), raw, "raw", "BGRA"))
    return faces


class TextureStore:
    def __init__(self):
        self.items = {}

    def add(self, tex, role, image=None):
        key = f"{tex.m_Name}|{role}"
        if key in self.items:
            return key
        if role == "cube":
            faces = cubemap_faces(tex)
            self.items[key] = {"cube": [encode_avif(f.convert("RGB"), "cube") for f in faces]}
        else:
            img = image or tex.image
            if role == "background":
                self.items[key] = {"src": encode_avif(img.convert("RGB"), "background", limit=MAX_BACKGROUND)}
            elif role == "normal":
                self.items[key] = {"src": encode_avif(normal_map(img), "normal")}
            else:
                has_alpha = img.mode == "RGBA" and img.getchannel("A").getextrema()[0] < 255
                # On the props the alpha is the reflection mask, not
                # transparency, so the colour under alpha 0 must survive.
                self.items[key] = {"src": encode_avif(img.convert("RGBA" if has_alpha else "RGB"), "color")}
        print(f"    texture {tex.m_Name} ({role}) {img_size(tex)}")
        return key


def img_size(tex):
    return f"{getattr(tex, 'm_Width', '?')}x{getattr(tex, 'm_Height', '?')}"


# ---- Materials and meshes -------------------------------------------------------

def shader_name(mat):
    sh = safe_read(mat.m_Shader)
    if sh is None:
        return ""
    form = getattr(sh, "m_ParsedForm", None)
    if form is not None and getattr(form, "m_Name", ""):
        return form.m_Name
    return getattr(sh, "m_Name", "") or ""


def export_material(mat, textures):
    props = mat.m_SavedProperties
    shader = shader_name(mat)
    out = {"name": mat.m_Name, "shader": shader, "textures": {}, "colors": {}, "floats": {}}
    # A Standard material with a black colour shows only its emission map:
    # the panorama pictures of the older menus.
    base = dict(props.m_Colors).get("_Color")
    emissive = shader.startswith("Standard") and base is not None and max(base.r, base.g, base.b) < 0.01
    for key, env in props.m_TexEnvs:
        if key not in TEXTURE_SLOTS:
            continue
        tex = safe_read(env.m_Texture)
        if tex is None or type(tex).__name__ not in ("Texture2D", "Cubemap"):
            continue
        role = {"_BumpMap": "normal", "_Cube": "cube"}.get(key, "background" if emissive and key == "_EmissionMap" else "color")
        if (role == "cube") != (type(tex).__name__ == "Cubemap"):
            continue
        try:
            out["textures"][key] = textures.add(tex, role)
        except Exception as e:
            print(f"    skipped {key} of {mat.m_Name}: {e}")
        if env.m_Scale.x != 1 or env.m_Scale.y != 1 or env.m_Offset.x or env.m_Offset.y:
            out.setdefault("st", {})[key] = [round(env.m_Scale.x, 4), round(env.m_Scale.y, 4),
                                             round(env.m_Offset.x, 4), round(env.m_Offset.y, 4)]
    for key, c in props.m_Colors:
        if key in COLOR_PARAMS:
            out["colors"][key] = [round(c.r, 4), round(c.g, 4), round(c.b, 4), round(c.a, 4)]
    for key, v in props.m_Floats:
        if key in FLOAT_PARAMS:
            out["floats"][key] = round(v, 4)
    if emissive and "_EmissionMap" in out["textures"]:
        e = out["colors"].get("_EmissionColor", [1, 1, 1, 1])
        out["colors"]["_Color"] = [e[0], e[1], e[2], 1.0]
        out["textures"]["_MainTex"] = out["textures"].pop("_EmissionMap")
        out["unlit"] = True
        out["blend"] = "opaque"
        return out
    low = (shader + " " + mat.m_Name).lower()
    queue = getattr(mat, "m_CustomRenderQueue", -1)
    if shader.startswith(("Unlit/", "Sprites/", "Particles/")) or "flare" in low:
        out["unlit"] = True
    if shader == "EFT/BumpedGlass":
        # Blended One One: the glass only adds its reflections and highlights.
        out["blend"] = "glass"
    elif "additive" in low or "particles/add" in low:
        out["blend"] = "add"
    elif "cutout" in low or "alphatest" in low:
        out["blend"] = "cutout"
    elif "decal" in low or "transparent" in low or "glass" in low or "blend" in low or "sprites/" in low or (queue and queue >= 2900):
        out["blend"] = "alpha"
    else:
        out["blend"] = "opaque"
    return out


def b64(fmt, values):
    return base64.b64encode(struct.pack("<%d%s" % (len(values), fmt), *values)).decode()


def snorm(values):
    return b64("h", [max(-32767, min(32767, int(round(c * 32767)))) for c in values])


def export_mesh(mesh, skinned):
    """Mesh buffers, plus the local bounds of each submesh for culling."""
    h = MeshHandler(mesh)
    h.process()
    n = h.m_VertexCount
    pos = [c for v in h.m_Vertices for c in v]
    data = {"name": mesh.m_Name, "vertexCount": n, "position": b64("f", [round(c, 7) for c in pos])}
    if h.m_Normals:
        # Some meshes keep four values per normal; the wallpaper reads three.
        data["normal"] = snorm([c for v in h.m_Normals for c in v[:3]])
    if h.m_Tangents:
        data["tangent"] = snorm([c for v in h.m_Tangents for c in v])
    if h.m_UV0:
        data["uv"] = b64("f", [c for v in h.m_UV0 for c in v])
    if skinned and h.m_BoneIndices and h.m_BoneWeights:
        # Unity can keep 1, 2 or 4 bones per vertex; the wallpaper always
        # reads 4, with the weights adding up to 1.
        idx, wts = [], []
        for vi, vw in zip(h.m_BoneIndices, h.m_BoneWeights):
            vi, vw = list(vi)[:4], list(vw)[:4]
            vi += [0] * (4 - len(vi))
            vw += [0.0] * (4 - len(vw))
            total = sum(vw)
            vw = [w / total for w in vw] if total > 0 else [1.0, 0.0, 0.0, 0.0]
            q = [int(round(w * 255)) for w in vw]
            q[q.index(max(q))] += 255 - sum(q)
            idx += [int(i) for i in vi]
            wts += q
        data["boneIndex"] = b64("B", idx)
        data["boneWeight"] = b64("B", wts)
    indices = list(h.m_IndexBuffer)
    bytes_per = 2 if h.m_Use16BitIndices else 4
    subs = []
    for sm in mesh.m_SubMeshes:
        if int(sm.topology) != 0:
            continue
        subs.append({"start": sm.firstByte // bytes_per, "count": sm.indexCount, "baseVertex": getattr(sm, "baseVertex", 0)})
    idx = indices[:]
    bounds = []
    for s in subs:
        lo, hi = [math.inf] * 3, [-math.inf] * 3
        for k in range(s["start"], s["start"] + s["count"]):
            idx[k] += s["baseVertex"]  # fold baseVertex in so the renderer can ignore it
            v = h.m_Vertices[idx[k]]
            for a in range(3):
                lo[a], hi[a] = min(lo[a], v[a]), max(hi[a], v[a])
        bounds.append((lo, hi))
    big = max(idx) > 65535 if idx else False
    data["indexType"] = "u32" if big else "u16"
    data["index"] = b64("I" if big else "H", idx)
    data["submeshes"] = [{"start": s["start"], "count": s["count"]} for s in subs]
    return data, bounds


def sprite_mesh(name, w, h, pivot):
    x0, y0 = -pivot[0] * w, -pivot[1] * h
    pos = [x0, y0, 0, x0 + w, y0, 0, x0 + w, y0 + h, 0, x0, y0 + h, 0]
    return {"name": name, "vertexCount": 4, "position": b64("f", pos),
            "normal": snorm([0, 0, -1] * 4), "uv": b64("f", [0, 0, 1, 0, 1, 1, 0, 1]),
            "indexType": "u16", "index": b64("H", [0, 1, 2, 0, 2, 3]),
            "submeshes": [{"start": 0, "count": 6}]}


# ---- Animation clips ---------------------------------------------------------------

TRANSFORM_CURVES = {1: ("position", 3), 2: ("rotation", 4), 3: ("scale", 3), 4: ("euler", 3)}
NAMED = {crc("m_Intensity"): "intensity", crc("m_IsActive"): "active", crc("m_Range"): "range",
         crc("m_Color.r"): "color.r", crc("m_Color.g"): "color.g", crc("m_Color.b"): "color.b"}
MATERIAL_PROPS = ("_MainTex_ST", "_Color", "_EmissionColor", "_TintColor")
MATERIAL_HASHES = {crc(p) & 0x0FFFFFFF: p for p in MATERIAL_PROPS}


def curve_slices(clip):
    """Curve index -> encoded curve, from the clip's streamed, dense and constant parts."""
    data = clip.m_MuscleClip.m_Clip.data
    streamed, dense, const = data.m_StreamedClip, data.m_DenseClip, data.m_ConstantClip
    curves = {}
    raw = struct.pack("<%dI" % len(streamed.data), *streamed.data)
    off = 0
    frames = []
    while off < len(raw):
        t, n = struct.unpack_from("<fi", raw, off)
        off += 8
        keys = []
        for _ in range(n):
            keys.append(struct.unpack_from("<i4f", raw, off))
            off += 20
        frames.append((t, keys))
    # The first and last frames are sentinels at -inf and +inf.
    for t, keys in frames[1:-1]:
        for index, a, b, c, d in keys:
            curves.setdefault(index, []).extend([round(t, 5), a, b, c, d])
    for index, flat in curves.items():
        curves[index] = {"k": [round(v, 6) for v in flat]}
    base = streamed.curveCount
    if dense.m_CurveCount:
        samples = list(dense.m_SampleArray)
        for c in range(dense.m_CurveCount):
            curves[base + c] = {"s": [round(samples[f * dense.m_CurveCount + c], 6) for f in range(dense.m_FrameCount)],
                                "rate": dense.m_SampleRate, "t0": round(dense.m_BeginTime, 5)}
    base += dense.m_CurveCount
    for i, v in enumerate(const.data):
        curves[base + i] = {"v": round(v, 6)}
    return curves


def export_clip(clip, animator_node, index_of):
    curves = curve_slices(clip)
    paths = descendant_paths(animator_node)
    tracks = []
    cursor = 0
    for b in clip.m_ClipBindingConstant.genericBindings:
        type_id, attr = int(b.typeID), int(b.attribute)
        if type_id == 4:
            prop, width = TRANSFORM_CURVES.get(attr, (None, 1))
        elif type_id == 23 and int(b.customType) == 22:
            name = MATERIAL_HASHES.get(attr & 0x0FFFFFFF)
            prop, width = (f"material.{name}.{attr >> 28}" if name else None), 1
        else:
            prop, width = NAMED.get(attr), 1
            if prop and type_id == 108:
                prop = "light." + prop
        target = paths.get(int(b.path))
        if prop and target is not None and id(target) in index_of:
            track = {"node": index_of[id(target)], "prop": prop,
                     "curves": [curves.get(cursor + i, {"v": 0}) for i in range(width)]}
            if prop == "euler":
                # Euler curves keep the rotation order of the program they
                # were made in: 0 XYZ ... 4 ZXY (Unity's own) ... 5 ZYX.
                track["order"] = int(b.customType)
            tracks.append(track)
        cursor += width
    mc = clip.m_MuscleClip
    return {"name": clip.m_Name, "start": round(mc.m_StartTime, 5), "stop": round(mc.m_StopTime, 5),
            "loop": bool(mc.m_LoopTime), "tracks": tracks}


# ---- Game scripts (values read from the scene, not code) ---------------------------

def mono_body(comp):
    raw = comp.get_raw_data()
    n = struct.unpack_from("<i", raw, 28)[0]
    return raw[32 + ((n + 3) & ~3):]


def script_name(comp, env_files):
    raw = comp.get_raw_data()
    fid, pid = struct.unpack_from("<iq", raw, 16)
    af = comp.assets_file
    try:
        target = af if fid == 0 else env_files.get(af.externals[fid - 1].path.split("/")[-1])
        return target.objects[pid].read().m_ClassName
    except Exception:
        return ""


def physics_simulator(body):
    """CW2 PhysicsSimulator on the amulet and the drone: how much a sideways
    mouse movement turns them, and the slow idle wobble on each axis."""
    out = {}
    try:
        # Where the weight hangs from: the node's own position minus this offset.
        out["offset"] = [round(v, 4) for v in struct.unpack_from("<3f", body, 0)]
    except struct.error:
        pass
    m = re.search(rb"\x07\x00\x00\x00Mouse X\x00", body)
    if m:
        out["mouseX"] = round(struct.unpack_from("<f", body, m.end())[0], 6)
    try:
        count = struct.unpack_from("<i", body, 108)[0]
        if 0 < count <= 6:
            wobble = []
            for k in range(count):
                speed, amp, _, seed = struct.unpack_from("<4f", body, 112 + k * 36)
                axis = struct.unpack_from("<i", body, 112 + k * 36 + 32)[0]
                wobble.append({"speed": round(speed, 5), "amount": round(amp, 6), "seed": round(seed, 3), "axis": axis})
            out["wobble"] = wobble
    except struct.error:
        pass
    return out or None


def lab_camera(body):
    """EnvironmentLabCameraAnimator on the Labs security camera. Its saved
    values reference the menu camera and the three moving parts of the mount
    (the pan joint, the tilt joint and the sliding lens), then hold the tilt
    and pan limits in degrees, a turning speed, and the lens's two positions.
    The field meanings are read from the values and the parts they move."""
    try:
        pids = [struct.unpack_from("<iq", body, off)[1] for off in (0, 12, 24, 36)]
        f = lambda off: round(struct.unpack_from("<f", body, off)[0], 4)
        return {
            "pan": pids[1], "tilt": pids[2], "lens": pids[3],
            "tiltRange": [f(48), f(60)],
            "panRange": [f(92), f(80)],
            "speed": f(96),
            "lensFrom": [f(132), f(136), f(140)],
            "lensTo": [f(144), f(148), f(152)],
        }
    except struct.error:
        return None


def post_effects(env_files, camera_node):
    """The menu camera's effect profile: chromatic aberration, film grain,
    vignette and bloom strengths, read from the RenderStack profile assets."""
    out = {}
    for comp in camera_node.components():
        if comp.type.name != "MonoBehaviour" or script_name(comp, env_files) != "RenderStackBehavior":
            continue
        body = mono_body(comp)
        fid, pid = struct.unpack_from("<iq", body, 0)
        af = comp.assets_file
        try:
            target = af if fid == 0 else env_files.get(af.externals[fid - 1].path.split("/")[-1])
            profile = target.objects[pid]
        except Exception:
            continue
        pbody = mono_body(profile)
        for i in range(0, len(pbody) - 11, 4):
            efid, epid = struct.unpack_from("<iq", pbody, i)
            if not (0 <= efid < 64 and epid > 0):
                continue
            try:
                eaf = profile.assets_file
                etarget = eaf if efid == 0 else env_files.get(eaf.externals[efid - 1].path.split("/")[-1])
                effect = etarget.objects.get(epid)
            except Exception:
                continue
            if effect is None or effect.type.name != "MonoBehaviour":
                continue
            kind = script_name(effect, env_files)
            ebody = mono_body(effect)
            floats = [struct.unpack_from("<f", ebody, k)[0] for k in range(0, len(ebody) - 3, 4)]
            if kind == "ChromaticAberrationProfile" and len(floats) > 8:
                out["chromaticAberration"] = round(floats[8], 5)
            elif kind == "FilmicNoiseProfile" and len(floats) > 8:
                out["grain"] = round(floats[8], 4)
                for k in range(0, len(ebody) - 11, 4):
                    tfid, tpid = struct.unpack_from("<iq", ebody, k)
                    if not (0 <= tfid < 64 and tpid > 0):
                        continue
                    try:
                        taf = effect.assets_file
                        ttarget = taf if tfid == 0 else env_files.get(taf.externals[tfid - 1].path.split("/")[-1])
                        tobj = ttarget.objects.get(tpid)
                        if tobj is not None and tobj.type.name == "Texture2D":
                            out["_grainTexture"] = tobj.read()
                            break
                    except Exception:
                        continue
            elif kind == "VignetteProfile" and len(floats) > 14:
                out["vignette"] = {"intensity": round(floats[8], 4), "smoothness": round(floats[9], 4),
                                   "roundness": round(floats[10], 4),
                                   "color": [round(v, 4) for v in floats[11:15]]}
            elif kind == "BloomProfile" and len(floats) > 9:
                out["bloom"] = {"threshold": round(floats[7], 4), "intensity": round(floats[9], 4)}
            elif kind == "MotionBlurProfile" and len(floats) > 8:
                out["motionBlur"] = round(floats[8], 4)
    return out


# ---- Export ---------------------------------------------------------------------

class SceneExporter:
    def __init__(self, env, scene_root, layout, view, prop_names, static=False, swap=None):
        self.static = static
        self.swap = swap or {}
        self.env_files = {f.name: f for f in env.files.values() if hasattr(f, "objects")}
        self.root = scene_root
        self.layout = layout
        self.view = view
        self.prop_names = prop_names
        self.textures = TextureStore()
        self.nodes, self.index_of = [], {}
        self.materials, self.mat_index = [], {}
        self.meshes, self.mesh_cache = [], {}
        self.lights, self.anims = [], []
        self.may_activate = set()

    def world(self, node):
        return world(node, self.root)

    def find_material(self, name):
        for f in self.env_files.values():
            for obj in f.objects.values():
                if obj.type.name == "Material":
                    mat = obj.read()
                    if mat.m_Name == name:
                        return mat
        return None

    def material_ref(self, mat):
        if mat is None:
            return -1
        if mat.m_Name in self.swap:
            mat = self.find_material(self.swap[mat.m_Name]) or mat
        key = obj_key(mat)
        if key not in self.mat_index:
            self.mat_index[key] = len(self.materials)
            self.materials.append(export_material(mat, self.textures))
        return self.mat_index[key]

    def skipped(self, node):
        # "...CameraContainer" is the menu camera's rig (LabaCameraContainer and
        # the like), but the Labs security camera prop is named CameraContainer
        # too, so a prop of that name is kept.
        if node.name in self.prop_names:
            return False
        return node.name in SKIP_NODES or node.name.endswith("CameraContainer")

    def mark_animated(self, node):
        """Nodes an animation switches on must be kept even while inactive."""
        for comp in node.components():
            if comp.type.name != "Animator":
                continue
            ctrl = safe_read(comp.read().m_Controller)
            for cp in getattr(ctrl, "m_AnimationClips", []) or []:
                clip = safe_read(cp)
                if clip is None:
                    continue
                paths = descendant_paths(node)
                for b in clip.m_ClipBindingConstant.genericBindings:
                    if int(b.typeID) == 1 and int(b.attribute) == crc("m_IsActive"):
                        target = paths.get(int(b.path))
                        if target is not None:
                            self.may_activate.add(id(target))
        for ch in node.children:
            self.mark_animated(ch)

    def visit(self, node, parent, in_prop):
        if self.skipped(node):
            return
        if not node.active and id(node) not in self.may_activate:
            return
        in_prop = in_prop or node.name in self.prop_names
        idx = len(self.nodes)
        self.index_of[id(node)] = idx
        entry = {"name": node.name, "parent": parent, "t": [round(v, 6) for v in node.t],
                 "r": [round(v, 6) for v in node.r], "s": [round(v, 6) for v in node.s]}
        if not node.active:
            entry["hidden"] = True
        if in_prop:
            entry["prop"] = True
        if node.name.startswith("decal_plane"):
            entry["logo"] = True
        self.nodes.append(entry)
        for ch in node.children:
            self.visit(ch, idx, in_prop)

    def export_renderers(self):
        for nid, idx in list(self.index_of.items()):
            node = self.node_by_id[nid]
            # The blurred foreground (trees, smoke) is a "front" layer inside
            # the panorama; To Fall in the Darkness spells it in lower case.
            if node.name.startswith(BACKGROUND_PREFIXES) and "front" not in node.name.lower() and not self.static:
                continue
            if node.name.startswith(SKIP_RENDERERS):
                continue
            m = self.world(node)
            filt, rend = node.component("MeshFilter"), node.component("MeshRenderer")
            smr, spr = node.component("SkinnedMeshRenderer"), node.component("SpriteRenderer")
            if filt and rend:
                r = rend.read()
                if not getattr(r, "m_Enabled", True):
                    continue
                mesh = safe_read(filt.read().m_Mesh)
                if mesh is None:
                    continue
                mats = [safe_read(p) for p in r.m_Materials]
                if any(mt is not None and mt.m_Name == "Default-Material" for mt in mats):
                    continue
                # The dust is a particle mesh the game expands on the GPU;
                # the wallpaper draws its own dust from the dust box instead.
                if any(mt is not None and "DustParticles" in shader_name(mt) for mt in mats):
                    continue
                key = obj_key(mesh)
                if key not in self.mesh_cache:
                    data, bounds = export_mesh(mesh, False)
                    self.mesh_cache[key] = (len(self.meshes), bounds)
                    self.meshes.append(data)
                mi, bounds = self.mesh_cache[key]
                refs = []
                # A panorama-only scene keeps every part of its panorama: Miami's
                # turns, bringing the parts behind the camera into view.
                whole = self.static and node.name.startswith(BACKGROUND_PREFIXES)
                for si, (lo, hi) in enumerate(bounds):
                    seen = si < len(mats) and (whole or self.view.sees([transform_point(m, p) for p in box_points(lo, hi)]))
                    refs.append(self.material_ref(mats[si]) if seen and mats[si] is not None else -1)
                if all(x < 0 for x in refs):
                    continue
                self.meshes[mi].setdefault("draws", []).append({"node": idx, "materials": refs})
                print(f"    mesh {mesh.m_Name} on {node.name} ({self.meshes[mi]['vertexCount']} vertices)")
            elif smr:
                r = smr.read()
                mesh = safe_read(r.m_Mesh)
                if mesh is None:
                    continue
                bones = []
                for b in r.m_Bones:
                    hit = next((i for k, i in self.index_of.items() if self.node_by_id[k].obj.path_id == b.path_id), None)
                    bones.append(hit if hit is not None else -1)
                data, _ = export_mesh(mesh, True)
                data["skin"] = {"bones": bones, "bindposes": [column_major(unity_matrix(bp)) for bp in mesh.m_BindPose]}
                data["draws"] = [{"node": idx, "materials": [self.material_ref(safe_read(p)) for p in r.m_Materials]}]
                self.meshes.append(data)
                print(f"    skinned mesh {mesh.m_Name} ({data['vertexCount']} vertices, {len(bones)} bones)")
            elif spr:
                r = spr.read()
                sprite = safe_read(r.m_Sprite)
                if sprite is None:
                    continue
                ppu = sprite.m_PixelsToUnits or 100
                w, h = sprite.m_Rect.width / ppu, sprite.m_Rect.height / ppu
                pivot = getattr(sprite, "m_Pivot", None)
                pivot = (pivot.x, pivot.y) if pivot is not None else (0.5, 0.5)
                x0, y0 = -pivot[0] * w, -pivot[1] * h
                corners = [(x0, y0, 0), (x0 + w, y0, 0), (x0 + w, y0 + h, 0), (x0, y0 + h, 0)]
                if not self.view.sees([transform_point(m, p) for p in corners]):
                    continue
                tex = safe_read(sprite.m_RD.texture)
                key = self.textures.add(tex, "sprite", image=sprite.image) if tex is not None else None
                col = r.m_Color
                self.materials.append({"name": f"sprite {sprite.m_Name}", "shader": "Sprites/Default",
                                       "textures": {"_MainTex": key} if key else {},
                                       "colors": {"_Color": [round(col.r, 4), round(col.g, 4), round(col.b, 4), round(col.a, 4)]},
                                       "floats": {}, "blend": "alpha", "unlit": True, "doubleSided": True})
                mesh = sprite_mesh(sprite.m_Name, w, h, pivot)
                mesh["draws"] = [{"node": idx, "materials": [len(self.materials) - 1]}]
                self.meshes.append(mesh)
                print(f"    sprite {sprite.m_Name} on {node.name}")

    def export_lights(self):
        for nid, idx in self.index_of.items():
            node = self.node_by_id[nid]
            comp = node.component("Light")
            if comp is None:
                continue
            ld = comp.read()
            if not ld.m_Enabled:
                continue
            light = {
                "node": idx, "name": node.name,
                "type": {0: "spot", 1: "directional", 2: "point"}.get(int(ld.m_Type), "point"),
                "color": [round(ld.m_Color.r, 4), round(ld.m_Color.g, 4), round(ld.m_Color.b, 4)],
                "intensity": round(ld.m_Intensity, 3), "range": round(ld.m_Range, 3),
                "spotAngle": round(ld.m_SpotAngle, 2),
                # Render mode: 0 auto, 1 important, 2 not important. Glass
                # (drawn forward) gets highlights only from per-pixel lights.
                "mode": int(ld.m_RenderMode),
            }
            # Factory's bulb and the Unheard amulet carry a LightFlicker with
            # a one-second intensity loop, but the menu shows both lights
            # steady, so it isn't exported.
            self.lights.append(light)

    def export_flares(self):
        """Lens flare sources, each tied to the light it sits on or next to,
        so the flare dims and flickers with that light."""
        light_of = {l["node"]: i for i, l in enumerate(self.lights)}
        flares = []
        for nid, idx in self.index_of.items():
            node = self.node_by_id[nid]
            for mb in node.components():
                if mb.type.name != "MonoBehaviour" or script_name(mb, self.env_files) != "FlareLight":
                    continue
                body = mono_body(mb)
                try:
                    size, bright = struct.unpack_from("<2f", body, 0)
                except struct.error:
                    size, bright = 1.0, 1.0
                near = [node, node.parent] + (node.parent.children if node.parent else [])
                light = next((light_of[self.index_of[id(n)]] for n in near
                              if n is not None and id(n) in self.index_of and self.index_of[id(n)] in light_of), None)
                flare = {"node": idx, "size": round(size, 3), "brightness": round(bright, 3)}
                # The seventh value is how strong the flare shows: 1 and 0.77
                # on the Cyberpunk drone's lights, 0.229 on Factory's bulb and
                # 0.03 on the Unheard amulet's, which the game's menu barely shows.
                if len(body) >= 28:
                    flare["strength"] = round(struct.unpack_from("<f", body, 24)[0], 3)
                if light is not None:
                    flare["light"] = light
                flares.append(flare)
        return flares

    def export_animations(self):
        for nid, idx in self.index_of.items():
            node = self.node_by_id[nid]
            comp = node.component("Animator")
            if comp is None:
                continue
            ctrl = safe_read(comp.read().m_Controller)
            clips = [safe_read(c) for c in (getattr(ctrl, "m_AnimationClips", []) or [])]
            clips = [c for c in clips if c is not None]
            if not clips:
                continue
            anim = export_clip(clips[0], node, self.index_of)
            if anim["tracks"]:
                self.anims.append(anim)
                print(f"    animation {anim['name']} ({anim['stop'] - anim['start']:.2f} s, {len(anim['tracks'])} tracks)")

    def export_physics(self):
        for nid, idx in self.index_of.items():
            node = self.node_by_id[nid]
            for mb in node.components():
                if mb.type.name != "MonoBehaviour":
                    continue
                kind = script_name(mb, self.env_files)
                if kind == "PhysicsSimulator":
                    phys = physics_simulator(mono_body(mb))
                    if phys:
                        self.nodes[idx]["physics"] = phys
                elif kind == "ScreenPositionAnchor":
                    # Keeps the prop at a spot near a corner of the screen
                    # whatever the screen's shape: a corner (2 on all three
                    # menus that use it) and an offset from it.
                    body = mono_body(mb)
                    if len(body) >= 28:
                        corner = struct.unpack_from("<i", body, 16)[0]
                        offset = [round(v, 4) for v in struct.unpack_from("<2f", body, 20)]
                        self.nodes[idx]["anchor"] = {"corner": corner, "offset": offset}
                        print(f"    screen anchor: corner {corner}, offset {offset}")
                elif kind == "EnvironmentLabCameraAnimator":
                    cam = lab_camera(mono_body(mb))
                    if cam:
                        by_pid = {self.node_by_id[k].obj.path_id: i for k, i in self.index_of.items()}
                        for part in ("pan", "tilt", "lens"):
                            cam[part] = by_pid.get(cam[part], -1)
                        self.nodes[idx]["labCamera"] = cam
                        print(f"    security camera: pan {cam['panRange']}, tilt {cam['tiltRange']}")

    def export_dust(self):
        out = []
        for nid, idx in self.index_of.items():
            node = self.node_by_id[nid]
            for mb in node.components():
                if mb.type.name == "MonoBehaviour" and script_name(mb, self.env_files) == "LocalDustParticles":
                    m = self.world(node)
                    size = [math.sqrt(sum(m[r][c] ** 2 for r in range(3))) for c in range(3)]
                    entry = {"center": [round(m[r][3], 4) for r in range(3)], "size": [round(s, 4) for s in size]}
                    body = mono_body(mb)
                    if len(body) >= 44:
                        entry["count"] = struct.unpack_from("<i", body, 12)[0]
                        entry["color"] = [round(v, 4) for v in struct.unpack_from("<4f", body, 16)]
                        entry["speed"] = round(struct.unpack_from("<f", body, 40)[0], 4)
                    for pmb in (node.parent.components() if node.parent else []):
                        if pmb.type.name == "MonoBehaviour" and script_name(pmb, self.env_files) == "LocalDustParticlesParent":
                            pbody = mono_body(pmb)
                            if len(pbody) >= 24:
                                big, small = struct.unpack_from("<2f", pbody, 16)
                                entry["sizes"] = [round(small, 4), round(big, 4)]
                    out.append(entry)
        return out

    def run(self):
        self.node_by_id = {}

        def collect(n):
            self.node_by_id[id(n)] = n
            for ch in n.children:
                collect(ch)

        collect(self.root)
        self.mark_animated(self.root)
        for ch in self.root.children:
            self.visit(ch, -1, False)
        self.export_renderers()
        self.export_lights()
        self.export_animations()
        self.export_physics()
        out = {"nodes": self.nodes, "meshes": self.meshes, "materials": self.materials,
               "lights": self.lights, "anims": self.anims, "textures": self.textures.items}
        flares = self.export_flares()
        if flares:
            out["flares"] = flares
        dust = self.export_dust()
        if dust:
            out["dust"] = dust
        # Drop materials no draw uses (culled submeshes), keeping indices stable.
        return out


def video_surface(scene_root, view):
    """The surface the background video plays on, as points with their UVs,
    so the wallpaper can lay its video over the same spot."""
    best = None
    for node in iter_nodes(scene_root):
        player = node.component("VideoPlayer")
        if player is None or node.name.lower() == "noise":
            continue
        try:
            tree = player.read_typetree()
        except Exception:
            continue
        ref = tree.get("m_TargetMaterialRenderer") or {}
        target = node
        if ref.get("m_PathID"):
            target = next((n for n in iter_nodes(scene_root)
                           if any(c.path_id == ref["m_PathID"] for c in n.components())), None)
        if target is None or target.component("MeshFilter") is None:
            continue
        mesh = safe_read(target.component("MeshFilter").read().m_Mesh)
        if mesh is None:
            continue
        h = MeshHandler(mesh)
        h.process()
        rend = target.component("MeshRenderer").read()
        bpi = 2 if h.m_Use16BitIndices else 4
        m = world(target, scene_root)
        idx = list(h.m_IndexBuffer)
        for si, sm in enumerate(mesh.m_SubMeshes[: len(rend.m_Materials)]):
            verts = sorted(set(v + getattr(sm, "baseVertex", 0)
                               for v in idx[sm.firstByte // bpi: sm.firstByte // bpi + sm.indexCount]))
            pts = [(transform_point(m, h.m_Vertices[v]), h.m_UV0[v]) for v in verts]
            ndc = [view.ndc(p) for p, _ in pts]
            if any(q is None for q in ndc):
                continue
            xs, ys = [q[0] for q in ndc], [q[1] for q in ndc]
            area = max(0.0, min(max(xs), 1) - max(min(xs), -1)) * max(0.0, min(max(ys), 1) - max(min(ys), -1))
            if area > 0 and (best is None or area > best[0]):
                tris = idx[sm.firstByte // bpi: sm.firstByte // bpi + sm.indexCount]
                remap = {v: i for i, v in enumerate(verts)}
                mats = [safe_read(p) for p in rend.m_Materials]
                mat = mats[si] if si < len(mats) else None
                emission = [1.0, 1.0, 1.0]
                if mat is not None:
                    for key, c in mat.m_SavedProperties.m_Colors:
                        if key == "_EmissionColor":
                            emission = [round(c.r, 4), round(c.g, 4), round(c.b, 4)]
                mesh_out = {
                    "position": b64("f", [round(c, 5) for p, _ in pts for c in p]),
                    "uv": b64("f", [c for _, uv in pts for c in uv[:2]]),
                    "index": b64("H" if len(verts) < 65536 else "I",
                                 [remap[t + getattr(sm, "baseVertex", 0)] for t in tris]),
                    "indexType": "u16" if len(verts) < 65536 else "u32",
                }
                best = (area, pts, target.name, mesh_out, emission)
    if best is None:
        return None
    out = {"node": best[2], "points": [[round(c, 4) for c in p] + [round(uv[0], 4), round(uv[1], 4)]
                                       for p, uv in best[1]],
           "mesh": best[3], "emission": best[4]}
    # Unheard and Cyberpunk lay a noise video over the screen, added on top
    # in a colour of their own.
    for node in iter_nodes(scene_root):
        if node.name != "panorama_noise":
            continue
        rend = node.component("MeshRenderer")
        if rend is None or not rend.read().m_Enabled:
            continue
        for p in rend.read().m_Materials:
            mat = safe_read(p)
            if mat is None:
                continue
            for key, c in mat.m_SavedProperties.m_Colors:
                if key == "_EmissionColor":
                    out["noise"] = [round(c.r, 4), round(c.g, 4), round(c.b, 4)]
            break
    return out


def iter_nodes(node):
    yield node
    for ch in node.children:
        yield from iter_nodes(ch)


def scene_camera(level_file, scene_root):
    camera_node = find(scene_root, "MainMenuCamera")
    cam = {"fov": 60.0, "near": 0.05, "far": 1000.0, "matrix": column_major(IDENTITY)}
    if camera_node:
        comp = camera_node.component("Camera")
        if comp is not None:
            cd = comp.read()
            cam = {"fov": round(cd.field_of_view, 3), "near": cd.near_clip_plane, "far": cd.far_clip_plane,
                   "matrix": column_major(world(camera_node, scene_root))}
    ambient = None
    for obj in level_file.objects.values():
        if obj.type.name == "RenderSettings":
            rs = obj.read()
            col = lambda c: [round(c.r, 4), round(c.g, 4), round(c.b, 4)]
            ambient = {"mode": int(rs.m_AmbientMode), "sky": col(rs.m_AmbientSkyColor),
                       "equator": col(rs.m_AmbientEquatorColor), "ground": col(rs.m_AmbientGroundColor),
                       "intensity": round(rs.m_AmbientIntensity, 3)}
    return camera_node, cam, ambient


# ---- Packing ----------------------------------------------------------------------
#
# Before a scene is written its data is made as small as it can be without a
# visible difference:
#
# - The New Year ornament on the Woods branch is dropped. The game shows it
#   only around New Year and the menu has the bare branch (js/props.js hides
#   it by the same name).
# - Textures are AVIF (see encode_avif). Older scene files with WebP
#   textures are converted.
# - Mesh arrays are packed. Positions and UVs become 16-bit steps between
#   their lowest and highest values (on a prop a step is a few thousandths of
#   a millimetre, a texture UV a fraction of a texel); tangents keep 8 bits
#   (half a degree); normals, bone data and indices stay exact. Each array is
#   delta coded where that packs smaller (every value minus the one before
#   it, so neighbouring vertices give small numbers), its bytes are laid out
#   plane by plane (all low bytes, then all high bytes) and it is deflated.
#   js/props.js (unpackModel) reverses this with the browser's
#   DecompressionStream when the scene loads.

SEASONAL = re.compile("nyball", re.I)
PACK_TYPES = {"u8": ("B", 1), "i8": ("b", 1), "u16": ("H", 2), "i16": ("h", 2), "u32": ("I", 4), "f32": ("f", 4)}
# How each mesh array is stored by export_mesh: its struct format.
ARRAY_FORMATS = {"position": "f", "uv": "f", "normal": "h", "tangent": "h", "boneIndex": "B", "boneWeight": "B"}
UV_QUANTIZE_RANGE = 2  # UVs spread wider than this keep full floats (a step stays under 0.1 texel)


def unb64(fmt, text):
    raw = base64.b64decode(text)
    return list(struct.unpack("<%d%s" % (len(raw) // struct.calcsize(fmt), fmt), raw))


def pack_values(values, kind, comps, extra=None):
    """Store integer values of the given type, delta coded if that is smaller."""
    fmt, width = PACK_TYPES[kind]
    bits = width * 8
    mask = (1 << bits) - 1

    def body(vals):
        raw = struct.pack("<%d%s" % (len(vals), fmt), *vals)
        planes = b"".join(raw[b::width] for b in range(width)) if width > 1 else raw
        return zlib.compress(planes, 9)

    plain = body(values)
    best, delta = plain, False
    if kind != "f32" and len(values) > comps:
        unsigned = [v & mask for v in values]
        diffs = unsigned[:comps] + [(unsigned[i] - unsigned[i - comps]) & mask for i in range(comps, len(unsigned))]
        if kind.startswith("i"):
            # Back to the signed type's range; the bits are the same.
            half = 1 << (bits - 1)
            diffs = [d - (1 << bits) if d >= half else d for d in diffs]
        packed = body(diffs)
        if len(packed) < len(plain):
            best, delta = packed, True
    out = {"pack": kind, "c": comps}
    if delta:
        out["d"] = 1
    out.update(extra or {})
    out["z"] = base64.b64encode(best).decode()
    return out


def pack_floats(values, comps, max_range=None):
    """Floats as 16-bit steps between each component's lowest and highest value."""
    lo = [min(values[a::comps]) for a in range(comps)] if values else [0.0] * comps
    hi = [max(values[a::comps]) for a in range(comps)] if values else [0.0] * comps
    if max_range is not None and any(h - l > max_range for l, h in zip(lo, hi)):
        return pack_values(values, "f32", comps)
    q = []
    for i, v in enumerate(values):
        a = i % comps
        span = hi[a] - lo[a]
        q.append(int(round((v - lo[a]) / span * 65535)) if span > 0 else 0)
    return pack_values(q, "u16", comps, {"lo": lo, "hi": hi})


def pack_mesh_arrays(mesh):
    for key in ("position", "uv", "normal", "tangent", "boneIndex", "boneWeight", "index"):
        text = mesh.get(key)
        if not isinstance(text, str):
            continue  # absent, or packed already
        if key == "index":
            big = mesh.get("indexType") == "u32"
            mesh[key] = pack_values(unb64("I" if big else "H", text), "u32" if big else "u16", 1)
        elif key == "position":
            mesh[key] = pack_floats(unb64("f", text), 3)
        elif key == "uv":
            mesh[key] = pack_floats(unb64("f", text), 2, UV_QUANTIZE_RANGE)
        elif key == "normal":
            values = unb64("h", text)
            mesh[key] = pack_values(values, "i16", 4 if len(values) == mesh.get("vertexCount", 0) * 4 else 3)
        elif key == "tangent":
            values = unb64("h", text)
            mesh[key] = pack_values([int(round(v / 32767 * 127)) for v in values], "i8", 4, {"snorm": 1})
        else:
            mesh[key] = pack_values(unb64("B", text), "u8", 4)


def pack_texture(entry, key):
    """WebP textures from older scene files, as AVIF."""
    def convert(src, kind, limit=MAX_TEXTURE):
        if not src.startswith("data:image/webp"):
            return src
        img = Image.open(io.BytesIO(base64.b64decode(src.split(",", 1)[1])))
        img.load()
        if kind == "color" and img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGBA")
        return encode_avif(img, kind, limit)

    if "cube" in entry:
        entry["cube"] = [convert(f, "cube") for f in entry["cube"]]
    elif "src" in entry:
        role = key.rsplit("|", 1)[-1]
        if role == "normal":
            entry["src"] = convert(entry["src"], "normal")
        elif role == "background":
            entry["src"] = convert(entry["src"], "background", MAX_BACKGROUND)
        else:
            entry["src"] = convert(entry["src"], "color")


def pack_model(model):
    nodes = model.get("nodes", [])

    def seasonal(i):
        while i is not None and 0 <= i < len(nodes):
            if SEASONAL.search(nodes[i]["name"]):
                return True
            i = nodes[i]["parent"]
        return False

    meshes = []
    for mesh in model.get("meshes", []):
        mesh["draws"] = [d for d in mesh.get("draws", []) if not seasonal(d["node"])]
        if mesh["draws"]:
            meshes.append(mesh)
    model["meshes"] = meshes
    # Textures no material on a drawn mesh uses. The materials list keeps its
    # order: draws refer to materials by index.
    used = set()
    for mesh in meshes:
        for d in mesh["draws"]:
            for mi in d.get("materials", []):
                mat = model["materials"][mi] if 0 <= mi < len(model["materials"]) else None
                used.update((mat or {}).get("textures", {}).values())
    model["textures"] = {k: v for k, v in model.get("textures", {}).items() if k in used}

    for key, entry in model["textures"].items():
        pack_texture(entry, key)
    for mesh in meshes:
        pack_mesh_arrays(mesh)
    if model.get("screen"):
        pack_mesh_arrays(model["screen"])
    return model


def scene_js(scene_id, model):
    payload = json.dumps(model, separators=(",", ":"))
    return ("// Generated by import-menu-props.py from the game files. Do not edit.\n"
            "(window.MenuProps = window.MenuProps || { models: {}, scenes: {} }).models[%s] = %s;\n"
            % (json.dumps(scene_id), payload))


def repack():
    """Pack the scene files already in props/ (no game install needed)."""
    for scene in SCENES:
        path = os.path.join(OUT_DIR, scene["id"] + ".js")
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            text = f.read()
        start = text.index("{", text.index(".models["))
        model = json.loads(text[start:].rstrip().rstrip(";"))
        before = len(text)
        out = scene_js(scene["id"], pack_model(model))
        write_js(path, out)
        print(f"{scene['id']}: {before // 1024} KB -> {len(out) // 1024} KB")


def write_js(path, text):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("game_dir", nargs="?", help="the folder that contains EscapeFromTarkov.exe")
    parser.add_argument("--only", help="comma-separated scene ids to import")
    parser.add_argument("--repack", action="store_true",
                        help="pack the scene files already in props/ the current way, without the game")
    args = parser.parse_args()

    if not features.check("avif"):
        sys.exit("This Pillow can't write AVIF; Pillow 11.2 or newer can: pip install -U Pillow")
    if args.repack:
        repack()
        return
    if not args.game_dir:
        parser.error("give the game folder, or --repack")
    if UnityPy is None:
        sys.exit("This script needs UnityPy and Pillow: pip install UnityPy Pillow texture2ddecoder")

    data_dir = os.path.join(args.game_dir, "EscapeFromTarkov_Data")
    if not os.path.isdir(data_dir):
        sys.exit(f"Not a game folder (no EscapeFromTarkov_Data): {args.game_dir}")
    global DATA_DIR
    DATA_DIR = data_dir
    os.makedirs(OUT_DIR, exist_ok=True)

    index_path = os.path.join(OUT_DIR, "scenes.json")
    index = {}
    if os.path.isfile(index_path):
        with open(index_path, encoding="utf-8") as f:
            index = json.load(f)

    only = set(args.only.split(",")) if args.only else None
    shared = {}
    shared_path = os.path.join(OUT_DIR, "shared.json")
    if os.path.isfile(shared_path):
        with open(shared_path, encoding="utf-8") as f:
            shared = json.load(f)
    for scene in SCENES:
        if only and scene["id"] not in only:
            continue
        print(f"{scene['id']} (level{scene['level']})")
        env, level_file = load_level(data_dir, scene["level"])
        if level_file is None:
            print("  level file not found, skipped")
            continue
        tree = build_tree(level_file)
        scene_root = next((r for r in tree if r.name == "Environment UI Root"), None)
        if scene_root is None:
            print("  no Environment UI Root, skipped")
            continue
        layout = next((c for c in scene_root.children if c.name.endswith("Layout")), None)
        camera_node, cam, ambient = scene_camera(level_file, scene_root)
        cam_world = world(camera_node, scene_root) if camera_node else IDENTITY
        view = View(cam_world, cam["fov"])

        exporter = SceneExporter(env, scene_root, layout, view, set(scene["prop"]), scene.get("static", False), scene.get("swap"))
        model = exporter.run()
        surface = video_surface(scene_root, view)
        if surface:
            model["screen"] = dict(surface.pop("mesh"), emission=surface["emission"], noise=surface.get("noise"))
        text = scene_js(scene["id"], pack_model(model))
        write_js(os.path.join(OUT_DIR, scene["id"] + ".js"), text)
        print(f"  wrote props/{scene['id']}.js ({len(text) // 1024} KB)")

        entry = {"file": f"props/{scene['id']}.js", "camera": cam, "ambient": ambient}
        if scene.get("static"):
            entry["static"] = True
        if surface:
            entry["video"] = surface
        if camera_node:
            entry["post"] = post_effects(exporter.env_files, camera_node)
            grain_tex = entry["post"].pop("_grainTexture", None)
            if grain_tex is not None and "grain" not in shared:
                shared["grain"] = encode_image(grain_tex.image.convert("RGB"), quality=92)
                print(f"    grain texture {grain_tex.m_Name}")
        index[scene["id"]] = entry
        print(f"  camera fov {cam['fov']}, {len(model['lights'])} lights, {len(model['anims'])} animations,"
              f" video on {surface['node'] if surface else 'nothing'}")

    with open(index_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(index, f, indent=1)
    with open(shared_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(shared, f)
    write_js(os.path.join(OUT_DIR, "scenes.js"),
             "// Generated by import-menu-props.py from the game files. Do not edit.\n"
             "window.MenuProps = window.MenuProps || { models: {}, scenes: {} };\n"
             "window.MenuProps.scenes = %s;\n"
             "window.MenuProps.grain = %s;\n"
             % (json.dumps(index, indent=1), json.dumps(shared.get("grain"))))
    print("Done.")


if __name__ == "__main__":
    main()
