#!/usr/bin/env python3
"""สร้างลายดาวของพื้นหลังท้องฟ้า แล้วเขียนลง style.css ให้เอง (ระหว่างบรรทัด /* stars:begin */ ... /* stars:end */)
    python3 tools/make-sky.py
ได้ตัวแปร --stars-<ชั้น>-d (dark) และ --stars-<ชั้น>-l (light) เป็นรูป SVG ที่ใส่สีไว้ในรูปเลย ใช้เป็น background-image
(เคยใช้เป็น mask แล้วพบว่า mask + scroll-driven animation ทำให้ main thread ต้องจัดเลเยอร์ใหม่ทุกเฟรม = เลื่อนกระตุกบนมือถือ)
seed ตายตัว ได้ผลเหมือนเดิมทุกครั้ง  ลายต่อกันได้ไม่มีรอยต่อ: ดาวที่อยู่ใกล้ขอบจะถูกวาดซ้ำอีกฝั่ง"""
import random, re, os
from urllib.parse import quote

LIGHT = '#2D3878'                                   # สีดาวใน light mode (ความจางคุมด้วย opacity ของชั้นใน CSS)
DARK_TINTS = ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#CFE0FF', '#FFE0C2', '#DCD2FF']   # ดาวใกล้ใน dark mode มีหลายสี

def wrap(size, H, x, y):
    for dx in (-size, 0, size):
        for dy in (-H, 0, H):
            X, Y = x + dx, y + dy
            if -8 <= X <= size + 8 and -8 <= Y <= H + 8:
                yield X, Y

def circles(stars, size, H, glow=0):
    out = []
    for (x, y, r, a, col) in stars:
        for X, Y in wrap(size, H, x, y):
            if glow: out.append(f"<circle cx='{X:.1f}' cy='{Y:.1f}' r='{r * glow:.2f}' fill='url(#g{col[1:]})'/>")
            out.append(f"<circle cx='{X:.1f}' cy='{Y:.1f}' r='{r:.2f}' fill='{col}' fill-opacity='{a:.2f}'/>")
    return out

def glow_defs(cols, peak):
    return '<defs>' + ''.join(f"<radialGradient id='g{c[1:]}'><stop offset='0' stop-color='{c}' stop-opacity='{peak}'/>"
                               f"<stop offset='1' stop-color='{c}' stop-opacity='0'/></radialGradient>" for c in sorted(set(cols))) + '</defs>'

def svg(w, h, body):
    s = f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 {w} {h}'>" + ''.join(body) + '</svg>'
    return 'url("data:image/svg+xml,' + quote(s, safe="' =/:.-()") + '")'

def far(dark):
    # ดาวไกล: อยู่นิ่งในพื้นฟ้า (ไม่มีเลเยอร์ของตัวเอง) ความจางใส่ในรูปเลย (dark ×0.8, light ×0.42)
    rnd = random.Random(7); S = 300; st = []; k = .8 if dark else .42
    for _ in range(64):
        r = rnd.choice([.45, .5, .55, .6, .7, .8, .95])
        st.append((rnd.uniform(0, S), rnd.uniform(0, S), r, rnd.uniform(.35, .95) * k, '#FFFFFF' if dark else LIGHT))
    return svg(S, S, circles(st, S, S))

def near(dark):
    # ลาย 440×440 (ชั้นนี้สูงกว่าจอแค่ 440px = กินหน่วยความจำการ์ดจอน้อย) ประกายแฉก 2 ดวงคนละแนว
    rnd = random.Random(21); S, H = 440, 440; st = []
    for _ in range(12):
        x, y, r = rnd.uniform(0, S), rnd.uniform(0, H), rnd.uniform(1.0, 1.5)
        tint = rnd.choice(DARK_TINTS)
        st.append((x, y, r, 1, tint if dark else LIGHT))
    body = [glow_defs([s[4] for s in st], .55)] + circles(st, S, H, glow=3.2)
    # ประกายแฉกไม่อยู่ในลายนี้ (ลายวนซ้ำ ประกายจะเรียงเป็นแนวให้เห็น) ย้ายไปเป็นดาวเดี่ยวใน .sky-tws แทน
    return svg(S, H, body)

def dust(dark):
    # ฝุ่นดาวในทางช้างเผือก: แถบสูง 360 วนซ้ำแนวนอนอย่างเดียว ดาวจางลงที่ขอบบน/ล่างของแถบเอง (ไม่ต้องใช้ mask)
    rnd = random.Random(33); S, H = 180, 360; st = []
    for _ in range(150):
        y = rnd.uniform(0, H); fade = max(0.0, 1 - abs(y - H / 2) / (H * .42))
        if rnd.random() > fade: continue
        st.append((rnd.uniform(0, S), y, rnd.choice([.3, .35, .4, .45, .55]), rnd.uniform(.3, .95) * fade * .8, '#FFFFFF' if dark else LIGHT))
    body = []
    for (x, y, r, a, col) in st:   # วนซ้ำเฉพาะแนวนอน
        for X in (x - S, x, x + S):
            if -4 <= X <= S + 4: body.append(f"<circle cx='{X:.1f}' cy='{y:.1f}' r='{r:.2f}' fill='{col}' fill-opacity='{a:.2f}'/>")
    return svg(S, H, body)

def twinkle(seed, dark):
    rnd = random.Random(seed); S = 360; st = []
    for _ in range(7):
        st.append((rnd.uniform(0, S), rnd.uniform(0, S), rnd.uniform(.95, 1.35), 1, '#FFFFFF' if dark else LIGHT))
    return svg(S, S, [glow_defs([s[4] for s in st], .6)] + circles(st, S, S, glow=3.4))

def bh_disk():
    # จานรอบหลุมดำ: วงแหวนสีไล่รอบวง (ชิ้นพาย 48 ชิ้น) + ความจางตามรัศมีทำใน SVG เอง (ไม่ใช้ CSS mask เพราะจานหมุนตามการเลื่อน)
    import math
    stops = ['#FFE0A8', '#FF8A3D', '#B83C9C', '#5B2DC0', '#FF8A3D', '#FFF2D2', '#FF9A4A', '#C4469C', '#FFE0A8']
    def mix(c1, c2, t):
        a = [int(c1[i:i + 2], 16) for i in (1, 3, 5)]; b = [int(c2[i:i + 2], 16) for i in (1, 3, 5)]
        return '#' + ''.join(f'{round(a[i] + (b[i] - a[i]) * t):02X}' for i in range(3))
    N = 48; body = []
    for i in range(N):
        f = i / N * (len(stops) - 1); k = int(f); col = mix(stops[k], stops[k + 1], f - k)
        a0, a1 = (i / N) * 2 * math.pi - math.pi / 2, ((i + 1.08) / N) * 2 * math.pi - math.pi / 2
        body.append(f"<path fill='{col}' d='M50 50L{50 + 50 * math.cos(a0):.2f} {50 + 50 * math.sin(a0):.2f}A50 50 0 0 1 {50 + 50 * math.cos(a1):.2f} {50 + 50 * math.sin(a1):.2f}Z'/>")
    defs = ("<defs><radialGradient id='f'><stop offset='.29' stop-color='#fff' stop-opacity='0'/><stop offset='.33' stop-color='#fff'/>"
            "<stop offset='.5' stop-color='#fff'/><stop offset='.7' stop-color='#fff' stop-opacity='0'/></radialGradient>"
            "<mask id='m'><circle cx='50' cy='50' r='50' fill='url(#f)'/></mask></defs>")
    return svg(100, 100, [defs, "<g mask='url(#m)'>"] + body + ['</g>'])

layers = {'far': far, 'near': near, 'dust': dust}
lines = ['/* stars:begin (สร้างด้วย tools/make-sky.py ห้ามแก้มือ) */', ':root {']
for k, fn in layers.items():
    lines.append(f'  --stars-{k}-d: {fn(True)};')
    lines.append(f'  --stars-{k}-l: {fn(False)};')
lines.append(f'  --bh-disk: {bh_disk()};')
lines += ['}', '/* stars:end */']
block = '\n'.join(lines)

css_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'style.css')
css = open(css_path, encoding='utf-8').read()
pat = re.compile(r'/\* stars:begin.*?/\* stars:end \*/', re.S)
css = pat.sub(lambda m: block, css) if pat.search(css) else css.rstrip('\n') + '\n\n' + block + '\n'
open(css_path, 'w', encoding='utf-8').write(css)
print('เขียนลายดาวลง style.css แล้ว', len(block) // 1024, 'KB')
