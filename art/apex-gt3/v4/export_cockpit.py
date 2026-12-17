"""Blender 5.2: blender -b APEX-GT3-v4.blend --python-exit-code 1 -P export_cockpit.py
Export v4 cabin in the original game's coordinates, with a local steering pivot.
Does not write to the source scene or replace the exterior kit.
"""
from collections import defaultdict
from pathlib import Path
import bpy
from mathutils import Matrix, Vector

source = Path(bpy.data.filepath)
assert bpy.app.background and source.name == 'APEX-GT3-v4.blend'
out = source.parents[3] / 'Server/public/models/apex-cockpit.glb'
scene = bpy.context.scene
team = list(scene.collection.children)[0]
base = next(o for o in team.objects if not o.parent)
transform = Matrix.Diagonal((-1, -1, 1, 1)) @ base.matrix_world.inverted()
graph = bpy.context.evaluated_depsgraph_get()
include = ('Harness', 'Recaro', 'Head rest', 'Shoulder wing', 'Dashboard',
           'Steering wheel', 'Cage', 'Rear bulkhead', 'Seat back', 'Roll hoop',
           'Interior lining', 'Rear view camera', 'Mirror foot', 'Canopy seal')
batches = defaultdict(lambda: ([], [], []))
for ob in team.all_objects:
    if not ob.name.startswith(include) or not ob.material_slots:
        continue
    wheel = ob.name.startswith('Steering wheel')
    vs, faces, colors = batches['GT3Rim' if wheel else 'GT3Interior']
    offset = len(vs)
    obj = ob.evaluated_get(graph)
    data = obj.to_mesh()
    matrix = transform @ obj.matrix_world
    if wheel:
        matrix = Matrix.Translation(Vector((-.344, -.324, -.814))) @ matrix
    if ob.name.startswith(('Rear view camera', 'Mirror foot')):
        # Bring the display closer to the right-hand driver's sight line.
        matrix = Matrix.Translation(Vector((.151, .118, .014))) @ matrix
    vs.extend(matrix @ v.co for v in data.vertices)
    faces.extend(tuple(offset+i for i in p.vertices) for p in data.polygons)
    colors.extend([tuple(ob.material_slots[0].material.diffuse_color)] * len(data.vertices))
    obj.to_mesh_clear()

bpy.ops.object.select_all(action='DESELECT')
assert len(batches) == 2
for name, (vs, faces, colors) in batches.items():
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vs, [], faces)
    mesh.validate()
    mesh.update()
    for face in mesh.polygons:
        face.use_smooth = True
    mesh.set_sharp_from_angle(angle=.78)
    attr = mesh.color_attributes.new(name='Tint', type='BYTE_COLOR', domain='POINT')
    for dst, color in zip(attr.data, colors):
        dst.color = color
    mesh.color_attributes.active_color = attr
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.select_set(True)
    print(name, len(faces))

assert bpy.ops.export_scene.gltf(filepath=str(out), use_selection=True, export_format='GLB',
    export_materials='NONE', export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True,
    export_texcoords=False, export_animations=False, export_cameras=False, export_lights=False) == {'FINISHED'}
