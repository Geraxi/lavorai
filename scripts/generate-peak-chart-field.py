"""Generate the compact KPI glow from Peak Chart by Louis Studios (supplied design).
The original canvas field is baked once: no canvas, animation loop, images
from external services, or demo data are needed in the dashboard.
"""
import base64
import math
from pathlib import Path
import random
import struct
import zlib

FILL = (22, 120, 255)
SHADES = (
    (0.4748, 0.8152, 0.7509, 0.8801, .7026, (0, 0, 0), 1),
    (0.3741, 0.2723, 0.7371, 0.3009, .1168, (2, 0, 0), 1),
    (0.7846, 0.0251, 0.3833, 0.1301, -.5566, (46, 133, 255), .4756),
    (0.6206, -.2018, .1282, .5909, .2754, (53, 132, 255), .3146),
    (.6000, 1.2391, .8270, .2111, -1.6357, (0, 13, 30), 1),
    (.0964, .5388, 1000, .1285, .5421, (0, 0, 5), .2298),
)
RIMS = (
    (.1207, -.0365, .0492, (38, 103, 255), 1),
    (.0667, -.0166, .0176, (70, 125, 255), 1),
    (.0370, -.0134, .0154, (194, 255, 255), .8091),
)
H = 696 / 540
# Smaller radius than the tall demo so a short landscape card keeps its corners.
R = 28 / 540

def phi(x):
    return .5 * math.erfc(-x / math.sqrt(2))

def sdf(u, v):
    x, y = abs(u - .5) - (.5 - R), abs(v - H / 2) - (H / 2 - R)
    return math.hypot(max(0, x), max(0, y)) + min(0, max(x, y)) - R

def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

def field():
    width, height = 88, 52
    noise = random.Random(11)
    rows = bytearray()
    for j in range(height):
        rows.append(0)
        v = (j + .5) / height * H
        for i in range(width):
            u = (i + .5) / width
            rgb = FILL
            for cx, cy, sx, sy, angle, shade, opacity in SHADES:
                du, dv = u - cx, v - cy
                c, s = math.cos(angle), math.sin(angle)
                x, y = (c * du + s * dv) / sx, (-s * du + c * dv) / sy
                a = opacity * math.exp(-.5 * (x * x + y * y))
                rgb = tuple(k + a * (t - k) for k, t in zip(rgb, shade))
            for offset, spread, soft, tint, opacity in RIMS:
                vs = v + offset
                # Preserve the signature bright lower edge; quiet the sides
                # in the compressed tiles so labels and totals stay legible.
                dx, dy = min(u, 1-u), min(vs, H-vs)
                ratio = min(1, phi((-sdf(u, vs)-spread)/soft) / max(1e-9, phi((min(dx, dy)-spread)/soft)))
                k = 1 - phi((dx-spread)/soft) * phi((dy-spread)/soft) * ratio
                bottom = max(0, min(1, (v - .58) / .64))
                a = opacity * k * (.28 + .56 * bottom)
                rgb = tuple(k0 + a * (t-k0) for k0, t in zip(rgb, tint))
            grain = (sum(noise.random() for _ in range(3)) - 1.5) * 3.4
            rows.extend(min(255, max(0, round(k + grain))) for k in rgb)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b""))

if __name__ == "__main__":
    path = Path("src/components/ui-premium/peak-kpi.css")
    old = path.read_text()
    start, end = "/* peak-field:begin */", "/* peak-field:end */"
    encoded = base64.b64encode(field()).decode()
    before = old.split(start, 1)[0].rstrip()
    path.write_text(f'{before}\n\n{start}\n.peak-kpi-field {{ background-image: url("data:image/png;base64,{encoded}"); }}\n{end}\n')
