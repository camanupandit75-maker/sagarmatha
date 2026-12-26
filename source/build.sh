#!/bin/sh
# Rebuild every asset. Run from the repository root: sh source/build.sh
# Needs Python 3 with: pip install bpy numpy scipy scikit-image pillow
set -e
mkdir -p source/dem source/out
for t in N27E086 N27E087 N28E086 N28E087; do
  [ -f source/dem/$t.hgt.gz ] || curl -fsS -o source/dem/$t.hgt.gz https://s3.amazonaws.com/elevation-tiles-prod/skadi/$(echo $t | cut -c1-3)/$t.hgt.gz
done
python3 source/terrain.py
python3 source/tex.py
python3 source/models.py
python3 source/pack.py
