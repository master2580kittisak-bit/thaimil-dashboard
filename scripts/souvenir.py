"""สร้างไฟล์ภาพที่ระลึกของหน้าแรก: python scripts/souvenir.py <โฟลเดอร์ภาพต้นฉบับ>
ได้ web/public/shrine/NN.jpg (มีกรอบ ไว้ดาวน์โหลด) และ NN-1600/-800/-320.webp (ไม่มีกรอบ ไว้แสดงบนเว็บ)"""
import glob, html, json, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web/public/shrine"
BROWSER = next(p for p in (r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe") if Path(p).exists())
CORNER = re.search(r'CORNER = "([^"]+)"', (ROOT / "web/src/Shrine.tsx").read_text("utf8"))[1]
FONTS = "".join(f'<link rel="stylesheet" href="{(ROOT / "node_modules/@fontsource" / f).as_uri()}">' for f in ("ibm-plex-sans-thai/400.css", "ibm-plex-sans-thai/500.css", "chakra-petch/700.css"))
W = 2154

def make(p):
    src = Path(glob.glob(f"{sys.argv[1]}/*{p['src']}.png")[0])
    im = Image.open(src).convert("RGB")
    for w in (1600, 800, 320):
        im.resize((w, round(w * im.height / im.width)), Image.LANCZOS).save(OUT / f"{p['id']}-{w}.webp", quality=82, method=6)
    corner = f'<svg class="keep-corner" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="2.6"><path d="{CORNER}"/></svg>'
    page = f"""<!doctype html><meta charset="utf-8">{FONTS}<link rel="stylesheet" href="{(ROOT / 'web/src/shrineFrame.css').as_uri()}">
<style>*{{box-sizing:border-box}}body{{margin:0;width:{W}px;background:#f0f}}</style><div class="keep"><div class="keep-frame"><div class="keep-line"></div>{corner * 4}
<img class="keep-photo" src="{src.as_uri()}"><div class="keep-plate"><b>ศาลกรมหลวงชุมพรเขตอุดมศักดิ์</b><span>{html.escape(p['title'])}</span><small>ที่ระลึก 22 ธันวาคม 2569 · ทหารสยาม | RTA</small></div></div></div>"""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
        d = Path(d)
        (d / "p.html").write_text(page, "utf8")
        subprocess.run([BROWSER, "--headless", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", f"--user-data-dir={d / 'u'}", f"--window-size={W},1700", "--virtual-time-budget=4000", f"--screenshot={d / 's.png'}", (d / "p.html").as_uri()], check=True, capture_output=True, timeout=60)
        s = Image.open(d / "s.png").convert("RGB")
        h = next(y for y in range(s.height) if s.getpixel((W // 2, y)) == (255, 0, 255))  # สีชมพู = พ้นกรอบ
        s.crop((0, 0, W, h)).save(OUT / f"{p['id']}.jpg", quality=92, subsampling=0)
    return p["id"], h

OUT.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(3) as ex:
    print(*ex.map(make, json.loads((ROOT / "web/src/shrinePhotos.json").read_text("utf8"))))
