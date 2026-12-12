#!/usr/bin/env python3
"""Gravity Trade - GD pack: zip the HTML5 folder (index.html at root),
verify with zipfile namelist + testzip, print byte sizes.
Usage: python3 tools/pack_gd_upload.py
"""
import os, zipfile

PROJ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(PROJ, 'dist', 'html5', 'Gravity Trade')
OUT = os.path.join(PROJ, 'dist', 'gd-upload', 'Gravity Trade-gd-upload.zip')

names = []
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for root, dirs, files in os.walk(SRC):
        dirs.sort()
        for f in sorted(files):
            full = os.path.join(root, f)
            arc = os.path.relpath(full, SRC)
            z.write(full, arc)
            names.append(arc)

with zipfile.ZipFile(OUT) as z:
    bad = z.testzip()
    nl = z.namelist()
    assert bad is None, 'testzip bad: %s' % bad
    assert 'index.html' in nl, 'index.html NOT at zip root: %s' % nl[:5]
    assert not any(n.startswith('Gravity Trade/') for n in nl), \
        'nested folder in zip'
    infos = z.infolist()

print('zip:', OUT)
print('bytes:', os.path.getsize(OUT))
print('entries:', len(nl), '| index.html at root: YES | testzip: CLEAN')
for i in sorted(infos, key=lambda x: -x.file_size)[:6]:
    print('  %10d  %s' % (i.file_size, i.filename))
print('listing files in dist/gd-upload:')
for f in sorted(os.listdir(os.path.join(PROJ, 'dist', 'gd-upload'))):
    p = os.path.join(PROJ, 'dist', 'gd-upload', f)
    print('  %10d  %s' % (os.path.getsize(p), f))
