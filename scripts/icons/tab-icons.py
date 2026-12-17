"""
Mkan's search-tab icons, built and rendered from code (Blender 5.x, headless).

  blender -b --factory-startup -P scripts/icons/tab-icons.py -- <outdir> [probe]

Five small objects — globe, home, luggage cart, balloon, bell — each FRAMES long:
frame 1 is the resting pose, the last frame the selected one. `probe` renders only
those two. scripts/icons/pack.py turns the frames into one strip per icon.
"""
import bpy, bmesh, math, os, sys
from mathutils import Vector

out = sys.argv[sys.argv.index("--") + 1]
probe = "probe" in sys.argv
FRAMES = 30
SIZE = 162  # 54 css px at 3x

scene = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)


def mat(name, color, rough=0.5, metal=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    c = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    b.inputs["Base Color"].default_value = (*c, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if "Coat Weight" in b.inputs:
        b.inputs["Coat Weight"].default_value = coat
    return m


def add(name, bm, material, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), smooth=True, bevel=0.0):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    for mm in material if isinstance(material, list) else [material]:
        me.materials.append(mm)
    for p in me.polygons:
        p.use_smooth = smooth
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    o.location, o.rotation_euler = loc, rot
    o.parent = parent
    if bevel:
        b = o.modifiers.new("b", "BEVEL")
        b.width, b.segments, b.limit_method = bevel, 3, "ANGLE"
    return o


def empty(name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    scene.collection.objects.link(o)
    o.location, o.rotation_euler, o.parent = loc, rot, parent
    return o


def box(name, size, material, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.02):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    return add(name, bm, material, parent, loc, rot, smooth=False, bevel=bevel)


def ball(name, r, material, parent=None, loc=(0, 0, 0), scale=(1, 1, 1), seg=48):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=r)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    return add(name, bm, material, parent, loc)


def cyl(name, r, h, material, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), r2=None, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=r, radius2=r if r2 is None else r2, depth=h)
    o = add(name, bm, material, parent, loc, rot, smooth=True, bevel=bevel)
    o.data.set_sharp_from_angle(angle=math.radians(40))
    return o


def lathe(name, profile, material, parent=None, loc=(0, 0, 0), pick=None):
    """Spin (radius, z) pairs round Z. `pick(segment)` chooses the material slot."""
    bm, n, rings = bmesh.new(), 64, []
    for r, z in profile:
        rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            f = bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
            if pick:
                f.material_index = pick(i, n)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return add(name, bm, material, parent, loc)


def tube(name, pts, r, material, parent=None):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution = "3D", r, 6
    cu.use_fill_caps = True
    s = cu.splines.new("POLY")
    s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts):
        p.co = (*q, 1)
    s.use_smooth = True
    cu.materials.append(material)
    o = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(o)
    o.parent = parent
    return o


def ease(t):  # out with a small overshoot, like a toy settling
    t -= 1
    s = 1.15
    return t * t * ((s + 1) * t + s) + 1


def key(o, path, fn, index=-1):
    for f in range(1, FRAMES + 1):
        t = (f - 1) / (FRAMES - 1)
        v = fn(t)
        if index < 0:
            setattr(o, path, v)
        else:
            getattr(o, path)[index] = v
        o.keyframe_insert(path, index=index, frame=f)


D = math.radians
BRASS = mat("brass", "#A98245", 0.3, 0.95)
WOOD = mat("wood", "#5E3A22", 0.45, 0, 0.3)
DARK = mat("dark", "#2A2D33", 0.4, 0, 0.4)
STEEL = mat("steel", "#5F6A78", 0.2, 0.95)
LEAF, LEAF2 = mat("leaf", "#5E7D3A", 0.7), mat("leaf2", "#7F9C4C", 0.7)
RED = mat("red", "#A8263A", 0.4, 0, 0.3)


def build_all(root):
    SEA = mat("sea", "#E2D3A4", 0.4, 0, 0.5)
    tilt = empty("tilt", root, (0, 0, 0.18), (0, D(20), 0))
    # Land: coarse outlines in lon/lat, raised off the sea. Africa faces the front.
    land = {
        "af": [(-17, 15), (-6, 35), (10, 37), (32, 31), (43, 12), (51, 11), (40, -3), (40, -15), (32, -28), (20, -35), (12, -17), (9, 4), (-8, 4)],
        "ea": [(-10, 37), (-9, 43), (0, 49), (10, 55), (5, 61), (25, 71), (60, 69), (100, 76), (140, 72), (178, 66), (160, 60), (140, 54), (130, 42), (121, 30), (108, 20), (104, 2), (98, 14), (90, 22), (80, 8), (72, 20), (60, 25), (57, 18), (44, 13), (35, 31), (28, 37), (15, 41)],
        "na": [(-165, 65), (-125, 70), (-85, 70), (-60, 53), (-75, 40), (-81, 27), (-97, 26), (-88, 16), (-80, 9), (-105, 20), (-124, 40), (-130, 55)],
        "sa": [(-80, 8), (-60, 9), (-35, -7), (-48, -26), (-66, -45), (-72, -54), (-74, -40), (-70, -18), (-81, -5)],
        "au": [(114, -22), (130, -12), (142, -11), (153, -27), (145, -38), (131, -32), (115, -34)],
    }

    def region(lon, lat):
        for k, poly in land.items():
            inside = False
            for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
                if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                    inside = not inside
            if inside:
                return k
        return None

    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=240, v_segments=120, radius=0.86)

    def lonlat(v):
        v = v.normalized()
        return (math.degrees(math.atan2(v.y, v.x)) + 110 + 180) % 360 - 180, math.degrees(math.asin(v.z))

    for f in bm.faces:
        k = region(*lonlat(f.calc_center_median()))
        f.material_index = 0 if not k else 1 if k in ("af", "sa", "au") else 2
    for v in bm.verts:
        if region(*lonlat(v.co)):
            v.co *= 1.035
    g = add("globe", bm, [SEA, mat("land", "#B98A3C", 0.5, 0, 0.3), mat("land2", "#77894F", 0.5, 0, 0.3)], tilt)
    tube("arc", [(1.0 * math.cos(x), 0, 1.0 * math.sin(x)) for x in [D(90 + i * 180 / 40) for i in range(41)]], 0.055, BRASS, tilt)
    for z in (0.98, -0.98):
        cyl("pin", 0.05, 0.24, BRASS, tilt, (0, 0, z))
    cyl("stem", 0.08, 0.34, WOOD, root, (-0.22, 0, -0.93))
    lathe("foot", [(0, -1.22), (0.5, -1.22), (0.5, -1.15), (0.2, -1.07), (0.1, -1.0), (0, -1.0)], WOOD, root, (-0.22, 0, 0))
    key(g, "rotation_euler", lambda t: (0, 0, D(360) * ease(t)))


def grain(m, scale, depth, kind="WAVE", axis="Z"):
    """Fine relief, so tiles, weave and leaves read as material rather than plastic."""
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    co = nt.nodes.new("ShaderNodeTexCoord")
    tx = nt.nodes.new("ShaderNodeTexWave" if kind == "WAVE" else "ShaderNodeTexNoise")
    tx.inputs["Scale"].default_value = scale
    if kind == "WAVE":
        tx.bands_direction = axis
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = depth, 0.05
    nt.links.new(co.outputs["Object"], tx.inputs["Vector"])
    nt.links.new(next(o for o in tx.outputs if o.name in ("Fac", "Factor")), bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def build_homes(root):
    WALL, ROOF, GLASS = mat("wall", "#DDD6CA", 0.6), mat("roof", "#8E4630", 0.7), mat("glass", "#4E6F82", 0.15, 0, 0.6)
    turn = empty("turn", root, (-0.14, 0, 0))
    grain(ROOF, 3.4, 1.0)
    grain(WALL, 2.6, 0.35)
    for leaf in (LEAF, LEAF2):
        grain(leaf, 9, 1.0, "NOISE")
    box("body", (1.5, 1.15, 0.95), WALL, turn, (0, 0, -0.5))
    box("plinth", (1.62, 1.27, 0.12), mat("stone", "#9A8F84", 0.8), turn, (0, 0, -1.0))
    bm = bmesh.new()  # a hipped tile roof, the Kigali house
    e = [bm.verts.new(p) for p in [(-0.98, -0.8, 0), (0.98, -0.8, 0), (0.98, 0.8, 0), (-0.98, 0.8, 0)]]
    r = [bm.verts.new(p) for p in [(-0.34, 0, 0.66), (0.34, 0, 0.66)]]
    for f in [(e[0], e[1], r[1], r[0]), (e[1], e[2], r[1]), (e[2], e[3], r[0], r[1]), (e[3], e[0], r[0]), (e[3], e[2], e[1], e[0])]:
        bm.faces.new(f)
    add("roof", bm, ROOF, turn, (0, 0, -0.04), smooth=False, bevel=0.035)
    box("chimney", (0.17, 0.17, 0.5), mat("brick", "#A8452B", 0.7), turn, (-0.5, 0.18, 0.52))
    box("frame", (0.42, 0.06, 0.68), mat("trim", "#FFFFFF", 0.5), turn, (-0.22, -0.58, -0.62))
    box("inside", (0.34, 0.07, 0.6), DARK, turn, (-0.22, -0.583, -0.64), bevel=0)
    hinge = empty("hinge", turn, (-0.39, -0.63, -0.64))
    box("door", (0.34, 0.05, 0.6), RED, hinge, (0.17, 0, 0), bevel=0.012)
    ball("knob", 0.028, BRASS, hinge, (0.28, -0.045, 0))
    for x, y, rot in [(0.4, -0.58, 0), (0.76, 0, D(90))]:
        box("wf", (0.4, 0.05, 0.4), mat("trim2", "#FFFFFF", 0.5), turn, (x, y, -0.48), (0, 0, rot))
        box("wg", (0.31, 0.07, 0.31), GLASS, turn, (x, y, -0.48), (0, 0, rot), 0.01)
    cyl("trunk", 0.07, 0.8, WOOD, turn, (0.98, 0.55, -0.66))
    for i, (x, y, z, s) in enumerate([(0.98, 0.55, 0.1, 0.42), (1.22, 0.45, 0.32, 0.28), (0.8, 0.6, 0.45, 0.32), (1.06, 0.4, 0.58, 0.26)]):
        ball("leaf", s, LEAF2 if i % 2 else LEAF, turn, (x, y, z), seg=24)
    key(turn, "rotation_euler", lambda t: (0, 0, D(-26 + 54 * ease(t))))
    key(hinge, "rotation_euler", lambda t: (0, 0, D(-62) * ease(max(0, (t - 0.35) / 0.65)) if t > 0.35 else 0))


def build_hotels(root):
    CARPET = mat("carpet", "#6B2430", 0.9)
    roll = empty("roll", root)
    box("deck", (1.75, 0.85, 0.14), BRASS, roll, (0, 0, -0.72), bevel=0.06)
    box("rug", (1.6, 0.72, 0.06), CARPET, roll, (0, 0, -0.63), bevel=0.02)
    for y in (-0.3, 0.3):
        arc = [(-0.72, y, -0.62), (-0.72, y, 0.35)] + [(0.72 * math.cos(x), y, 0.35 + 0.72 * math.sin(x)) for x in [D(180 - i * 180 / 24) for i in range(1, 24)]] + [(0.72, y, 0.35), (0.72, y, -0.62)]
        tube("arch", arc, 0.055, BRASS, roll)
    tube("bar", [(0, -0.3, 1.07), (0, 0.3, 1.07)], 0.05, BRASS, roll)
    ball("finial", 0.1, BRASS, roll, (0, 0, 1.16), seg=24)
    bag = empty("bags", roll, (0, 0, -0.6))
    box("case", (0.66, 0.42, 0.78), mat("tan", "#8F5B33", 0.5, 0, 0.3), bag, (0.26, 0.02, 0.39), bevel=0.06)
    for x in (0.1, 0.42):
        box("strap", (0.07, 0.45, 0.8), mat("strap", "#4A2B18", 0.5), bag, (x, 0.02, 0.39), bevel=0.02)
    tube("grip", [(0.16, 0.02, 0.78), (0.18, 0.02, 0.88), (0.34, 0.02, 0.88), (0.36, 0.02, 0.78)], 0.028, DARK, bag)
    box("box", (0.5, 0.4, 0.36), RED, bag, (-0.36, -0.05, 0.18), bevel=0.05)
    box("box2", (0.36, 0.32, 0.22), mat("mint", "#4F7A78", 0.5), bag, (-0.36, -0.03, 0.47), bevel=0.04)
    for x in (-0.64, 0.64):
        for y in (-0.3, 0.3):
            w = cyl("wheel", 0.2, 0.11, DARK, roll, (x, y, -0.99), (D(90), 0, 0), bevel=0.03)
            for a in range(3):
                box("spoke", (0.3, 0.05, 0.12), STEEL, w, (0, 0, 0), (0, 0, D(a * 60)), 0.005)
            key(w, "rotation_euler", lambda t: (D(90), D(400) * ease(t), 0))
    key(roll, "rotation_euler", lambda t: (0, 0, D(-20 + 42 * ease(t))))
    key(bag, "rotation_euler", lambda t: (0, D(7) * math.sin(t * math.pi * 3) * (1 - t), 0))


def build_experiences(root):
    A, B, C = mat("g1", "#B23A3A", 0.45, 0, 0.3), mat("g2", "#D08A45", 0.45, 0, 0.3), mat("g3", "#C9563F", 0.45, 0, 0.3)
    fly = empty("fly", root)
    prof = [(0.0, 1.25), (0.3, 1.21), (0.56, 1.08), (0.76, 0.86), (0.86, 0.58), (0.86, 0.32), (0.76, 0.04), (0.56, -0.24), (0.36, -0.48), (0.22, -0.62)]
    env = lathe("env", prof, [A, B, C], fly, pick=lambda i, n: [0, 1, 0, 2][(i * 16 // n) % 4])
    sub = env.modifiers.new("s", "SUBSURF")
    sub.levels = sub.render_levels = 1
    lathe("lip", [(0.22, -0.6), (0.25, -0.62), (0.25, -0.68), (0.2, -0.7), (0.19, -0.62)], WOOD, fly)
    for x in (-1, 1):
        for y in (-1, 1):
            tube("rope", [(0.16 * x, 0.16 * y, -0.64), (0.15 * x, 0.15 * y, -0.98)], 0.014, DARK, fly)
    box("basket", (0.4, 0.4, 0.28), grain(mat("wicker", "#8E6236", 0.8), 9, 1.0), fly, (0, 0, -1.1), bevel=0.05)
    box("rim", (0.45, 0.45, 0.06), WOOD, fly, (0, 0, -0.97), bevel=0.025)
    key(fly, "rotation_euler", lambda t: (0, D(9) * math.sin(t * math.pi * 2) * (1 - t), D(180) * ease(t)))
    key(fly, "location", lambda t: (0, 0, 0.2 * math.sin(t * math.pi)))


def build_services(root):
    ring = empty("ring", root, (0, 0, -0.72))
    cyl("base", 1.05, 0.2, DARK, ring, (0, 0, -0.1), bevel=0.05)
    cyl("base2", 0.95, 0.12, DARK, ring, (0, 0, 0.05), bevel=0.04)
    dome = empty("dome", ring, (0, 0, 0.14))
    lathe("bell", [(0, 0.86)] + [(0.92 * math.sin(D(a)), 0.86 * math.cos(D(a))) for a in range(6, 91, 6)] + [(0.97, -0.03), (0.97, -0.07), (0.9, -0.07)], STEEL, dome)
    lathe("cap", [(0, 0.98), (0.12, 0.96), (0.15, 0.9), (0.15, 0.84), (0.0, 0.84)], BRASS, dome)
    plunger = empty("plunger", dome)
    cyl("rod", 0.045, 0.24, STEEL, plunger, (0, 0, 1.06))
    ball("button", 0.15, BRASS, plunger, (0, 0, 1.2), (1, 1, 0.55), 32)
    key(plunger, "location", lambda t: (0, 0, -0.12 * max(0, math.sin(t * math.pi * 4)) if t < 0.5 else 0))
    key(dome, "rotation_euler", lambda t: (D(5) * math.sin(t * 22) * (1 - t) ** 1.5, D(9) * math.sin(t * 26) * (1 - t) ** 1.5, 0))
    key(ring, "rotation_euler", lambda t: (0, 0, D(30) * ease(t)))


ICONS = {"all": (build_all, 2.95), "homes": (build_homes, 3.4), "hotels": (build_hotels, 2.95), "experiences": (build_experiences, 3.0), "services": (build_services, 3.1)}

cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
cam.location = (0, -8, 2.0)
cam.rotation_euler = (Vector((0, 0, 0)) - cam.location).to_track_quat("-Z", "Y").to_euler()
scene.camera = cam
for name, loc, size, power in [("key", (-3.5, -5, 6), 2.4, 520), ("fill", (5, -5, 2.5), 5, 130), ("rim", (2, 5, 5), 3, 340)]:
    l = bpy.data.lights.new(name, "AREA")
    l.size, l.energy = size, power
    o = bpy.data.objects.new(name, l)
    scene.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs["Color"].default_value, bg.inputs["Strength"].default_value = (1, 1, 1, 1), 0.4

r = scene.render
try:
    r.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_denoising = 48, True
except TypeError as err:
    print("engine:", err)
r.film_transparent = True
r.resolution_x = r.resolution_y = SIZE * 2 if probe else SIZE
r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGBA"
scene.view_settings.view_transform = "Standard"
keep = set(bpy.data.objects)
only = [a for a in sys.argv if a in ICONS] or list(ICONS)
for name in only:
    for o in [o for o in bpy.data.objects if o not in keep]:
        bpy.data.objects.remove(o)
    build, cam_data.ortho_scale = ICONS[name]
    build(empty("root"))
    n = len([o for o in bpy.data.objects if o not in keep])
    print("ICON", name, "objects", n, "engine", r.engine)
    for f in (1, FRAMES // 3, FRAMES) if probe else range(1, FRAMES + 1):
        scene.frame_set(f)
        r.filepath = os.path.join(out, name, f"{f:03d}.png")
        bpy.ops.render.render(write_still=True)
