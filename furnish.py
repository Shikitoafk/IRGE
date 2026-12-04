"""Room-relative furnishing for export_pbr.py.

Every placement is derived from the HouseSpec rooms, openings, windows and fixtures. Imported CC0 models
(Poly Haven, real-world scale) are only rotated about Z
and translated, never stretched. A placement is skipped if it would block a door zone, a navigation spawn
pose, a fixture or another piece, so walkable floor stays as navigation.cjs expects. Footprints of standing
furniture go to COLLIDERS (exported as irgeCollider boxes).

Groups: PROPS are lightmapped with the shell; DECOR (dense or small props, mirrors) is not lightmapped and
is lit in the viewer by per-room reflection probes captured from the baked rooms.
"""
import bpy, math, os
from mathutils import Matrix, Vector

import library

REFERENCE = '1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406'   # navigation.cjs
DECOR = []
_cache = {}
PLOT = None   # (x0, x1, y0, y1) of the fenced plot, set by export_pbr.py
MAX_TEX = 1024   # material map cap of the texture profile, set by export_pbr.py
# Poly Haven models face -Y; rotation about Z that turns that front toward a plan direction.
FACE = {'-y': 0.0, '+x': math.pi / 2, '+y': math.pi, '-x': -math.pi / 2}


def dress(spec, M, pbr, lin, box, mesh_obj, SHELL, PROPS, COLLIDERS, ASSETS, rng, *, customer=False):
    p = spec['p']
    W, D, H = p['width'], p['depth'], p['height']
    rooms = p['rooms']
    windows = [g for g in spec['walls'] if g['name'] == 'window-glass']
    placed = []   # occupied plan rects (x0, y0, x1, y1)
    furnished_rooms = []

    F = {
        # Fabric scans lend relief only; their printed colours (plaid boucle, dark linen) would fight the palette.
        'boucle': pbr('Oat boucle upholstery', 'wool_boucle', .45, lin('CFC4B2'), .95, normal=1.0, albedo=False),
        'linen': pbr('Natural linen', 'rough_linen', .6, lin('B8A58C'), .9, normal=.8, albedo=False),
        'accent': pbr('Terracotta linen', 'rough_linen', .5, lin('B0775A'), .9, normal=.8, albedo=False),
        'curtain': pbr('Sheer linen curtain', 'rough_linen', .5, lin('EDE8DF'), .9, normal=.5, albedo=False),
        'cotton': pbr('Waffle cotton bedding', 'waffle_pique_cotton', .35, lin('F3F1EC'), .9, normal=.8, albedo=False),
        'rug': pbr('Wool herringbone rug', 'poly_wool_herringbone', .9, lin('CFC6B8'), .95, normal=.8),
        'oak': pbr('Oiled oak furniture', 'oak_veneer_01', .9, lin('F6EEE4'), .5),
        'cabinet': pbr('Oak veneer kitchen fronts', 'oak_veneer_01', .8, lin('FFF8F0'), .45),
        'worktop': pbr('Honed marble worktop', 'marble_01', 1.2, None, .18),
        'ceramic': pbr('Glazed sanitary ceramic', None, 1, lin('F4F3EF'), .08),
        'water': pbr('Bowl interior', None, 1, lin('DCE2E2'), .05),
        'chrome': pbr('Polished chrome', None, 1, lin('E8E8E8'), .08, metal=1.0),
        'steel': pbr('Brushed steel', None, 1, lin('BDBDB8'), .3, metal=1.0),
        'hob': pbr('Black ceramic glass', None, 1, lin('0B0B0C'), .06),
        'burner': pbr('Hob ring print', None, 1, lin('2A2A2B'), .3),
        'plinth': pbr('Graphite plinth', None, 1, lin('3A3A3A'), .6),
        'lacquer': pbr('White lacquer', None, 1, lin('EEECE7'), .3),
        'mirror': pbr('Silvered mirror', None, 1, lin('F4F4F4'), .02, metal=1.0),
        'fridge': pbr('Stainless appliance', None, 1, lin('C9C9C4'), .35, metal=.9),
        'shade': pbr('Linen lamp shade', 'rough_linen', .3, lin('F1EADF'), .9, normal=.3, albedo=False),
    }
    duvets = [lin('E9E4DA'), lin('B9C2B5'), lin('C9B8A6'), lin('AEB8C2')]

    # ------------------------------------------------------------ plan queries
    def inner(r):
        """Finished interior faces: outer walls are 145 mm, inner 115 mm, both centred on the room line."""
        x0, y0, x1, y1 = r['x'], r['y'], r['x'] + r['w'], r['y'] + r['d']
        e = lambda v, edge: .0725 if abs(v - edge) < 1e-6 else .0575
        return x0 + e(x0, 0), y0 + e(y0, 0), x1 - e(x1, W), y1 - e(y1, D)

    def pose(i):   # mirrors navigation.cjs pose()
        r = rooms[i]
        x, y = r['x'] + r['w'] / 2, r['y'] + r['d'] / 2
        if spec['hash'] == REFERENCE:
            x, y = {'living': (3.3, 3.41), 'bed': (r['x'] + r['w'] - .46, r['y'] + 1.38),
                    'kitchen': (r['x'] + .82, r['y'] + r['d'] * .54),
                    'bath': (r['x'] + r['w'] * .44, r['y'] + r['d'] * .46)}.get(r['t'], (x, y))
        return x, y

    keep = []
    for o in p['openings']:   # door swing and passage zone, both sides
        a, b, f = o['from'] - .12, o['to'] + .12, o['fixed']
        keep.append((a, f - .95, b, f + .95) if o['axis'] == 'x' else (f - .95, a, f + .95, b))
    view_keep = []
    for i in range(len(rooms)):
        x, y = pose(i)
        view_keep.append((x - .3, y - .3, x + .3, y + .3))
    solid = [(f['x'], f['y'], f['x'] + f['w'], f['y'] + f['d']) for f in spec['fixtures']]

    def overlaps(a, b, pad=0.0):
        return a[0] < b[2] + pad and b[0] < a[2] + pad and a[1] < b[3] + pad and b[1] < a[3] + pad

    def free(rect, room, tall=False, keep_view=True):
        ix0, iy0, ix1, iy1 = inner(room)
        if rect[0] < ix0 - 1e-3 or rect[1] < iy0 - 1e-3 or rect[2] > ix1 + 1e-3 or rect[3] > iy1 + 1e-3:
            return False
        if any(overlaps(rect, k) for k in keep) or any(overlaps(rect, s, .02) for s in solid + placed):
            return False
        if keep_view and any(overlaps(rect, k) for k in view_keep):
            return False
        for g in windows if tall else ():   # tall pieces never stand in front of glazing
            gr = (g['x'] - .1, g['y'] - .6, g['x'] + g['w'] + .1, g['y'] + g['d'] + .6) if g['w'] >= g['d'] else \
                 (g['x'] - .6, g['y'] - .1, g['x'] + g['w'] + .6, g['y'] + g['d'] + .1)
            if overlaps(rect, gr):
                return False
        return True

    def claim(rect, collide=True):
        placed.append(rect)
        if collide:
            COLLIDERS.append((rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]))

    def windows_of(r):
        x0, y0, x1, y1 = r['x'], r['y'], r['x'] + r['w'], r['y'] + r['d']
        return [g for g in windows if x0 - .1 < g['x'] + g['w'] / 2 < x1 + .1 and y0 - .1 < g['y'] + g['d'] / 2 < y1 + .1]

    def adopt(o, group):
        for coll in list(o.users_collection):
            coll.objects.unlink(o)
        bpy.context.scene.collection.objects.link(o)
        group.append(o)
        return o

    # ------------------------------------------------------------ CC0 model instancing
    def source(asset, max_tris=None, tex=1024, drop=()):
        tex = max(256, tex * MAX_TEX // 1024)   # the light profile halves every model map
        """Import a Poly Haven glTF once as one hidden master mesh (metres, transforms applied)."""
        key = (asset, max_tris, tex)
        if key in _cache:
            return _cache[key]
        path = os.path.join(ASSETS, asset, f'{asset}_1k.gltf')
        if not os.path.exists(path):
            if customer:
                raise FileNotFoundError(f'Missing customer furniture source: {asset}')
            print('[furnish] missing asset', asset, flush=True)
            _cache[key] = None
            return None
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        new = [o for o in bpy.data.objects if o not in before]
        meshes = [o for o in new if o.type == 'MESH']
        bpy.context.view_layer.update()
        for o in meshes:
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
        for o in new:
            if o.type != 'MESH':
                bpy.data.objects.remove(o)
        bpy.ops.object.select_all(action='DESELECT')
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        master = bpy.context.view_layer.objects.active
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if drop:   # e.g. picture-frame glass: an opaque export of it hides the artwork
            import bmesh
            bm = bmesh.new()
            bm.from_mesh(master.data)
            names = [m.name if m else '' for m in master.data.materials]
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if any(k in names[f.material_index] for k in drop)], context='FACES')
            bm.to_mesh(master.data)
            bm.free()
        tris = sum(len(f.vertices) - 2 for f in master.data.polygons)
        if max_tris and tris > max_tris:
            dm = master.modifiers.new('decimate', 'DECIMATE')
            dm.ratio = max_tris / tris
            bpy.ops.object.modifier_apply(modifier=dm.name)
        while len(master.data.uv_layers) > 1:
            master.data.uv_layers.remove(master.data.uv_layers[-1])
        for mat in master.data.materials:   # web budget: small props do not need 1k maps
            for n in (mat.node_tree.nodes if mat and mat.use_nodes else []):
                if n.type == 'TEX_IMAGE' and n.image and max(n.image.size) > tex:
                    n.image.scale(tex, tex)
        for coll in list(master.users_collection):
            coll.objects.unlink(master)
        co = [v.co for v in master.data.vertices]
        lo = Vector([min(c[k] for c in co) for k in range(3)])
        hi = Vector([max(c[k] for c in co) for k in range(3)])
        _cache[key] = (master, lo, hi)
        return _cache[key]

    def model(asset, x, y, z=0.0, rot=0.0, group=None, max_tris=None, tex=1024, room=None, collide=True,
              tall=False, anchor='base', check=True):
        """Place a model with its footprint centred on (x, y) and its base (or top, for hanging) at z."""
        src = source(asset, max_tris, tex, ('glass',) if 'picture_frame' in asset else ())
        if not src:
            return None
        master, lo, hi = src
        c = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z if anchor == 'base' else hi.z))
        sx, sy = hi.x - lo.x, hi.y - lo.y
        cs, sn = abs(math.cos(rot)), abs(math.sin(rot))
        fw, fd = sx * cs + sy * sn, sx * sn + sy * cs
        rect = (x - fw / 2, y - fd / 2, x + fw / 2, y + fd / 2)
        if check and room is not None and not free(rect, room, tall):
            return None
        o = bpy.data.objects.new(asset, master.data.copy())
        o.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Translation(-c)
        o['irgeModel'] = True
        adopt(o, PROPS if group is None else group)
        if check:
            claim(rect, collide)
        return o, rect

    def on_wall(asset, wall, along, z, depth=.033, **kw):
        """Hang a thin model (picture frame) flat on an interior wall face; wall = (axis side, face coordinate)."""
        side, face = wall
        if customer:
            _, lo, hi = source(asset, kw.get('max_tris'), kw.get('tex', 1024), ('glass',))
            half_width = (hi.x - lo.x) / 2
            bottom = z - (hi.z - lo.z)
            along_axis, normal_axis = ('y', 'x') if side.endswith('x') else ('x', 'y')
            extent = {'x': 'w', 'y': 'd'}
            for window in windows:
                wall_at = window[normal_axis] + window[extent[normal_axis]] / 2
                start = window[along_axis]
                end = start + window[extent[along_axis]]
                if (abs(wall_at - face) < .12 and along - half_width < end and along + half_width > start
                        and bottom < window['z'] + window['h'] and z > window['z']):
                    return None
            for door in p['openings']:
                if (door['axis'] == along_axis and abs(door['fixed'] - face) < .12 and bottom < door['height']
                        and along - half_width < door['to'] and along + half_width > door['from']):
                    return None
        off = depth / 2 + .003
        if side == '+x':
            return model(asset, face + off, along, z, FACE['+x'], anchor='top', check=False, **kw)
        if side == '-x':
            return model(asset, face - off, along, z, FACE['-x'], anchor='top', check=False, **kw)
        if side == '+y':
            return model(asset, along, face + off, z, FACE['+y'], anchor='top', check=False, **kw)
        return model(asset, along, face - off, z, FACE['-y'], anchor='top', check=False, **kw)

    # ------------------------------------------------------------ procedural pieces
    def soft(name, x, y, z, w, d, h, mat, bevel=.03, group=None):
        return box(name, x, y, z, w, d, h, mat, PROPS if group is None else group, bevel=bevel)

    def put(o):
        return adopt(o, PROPS)

    def sofa(x0, y0, length, depth=.92):
        library.sofa(put, F, x0, y0, length, depth, rng, F['accent'])

    def bed(x0, yc, length, width, duvet, head=1.05):
        mat = pbr(f'Duvet {duvet[0]:.3f}', 'waffle_pique_cotton', .35, duvet, .92, normal=.9, albedo=False)
        library.bed(put, F, x0, yc, length, width, mat, head, rng)

    def cone(name, x, y, z, r1, r2, depth, mat, group):
        bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=r1, radius2=r2, depth=depth, location=(x, y, z))
        o = bpy.context.object
        o.name = name
        o.data.materials.append(mat)
        return adopt(o, group)

    def table_lamp(x, y, z):
        soft('Lamp base', x - .07, y - .07, z, .14, .14, .26, F['ceramic'], .06)
        cone('Lamp shade', x, y, z + .38, .17, .13, .24, F['shade'], PROPS)

    def curtains(g, inward, room=None):
        """Two gathered linen panels beside a window on a ceiling track; inward = +1 if the room is on +axis."""
        along_x = g['w'] >= g['d']
        a0, a1 = (g['x'], g['x'] + g['w']) if along_x else (g['y'], g['y'] + g['d'])
        face = (g['y'] + g['d'] / 2) if along_x else (g['x'] + g['w'] / 2)
        off = face + inward * .18
        for lo, hi in ((a0 - .42, a0 + .06), (a1 - .06, a1 + .42)):
            strip = (lo, off - .05, hi, off + .05) if along_x else (off - .05, lo, off + .05, hi)
            if any(overlaps(strip, q) for q in placed):
                print(f'[furnish] room {room} curtain panel left out: furniture in front of the window', flush=True)
                continue
            n, folds = 28, 7
            verts, faces = [], []
            for i in range(n + 1):
                t = lo + (hi - lo) * i / n
                wob = .035 * math.sin(i / n * folds * 2 * math.pi)
                for zz in (.02, H - .06):
                    verts.append((t, off + wob, zz) if along_x else (off + wob, t, zz))
            for i in range(n):
                faces.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
            o = mesh_obj('Curtain', verts, faces, F['curtain'], DECOR, smooth=True)   # thin cloth: probe-lit
            o.modifiers.new('thick', 'SOLIDIFY').thickness = .006
        t0, t1 = a0 - .45, a1 + .45
        if along_x:
            box('Curtain track', t0, off - .015, H - .06, t1 - t0, .03, .03, M['frame'], DECOR)
        else:
            box('Curtain track', off - .015, t0, H - .06, .03, t1 - t0, .03, M['frame'], DECOR)

    def wall_tiles(r):
        """Glazed tiles to door-head height on all four bathroom walls, cut around openings."""
        ix0, iy0, ix1, iy1 = inner(r)
        th, top = .009, 2.06
        for axis, fixed, lo, hi, sign, line in (('x', iy0, ix0, ix1, 1, r['y']), ('x', iy1, ix0, ix1, -1, r['y'] + r['d']),
                                                ('y', ix0, iy0, iy1, 1, r['x']), ('y', ix1, iy0, iy1, -1, r['x'] + r['w'])):
            cuts = sorted((o['from'], o['to']) for o in p['openings'] if o['axis'] == axis and abs(o['fixed'] - line) < .2)
            start = lo
            for a, b in cuts + [(hi, hi)]:
                end = min(a - .02, hi)
                if end - start > .05:
                    at = fixed if sign > 0 else fixed - th
                    if axis == 'x':
                        box('Wall tile', start, at, 0, end - start, th, top, M['tile_wall'], SHELL)
                    else:
                        box('Wall tile', at, start, 0, th, end - start, top, M['tile_wall'], SHELL)
                start = max(start, b + .02)

    def mirror_over(f, r):
        """Mirror on the wall the vanity backs onto."""
        ix0, iy0, ix1, iy1 = inner(r)
        gaps = {'-y': f['y'] - iy0, '+y': iy1 - (f['y'] + f['d']), '-x': f['x'] - ix0, '+x': ix1 - (f['x'] + f['w'])}
        side = min(gaps, key=gaps.get)
        cx, cy = f['x'] + f['w'] / 2, f['y'] + f['d'] / 2
        w = max(f['w'], f['d']) + .1
        if side == '-y':
            box('Mirror', cx - w / 2, iy0 + .009, 1.02, w, .012, .8, F['mirror'], DECOR)
        elif side == '+y':
            box('Mirror', cx - w / 2, iy1 - .021, 1.02, w, .012, .8, F['mirror'], DECOR)
        elif side == '-x':
            box('Mirror', ix0 + .009, cy - w / 2, 1.02, .012, w, .8, F['mirror'], DECOR)
        else:
            box('Mirror', ix1 - .021, cy - w / 2, 1.02, .012, w, .8, F['mirror'], DECOR)

    # ------------------------------------------------------------ spec fixtures, rendered with real materials
    fixture_mat = {
        'toilet-pedestal': ('ceramic', .06), 'toilet-cistern': ('ceramic', .04), 'toilet-seat': ('ceramic', .03),
        'toilet-waterline': ('water', 0), 'bath-vanity': ('oak', .01), 'bath-basin': ('ceramic', .03),
        'bath-tap': ('chrome', .01), 'bath-mixer': ('chrome', .01), 'bath-shell': ('ceramic', .04),
        'bath-rim': ('ceramic', .02), 'bath-waterline': ('water', 0), 'kitchen-plinth': ('plinth', 0),
        'kitchen-cabinet': ('cabinet', .004), 'kitchen-handle': ('steel', .004), 'kitchen-worktop': ('worktop', .004),
        'kitchen-sink': ('steel', .01), 'kitchen-tap': ('chrome', .01), 'kitchen-hob': ('hob', .004),
        'kitchen-burner': ('burner', 0),
    }
    for f in spec['fixtures']:
        if f['name'].startswith('toilet-'):   # authored toilet below, fitted inside these boxes
            continue
        mat, bevel = fixture_mat.get(f['name'], ('lacquer', 0))
        box(f['name'], f['x'], f['y'], f['z'], f['w'], f['d'], f['h'], F[mat], PROPS, bevel=bevel)
    centre = lambda f: (f['x'] + f['w'] / 2, f['y'] + f['d'] / 2)
    for c in [f for f in spec['fixtures'] if f['name'] == 'toilet-cistern']:
        library.toilet(put, F, [f for f in spec['fixtures'] if f['name'].startswith('toilet-') and
                                math.dist(centre(f), centre(c)) < 1.0])

    # ------------------------------------------------------------ rooms
    beds = 0
    for i, r in enumerate(rooms):
        ix0, iy0, ix1, iy1 = inner(r)
        rw, rd = ix1 - ix0, iy1 - iy0
        t = r['t']
        wins = windows_of(r)

        if t == 'living':
            # Sofa on the wall opposite the hall door, facing the window side of the room.
            length = min(2.5, rd - 1.6)
            yc = iy0 + rd * .515
            sx0, sy0 = ix0 + .17, yc - length / 2
            rect = (sx0, sy0, sx0 + .92, sy0 + length)
            if free(rect, r):
                sofa(sx0, sy0, length)
                claim(rect)
                furnished_rooms.append({'index': i, 'type': t, 'piece': 'sofa'})
            elif customer:
                for size in (2.0, 1.65, 1.45):
                    depth = .82
                    edge = .12
                    options = (
                        (ix0 + edge, iy0 + edge, 0), (ix0 + edge, iy1 - edge - size, 0),
                        (ix1 - edge - depth, iy1 - edge, math.pi), (ix1 - edge - depth, iy0 + size + edge, math.pi),
                        (ix0 + size + edge, iy0 + edge, math.pi / 2), (ix1 - edge, iy0 + edge, math.pi / 2),
                        (ix1 - size - edge, iy1 - edge, -math.pi / 2), (ix0 + edge, iy1 - edge, -math.pi / 2),
                    )
                    for x, y, turn in options:
                        c, s = round(math.cos(turn)), round(math.sin(turn))
                        corners = [(x + a*c - b*s, y + a*s + b*c) for a in (0, depth) for b in (0, size)]
                        rect = (min(q[0] for q in corners), min(q[1] for q in corners),
                                max(q[0] for q in corners), max(q[1] for q in corners))
                        if not free(rect, r):
                            continue
                        n = len(PROPS)
                        sofa(x, y, size, depth)
                        pivot = Matrix.Translation((x, y, 0))
                        transform = pivot @ Matrix.Rotation(turn, 4, 'Z') @ pivot.inverted()
                        for o in PROPS[n:]:
                            o.matrix_world = transform @ o.matrix_world
                        claim(rect)
                        furnished_rooms.append({'index': i, 'type': t, 'piece': 'sofa'})
                        break
                    else:
                        continue
                    break
            rug_depth = min(2.7, rd - .18)
            box('Rug', ix0 + 1.0, min(yc - rug_depth / 2, iy1 - rug_depth), .0,
                min(2.4, rw - 1.3), rug_depth, .012, F['rug'], PROPS)
            model('modern_coffee_table_01', ix0 + 1.88, yc, room=r)
            model('modern_arm_chair_01', ix0 + rw * .62, iy0 + .9, rot=FACE['-x'] - .7, room=r)
            cab = model('modern_wooden_cabinet', ix0 + rw * .5 + .18, iy1 - .27, rot=FACE['-y'], room=r)
            if cab:
                cx0, cy0, cx1, cy1 = cab[1]
                mid = (cy0 + cy1) / 2
                model('book_encyclopedia_set_01', cx0 + .55, mid, .68, group=DECOR, max_tris=14000, tex=512, check=False)
                model('ceramic_vase_01', cx1 - .45, mid, .68, group=DECOR, max_tris=4000, tex=512, check=False)
                model('wooden_bowl_01', (cx0 + cx1) / 2 + .2, mid, .68, group=DECOR, max_tris=4000, tex=512, check=False)
                on_wall('hanging_picture_frame_02', ('-y', iy1), (cx0 + cx1) / 2 - .25, 1.82, group=DECOR, tex=512)
            model('potted_plant_02', ix0 + .42, iy1 - .42, room=r, group=DECOR, max_tris=36000, tex=512)
            model('potted_plant_01', ix1 - .4, iy0 + .4, room=r, group=DECOR, max_tris=26000, tex=512)
            for dy in (-.42, .42):
                on_wall('hanging_picture_frame_02', ('+x', ix0), yc + dy, 1.85, group=DECOR, tex=512)
            model('modern_ceiling_lamp_01', ix0 + 1.88, yc, H - .012, group=DECOR, tex=512, anchor='top', check=False)

        elif t == 'kitchen':
            run = [f for f in spec['fixtures'] if f['name'] == 'kitchen-worktop' and
                   r['x'] <= f['x'] <= r['x'] + r['w'] and r['y'] <= f['y'] <= r['y'] + r['d']]
            front = iy0
            if run:
                furnished_rooms.append({'index': i, 'type': t, 'piece': 'worktop'})
                k = run[0]
                front = k['y'] + k['d']
                # Freestanding fridge column at the open end of the run, clear of the window reveal.
                right = k['x'] - .03
                for g in wins:
                    if g['x'] < right and g['x'] + g['w'] > right - .7:
                        right = min(right, g['x'] - .04)
                rect = (right - .66, iy0, right, iy0 + .68)
                if free(rect, r):
                    soft('Fridge', rect[0], rect[1], .0, .66, .66, 2.02, F['fridge'], .01)
                    box('Fridge handle', rect[2] - .07, rect[3], .95, .02, .03, .8, F['steel'], PROPS)
                    claim(rect)
                model('potted_plant_04', k['x'] + k['w'] - .18, k['y'] + .3, k['z'] + k['h'], group=DECOR, tex=512, check=False)
            # Dining table, long axis along y with two chairs per long side; first spot that passes every rule.
            spot = next(((cx, cy) for fx in (.72, .64, .80, .56, .48) for fy in (0, .15, .3)
                         for cx, cy in [(min(ix0 + rw * fx, ix1 - .98), front + 1.72 + fy)]
                         if free((cx - .98, cy - .57, cx + .98, cy + .57), r)), None)
            if spot:
                cx, cy = spot
                model('wooden_table_02', cx, cy, rot=FACE['+x'], check=False)
                for dy in (-.29, .29):
                    model('dining_chair_02', cx - .64, cy + dy, rot=FACE['+x'], max_tris=9000, tex=512, check=False)
                    model('dining_chair_02', cx + .64, cy + dy, rot=FACE['-x'], max_tris=9000, tex=512, check=False)
                claim((cx - .98, cy - .57, cx + .98, cy + .57))
                model('wooden_bowl_01', cx, cy, .8, group=DECOR, max_tris=4000, tex=512, check=False)
                box('Pendant cord', cx - .004, cy - .004, H - .75, .008, .008, .75, M['frame'], DECOR)
                cone('Pendant shade', cx, cy, H - .86, .2, .03, .22, M['frame'], DECOR)

        elif t == 'bed':
            # Head on a wall, nightstands either side, wardrobe beside the door. The west-wall spots come
            # first (they furnish the reference plan); then mid-wall spots on every wall, then corners, so
            # plans whose camera pose sits mid-room (room centre) still get a bed clear of it.
            length = 2.18
            head_at = {'-x': lambda a: (ix0, a), '+x': lambda a: (ix1, a), '-y': lambda a: (a, iy0), '+y': lambda a: (a, iy1)}
            span = lambda s: (iy0, iy1) if s in ('-x', '+x') else (ix0, ix1)
            widths = lambda s: (1.6, 1.4) if span(s)[1] - span(s)[0] > 3.6 else (1.4,)

            def spot(s, a, w, length):   # plan rect of the bed plus a 40 mm margin
                m = w / 2 + (.10 if customer else .04)
                return {'-x': (ix0, a - m, ix0 + length, a + m), '+x': (ix1 - length, a - m, ix1, a + m),
                        '-y': (a - m, iy0, a + m, iy0 + length), '+y': (a - m, iy1 - length, a + m, iy1)}[s]

            sides = ('-x', '+y', '-y', '+x')
            cands = [('-x', iy0 + rd * fy, 1.6 if rd > 3.6 else 1.4) for fy in (.58, .64, .70, .52)]
            cands += [(s, span(s)[0] + (span(s)[1] - span(s)[0]) * fr, w)
                      for fr in (.5, .42, .58, .34, .66) for s in sides for w in widths(s)]
            cands += [(s, a, w) for s in sides for w in widths(s)
                      for a in (span(s)[1] - w / 2 - .04, span(s)[0] + w / 2 + .04)]
            choice = next((c for c in ((*item, length) for item in cands) if free(spot(*c), r)), None)
            if not choice and customer:
                # The viewer frames furnished rooms from the remaining clear floor. Compact bedrooms
                # can use the geometric centre as long as the doorway and its approach remain clear.
                for narrow in (1.2, .98, .9):
                    candidates = []
                    for s in sides:
                        lo, hi = span(s)
                        inset = narrow / 2 + .10
                        candidates.extend((s, a, narrow, 2.04) for a in (lo + inset, hi - inset, (lo + hi) / 2))
                    choice = next((c for c in candidates if free(spot(*c), r, keep_view=False)), None)
                    if choice:
                        break
            if choice:
                side, along, width, length = choice
                rect = spot(*choice)
                rot = {'-x': 0.0, '+y': -math.pi / 2, '+x': math.pi, '-y': math.pi / 2}[side]
                hx, hy = head_at[side](along)
                c, s_ = round(math.cos(rot)), round(math.sin(rot))
                at = lambda u, v: (hx + u * c - v * s_, hy + u * s_ + v * c)   # bed-local (u off the head wall, v across)
                across = side in ('-x', '+x')
                glazed = any(abs((g['x'] + g['w'] / 2 if across else g['y'] + g['d'] / 2) - (hx if across else hy)) < .25 and
                             (g['y'] < rect[3] and rect[1] < g['y'] + g['d'] if across else g['x'] < rect[2] and rect[0] < g['x'] + g['w'])
                             for g in windows_of(r))
                n = len(PROPS)
                bed(hx, hy, length, width, duvets[beds % len(duvets)], .9 if glazed else 1.05)   # stay under a sill
                if rot:
                    turn = Matrix.Translation((hx, hy, 0)) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Translation((-hx, -hy, 0))
                    for o in PROPS[n:]:
                        o.matrix_world = turn @ o.matrix_world
                deep = (rw if across else rd) - 1.0
                (ax, ay), (bx, by) = at(.9, -width / 2 - .55), at(.9 + min(2.0, deep), width / 2 + .55)
                x0, y0 = max(min(ax, bx), ix0 + .02), max(min(ay, by), iy0 + .02)
                x1, y1 = min(max(ax, bx), ix1 - .02), min(max(ay, by), iy1 - .02)
                box('Rug', x0, y0, .0, x1 - x0, y1 - y0, .012, F['rug'], PROPS)
                lamp = False
                for k in (-1, 1):   # 0.55 m tables; the tighter offset (45 mm off the frame) fits 2.6 m rooms
                    for off in (.35, .32):
                        nx, ny = at(.3, k * (width / 2 + off))
                        got = model('side_table_01', nx, ny, rot=FACE['+x'] + rot, room=r, tex=512)
                        if got:
                            break
                    if got and not lamp:
                        table_lamp(nx, ny, .551)
                        lamp = True
                    elif got:
                        model('potted_plant_04', nx, ny, .551, group=DECOR, tex=512, check=False)
                claim(rect)   # after the nightstands: their offsets already clear the bed
                furnished_rooms.append({'index': i, 'type': t, 'piece': 'bed'})
                if not glazed:
                    face = {'-x': ('+x', ix0), '+x': ('-x', ix1), '-y': ('+y', iy0), '+y': ('-y', iy1)}[side]
                    on_wall('hanging_picture_frame_02', face, along, 1.95, group=DECOR, tex=512)
                print(f'[furnish] room {i} bed: head {side} at {along:.2f}, {width} m{", under window" if glazed else ""}', flush=True)
            else:
                print(f'[furnish] room {i} bed: no spot clear of doors and the camera pose', flush=True)
            beds += 1
            door = next((o for o in p['openings'] if i in o.get('rooms', []) and o['axis'] == 'x'), None)
            if door:
                near = abs(door['fixed'] - r['y']) < .2
                wall_y = iy0 if near else iy1 - .6
                for a, b in ((ix0, door['from'] - .14), (door['to'] + .14, ix1)):
                    rect = (a, wall_y, min(b, a + 1.2), wall_y + .6)
                    if b - a >= .8 and free(rect, r, tall=True):
                        soft('Wardrobe', rect[0], rect[1], .0, rect[2] - rect[0], .6, 2.25, F['oak'], .006)
                        n = 2 if rect[2] - rect[0] < 1.0 else 3
                        gy = rect[3] if near else rect[1] - .002
                        for j in range(1, n):
                            xs = rect[0] + (rect[2] - rect[0]) * j / n
                            box('Wardrobe joint', xs - .002, gy, .04, .004, .002, 2.17, M['frame'], PROPS)
                        claim(rect)
                        break
                else:
                    door = None
            if not door:   # side-wall or narrow door span
                ys = [iy0 + 1.1 + k * .3 for k in range(max(0, int((rd - 2.3) / .3)) + 1)]
                got = next(((x, y) for y in ys for x in (ix0, ix1 - .6) if free((x, y, x + .6, y + 1.2), r, tall=True)), None)
                if got:
                    x, y = got
                    soft('Wardrobe', x, y, .0, .6, 1.2, 2.25, F['oak'], .006)
                    for j in (1, 2):
                        box('Wardrobe joint', x + .6 if x == ix0 else x - .002, y + .4 * j - .002, .04, .002, .004, 2.17,
                            M['frame'], PROPS)
                    claim((x, y, x + .6, y + 1.2))

        elif t == 'bath':
            wall_tiles(r)
            if any(f['name'] == 'toilet-cistern' and r['x'] <= f['x'] <= r['x'] + r['w'] and
                   r['y'] <= f['y'] <= r['y'] + r['d'] for f in spec['fixtures']):
                furnished_rooms.append({'index': i, 'type': t, 'piece': 'toilet'})
            for f in spec['fixtures']:
                if f['name'] == 'bath-vanity' and r['x'] <= f['x'] <= r['x'] + r['w'] and r['y'] <= f['y'] <= r['y'] + r['d']:
                    mirror_over(f, r)

        elif t == 'hall':
            if rw > rd:
                box('Runner', ix0 + .6, iy0 + rd / 2 - .4, .0, rw - 1.2, .8, .01, F['rug'], PROPS)
            else:
                box('Runner', ix0 + rw / 2 - .4, iy0 + .7, .0, .8, rd - 1.3, .01, F['rug'], PROPS)

        if t in ('living', 'bed'):   # after the furniture, so a panel never runs through a piece
            for g in wins:
                along_x = g['w'] >= g['d']
                curtains(g, 1 if (g['y'] < D / 2 if along_x else g['x'] < W / 2) else -1, i)

    # ------------------------------------------------------------ exterior: potted plants flanking the entrance
    entrance = next(o for o in p['openings'] if o['kind'] == 'entrance')
    mid = (entrance['from'] + entrance['to']) / 2
    for sx in (mid - 1.25, mid + 1.25):
        got = model('potted_plant_01', sx, -.62, -.27, group=DECOR, max_tris=26000, tex=512, check=False)
        if got:
            r = got[1]
            COLLIDERS.append((r[0], r[1], r[2] - r[0], r[3] - r[1]))
    return furnished_rooms
