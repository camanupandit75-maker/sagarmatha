"""Pack the Blender .glb exports as JSON, which is what the game loads."""
import base64, json, os
for n in ('climber', 'yeti', 'props'):
    p = f'assets/{n}.glb'
    json.dump({"glb": base64.b64encode(open(p, 'rb').read()).decode()}, open(f'assets/{n}.json', 'w')); os.remove(p)
