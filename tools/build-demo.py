"""สร้างไฟล์ demo หน้าเดียว (HTML) ที่รวมหน้าแอพ + backend จำลอง ไว้ทดสอบโดยไม่ต้องต่อ Google Sheet จริง

ใช้: python3 tools/build-demo.py [ไฟล์ปลายทาง]   (ค่าเริ่มต้น: demo.html ที่ root ของ repo ซึ่งไม่ถูก commit)
เปิดไฟล์ที่ได้ในเบราว์เซอร์ได้เลย ข้อมูลเป็นของปลอม รีเซ็ตทุกครั้งที่รีโหลด
"""
import os, re, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, 'demo.html')
pre = os.path.join(root, 'tools', 'demo-prelude.js')
def read_utf8(p):
  with open(p, encoding='utf-8') as f:
    return f.read()

css=read_utf8(os.path.join(root, 'style.css'))
js='\n'.join(read_utf8(os.path.join(root, f)) for f in ('sky.js', 'days.js', 'insight.js', 'guess.js', 'app.js'))
html=read_utf8(os.path.join(root, 'index.html'))
# theme contract: guard all dark @media blocks (:root and non-:root rules like .w-sheen) under data-theme
def rewrite_dark_media(src):
  marker = '@media (prefers-color-scheme: dark) {'
  out, pos, found = [], 0, 0
  while True:
    idx = src.find(marker, pos)
    if idx < 0:
      out.append(src[pos:])
      break
    out.append(src[pos:idx])
    i = idx + len(marker)
    depth = 1
    while i < len(src) and depth > 0:
      if src[i] == '{': depth += 1
      elif src[i] == '}': depth -= 1
      i += 1
    assert depth == 0, 'unclosed @media (prefers-color-scheme: dark) block'
    inner = src[idx + len(marker):i - 1]
    found += 1
    def scope_rules(body, root_sel, prefix):
      res, j = [], 0
      while j < len(body):
        b = body.find('{', j)
        if b < 0:
          res.append(body[j:])
          break
        c = body.find('}', b)
        assert c >= 0, 'unclosed rule in dark media block'
        head, decls = body[j:b], body[b:c + 1]
        m = re.match(r'^(\s*(?:/\*.*?\*/\s*)*)(.*?)(\s*)$', head, re.S)
        lead, sel_text, trail = m.group(1), m.group(2), m.group(3)
        if sel_text.strip().startswith('@'):
          res.append(head + decls)
        else:
          parts = []
          for s in sel_text.split(','):
            st = s.strip()
            if not st: continue
            if st == ':root': parts.append(root_sel)
            elif st.startswith(':root'): parts.append(root_sel + st[5:])
            else: parts.append(prefix + st)
          res.append(lead + ', '.join(parts) + trail + decls)
        j = c + 1
      return ''.join(res)
    media_inner = scope_rules(inner, ':root:not([data-theme="light"])', ':root:not([data-theme="light"]) ')
    forced_inner = scope_rules(inner, ':root[data-theme="dark"]', ':root[data-theme="dark"] ')
    out.append(f'@media (prefers-color-scheme: dark) {{{media_inner}}}\n{forced_inner.strip()}')
    pos = i
  assert found > 0, 'no @media (prefers-color-scheme: dark) block found'
  return ''.join(out)

css = rewrite_dark_media(css)
css+='''
/* ---------- demo bar ---------- */
.demo-bar { background: var(--warn-bg); color: var(--warn-text); font-size: 13.5px;
  padding: 10px max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
.demo-bar .in { max-width: 560px; margin: 0 auto; display: grid; gap: 8px; }
.demo-bar b { font-weight: 700; }
.demo-bar .acts { display: flex; flex-wrap: wrap; gap: 8px; }
.demo-bar button { min-height: 34px; padding: 0 12px; border-radius: 999px; border: 1px solid currentColor;
  background: transparent; color: inherit; font-weight: 600; font-size: 13px; }
.demo-bar button[aria-pressed="true"] { background: var(--warn-text); color: var(--warn-bg); }
.demo-bar ol { margin: 0; padding-left: 20px; }
'''
assert "  cfg: LS.get('ttm_cfg', null)," in js
js=js.replace("  cfg: LS.get('ttm_cfg', null),","  cfg: { url: 'https://script.google.com/macros/s/DEMO/exec', token: 'demo-token-demo-token-demo' },")
sw_pat = re.compile(r"if \('serviceWorker' in navigator && location\.protocol === 'https:'\) \{.*?\n\}", re.S)
assert sw_pat.search(js), 'serviceWorker block not found'
js = sw_pat.sub('', js)
assert 'serviceWorker.register' not in js
ver_m = re.search(r"const APP_VERSION = '([^']+)';", js)
app_ver = ver_m.group(1) if ver_m else '2.14.0'
body=html[html.index('<body>')+6:html.index('<script src="sky.js">')]
bar=f'''<div class="demo-bar"><div class="in">
  <div><b>โหมดสาธิต (v{app_ver})</b> ข้อมูลปลอมทั้งหมด ไม่ได้ต่อกับ Sheet จริง (ตอบช้า ~1 วิเหมือนจริง)</div>
  <ol>
    <li>แตะ <b>ป้ายข้างขึ้น-ข้างแรม</b> บนหัวหน้าแรก หรือปุ่ม <b>ดาวตก</b> ในการ์ดท้องฟ้าคืนนี้</li>
    <li>แตะไอคอน <b>รูปตา</b> มุมขวาบนเพื่อซ่อน/แสดงยอดเงินทุกหน้า</li>
    <li>กดปุ่ม <b>หลุมดำ</b> ด้านล่างเพื่อดูดแถบเมนูและจดรายการ (ลองแตะ <b>กาแฟ</b> แล้วกด <b>บันทึก</b>)</li>
    <li>หน้ารายการ: ลองแตะชิปกรอง <b>รายจ่าย / รายรับ / โอนย้าย</b> หรือพิมพ์ <b>grab</b></li>
    <li>หน้ากระเป๋า: กางกระเป๋าแล้วลองใส่ยอดจริงเท่ากับยอดในระบบเพื่อดูลูกเล่น <b>ยอดตรง</b></li>
  </ol>
  <div class="acts">
    <button type="button" id="demo-theme" aria-pressed="false">สลับโหมด สว่าง/มืด</button>
    <button type="button" id="demo-off" aria-pressed="false">จำลองเน็ตหลุด</button>
    <button type="button" id="demo-season">ธีมแผ่นจด: ตามวันจริง</button>
    <button type="button" id="demo-reset">เริ่มใหม่</button>
    <button type="button" id="demo-hide">ซ่อนคำอธิบาย</button>
  </div>
</div></div>
'''
ctrl='''
(function initDemoTheme() {
  const btn = document.getElementById('demo-theme');
  const isDark = () => document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  const sync = () => { btn.textContent = isDark() ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'; btn.setAttribute('aria-pressed', String(isDark())); };
  sync();
  btn.addEventListener('click', () => { document.documentElement.dataset.theme = isDark() ? 'light' : 'dark'; sync(); });
})();
document.getElementById('demo-off').addEventListener('click', (e) => {
  window.DEMO.offline = !window.DEMO.offline;
  e.currentTarget.setAttribute('aria-pressed', String(window.DEMO.offline));
  e.currentTarget.textContent = window.DEMO.offline ? 'เน็ตหลุดอยู่ (กดเพื่อต่อเน็ต)' : 'จำลองเน็ตหลุด';
  if (!window.DEMO.offline) syncNow(false);
});
document.getElementById('demo-reset').addEventListener('click', () => location.reload());
(function initDemoSeason() {   // ลองธีมเทศกาลของแผ่นจดโดยไม่ต้องรอถึงวันจริง (days.js seasonNow อ่าน DEMO.season)
  const list = [['', 'ตามวันจริง'], ['halloween', 'ฮาโลวีน'], ['christmas', 'คริสต์มาส'], ['newyear', 'ปีใหม่'], ['valentine', 'วาเลนไทน์'], ['cny', 'ตรุษจีน'],
    ['songkran', 'สงกรานต์'], ['loykrathong', 'ลอยกระทง'], ['hot', 'หน้าร้อน'], ['rainy', 'หน้าฝน'], ['cool', 'หน้าหนาว'], ['none', 'ไม่มีธีม']];
  let i = 0;
  const btn = document.getElementById('demo-season');
  btn.addEventListener('click', () => { i = (i + 1) % list.length; window.DEMO.season = list[i][0]; btn.textContent = 'ธีมแผ่นจด: ' + list[i][1]; });
})();
document.getElementById('demo-hide').addEventListener('click', () => document.querySelector('.demo-bar').remove());
'''
page=f'''<!doctype html>
<html lang="th">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>TT Money Demo</title>
<meta name="theme-color" content="#F1F2EE" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#080B1C" media="(prefers-color-scheme: dark)">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Anuphan:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
{css}
</style>
{bar}{body}
<script>
{read_utf8(pre)}
</script>
<script>
{js}
{ctrl}
</script>
</html>
'''
with open(out, 'w', encoding='utf-8') as f:
  f.write(page)
print('สร้างแล้ว:', out)
