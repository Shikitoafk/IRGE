"""IRGE photoreal exporter: one irge.house-spec/1 -> baked.glb, roof.glb, illumination.png.

Same three files and coordinates as the legacy export.py (irge.house-assets/1), but the atlas holds
lighting only. Materials are real PBR texture sets on UV0 (tiled at metric scale) and the baked
irradiance lives on UV1, so surface detail no longer depends on atlas resolution.

blender -b -P export_pbr.py   with IRGE_SPEC, IRGE_OUT, optional IRGE_RENDER_ASSETS (CC0 sources from
fetch-assets.cjs), IRGE_ATLAS (lightmap size), IRGE_BAKE_SAMPLES, IRGE_FURNISH=0 for the bare shell.
"""
import bpy, bmesh, os, sys, json, math, random, time
import numpy as np
from mathutils import Vector, Matrix

T0 = time.time()
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ASSETS = os.environ.get('IRGE_RENDER_ASSETS', os.path.join(HERE, 'downloads'))
with open(os.environ['IRGE_SPEC'], encoding='utf-8') as source:
    spec = json.load(source)
OUT = os.path.abspath(os.environ.get('IRGE_OUT', os.path.join(HERE, 'build', 'pbr-out')))
os.makedirs(OUT, exist_ok=True)
p = spec['p']
W, D, H = p['width'], p['depth'], p['height']
ATLAS = int(os.getenv('IRGE_ATLAS', '2048'))
SAMPLES = int(os.getenv('IRGE_BAKE_SAMPLES', '256'))
FURNISH = os.getenv('IRGE_FURNISH', '1') == '1'
CUSTOMER = os.getenv('IRGE_CUSTOMER_RENDER', '0') == '1'
GROUND = -0.27            # finished grade, as in the legacy viewer site
rng = random.Random(int(spec['hash'][:8], 16))


def log(*a):
    print(f'[pbr {time.time()-T0:6.1f}s]', *a, flush=True)


def stage(name):
    print(f'IRGE_STAGE {name}', flush=True)


stage('modeling')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'


def use_gpu():
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.refresh_devices()
        devices = [d for d in prefs.devices if d.type == kind]
        if devices:
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = 'GPU'
            return kind
    scene.cycles.device = 'CPU'
    return 'CPU'


DEVICE = use_gpu() if os.getenv('IRGE_CPU') != '1' else 'CPU'
log('device', DEVICE)

# ---------------------------------------------------------------- materials
MATS = {}


# Texture profile. full: 1k material maps, 2k floor. light: half resolution everywhere (phones, low-memory GPUs).
PROFILE = os.getenv('IRGE_TEXTURE_PROFILE', 'full')
assert PROFILE in ('full', 'light'), PROFILE
MAX_TEX = int(os.getenv('IRGE_MAX_TEXTURE', '512' if PROFILE == 'light' else '1024'))
if CUSTOMER:
    if not FURNISH or PROFILE != 'full' or MAX_TEX < 1024 or ATLAS < 2048:
        raise ValueError('Customer export requires furnishings, full textures and a 2048-pixel lightmap')
    if not os.path.isfile(os.path.join(ASSETS, 'garden.exr')):
        raise FileNotFoundError('Customer export requires the Graphics Lab daylight HDRI')


def _image(path, non_color):
    cap = 2 * MAX_TEX if 'wood_floor' in path or 'leafy_grass' in path else MAX_TEX   # floor and lawn fill whole frames
    name = os.path.splitext(os.path.basename(path))[0]
    if name in bpy.data.images:
        return bpy.data.images[name]
    img = bpy.data.images.load(path, check_existing=True)
    if max(img.size) <= cap:
        if non_color:
            img.colorspace_settings.name = 'Non-Color'
        return img
    # A file image reloads from disk on a colour-space change (and the exporter may copy the file), dropping an
    # in-memory scale; a generated copy keeps the downscaled pixels.
    img.scale(cap, cap)
    px = np.empty(cap * cap * 4, np.float32)
    img.pixels.foreach_get(px)
    small = bpy.data.images.new(name, cap, cap, alpha=False, is_data=non_color)
    small.pixels.foreach_set(px)
    bpy.data.images.remove(img)
    return small


def pbr(name, surface=None, tile=1.0, tint=None, rough=0.6, metal=0.0, normal=1.0, emit=None, rough_map=True, albedo=True):
    """Principled material that the glTF exporter maps 1:1 (base colour x factor, normal, roughness)."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    color = tint or (0.8, 0.8, 0.8)
    b.inputs['Base Color'].default_value = (*color, 1)
    if surface:
        uv = nt.nodes.new('ShaderNodeUVMap')
        uv.uv_map = 'UVMap'
        base = os.path.join(ASSETS, 'surfaces', surface)

        def tex(kind, non_color):
            n = nt.nodes.new('ShaderNodeTexImage')
            n.image = _image(f'{base}_{kind}.jpg', non_color)
            nt.links.new(uv.outputs['UV'], n.inputs['Vector'])
            return n
        diff = tex('diff', False) if albedo else None
        if diff and tint:
            mix = nt.nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1.0
            nt.links.new(diff.outputs['Color'], mix.inputs['A'])
            mix.inputs['B'].default_value = (*tint, 1)
            nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
        elif diff:
            nt.links.new(diff.outputs['Color'], b.inputs['Base Color'])
        if rough_map and os.path.exists(f'{base}_rough.jpg'):
            nt.links.new(tex('rough', True).outputs['Color'], b.inputs['Roughness'])
        if normal > 0 and os.path.exists(f'{base}_nor.jpg'):
            nm = nt.nodes.new('ShaderNodeNormalMap')
            nm.inputs['Strength'].default_value = normal
            nt.links.new(tex('nor', True).outputs['Color'], nm.inputs['Color'])
            nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    if emit:
        b.inputs['Emission Color'].default_value = (*emit[0], 1)
        b.inputs['Emission Strength'].default_value = emit[1]
    m['tile'] = tile
    MATS[name] = m
    return m


def lin(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in v)


# Physically plausible albedos (linear). Paint ~0.75, light oak ~0.35, grass ~0.12.
M = {
    # Paint is flat colour: the plaster scan only lends a faint normal, its albedo blotches read as dirt.
    'paint': pbr('Warm white paint', 'white_plaster_02', 1.0, lin(os.getenv('IRGE_PAINT', 'E2D8C6')), .85, normal=.15, rough_map=False, albedo=False),
    'ceiling': pbr('Ceiling paint', 'white_plaster_02', 1.2, lin('ECE7DE'), .92, normal=.1, rough_map=False, albedo=False),
    'stucco': pbr('Mineral render', 'plastered_wall_02', 2.2, lin('E6DFD2'), .9, normal=.8),
    'plinth': pbr('Board-formed concrete plinth', 'concrete_wall_008', 2.7, lin('B9B4AB'), .9),
    'oak': pbr('Oiled oak plank floor', 'wood_floor', 1.7, lin('FFF4E6'), .55, normal=.6),
    'tile_floor': pbr('Grey porcelain floor tile', 'large_grey_tiles', 3.0, lin('D9D6D0'), .5),
    'tile_wall': pbr('Glazed white wall tile', 'long_white_tiles', 1.3, None, .25, normal=.8),
    'fascia': pbr('Graphite metal fascia', 'box_profile_metal_sheet', 2.0, lin('3B3D3E'), .45, metal=.75, normal=.5),
    'roof': pbr('Roof membrane gravel', 'gravel', 2.0, lin('8E8A84'), .95),
    'soffit': pbr('Soffit paint', None, 1, lin('D8D3CA'), .85),
    'frame': pbr('Anodised aluminium frame', None, 1, lin('2E3133'), .38, metal=.85),
    'sill_in': pbr('Marble window board', 'marble_01', 1.5, None, .2),
    'sill_out': pbr('Aluminium sill', None, 1, lin('55595B'), .35, metal=.9),
    'door_wood': pbr('Oak veneer door', 'oak_veneer_01', .9, lin('F2E8DC'), .45),
    'lining': pbr('Painted door lining', None, 1, lin('ECE8E0'), .55),
    'handle': pbr('Brushed stainless', None, 1, lin('B8B8B4'), .28, metal=1.0),
    'grass': pbr('Lawn', 'leafy_grass', 1.6, lin('98C27A'), .95),   # the scan is dry straw; tint to a kept lawn
    'pavers': pbr('Concrete pavers', 'square_concrete_pavers', 1.8, lin('D2CDC4'), .9),
    'gravel': pbr('Washed gravel', 'gravel', 2.0, lin('C9C2B6'), .95),
    'fence': pbr('Silvered timber board fence', 'wood_planks_grey', 1.5, lin('F2E6D8'), .8, normal=.7),
    'mulch': pbr('Bark mulch bed', 'wood_chips', 2.0, lin('B8AA9C'), .95),
}
_g = M['grass'].node_tree
_mix = next(n for n in _g.nodes if n.type == 'MIX')
_vc = _g.nodes.new('ShaderNodeVertexColor')
_vc.layer_name = 'Col'
_g.links.new(_vc.outputs['Color'], _mix.inputs['B'])

# ---------------------------------------------------------------- geometry helpers
SHELL, COVER, SITE, PROPS, DECOR = [], [], [], [], []   # export groups (DECOR: not lightmapped)
COLLIDERS = []                              # (x, y, w, d) plan rectangles for walk collision


def link(obj, group):
    scene.collection.objects.link(obj)
    group.append(obj)
    return obj


def box(name, x, y, z, w, d, h, mat, group=None, faces=None, bevel=0.0):
    """Axis-aligned metric box. faces: optional callable (normal, centre) -> material for that face."""
    if min(w, d, h) <= 1e-4:
        return None
    me = bpy.data.meshes.new(name)
    v = [(x + u * w, y + t * d, z + l * h) for u, t, l in
         ((0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0), (0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1))]
    me.from_pydata(v, [], [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
    me.update()
    o = bpy.data.objects.new(name, me)
    mats = [mat]
    if faces:
        for poly in me.polygons:
            chosen = faces(poly.normal, poly.center) or mat
            if chosen not in mats:
                mats.append(chosen)
            poly.material_index = mats.index(chosen)
    for mm in mats:
        me.materials.append(mm)
    if bevel > 0:
        bv = o.modifiers.new('bevel', 'BEVEL')
        bv.width = min(bevel, min(w, d, h) * .3)
        bv.segments = 2
        bv.limit_method = 'ANGLE'
        o.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = True
    return link(o, SHELL if group is None else group)


def mesh_obj(name, verts, faces, mat, group, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    for poly in me.polygons:
        poly.use_smooth = smooth
    me.materials.append(mat)
    return link(bpy.data.objects.new(name, me), group)


def metric_uv(obj):
    """World-space box projection on UV0 at each material's real tile size (continuous across walls)."""
    me = obj.data
    if 'UVMap' not in me.uv_layers:
        me.uv_layers.new(name='UVMap')
    uv = me.uv_layers['UVMap'].data
    mw = obj.matrix_world
    rot = mw.to_3x3()
    for poly in me.polygons:
        mat = me.materials[poly.material_index] if me.materials else None
        tile = float(mat.get('tile', 1.0)) if mat else 1.0
        n = rot @ poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = mw @ me.vertices[me.loops[li].vertex_index].co
            a, b = ((co.y, co.z) if ax == 0 else (co.x, co.z) if ax == 1 else (co.x, co.y))
            uv[li].uv = (a / tile, b / tile)


# ---------------------------------------------------------------- architectural shell (exact HouseSpec boxes)
def outward(n, c, axis_min=-0.01):
    """True for a face on the outside of the building envelope."""
    return (n.x < -.5 and c.x < -.01) or (n.x > .5 and c.x > W + .01) or \
           (n.y < -.5 and c.y < -.01) or (n.y > .5 and c.y > D + .01)


def wall_face(n, c):
    return M['stucco'] if outward(n, c) else None


for b in spec['walls']:
    n = b['name']
    args = [b[k] for k in ('x', 'y', 'z', 'w', 'd', 'h')]
    if n == 'window-glass':
        continue
    if n.startswith('floor-'):
        box(n, *args, M['tile_floor'] if n in ('floor-bath', 'floor-utility') else M['oak'])
    elif n == 'foundation':
        box(n, *args, M['plinth'])
    elif n in ('outer-wall', 'window-sill', 'lintel', 'front-wall', 'back-wall', 'outer-side', 'entry-lintel', 'window-header'):
        box(n, *args, M['paint'], faces=wall_face)
    else:
        box(n, *args, M['paint'])

# Ceiling sits 12 mm under the roof slab so the two never share a plane; both go to roof.glb for the cutaway.
box('Ceiling', 0, 0, H - .012, W, D, .012, M['ceiling'], COVER)
for r in spec['roof']:
    def roof_face(n, c):
        return M['roof'] if n.z > .5 else M['soffit'] if n.z < -.5 else M['fascia']
    box(r['name'], *[r[k] for k in ('x', 'y', 'z', 'w', 'd', 'h')], M['fascia'], COVER, faces=roof_face)

# Windows: aluminium frames, glazing bead, marble board inside, pressed sill outside.
for g in [b for b in spec['walls'] if b['name'] == 'window-glass']:
    x, y, z, w, d, h = (g[k] for k in ('x', 'y', 'z', 'w', 'd', 'h'))
    along_x = w >= d
    span = w if along_x else d
    f = .055
    inside = 1 if (y < D / 2 if along_x else x < W / 2) else -1   # +1: interior is toward +y/+x

    def piece(name, a, l, zz, hh, depth_from, depth, mat):
        if along_x:
            box(name, x + a, y + depth_from, zz, l, depth, hh, mat)
        else:
            box(name, x + depth_from, y + a, zz, depth, l, hh, mat)
    piece('Window frame', 0, f, z, h, -.03, .085, M['frame'])
    piece('Window frame', span - f, f, z, h, -.03, .085, M['frame'])
    piece('Window frame', 0, span, z, f, -.03, .085, M['frame'])
    piece('Window frame', 0, span, z + h - f, f, -.03, .085, M['frame'])
    piece('Window mullion', span * .56 - .025, .05, z + f, h - 2 * f, -.025, .075, M['frame'])
    piece('Window board', -.04, span + .08, z - .03, .03, .02 if inside > 0 else -.20, .18, M['sill_in'])
    piece('Exterior sill', -.03, span + .06, z - .05, .025, -.20 if inside > 0 else .02, .18, M['sill_out'])

# Door openings: painted linings. The entrance gets an oak leaf standing open against the hall wall.
for o in p['openings']:
    a, b, fx, hh = o['from'], o['to'], o['fixed'], o['height']
    t = .16 if o['kind'] == 'entrance' else .135
    mat = M['lining']
    if o['axis'] == 'x':
        box('Door lining', a - .02, fx - t / 2, 0, .02, t, hh, mat)
        box('Door lining', b, fx - t / 2, 0, .02, t, hh, mat)
        box('Door head', a - .02, fx - t / 2, hh - .02, b - a + .04, t, .02, mat)
    else:
        box('Door lining', fx - t / 2, a - .02, 0, t, .02, hh, mat)
        box('Door lining', fx - t / 2, b, 0, t, .02, hh, mat)
        box('Door head', fx - t / 2, a - .02, hh - .02, t, b - a + .04, .02, mat)
entrance = next(o for o in p['openings'] if o['kind'] == 'entrance')
if entrance['axis'] == 'x':
    hinge = entrance['from']
    box('Entrance door leaf', hinge + .02, entrance['fixed'] + .08, .02, .045, .90, 2.05, M['door_wood'])
    box('Entrance door pull', hinge + .065, entrance['fixed'] + .80, .95, .02, .025, .45, M['handle'])

# Skirting on continuous runs of each room's walls, never across an opening.
def openings_on(axis, fixed):
    return [(o['from'], o['to']) for o in p['openings'] if o['axis'] == axis and abs(o['fixed'] - fixed) < .2]


def skirting_run(axis, fixed, lo, hi, side, edge):
    # side: +1 when the room lies on the +axis side of this wall line. Outer walls are 145 mm, inner 115 mm.
    face = fixed + side * (.0725 if edge else .0575)
    cuts = sorted(openings_on(axis, fixed))
    start = lo
    for a, b in cuts + [(hi, hi)]:
        end = min(a - .02, hi)
        if end - start > .05:
            at = face if side > 0 else face - .014
            if axis == 'x':
                box('Skirting', start, at, 0.02, end - start, .014, .08, M['lining'])
            else:
                box('Skirting', at, start, 0.02, .014, end - start, .08, M['lining'])
        start = max(start, b + .02)


for r in p['rooms']:
    if r['t'] == 'bath':
        continue
    x0, y0, x1, y1 = r['x'], r['y'], r['x'] + r['w'], r['y'] + r['d']
    skirting_run('x', y0, x0 + .07, x1 - .07, 1, abs(y0) < 1e-6)
    skirting_run('x', y1, x0 + .07, x1 - .07, -1, abs(y1 - D) < 1e-6)
    skirting_run('y', x0, y0 + .07, y1 - .07, 1, abs(x0) < 1e-6)
    skirting_run('y', x1, y0 + .07, y1 - .07, -1, abs(x1 - W) < 1e-6)

# ---------------------------------------------------------------- site
door_mid = (entrance['from'] + entrance['to']) / 2
# Near lawn carries the house shadow at full site density; the far ring reaches the horizon at a low density.
near, far = 9.0, float(os.getenv('IRGE_LAWN_FAR', '26'))   # beyond it the HDRI meadow and orchard read as the view


def lawn(name, x0, y0, x1, y1, cell):
    """Lawn as a grid whose vertex colours carry the tint and a slow mottling, so it never reads as one carpet."""
    from mathutils import noise
    nx, ny = max(1, round((x1 - x0) / cell)), max(1, round((y1 - y0) / cell))
    verts = [(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny, GROUND) for j in range(ny + 1) for i in range(nx + 1)]
    faces = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i)
             for j in range(ny) for i in range(nx)]
    o = mesh_obj(name, verts, faces, M['grass'], SITE)
    green, dry = Vector(lin('98C27A')), Vector(lin('B4B67C'))
    col = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    for k, (x, y, _) in enumerate(verts):
        v = .65 * noise.noise(Vector((x / 7.0, y / 7.0, 1.3))) + .35 * noise.noise(Vector((x / 2.3, y / 2.3, 7.1)))
        c = green.lerp(dry, min(1, max(0, noise.noise(Vector((x / 11.0, y / 11.0, 4.2))) * 1.6 + .25))) * (1 + .16 * v)
        col.data[k].color = (*c, 1)
    return o


lawn('Site lawn', -near, -near - 4, W + near, D + near, .75)
for x0, y0, x1, y1 in ((-far, -far, W + far, -near - 4), (-far, D + near, W + far, D + far),
                       (-far, -near - 4, -near, D + near), (W + near, -near - 4, W + far, D + near)):
    lawn('Far lawn', x0, y0, x1, y1, 3.0)
box('Gravel strip', -.6, -.6, GROUND, W + 1.2, D + 1.2, .012, M['gravel'], SITE)
box('Entrance landing', door_mid - .9, -1.15, GROUND, 1.8, 1.08, .135, M['plinth'], SHELL)   # cast concrete; the paver grid read as mosaic on the riser
box('Entrance step', door_mid - .9, -1.15, GROUND + .135, 1.8, .66 + .41, .125, M['plinth'], SHELL)

# Facade details: cantilevered entrance canopy, rainwater goods on the roof edges, exterior lights (off in daylight).
opal = pbr('Opal light diffuser', None, 1, lin('F2EFE8'), .3)
ch = entrance['height'] + .28
box('Entrance canopy', door_mid - 1.0, -1.3, ch, 2.0, 1.3, .1, M['fascia'], SHELL,
    faces=lambda n, c: M['roof'] if n.z > .5 else M['soffit'] if n.z < -.5 else None)
box('Canopy downlight', door_mid - .06, -.71, ch - .012, .12, .12, .012, opal, SHELL)
for s in (-1, 1):   # wall lanterns either side of the door: graphite body, opal glow slots top and bottom
    lx = door_mid + s * ((entrance['to'] - entrance['from']) / 2 + .42) - .045
    box('Wall lantern', lx, -.1, 1.72, .09, .1, .26, M['frame'], SHELL)
    box('Wall lantern lens', lx + .01, -.09, 1.705, .07, .08, .015, opal, SHELL)
    box('Wall lantern lens', lx + .01, -.09, 1.98, .07, .08, .015, opal, SHELL)
rx, ry, rz, rw, rd = (spec['roof'][0][k] for k in ('x', 'y', 'z', 'w', 'd'))
for wall_y, out in ((0.0, -1), (D, 1)):   # box gutters along the front and rear eaves, downpipes at the four corners
    edge = ry if out < 0 else ry + rd
    gy = edge - .1 if out < 0 else edge
    box('Gutter', rx, gy, rz + .02, rw, .1, .09, M['frame'], COVER)
    for px in (.06, W - .14):
        py = wall_y - .09 if out < 0 else wall_y + .01
        box('Downpipe', px, py, GROUND, .08, .08, rz - .14 - GROUND, M['frame'], SHELL)
        oy = min(py, gy + .01)
        box('Downpipe offset', px, oy, rz - .14, .08, abs((gy + .01) - py) + .08, .08, M['frame'], COVER)
        box('Downpipe outlet', px, gy + .01, rz - .06, .08, .08, .08, M['frame'], COVER)

# Plot boundary: a 1.8 m vertical silvered-timber board fence on graphite posts, bark-mulch beds inside it. Windows look onto
# a planted boundary with the HDRI orchard above it instead of a lawn running out to a flat horizon.
PLOT = (-5.6, W + 5.6, -9.2, D + 6.2)
FENCE_H = 1.8
px0, px1, py0, py1 = PLOT
gate = (door_mid - .7, door_mid + .7)
for i in range(round((-py0 - 1.75) / .62) + 1):
    box('Path paver', door_mid - .55, -1.75 - i * .62, GROUND, 1.1, .56, .02, M['pavers'], SITE)
for axis, fixed, a, b, inward in (('x', py0, px0, gate[0], 1), ('x', py0, gate[1], px1, 1), ('x', py1, px0, px1, -1),
                                  ('y', px0, py0, py1, 1), ('y', px1, py0, py1, -1)):
    def rect(lo, hi, off, thick):   # (x, y, w, d) of a strip along this run, off measured inward from the boards
        c = fixed + inward * off
        return (lo, min(c, c + inward * thick), hi - lo, thick) if axis == 'x' else (min(c, c + inward * thick), lo, thick, hi - lo)
    x, y, w, d = rect(a, b, -.01, .022)
    box('Fence boards', x, y, GROUND + .04, w, d, FENCE_H - .04, M['fence'], SITE)
    x, y, w, d = rect(a, b, -.02, .044)
    box('Fence cap', x, y, GROUND + FENCE_H, w, d, .025, M['frame'], SITE)
    n = max(1, round((b - a) / 2.4))
    for k in range(n + 1):
        t = a + (b - a) * k / n - .03
        x, y, w, d = rect(t, t + .06, .012, .05)
        box('Fence post', x, y, GROUND, w, d, FENCE_H + .02, M['frame'], SITE)
    lo, hi = (a, b) if axis == 'x' else (py0 + .912, py1 - .912)   # side beds stop where the front/back beds run
    if axis == 'x' and inward == 1:   # leave the path clear at the gate
        lo, hi = (lo, hi - .25) if a < gate[0] else (lo + .25, hi)
    x, y, w, d = rect(lo, hi, .012, .9)
    box('Planting bed', x, y, GROUND, w, d, .008, M['mulch'], SITE)
box('Garden gate', gate[0] + .03, py0 - .035, GROUND + .06, gate[1] - gate[0] - .06, .025, FENCE_H - .1, M['fence'], SITE)
box('Gate handle', gate[1] - .16, py0 + .0, GROUND + 1.0, .03, .05, .16, M['frame'], SITE)
# Every site mesh carries the colour attribute (white unless it is lawn): a join would fill missing ones with black.
for o in SITE:
    if 'Col' not in o.data.color_attributes:
        c = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for e in c.data:
            e.color = (1, 1, 1, 1)

# ---------------------------------------------------------------- furniture (room-relative, real CC0 assets)
if FURNISH:
    stage('furnishing')
    import furnish
    furnish.PLOT = PLOT
    furnish.MAX_TEX = MAX_TEX
    furnished_rooms = furnish.dress(spec, M, pbr, lin, box, mesh_obj, SHELL, PROPS, COLLIDERS, ASSETS, rng, customer=CUSTOMER)
    DECOR += furnish.DECOR
else:
    furnished_rooms = []

# ---------------------------------------------------------------- lighting: CC0 HDRI sky + late-afternoon sun
world = bpy.data.worlds.new('Orchard daylight')
scene.world = world
world.use_nodes = True
wt = world.node_tree
bg = wt.nodes['Background']
env_path = os.path.join(ASSETS, 'garden.exr')
SUN_AZ = math.radians(float(os.getenv('IRGE_SUN_AZIMUTH', '250')))   # from +x toward +y; front faces -y
SUN_EL = math.radians(float(os.getenv('IRGE_SUN_ELEVATION', '34')))
SKY_CAP = float(os.getenv('IRGE_SKY_CAP', '20')) or 1e9   # 0 = keep the HDRI sun
SKY_DISPLAY = float(os.getenv('IRGE_SKY_DISPLAY', '1.0'))   # visible sky and reflections; IRGE_SKY only lights the bake
if os.path.exists(env_path):
    et = wt.nodes.new('ShaderNodeTexEnvironment')
    et.image = bpy.data.images.load(env_path, check_existing=True)
    mp = wt.nodes.new('ShaderNodeMapping')
    mp.inputs['Rotation'].default_value[2] = float(os.getenv('IRGE_HDRI_ROTATION', '0'))
    tc = wt.nodes.new('ShaderNodeTexCoord')
    wt.links.new(tc.outputs['Generated'], mp.inputs['Vector'])
    wt.links.new(mp.outputs['Vector'], et.inputs['Vector'])
    # Bake-only warm cast on the sky light (bounce off dry meadow and walls); the displayed sky keeps the raw HDRI.
    tint = wt.nodes.new('ShaderNodeMix')
    tint.data_type, tint.blend_type = 'RGBA', 'MULTIPLY'
    tint.inputs['Factor'].default_value = 1.0
    tint.inputs['B'].default_value = (*lin(os.getenv('IRGE_SKY_TINT', 'FFE2C4')), 1)
    # The HDRI carries its own sun (peak ~1e5, ~5 W/m2 per unit strength) from another direction than the sun lamp:
    # two shadow sets, and indirect clamping cuts its bounce unevenly. Cap it so the dome lights and the lamp is the sun.
    cap = wt.nodes.new('ShaderNodeVectorMath')
    cap.operation = 'MINIMUM'
    cap.inputs[1].default_value = (SKY_CAP,) * 3
    wt.links.new(et.outputs['Color'], cap.inputs[0])
    wt.links.new(cap.outputs['Vector'], tint.inputs['A'])
    wt.links.new(tint.outputs['Result'], bg.inputs['Color'])
bg.inputs['Strength'].default_value = float(os.getenv('IRGE_SKY', '3.2'))
sun = bpy.data.lights.new('Sun', 'SUN')
sun.energy = float(os.getenv('IRGE_SUN', '12'))
sun.angle = math.radians(float(os.getenv('IRGE_SUN_ANGLE', '6')))   # soft, slightly hazy afternoon shadows
sun.color = (1.0, .9, .77)
so = bpy.data.objects.new('Sun', sun)
scene.collection.objects.link(so)
direction = Vector((math.cos(SUN_EL) * math.cos(SUN_AZ), math.cos(SUN_EL) * math.sin(SUN_AZ), math.sin(SUN_EL)))
so.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()


def area_light(name, at, aim, size, power=0.0, color=(1, .86, .72), portal=False, shape=None):
    l = bpy.data.lights.new(name, 'AREA')
    l.energy = power
    l.color = color
    if shape:
        l.shape = 'RECTANGLE'
        l.size, l.size_y = shape
    else:
        l.shape = 'DISK'
        l.size = size
    l.cycles.is_portal = portal
    o = bpy.data.objects.new(name, l)
    o.location = at
    o.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)
    return o


# Light portals in every window: they only guide sky sampling, so interiors converge with fewer samples.
for g in [b for b in spec['walls'] if b['name'] == 'window-glass']:
    x, y, z, w, d, h = (g[k] for k in ('x', 'y', 'z', 'w', 'd', 'h'))
    cx, cy, cz = x + w / 2, y + d / 2, z + h / 2
    if w >= d:
        inward = 1 if cy < D / 2 else -1
        area_light('Window portal', (cx, cy + inward * .09, cz), (cx, cy + inward * 2, cz), 0, portal=True, shape=(w, h))
    else:
        inward = 1 if cx < W / 2 else -1
        area_light('Window portal', (cx + inward * .09, cy, cz), (cx + inward * 2, cy, cz), 0, portal=True, shape=(d, h))

# Practical lights: windowless rooms are lit as they would be in use; daylit rooms keep their lamps off.
DOWNLIGHT = float(os.getenv('IRGE_DOWNLIGHT', '20'))   # halls and baths only; more spills flat light into every room
lit_rooms = {r['n'] for r in p['rooms'] if r['t'] in ('bath', 'hall')}
PRACTICALS = []
for r in p['rooms']:
    if r['n'] not in lit_rooms:
        continue
    spots = [(r['x'] + r['w'] / 2, r['y'] + r['d'] / 2)]
    long_side = max(r['w'], r['d'])
    if long_side > 3.2:
        n_spots = max(2, round(long_side / 2.2))
        spots = [((r['x'] + r['w'] * (i + .5) / n_spots) if r['w'] > r['d'] else r['x'] + r['w'] / 2,
                  (r['y'] + r['d'] * (i + .5) / n_spots) if r['d'] >= r['w'] else r['y'] + r['d'] / 2) for i in range(n_spots)]
    for sx, sy in spots:
        area_light('Ceiling downlight', (sx, sy, H - .03), (sx, sy, 0), .12, power=DOWNLIGHT)
        PRACTICALS.append((sx, sy))

# ---------------------------------------------------------------- finalise meshes: apply modifiers, UV0, UV1
def realise(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    return list(bpy.context.selected_objects)


def cull_hidden(o):
    """Drop faces nobody can see (undersides at grade, wall tops under the ceiling) so they take no lightmap space."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    mw = o.matrix_world
    doomed = []
    for f in bm.faces:
        c = mw @ f.calc_center_median()
        n = (mw.to_3x3() @ f.normal).normalized()
        if (n.z < -.9 and c.z < .03) or (n.z > .9 and abs(c.z - H) < .002 and not o.get('irgeModel')) or            (o.name == 'Ceiling' and n.z > .9):
            doomed.append(f)
    bmesh.ops.delete(bm, geom=doomed, context='FACES')
    if o.name == 'foundation':   # floors and walls cover its top: keep only the strip outside the walls
        top = [f for f in bm.faces if f.normal.z > .9]
        lip = -(mw @ Vector(o.bound_box[0])).x + .01
        bmesh.ops.inset_region(bm, faces=top, thickness=lip, use_even_offset=True)
        bmesh.ops.delete(bm, geom=top, context='FACES')
    bm.to_mesh(o.data)
    bm.free()


log('objects', len(SHELL), len(COVER), len(SITE), len(PROPS))
groups, staged, authored = {}, {}, set()
for key, objs in (('shell', SHELL), ('cover', COVER), ('site', SITE), ('props', PROPS), ('decor', DECOR)):
    if not objs:
        continue
    objs = realise(objs)
    for o in objs:
        if o.get('irgeModel'):
            me = o.data
            if me.uv_layers:
                me.uv_layers[0].name = 'UVMap'
            while len(me.uv_layers) > 1:
                me.uv_layers.remove(me.uv_layers[-1])
        else:
            cull_hidden(o)
            metric_uv(o)
        if key != 'decor':
            if 'Lightmap' in o.data.uv_layers:   # authored in library.py: straight-edged islands in metres
                authored.add(o.name)
            else:
                o.data.uv_layers.new(name='Lightmap')
            o.data.uv_layers.active = o.data.uv_layers['Lightmap']
    staged[key] = objs

# Lightmap UVs are unwrapped before the join: in multi-object edit mode smart_project picks projection axes per object, so a
# cushion face stays one island. On the joined house the axes suit no piece, and curved faces split into unbakeable slivers.
lit = [o for k, objs in staged.items() if k != 'decor' for o in objs]
bpy.ops.object.select_all(action='DESELECT')
for o in lit:
    o.select_set(True)
    keep = o.name in authored   # smart_project touches only selected faces
    for seq in (o.data.vertices, o.data.edges, o.data.polygons):
        seq.foreach_set('select', [not keep] * len(seq))
bpy.context.view_layer.objects.active = lit[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')


def lightmap_areas(o):   # (UV area, surface area) of an object's lightmap layer
    me = o.data
    me.calc_loop_triangles()
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers['Lightmap'].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    tl = np.empty(len(me.loop_triangles) * 3, np.int64)
    me.loop_triangles.foreach_get('loops', tl)
    t = uv[tl.reshape(-1, 3)]
    a = np.empty(len(me.loop_triangles), np.float32)
    me.loop_triangles.foreach_get('area', a)
    return float(np.abs(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])).sum() / 2), float(a.sum())


# Authored islands are in metres: bring them to the density smart_project gave everything else.
ref = [lightmap_areas(o) for o in lit if o.name not in authored]
k_uv = math.sqrt(sum(u for u, _ in ref) / max(sum(a for _, a in ref), 1e-9))
for o in lit:
    if o.name in authored:
        for d in o.data.uv_layers['Lightmap'].data:
            d.uv *= k_uv
log('lightmap unwrap', len(lit) - len(authored), 'smart-projected,', len(authored), 'authored, density', round(k_uv, 4))

for key, objs in staged.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = {'shell': 'IRGE house', 'cover': 'IRGE roof and ceiling', 'site': 'IRGE site', 'props': 'IRGE furnishing',
                   'decor': 'IRGE decor'}[key]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    groups[key] = joined

# Pack every group into one shared lightmap. The lawn gets a fraction of the density of interiors.
targets = [o for k, o in groups.items() if k != 'decor']
bpy.ops.object.select_all(action='DESELECT')
for o in targets:
    o.data.uv_layers.active = o.data.uv_layers['Lightmap']
    o.select_set(True)
bpy.context.view_layer.objects.active = targets[0]
if 'site' in groups:
    me = groups['site'].data
    uvl = me.uv_layers['Lightmap'].data
    for poly in me.polygons:
        c = poly.center
        k = .18 if -near - 4.5 < c.y < D + near + .5 and -near - .5 < c.x < W + near + .5 else .02
        for li in poly.loop_indices:
            uvl[li].uv *= k
if 'props' in groups:   # furniture carries the small contact shadows; walls are smooth gradients and spare the texels
    for uv in groups['props'].data.uv_layers['Lightmap'].data:
        uv.uv *= 1.5
# FRACTION: a fixed 4 px gap at any atlas size. The default (SCALED) inflates the gap around thousands of small islands
# and left half the atlas empty. At small atlases (factory smoke builds) the fixed gaps no longer fit and the packer
# overflows the unit square, so repack with half the gap until the layout fits. Every attempt starts from the unwrap:
# a layout the packer has already collapsed cannot be repacked.
margin = float(os.getenv('IRGE_ISLAND_MARGIN', 4 / ATLAS))
unwrapped = [np.empty(len(o.data.loops) * 2, np.float32) for o in targets]
for o, uv in zip(targets, unwrapped):
    o.data.uv_layers['Lightmap'].data.foreach_get('uv', uv)
while True:
    for o, uv in zip(targets, unwrapped):
        o.data.uv_layers['Lightmap'].data.foreach_set('uv', uv)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', margin=margin, margin_method='FRACTION', scale=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    uvs = [np.empty(len(o.data.loops) * 2, np.float32) for o in targets]
    for o, uv in zip(targets, uvs):
        o.data.uv_layers['Lightmap'].data.foreach_get('uv', uv)
    flat = np.concatenate(uvs).reshape(-1, 2)
    fits = flat.min() > -1e-3 and flat.max() < 1 + 1e-3
    # A packer that gives up scales every island to a point: inside [0, 1], yet the bake writes no texel.
    spread = float((flat.max(0) - flat.min(0)).min())
    if fits and spread > .5 or margin * ATLAS < .5:
        break
    log('lightmap layout', 'collapsed' if fits else 'overflowed', 'at margin', round(margin * ATLAS, 2), 'px, repacking')
    margin /= 2
log('lightmap UVs packed', sum(len(o.data.polygons) for o in targets), 'faces, margin', round(margin * ATLAS, 2), 'px, spread', round(spread, 3))
assert spread > .5, f'lightmap layout collapsed (spread {spread:.3f})'
for o in targets:   # every lightmap UV must land in the atlas, or that surface samples garbage
    uv = np.empty(len(o.data.loops) * 2, np.float32)
    o.data.uv_layers['Lightmap'].data.foreach_get('uv', uv)
    assert uv.size == 0 or (uv.min() > -1e-3 and uv.max() < 1 + 1e-3), f'{o.name}: lightmap UVs outside the atlas'

# ---------------------------------------------------------------- bake lighting only (direct + indirect diffuse)
light = bpy.data.images.new('IRGE lightmap', ATLAS, ATLAS, alpha=False, float_buffer=True)
for o in targets:
    for mat in o.data.materials:
        if not mat or not mat.use_nodes:
            continue
        n = mat.node_tree.nodes.new('ShaderNodeTexImage')
        n.image = light
        n.name = 'IRGE bake target'
        uvn = mat.node_tree.nodes.new('ShaderNodeUVMap')
        uvn.uv_map = 'Lightmap'
        mat.node_tree.links.new(uvn.outputs['UV'], n.inputs['Vector'])
        mat.node_tree.nodes.active = n
scene.cycles.samples = SAMPLES
scene.cycles.use_adaptive_sampling = False
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 5
scene.cycles.glossy_bounces = 2
scene.cycles.transparent_max_bounces = 8
scene.cycles.sample_clamp_indirect = float(os.getenv('IRGE_CLAMP_INDIRECT', '8'))   # 0 = off
scene.render.bake.margin = 6
scene.render.bake.margin_type = 'EXTEND'   # ADJACENT_FACES pulls black from contact faces into lit island edges
scene.render.bake.use_clear = True
scene.render.bake.use_pass_direct = True
scene.render.bake.use_pass_indirect = True
scene.render.bake.use_pass_color = False
bpy.ops.object.select_all(action='DESELECT')
for o in targets:
    o.select_set(True)
bpy.context.view_layer.objects.active = targets[0]
stage('baking')
log('baking', ATLAS, SAMPLES, DEVICE)
tb = time.time()
bpy.ops.object.bake(type='DIFFUSE')
BAKE_MS = int((time.time() - tb) * 1000)
log('baked in', BAKE_MS, 'ms')

px = np.empty(ATLAS * ATLAS * 4, dtype=np.float32)
light.pixels.foreach_get(px)
px = px.reshape(ATLAS, ATLAS, 4)[..., :3]

if os.getenv('IRGE_DENOISE', '1') == '1':
    # Blender's bundled OIDN through the compositor, so no external binary is needed.
    raw = os.path.join(OUT, 'lightmap-raw.exr')
    light.filepath_raw = raw
    light.file_format = 'OPEN_EXR'
    light.save()
    ds = bpy.data.scenes.new('IRGE denoise')
    ds.render.engine = 'CYCLES'
    ds.cycles.samples = 1
    ds.render.resolution_x = ds.render.resolution_y = ATLAS
    ds.render.resolution_percentage = 100
    ds.use_nodes = True
    ct = ds.node_tree
    for node in list(ct.nodes):
        ct.nodes.remove(node)
    src = ct.nodes.new('CompositorNodeImage')
    src.image = bpy.data.images.load(raw)
    dn = ct.nodes.new('CompositorNodeDenoise')
    dn.use_hdr = True
    dn.prefilter = 'ACCURATE'
    comp = ct.nodes.new('CompositorNodeComposite')
    ct.links.new(src.outputs['Image'], dn.inputs['Image'])
    ct.links.new(dn.outputs['Image'], comp.inputs['Image'])
    ds.render.image_settings.file_format = 'OPEN_EXR'
    ds.render.image_settings.color_depth = '32'
    ds.render.filepath = os.path.join(OUT, 'lightmap-denoised.exr')
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    ds.collection.objects.link(cam)
    ds.camera = cam
    bpy.ops.render.render(write_still=True, scene=ds.name)
    den = bpy.data.images.load(ds.render.filepath)
    dpx = np.empty(ATLAS * ATLAS * 4, dtype=np.float32)
    den.pixels.foreach_get(dpx)
    px = np.maximum(dpx.reshape(ATLAS, ATLAS, 4)[..., :3], 0)
    log('denoised')

# 8-bit sRGB PNG with a recorded linear scale, so sunlit patches keep their range.
lum = px.max(axis=2)
valid = lum[lum > 1e-4]
assert valid.size, 'lightmap baked black'   # fail the build rather than ship an unlit house
SCALE = float(np.percentile(valid, 99.6)) / .95
enc = np.clip(px / SCALE, 0, 1)
enc = np.where(enc <= .0031308, enc * 12.92, 1.055 * np.power(enc, 1 / 2.4) - .055)
out_img = bpy.data.images.new('illumination', ATLAS, ATLAS, alpha=False, float_buffer=False)
rgba = np.concatenate([enc, np.ones((ATLAS, ATLAS, 1), np.float32)], axis=2)
out_img.pixels.foreach_set(rgba.ravel())
out_img.filepath_raw = os.path.join(OUT, 'illumination.png')
out_img.file_format = 'PNG'
out_img.save()
# The frozen viewers render at a fixed exposure, so the bundle carries its own: a stop gain on the stored scale.
EXPOSURE = 2 ** float(os.getenv('IRGE_BAKE_EXPOSURE', '0.85'))
log('lightmap scale', SCALE, 'exposure gain', round(EXPOSURE, 3))

# ---------------------------------------------------------------- export
for o in targets:
    for mat in o.data.materials:
        if mat and mat.use_nodes:
            for n in [n for n in mat.node_tree.nodes if n.name.startswith('IRGE bake target') or
                      (n.type == 'UVMAP' and n.uv_map == 'Lightmap')]:
                mat.node_tree.nodes.remove(n)
    o['irgeSurface'] = 'lightmap'
    o['irgeLightmapScale'] = SCALE * EXPOSURE
if 'site' in groups:
    groups['site']['irgeRole'] = 'site'


def sky_carrier():
    """The API serves only three files, so the CC0 sky travels inside baked.glb on a tagged, hidden triangle."""
    if not os.path.exists(env_path):
        return None
    hdr = bpy.data.images.load(env_path, check_existing=True)
    w, h = hdr.size
    raw = np.empty(w * h * 4, dtype=np.float32)
    hdr.pixels.foreach_get(raw)
    rgb = raw.reshape(h, w, 4)[..., :3] * SKY_DISPLAY   # what the eye is exposed for, apart from the bake's dome strength
    k = float(np.percentile(rgb.max(axis=2), 99.0)) / .95
    enc = np.clip(rgb / k, 0, 1)
    enc = np.where(enc <= .0031308, enc * 12.92, 1.055 * np.power(enc, 1 / 2.4) - .055)
    # glTF images are not flipped on upload, and three.js equirect longitude starts 180 degrees from Blender's.
    enc = np.roll(np.flipud(enc), w // 2, axis=1)
    img = bpy.data.images.new('IRGE sky', w, h, alpha=False)
    img.pixels.foreach_set(np.concatenate([enc, np.ones((h, w, 1), np.float32)], axis=2).ravel())
    img.filepath_raw = os.path.join(OUT, 'sky-carrier.jpg')
    img.file_format = 'JPEG'
    img.save()
    mat = bpy.data.materials.new('IRGE sky')
    mat.use_nodes = True
    t = mat.node_tree.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(img.filepath_raw)
    mat.node_tree.links.new(t.outputs['Color'], next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
    me = bpy.data.meshes.new('IRGE sky')
    me.from_pydata([(0, 0, -40), (.1, 0, -40), (0, .1, -40)], [], [(0, 1, 2)])
    me.uv_layers.new(name='UVMap')
    me.materials.append(mat)
    o = bpy.data.objects.new('IRGE sky', me)
    o['irgeRole'] = 'sky'
    o['irgeSkyScale'] = k
    scene.collection.objects.link(o)
    return o


def collider(i, x, y, w, d):
    o = bpy.data.objects.new(f'IRGE collider {i}', None)
    o.empty_display_type = 'CUBE'
    o.location = (x + w / 2, y + d / 2, .8)
    o.scale = (w / 2, d / 2, .7)
    o['irgeCollider'] = True
    scene.collection.objects.link(o)
    return o


colliders = [collider(i, *c) for i, c in enumerate(COLLIDERS)]


def rgb_images():
    """Blender's WEBP writer rejects 1-channel images (Poly Haven roughness maps): promote them to RGB."""
    for img in [i for i in bpy.data.images if i.users and i.depth in (8, 16) and i.has_data]:
        w, h = img.size
        rgb = bpy.data.images.new(img.name + ' rgb', w, h, alpha=img.depth == 16)   # 16: grey + alpha
        rgb.colorspace_settings.name = img.colorspace_settings.name
        rgb.pixels.foreach_set(np.array(img.pixels[:], dtype=np.float32))
        rgb.pack()
        img.user_remap(rgb)


def export(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    kw = dict(filepath=os.path.join(OUT, name), export_format='GLB', use_selection=True, export_yup=True,
              export_extras=True, export_materials='EXPORT', export_apply=True, export_lights=False,
              export_cameras=False, export_image_format=os.getenv('IRGE_IMAGE_FORMAT', 'WEBP'))
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    if 'export_image_quality' in props:
        kw['export_image_quality'] = 80 if PROFILE == 'light' else 88
    if 'export_jpeg_quality' in props:
        kw['export_jpeg_quality'] = 88
    bpy.ops.export_scene.gltf(**kw)


def downlight_lenses():
    """Visible lenses for the baked downlights. Added after the bake, so they do not emit twice."""
    mat = pbr('Downlight lens', None, 1, (1, 1, 1), .4, emit=((1, .88, .74), 6.0))
    lenses = []
    for sx, sy in PRACTICALS:
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=.055, depth=.006, location=(sx, sy, H - .015))
        o = bpy.context.object
        o.name = 'Downlight lens'
        o.data.materials.append(mat)
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=.07, depth=.004, location=(sx, sy, H - .013))
        trim = bpy.context.object
        trim.name = 'Downlight trim'
        trim.data.materials.append(M['handle'])
        lenses += [o, trim]
    return lenses


stage('exporting')
lenses = downlight_lenses()
rgb_images()
sky = sky_carrier()
export([groups[k] for k in ('shell', 'site', 'props', 'decor') if k in groups] + colliders + ([sky] if sky else []), 'baked.glb')
export([groups['cover']] + lenses, 'roof.glb')
report = {'device': DEVICE, 'atlas': ATLAS, 'samples': SAMPLES, 'textureProfile': PROFILE, 'bakeMs': BAKE_MS, 'totalMs': int((time.time() - T0) * 1000),
          'lightmapScale': SCALE * EXPOSURE, 'lighting': {'exposureStops': math.log2(EXPOSURE), 'sun': sun.energy, 'sunAngle': round(math.degrees(sun.angle), 2), 'sky': bg.inputs['Strength'].default_value, 'skyCap': SKY_CAP, 'skyDisplay': SKY_DISPLAY,
                                               'downlight': DOWNLIGHT},
          'faces': {k: len(o.data.polygons) for k, o in groups.items()},
          'colliders': len(COLLIDERS), 'hash': spec['hash'], 'customer': CUSTOMER,
          'furnishedRooms': furnished_rooms,
          'doors': len(p['openings']), 'windows': sum(b['name'] == 'window-glass' for b in spec['walls']),
          'lightmapMean': float(valid.mean()), 'materials': len(MATS)}
with open(os.path.join(OUT, 'build-report.json'), 'w', encoding='utf-8') as result:
    json.dump(report, result, indent=1)
log('done', json.dumps(report))
