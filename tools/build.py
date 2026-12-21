"""Assemble the app from src/ into:
  index.html            - the GitHub Pages site (full document)
  artifact/index.html   - the claude.ai artifact page (no skeleton; the host adds one)
  dist/Prime-Backgammon-offline.html - single-file offline copy (engine inlined)
Run from the repository root: python3 tools/build.py"""
import json, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(root)
shell = open('src/shell.html').read()
css = open('src/style.css').read()
js = '\n'.join(open('src/' + f).read() for f in ['rules.js', 'board.js', 'net.js', 'game.js', 'ui.js', 'matexport.js', 'review.js', 'history.js', 'why.js', 'stats.js'])
js = js.replace("if (typeof module !== 'undefined') module.exports = { R };", '').replace("if (typeof module !== 'undefined') module.exports = { MatExport };", '').replace("if (typeof module !== 'undefined') module.exports = { History };", '').replace("if (typeof module !== 'undefined') module.exports = { Why };", '')
# the tab icon, inlined so it also works inside the claude.ai artifact
from urllib.parse import quote
svg_icon = ' '.join(open('icons/favicon.svg').read().split())
icon_link = '<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,' + quote(svg_icon, safe=" :/=,'().-") + '">'
body = shell.replace('<!--ICON-->', icon_link).replace('/*STYLE*/', css).replace('/*SCRIPT*/', js)
head = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">'
        '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">'
        '<style>:root{color-scheme:light;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}'
        'body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style>')
site = body.replace('<!--WORKER-->', '')
# installable, offline-capable app (GitHub Pages only): manifest, icons and a service worker
pwa = ('<link rel="icon" href="favicon.ico" sizes="32x32">'
       '<link rel="manifest" href="manifest.webmanifest">'
       '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">'
       '<meta name="apple-mobile-web-app-title" content="Prime">'
       '<script>if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) addEventListener("load", function () {'
       ' var first = !navigator.serviceWorker.controller;'
       ' navigator.serviceWorker.register("sw.js").then(function (reg) { if (!first) return; var w = reg.installing || reg.waiting; if (!w) return;'
       ' w.addEventListener("statechange", function () { if (w.state === "activated" && window.UI && UI.toast) UI.toast("Ready to play offline"); }); }).catch(function () {}); });</script>')
page = head + pwa + site.replace('<div id="app">', '</head><body>\n<div id="app">', 1) + '\n</body></html>'
open('index.html', 'w').write(page)
import hashlib
pre = ['./', 'index.html', 'manifest.webmanifest', 'engine-worker.js', 'engine-api.js',
       'vendor/firebase-app-compat.js', 'vendor/firebase-auth-compat.js', 'vendor/firebase-database-compat.js',
       'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'favicon.ico', 'icons/favicon.svg']
eng_files = ['gnubg-engine.js', 'gnubg-engine.wasm', 'gnubg-engine-nosimd.js', 'gnubg-engine-nosimd.wasm', 'gnubg-engine-data.bin']
he = hashlib.sha1()
for f in eng_files: he.update(open(f, 'rb').read())
h = hashlib.sha1()
for f in pre[1:]: h.update(open(f, 'rb').read())
h.update(he.digest())
sw = open('src/sw.js').read().replace('__ENGINE__', he.hexdigest()[:12]).replace('__PRECACHE_ENGINE__', json.dumps(eng_files)).replace('__VERSION__', h.hexdigest()[:12]).replace('__PRECACHE__', json.dumps(pre))
open('sw.js', 'w').write(sw)
os.makedirs('artifact', exist_ok=True)
open('artifact/index.html', 'w').write(site)
if os.path.exists('tools/gnubg-engine-single.js'):
  eng = 'self.GNUBG_INLINE = true;\n' + open('tools/gnubg-engine-single.js').read() + '\n' + open('engine-api.js').read() + '\n' + open('engine-worker.js').read()
  worker = '<script>window.GNUBG_WORKER_SRC = ' + json.dumps(eng).replace('</', '<\\/') + ';</script>'
  os.makedirs('dist', exist_ok=True)
  off = body.replace('<!--WORKER-->', worker)
  open('dist/Prime-Backgammon-offline.html', 'w').write(head + off.replace('<div id="app">', '</head><body>\n<div id="app">', 1) + '\n</body></html>')
else:
  print('(offline copy skipped: tools/gnubg-engine-single.js not present)')
print('built index.html, artifact/index.html')
