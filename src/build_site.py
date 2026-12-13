#!/usr/bin/env python3
"""Monta o site (GitHub Pages) do Plano Menos 10.

Uso: python3 site/build_site.py <pasta-fontes-woff2> <node_modules/firebase> <saida>
"""
import base64, hashlib, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS, FBDIR, OUT = (os.path.abspath(a) for a in sys.argv[1:4])

def page():
    html = open(os.path.join(HERE, '..', 'index.html'), encoding='utf-8').read()
    faces = ''
    for fam, w, f in [('Barlow', 400, 'b400'), ('Barlow', 500, 'b500'), ('Barlow', 600, 'b600'), ('Barlow', 700, 'b700'),
                      ('Barlow Condensed', 600, 'c600'), ('Barlow Condensed', 700, 'c700'), ('Barlow Condensed', 800, 'c800')]:
        data = base64.b64encode(open(os.path.join(FONTS, f + '.woff2'), 'rb').read()).decode()
        faces += "@font-face{font-family:'%s';font-weight:%d;font-style:normal;font-display:swap;src:url(data:font/woff2;base64,%s) format('woff2')}\n" % (fam, w, data)
    html = re.sub(r'<link rel="preconnect"[^>]*>\n', '', html)
    html = re.sub(r'<link href="https://fonts.googleapis.com[^>]*>', '<style>' + faces + '</style>', html)
    assert '@font-face' in html and 'fonts.googleapis' not in html and 'fb/firebase-firestore-compat.js' in html
    return html

shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(OUT + '/fb')
html = page()
open(OUT + '/index.html', 'w', encoding='utf-8').write(html)
for n in ('app', 'auth', 'firestore'):
    shutil.copy(os.path.join(FBDIR, 'firebase-%s-compat.js' % n), OUT + '/fb/')
st = os.path.join(HERE, 'static')
for n in os.listdir(st):
    if n != 'sw.js.in':
        shutil.copy(os.path.join(st, n), OUT)
ver = hashlib.sha1(html.encode()).hexdigest()[:10]
open(OUT + '/sw.js', 'w').write(open(os.path.join(st, 'sw.js.in')).read().replace('__VER__', ver))
open(OUT + '/.nojekyll', 'w').close()
print('OK', OUT, ver)
