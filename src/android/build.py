#!/usr/bin/env python3
"""Monta o APK do Plano Menos 10 sem o Android SDK.

Uso: python3 build.py <pasta-de-trabalho>
Precisa de: lib/android-4.1.1.4.jar e lib/dalvik-dx-16.0.1.jar (Maven Central),
icon.png e fonts/*.woff2 na pasta de trabalho; JDK (javac, jarsigner, keytool).
"""
import base64, os, re, struct, subprocess, sys, zipfile, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.abspath(sys.argv[1])
OUT = os.path.join(HERE, 'Menos10kg.apk')
KEYSTORE = os.path.join(HERE, 'menos10.keystore')
PKG = 'com.menos10.plano'
ANDROID_NS = 'http://schemas.android.com/apk/res/android'
ICON_ID = 0x7f010000

# ---------- binary XML (AXML) ----------
ATTR_IDS = {'label': 0x01010001, 'icon': 0x01010002, 'name': 0x01010003, 'exported': 0x01010010,
            'configChanges': 0x0101001f, 'minSdkVersion': 0x0101020c, 'versionCode': 0x0101021b,
            'versionName': 0x0101021c, 'targetSdkVersion': 0x01010270, 'allowBackup': 0x01010280}
T_REF, T_STR, T_DEC, T_HEX, T_BOOL = 0x01, 0x03, 0x10, 0x11, 0x12

def string_pool(strings):
    offs, data = [], b''
    for s in strings:
        offs.append(len(data))
        enc = s.encode('utf-16-le')
        data += struct.pack('<H', len(s)) + enc + b'\0\0'
    while len(data) % 4: data += b'\0'
    hdr = 28
    start = hdr + 4 * len(strings)
    size = start + len(data)
    return struct.pack('<HHIIIIII', 0x0001, hdr, size, len(strings), 0, 0, start, 0) + b''.join(struct.pack('<I', o) for o in offs) + data

# (tag, [(ns?, name, type, value)], children)
def A(name, typ, val, ns=True): return (ns, name, typ, val)
MANIFEST = ('manifest', [A('package', T_STR, PKG, False), A('versionCode', T_DEC, 6), A('versionName', T_STR, '4.2')], [
    ('uses-sdk', [A('minSdkVersion', T_DEC, 21), A('targetSdkVersion', T_DEC, 29)], []),
    ('uses-permission', [A('name', T_STR, 'android.permission.INTERNET')], []),
    ('uses-permission', [A('name', T_STR, 'android.permission.ACCESS_NETWORK_STATE')], []),
    ('application', [A('label', T_STR, 'Meu Emagrecimento'), A('icon', T_REF, ICON_ID), A('allowBackup', T_BOOL, True)], [
        ('activity', [A('name', T_STR, PKG + '.MainActivity'), A('exported', T_BOOL, True), A('configChanges', T_HEX, 0x5a0)], [
            ('intent-filter', [], [
                ('action', [A('name', T_STR, 'android.intent.action.MAIN')], []),
                ('category', [A('name', T_STR, 'android.intent.category.LAUNCHER')], []),
            ])])])])

def axml():
    res_names = sorted(ATTR_IDS, key=ATTR_IDS.get)
    strings = list(res_names)
    def idx(s):
        if s not in strings: strings.append(s)
        return strings.index(s)
    for s in ('android', ANDROID_NS): idx(s)
    body = []
    def walk(node):
        tag, attrs, kids = node
        idx(tag)
        for ns, n, t, v in attrs:
            idx(n)
            if t == T_STR: idx(v)
        for k in kids: walk(k)
    walk(MANIFEST)
    NONE = 0xffffffff
    def el(node):
        tag, attrs, kids = node
        enc = []
        for ns, n, t, v in sorted(attrs, key=lambda a: ATTR_IDS.get(a[1], 0) if a[0] else 0):
            raw = strings.index(v) if t == T_STR else NONE
            data = strings.index(v) if t == T_STR else (0xffffffff if v is True else 0 if v is False else v)
            enc.append(struct.pack('<IIIHBBI', strings.index(ANDROID_NS) if ns else NONE, strings.index(n), raw, 8, 0, t, data))
        ext = struct.pack('<IIHHHHHH', NONE, strings.index(tag), 20, 20, len(enc), 0, 0, 0)
        chunk = ext + b''.join(enc)
        body.append(struct.pack('<HHIII', 0x0102, 16, 16 + len(chunk), 1, NONE) + chunk)
        for k in kids: el(k)
        body.append(struct.pack('<HHIIIII', 0x0103, 16, 24, 1, NONE, NONE, strings.index(tag)))
    ns_chunk = lambda t: struct.pack('<HHIIIII', t, 16, 24, 1, NONE, strings.index('android'), strings.index(ANDROID_NS))
    el(MANIFEST)
    resmap = struct.pack('<HHI', 0x0180, 8, 8 + 4 * len(res_names)) + b''.join(struct.pack('<I', ATTR_IDS[n]) for n in res_names)
    inner = string_pool(strings) + resmap + ns_chunk(0x0100) + b''.join(body) + ns_chunk(0x0101)
    return struct.pack('<HHI', 0x0003, 8, 8 + len(inner)) + inner

# ---------- resources.arsc with one drawable ----------
def arsc():
    values = string_pool(['res/drawable/icon.png'])
    types = string_pool(['drawable'])
    keys = string_pool(['icon'])
    spec = struct.pack('<HHIBBHI', 0x0202, 16, 16 + 4, 1, 0, 0, 1) + struct.pack('<I', 0)
    config = struct.pack('<I', 64) + b'\0' * 60
    hdr = 20 + len(config)
    entries = struct.pack('<HHI', 8, 0, 0) + struct.pack('<HBBI', 8, 0, T_STR, 0)
    tchunk = struct.pack('<HHIBBHII', 0x0201, hdr, hdr + 4 + len(entries), 1, 0, 0, 1, hdr + 4) + config + struct.pack('<I', 0) + entries
    name = PKG.encode('utf-16-le').ljust(256, b'\0')
    phdr = 288
    type_off = phdr
    key_off = phdr + len(types)
    pbody = types + keys + spec + tchunk
    pkg = struct.pack('<HHII', 0x0200, phdr, phdr + len(pbody), 0x7f) + name + struct.pack('<IIIII', type_off, 1, key_off, 1, 0) + pbody
    inner = values + pkg
    return struct.pack('<HHII', 0x0002, 12, 12 + len(inner), 1) + inner

# ---------- page ----------
def page():
    html = open(os.path.join(HERE, '..', 'index.html'), encoding='utf-8').read()
    faces = ''
    for fam, w, f in [('Barlow', 400, 'b400'), ('Barlow', 500, 'b500'), ('Barlow', 600, 'b600'), ('Barlow', 700, 'b700'),
                      ('Barlow Condensed', 600, 'c600'), ('Barlow Condensed', 700, 'c700'), ('Barlow Condensed', 800, 'c800')]:
        data = base64.b64encode(open(os.path.join(WORK, 'fonts', f + '.woff2'), 'rb').read()).decode()
        faces += "@font-face{font-family:'%s';font-weight:%d;font-style:normal;font-display:swap;src:url(data:font/woff2;base64,%s) format('woff2')}\n" % (fam, w, data)
    html = re.sub(r'<link rel="preconnect"[^>]*>\n', '', html)
    html = re.sub(r'<link href="https://fonts.googleapis.com[^>]*>', '<style>' + faces + '</style>', html)
    assert 'AndroidStore.get' in html and 'AndroidStore.share' in html and '@font-face' in html and 'fonts.googleapis' not in html
    return html

def run(*cmd):
    print('$', ' '.join(cmd[:4]), '...'); subprocess.run(cmd, check=True)

def main():
    b = os.path.join(WORK, 'build'); shutil.rmtree(b, ignore_errors=True)
    os.makedirs(b + '/classes'); os.makedirs(b + '/stubc')
    lib = os.path.join(WORK, 'lib')
    aj = lib + '/android-4.1.1.4.jar'
    run('javac', '-nowarn', '--release', '8', '-cp', aj, '-d', b + '/stubc',
        os.path.join(WORK, 'stub/android/webkit/JavascriptInterface.java'))
    run('javac', '-nowarn', '--release', '8', '-cp', aj + ':' + b + '/stubc', '-d', b + '/classes',
        os.path.join(HERE, 'src/com/menos10/plano/MainActivity.java'))
    run('java', '-cp', lib + '/dalvik-dx-16.0.1.jar', 'com.android.dx.command.Main', '--dex', '--min-sdk-version=21', '--output=' + b + '/classes.dex', b + '/classes')
    unsigned = b + '/unsigned.apk'
    with zipfile.ZipFile(unsigned, 'w') as z:
        def put(name, data, store=False):
            z.writestr(zipfile.ZipInfo(name, (2026, 12, 7, 0, 0, 0)), data, zipfile.ZIP_STORED if store else zipfile.ZIP_DEFLATED)
        put('AndroidManifest.xml', axml())
        put('classes.dex', open(b + '/classes.dex', 'rb').read())
        put('resources.arsc', arsc(), True)
        put('res/drawable/icon.png', open(os.path.join(WORK, 'icon.png'), 'rb').read(), True)
        put('assets/offline.html', open(os.path.join(HERE, 'offline.html'), 'rb').read())
    if not os.path.exists(KEYSTORE):
        run('keytool', '-genkeypair', '-keystore', KEYSTORE, '-storepass', 'menos10kg', '-keypass', 'menos10kg', '-alias', 'menos10',
            '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=Menos 10 kg')
    run('jarsigner', '-keystore', KEYSTORE, '-storepass', 'menos10kg', '-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256',
        '-signedjar', OUT, unsigned, 'menos10')
    print('OK', OUT, os.path.getsize(OUT), 'bytes')

if __name__ == '__main__':
    main()
