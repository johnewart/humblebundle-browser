"""Writes the extension icons (PNG, 16/32/48/128 px) into the directory given as the only argument.

Standard library only. The design: a dark rounded square with three book spines (blue, green, gold).
Run: python3 -I scripts/make_icons.py public/icons
"""
import os
import struct
import sys
import zlib

BG = (30, 33, 40, 255)
SPINES = [  # x, y, width, height on a 128 px canvas; all end at y = 104
    ((26, 40, 22, 64), (102, 163, 255, 255)),
    ((53, 26, 22, 78), (95, 184, 106, 255)),
    ((80, 48, 22, 56), (224, 184, 74, 255)),
]
RADIUS = 26
SAMPLES = 4  # supersampling per axis, for smooth edges at small sizes


def color_at(x, y):
    cx = min(max(x, RADIUS), 128 - RADIUS)
    cy = min(max(y, RADIUS), 128 - RADIUS)
    if (x - cx) ** 2 + (y - cy) ** 2 > RADIUS ** 2:
        return (0, 0, 0, 0)
    for (bx, by, bw, bh), c in SPINES:
        if bx <= x < bx + bw and by <= y < by + bh:
            return c
    return BG


def pixel(px, py, size):
    scale = 128 / size
    acc = [0, 0, 0, 0]
    for sy in range(SAMPLES):
        for sx in range(SAMPLES):
            c = color_at((px + (sx + 0.5) / SAMPLES) * scale, (py + (sy + 0.5) / SAMPLES) * scale)
            a = c[3]
            for i in range(3):
                acc[i] += c[i] * a
            acc[3] += a
    n = SAMPLES * SAMPLES
    if acc[3] == 0:
        return (0, 0, 0, 0)
    return tuple(round(acc[i] / acc[3]) for i in range(3)) + (round(acc[3] / n),)


def png(size):
    raw = b"".join(
        b"\x00" + bytes(v for x in range(size) for v in pixel(x, y, size)) for y in range(size)
    )

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for size in (16, 32, 48, 128):
        with open(os.path.join(out, f"icon{size}.png"), "wb") as f:
            f.write(png(size))


if __name__ == "__main__":
    main()
