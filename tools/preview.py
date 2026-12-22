#!/usr/bin/env python3
"""Packs the game into one HTML file that runs in any browser (pieces and audio files; links need the app)."""
import base64, io, os, re, sys
import cv2, numpy as np
A = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../app/src/main/assets/')
b64 = lambda b: base64.b64encode(b).decode()
files = {}
for f in sorted(os.listdir(A + 'bg')):
    im = cv2.imread(A + 'bg/' + f, cv2.IMREAD_UNCHANGED)
    if f == 'mask.webp': im = cv2.resize(im, (540, 1170), interpolation=cv2.INTER_AREA); data = cv2.imencode('.webp', im, [cv2.IMWRITE_WEBP_QUALITY, 92])[1]
    elif f.startswith('art'): data = cv2.imencode('.jpg', cv2.resize(im, (200, 200), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 82])[1]
    else: data = cv2.imencode('.jpg', cv2.resize(im, (810, 1755), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 86])[1]
    files['bg/' + f] = b64(data.tobytes())
for f in sorted(os.listdir(A + 'piano')): files['piano/' + f] = b64(open(A + 'piano/' + f, 'rb').read())
s = open(A + 'index.html', encoding='utf-8').read().replace('urbanist.woff2', 'data:font/woff2;base64,' + b64(open(A + 'urbanist.woff2', 'rb').read()))
inline = '<script>window.__inline={' + ','.join(f'"{k}":"{v}"' for k, v in files.items()) + '}</script>'
s = re.sub(r'<script src="(.*?)"></script>', lambda m: '<script>' + open(A + m[1], encoding='utf-8').read().replace('</script', '<\\/script') + '</script>', s)
s = s.replace('<canvas id="cv"></canvas>', inline + '<canvas id="cv"></canvas>', 1)
open(sys.argv[1], 'w', encoding='utf-8').write(s); print(round(len(s) / 1e6, 2), 'MB')
