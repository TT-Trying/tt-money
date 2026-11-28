#!/usr/bin/env python3
"""สร้างลายดาวสำหรับพื้นหลังท้องฟ้า (ใช้เป็น mask ใน style.css: --stars-far, --stars-near)
รันแล้วก๊อปผลลัพธ์ไปแทนค่าเดิมใน :root  (seed ตายตัว ได้ผลเหมือนเดิมทุกครั้ง)
    python3 tools/make-sky.py
ลายต่อกันได้ไม่มีรอยต่อ: ดาวที่อยู่ใกล้ขอบจะถูกวาดซ้ำอีกฝั่ง"""
import random
from urllib.parse import quote

def tile(size, stars):
    body = []
    for (x, y, r, a) in stars:
        for dx in (-size, 0, size):
            for dy in (-size, 0, size):
                X, Y = x + dx, y + dy
                if -6 <= X <= size + 6 and -6 <= Y <= size + 6:
                    body.append(f"<circle cx='{X:.1f}' cy='{Y:.1f}' r='{r:.2f}' fill-opacity='{a:.2f}'/>")
    return body

def far():
    rnd = random.Random(7); S = 300; stars = []
    for _ in range(64):
        r = rnd.choice([.45, .5, .55, .6, .7, .8, .95])
        stars.append((rnd.uniform(0, S), rnd.uniform(0, S), r, rnd.uniform(.35, .95)))
    return S, tile(S, stars)

def near():
    rnd = random.Random(21); S = 440; stars = []; body = []
    for _ in range(11):
        stars.append((rnd.uniform(0, S), rnd.uniform(0, S), rnd.uniform(1.0, 1.5), 1))
    for (x, y, r, a) in stars:
        body.append(f"<circle cx='{x:.1f}' cy='{y:.1f}' r='{r * 3.2:.2f}' fill='url(#g)'/>")
    body += tile(S, stars)
    # ประกายแฉก 4 ด้าน 3 ดวง
    for _ in range(3):
        x, y, k = rnd.uniform(30, S - 30), rnd.uniform(30, S - 30), rnd.uniform(5, 7.5)
        w = k * .16
        body.append(f"<path d='M{x:.1f} {y - k:.1f}Q{x + w:.1f} {y - w:.1f} {x + k:.1f} {y:.1f}Q{x + w:.1f} {y + w:.1f} {x:.1f} {y + k:.1f}"
                    f"Q{x - w:.1f} {y + w:.1f} {x - k:.1f} {y:.1f}Q{x - w:.1f} {y - w:.1f} {x:.1f} {y - k:.1f}Z'/>")
    defs = "<defs><radialGradient id='g'><stop offset='0' stop-opacity='.55'/><stop offset='1' stop-opacity='0'/></radialGradient></defs>"
    return S, [defs] + body

def css(name, sz, body):
    svg = f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 {sz} {sz}'>" + "".join(body) + "</svg>"
    return f"  --{name}: url(\"data:image/svg+xml,{quote(svg, safe=chr(39) + ' =/:.-()')}\");"

print(css('stars-far', *far()))
print(css('stars-near', *near()))
