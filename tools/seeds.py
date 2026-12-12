#!/usr/bin/env python3
"""Seed variety sheet: one row per type, one column per seed.
usage: python3 tools/seeds.py --types terran,desert --seeds 1,2,3,4 --out DIR [--page file:///.../index.html] [--view az=60]"""
import argparse
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser(description=__doc__)
ap.add_argument("--types", required=True)
ap.add_argument("--seeds", default="1,2,3,4")
ap.add_argument("--out", required=True)
ap.add_argument("--page", default=(ROOT / "index.html").as_uri())
ap.add_argument("--view", default="")
a = ap.parse_args()
types, seeds = a.types.split(","), a.seeds.split(",")
out = Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
env = {**os.environ, "SHOOT_TMP": str(out)}


def shoot(jobs, name, *extra):
    (out / name).write_text(json.dumps(jobs))
    subprocess.run(["node", str(ROOT / "tools/shoot.mjs"), "--batch", str(out / name), "--keep-going", *extra],
                   capture_output=True, text=True, env=env)


view = "&" + a.view if a.view else ""
shoot([{"url": f"{a.page}?shot=1&type={t}&seed={s}&q=medium{view}", "out": str(out / f"{t}-{s}.png"), "width": 640, "height": 440,
        "timeout": 150000} for t in types for s in seeds], "jobs.json", "--report", str(out / "report.json"))
rows = json.loads((out / "report.json").read_text())
bad = [r for r in rows if not r.get("ok") or any("[error]" in x or "[exception]" in x for x in r.get("logs", []))]
for r in bad[:8]:
    print("FAILED", r.get("url", "")[-60:], (r.get("error") or "")[:200], [x for x in r.get("logs", []) if "[e" in x][:2])
cells = "".join(f'<figure><img src="{(out / f"{t}-{s}.png").as_uri()}"><figcaption>{t} #{s}</figcaption></figure>' for t in types for s in seeds)
page = out / "sheet.html"
page.write_text('<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#333;display:grid;gap:4px;padding:4px;'
                f'grid-template-columns:repeat({len(seeds)},400px)}}figure{{margin:0;position:relative}}img{{width:400px;height:275px;display:block;background:#000}}'
                'figcaption{position:absolute;left:6px;top:4px;color:#ff0;font:700 15px system-ui;text-shadow:0 0 4px #000}</style>'
                + cells + '<script>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))).then(()=>window.__done=1)</script>')
shoot([{"url": page.as_uri(), "out": str(out / "sheet.png"), "width": len(seeds) * 404 + 4, "height": len(types) * 279 + 4,
        "waitFor": "window.__done", "timeout": 60000}], "sheetjob.json")
print(f"{len(types) * len(seeds) - len(bad)}/{len(types) * len(seeds)} ok:", out / "sheet.png")
