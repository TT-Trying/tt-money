// วัดงบเลเยอร์ของการ์ดจอ: นับเลเยอร์ + พื้นที่รวม (เท่าของจอ) ในแต่ละหน้า ที่ DPR 3 แบบมือถือ
// ใช้:  python3 tools/build-demo.py && node tools/layer-check.js "$PWD/demo.html"
// 2.0.1 (ก่อนมีท้องฟ้า) ~3 เท่า, 2.3.1 ~6 เท่า (หน้าภาพรวมยาวกว่าเลยมากกว่า) เคยขึ้นถึง 10-15 เท่าแล้วมือถือจริงเลื่อนกระตุก
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const file = process.argv[2] || path.resolve(__dirname, '..', 'demo.html');
if (!fs.existsSync(file)) {
  console.error(`ไม่พบไฟล์ ${file}\nกรุณารัน python3 tools/build-demo.py เพื่อสร้าง demo.html ก่อน`);
  process.exit(1);
}
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  try {
    for (const view of ['home', 'list', 'wallets']) {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', isMobile: true, hasTouch: true, deviceScaleFactor: 3 }); const p = await ctx.newPage();
      await p.goto(pathToFileURL(path.resolve(file)).href); await p.waitForTimeout(2500); await p.evaluate(() => { const d = document.querySelector('.demo-bar'); if (d) d.remove(); });
      await p.evaluate((v) => document.querySelector(`.tab[data-view=${v}]`).click(), view); await p.waitForTimeout(2000);
      const cdp = await ctx.newCDPSession(p); let layers = [];
      cdp.on('LayerTree.layerTreeDidChange', (e) => { if (e.layers) layers = e.layers; });
      await cdp.send('DOM.enable'); await cdp.send('LayerTree.enable'); await p.evaluate(() => scrollBy(0, 1)); await p.waitForTimeout(800);
      const drawn = layers.filter((l) => l.drawsContent);
      const area = drawn.reduce((a, l) => a + l.width * l.height, 0);
      const big = drawn.filter((l) => l.width * l.height > 390 * 300).map((l) => `${Math.round(l.width)}x${Math.round(l.height)}`);
      console.log(view.padEnd(8), 'layers', String(drawn.length).padStart(3), '| พื้นที่รวม', (area / (390 * 844)).toFixed(1), 'เท่าของจอ | ชั้นใหญ่:', big.join(' '));
      await ctx.close();
    }
  } finally {
    await b.close();
  }
})();
