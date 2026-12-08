"""Собирает test/samples: маленькие файлы с заведомо известным содержимым."""
import gzip, io, math, os, sqlite3, struct, sys, tarfile, wave, zipfile, zlib

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "samples")
os.makedirs(out, exist_ok=True)
def put(name, data):
    with open(os.path.join(out, name), "wb") as f: f.write(data)

# ZIP: UTF-8, cp866 без флага, вложенный архив
def png(w, h):
    raw = b"".join(b"\0" + bytes([x * 255 // w, y * 255 // h, 80] * 1) for y in range(h) for x in [0]) if w == 1 else \
        b"".join(b"\0" + b"".join(bytes([x * 255 // w, y * 255 // h, 80]) for x in range(w)) for y in range(h))
    c = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + c(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + c(b"IDAT", zlib.compress(raw)) + c(b"IEND", b"")
inner = io.BytesIO()
with zipfile.ZipFile(inner, "w") as z: z.writestr("глубоко/внутри.txt", "матрёшка")
b = io.BytesIO()
with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("readme.txt", "привет из архива\n" * 50)
    z.writestr("pic.png", png(64, 48)); z.writestr("inner.zip", inner.getvalue()); z.writestr("XXXXX.txt", "dos")
dos = b.getvalue().replace(b"XXXXX.txt", "отчёт".encode("cp866") + b".txt")
put("a.zip", dos); put("sfx.zip", b"#!/bin/sh stub\n" + dos); put("broken.zip", dos[:200])
t = io.BytesIO()
with tarfile.open(fileobj=t, mode="w", format=tarfile.PAX_FORMAT) as z:
    for n in ["src/main.c", "длинный/" * 20 + "файл.txt"]:
        i = tarfile.TarInfo(n); i.size = 5; z.addfile(i, io.BytesIO(b"hello"))
put("a.tar", t.getvalue()); put("a.tar.gz", gzip.compress(t.getvalue())); put("log.txt.gz", gzip.compress("строка лога\n".encode() * 10))

# SQLite: большие числа, NULL, BLOB, WAL
for name, wal in (("a.sqlite", False), ("wal.db", True)):
    p = os.path.join(out, name)
    for s in ("", "-wal", "-shm"):
        if os.path.exists(p + s): os.remove(p + s)
    c = sqlite3.connect(p)
    if wal: c.execute("PRAGMA journal_mode=WAL")
    c.execute('CREATE TABLE "товары" (id INTEGER PRIMARY KEY, name TEXT, big INTEGER, data BLOB)')
    c.executemany('INSERT INTO "товары" VALUES (?,?,?,?)', ((i, f"Товар {i}", 9007199254740993 if i == 1 else None, b"\1\2") for i in range(1, 5001)))
    c.commit(); c.close()
put("Thumbs.db", b"\xd0\xcf\x11\xe0" + bytes(600))

with wave.open(os.path.join(out, "a.wav"), "wb") as w:
    w.setparams((1, 2, 22050, 0, "NONE", "")); w.writeframes(b"".join(struct.pack("<h", int(20000 * math.sin(i / 9) * (i / 44100))) for i in range(44100)))

# Куб-треугольник
put("a.obj", b"v 0 0 0\nv 2 0 0\nv 0 1 0\nv 0 0 3\nf 1 2 3\nf 1 2 4\nf 1 3 4\nf 2 3 4\n")
tri = struct.pack("<12fH", 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0); put("a.stl", bytes(80) + struct.pack("<I", 1) + tri)
put("a.ply", b"ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 0 0\n0 1 1\n")
pos = struct.pack("<9f", 0, 0, 0, 1, 0, 0, 0, 1, 0); uv = struct.pack("<6f", 0, 0, 1, 0, 0, 1); img = png(8, 8); img += b"\0" * (-len(img) % 4)
import json
j = json.dumps({"asset": {"version": "2.0"}, "scenes": [{"nodes": [0]}], "scene": 0, "nodes": [{"mesh": 0}], "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": 1}, "material": 0}]}],
  "materials": [{"doubleSided": True, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0}}], "textures": [{"source": 0}], "images": [{"bufferView": 2, "mimeType": "image/png"}],
  "buffers": [{"byteLength": 60 + len(img)}], "bufferViews": [{"buffer": 0, "byteLength": 36}, {"buffer": 0, "byteOffset": 36, "byteLength": 24}, {"buffer": 0, "byteOffset": 60, "byteLength": len(img)}],
  "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [1, 1, 0]}, {"bufferView": 1, "componentType": 5126, "count": 3, "type": "VEC2"}]}).encode()
j += b" " * (-len(j) % 4); bb = pos + uv + img
put("a.glb", b"glTF" + struct.pack("<II", 2, 28 + len(j) + len(bb)) + struct.pack("<I", len(j)) + b"JSON" + j + struct.pack("<I", len(bb)) + b"BIN\0" + bb)
put("ext.gltf", b'{"asset":{"version":"2.0"},"buffers":[{"uri":"x.bin","byteLength":36}],"bufferViews":[{"buffer":0,"byteLength":36}],"accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"}],"meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],"nodes":[{"mesh":0}],"scenes":[{"nodes":[0]}],"scene":0}')

# Картинки 16×8: верхняя половина красная, нижняя синяя — ловит переворот и перестановку каналов
W, H = 16, 8
rgb = [(255, 0, 0) if y < H // 2 else (0, 0, 255) for y in range(H) for _ in range(W)]
def layer(name, sect=0, flags=0):
    u = name.encode("utf-16be"); extra = struct.pack(">II", 0, 0) + b"\1x\0\0" + b"8BIMluni" + struct.pack(">II", 4 + len(u), len(name)) + u
    if sect: extra += b"8BIMlsct" + struct.pack(">II", 4, sect)
    return bytes(16) + struct.pack(">H", 0) + b"8BIMnorm" + bytes([255, 0, flags, 0]) + struct.pack(">I", len(extra)) + extra
recs = layer("конец", 3) + layer("Фон внутри", 0, 2) + layer("Группа", 1) + layer("Верхний слой"); recs = struct.pack(">h", 4) + recs; recs += b"\0" * (len(recs) % 2)
li = struct.pack(">I", len(recs)) + recs
rows = [b"".join([bytes([257 - W, rgb[y * W][c]])]) for c in range(3) for y in range(H)]
put("a.psd", b"8BPS" + struct.pack(">H6xHIIHH", 1, 3, H, W, 8, 3) + struct.pack(">II", 0, 0) + struct.pack(">I", len(li)) + li + struct.pack(">H", 1) + b"".join(struct.pack(">H", len(r)) for r in rows) + b"".join(rows))
put("a.tga", struct.pack("<BBB5xHHHHBB", 0, 0, 2, 0, 0, W, H, 24, 0x20) + b"".join(bytes((b, g, r)) for r, g, b in rgb))
put("a.hdr", b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n" % (H, W) + b"".join(b"\2\2" + struct.pack(">H", W) + b"".join(bytes([128 + W, v]) for v in (*(x // 2 for x in rgb[y * W]), 129)) for y in range(H)))
at = lambda n, t, d: n + b"\0" + t + b"\0" + struct.pack("<I", len(d)) + d
box = struct.pack("<4i", 0, 0, W - 1, H - 1); ch = b"".join(n + b"\0" + struct.pack("<IIII", 2, 0, 1, 1) for n in (b"B", b"G", b"R")) + b"\0"
hd = struct.pack("<II", 20000630, 2) + at(b"channels", b"chlist", ch) + at(b"compression", b"compression", b"\0") + at(b"dataWindow", b"box2i", box) + at(b"displayWindow", b"box2i", box) + at(b"lineOrder", b"lineOrder", b"\0") + at(b"pixelAspectRatio", b"float", struct.pack("<f", 1)) + at(b"screenWindowCenter", b"v2f", bytes(8)) + at(b"screenWindowWidth", b"float", struct.pack("<f", 1)) + b"\0"
lines = [struct.pack("<iI", y, W * 12) + b"".join(struct.pack("<f", rgb[y * W][c] / 255) * W for c in (2, 1, 0)) for y in range(H)]
put("a.exr", hd + b"".join(struct.pack("<Q", len(hd) + 8 * H + i * len(lines[0])) for i in range(H)) + b"".join(lines))

ct = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
rel = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/%s" Target="%s"%s/></Relationships>'
doc = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Договор поставки</w:t></w:r></w:p><w:p><w:hyperlink r:id="r1"><w:r><w:t>ссылка наружу</w:t></w:r></w:hyperlink></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>ячейка</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'
with zipfile.ZipFile(os.path.join(out, "a.docx"), "w") as z:
    z.writestr("[Content_Types].xml", ct); z.writestr("_rels/.rels", rel % ("officeDocument", "word/document.xml", ""))
    z.writestr("word/document.xml", doc); z.writestr("word/_rels/document.xml.rels", rel % ("hyperlink", "https://example.com/", ' TargetMode="External"'))
put("empty.bin", b""); put("cp1251.log", "Ошибка записи".encode("cp1251"))
with open(os.path.join(out, "big.bin"), "wb") as f:
    f.truncate(300 << 20); f.seek((200 << 20) + 5); f.write(b"NEEDLE"); f.seek(-1, 2); f.write(b"\xff")
