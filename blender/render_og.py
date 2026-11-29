"""Image de partage (Open Graph, 1200x630) rendue dans Cycles depuis la scene du musee.
  blender -b musee.blend -P render_og.py -- out=<chemin.jpg>
"""
import bpy, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ARGS = dict(a.split('=', 1) for a in argv if '=' in a)
sc = bpy.context.scene
cam = bpy.data.objects.new('CAM_og', bpy.data.cameras.new('CAM_og'))
sc.collection.objects.link(cam)
cam.location = (2.2, 13.2, 1.62)
cam.rotation_euler = (Vector((-6.0, 21.5, 1.95)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 24
sc.camera = cam
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 1200, 630, 100
sc.cycles.samples = 256
sc.cycles.use_denoising = True
sc.render.image_settings.file_format = 'JPEG'
sc.render.image_settings.quality = 88
sc.render.filepath = ARGS['out']
bpy.ops.render.render(write_still=True)
print('OG OK', ARGS['out'])
