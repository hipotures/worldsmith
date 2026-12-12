#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Offline derivation: approved downloads -> src/gen/real-data.js.

Python 3.9, standard library + Pillow + numpy only.  No network, no eval/exec,
no pickle, no subprocess: every input is treated as untrusted data.  Only the
fixed file names listed in tools/real-sources.json are ever opened, and every
resolved path is checked to stay inside one of the --data folders.

Usage:
  python3 -I tools/derive-real.py --site PILDIR --data DIR [--data DIR ...] \
      --sources tools/real-sources.json --out src/gen/real-data.js \
      --credits docs/REAL-DATA-CREDITS.md --preview OUTDIR [--only KEY]
  python3 -I tools/derive-real.py --selftest [--site PILDIR]

--site exists because -I hides the user site-packages directory; it appends a
folder to sys.path *before* Pillow / numpy are imported.
"""

import argparse
import json
import math
import os
import re
import sys
import tempfile

# Filled in by load_deps() after --site has been applied.
np = None
Image = None
ImageDraw = None

MAX_IMAGE_PIXELS = 400_000_000      # never disable the Pillow bomb check
MAX_RAW_BYTES = 512 * 1024 * 1024
MAX_OUTPUT_BYTES = 1_200_000

SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
HEX6 = re.compile(r"^#[0-9a-f]{6}$")
ALLOWED_DTYPES = ("uint8", "uint16", "int16", "float32", "float64")

# Keys read by experiment/src/gen/realism.js (DRY_SETS, VEGETATION, mars, ocean).
REQUIRED_REGIONS = (
    "sahara_erg", "sahara_central", "libyan", "arabia_rub", "namib",
    "australia_red", "gobi", "iran_plateau", "colorado_plateau", "atacama",
    "afar_volcanic", "tibet", "mexico_dry", "kalahari", "patagonia", "sahel",
    "savanna_africa", "steppe_kazakh", "amazon", "congo", "temperate_europe",
    "boreal_siberia", "tundra", "mars",
)

OCEAN = {
    "tropical": {"abyss": "#020614", "deep": "#050f27", "ridge": "#0a1d42",
                 "shelf": "#194076", "shallow": "#1b4981"},
    "temperate": {"abyss": "#020614", "deep": "#03091c", "ridge": "#0b2148",
                  "shelf": "#1b467e", "shallow": "#1c4982"},
}

# Static shipping notices (first-batch-list.md:14-16, finer-for-approval.md:69-115,138).
EOX_CREDIT = ("EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH "
              "(Contains modified Copernicus Sentinel data 2016 & 2017)")
class SkipItem(Exception):
    """An approved item is missing, partial, failed or unreadable: warn, continue."""


def warn(message):
    print("warning: " + str(message), file=sys.stderr)


CO_CREDITS = (
    "NASA/JPL/JHUAPL (CRISM MRDR colour).",
    "JPL image use policy: credit is required and endorsement is not implied; "
    "third-party-owned material in JPL-hosted images can carry extra terms.",
)


def load_deps(sites):
    """Append --site folders to sys.path, then import Pillow and numpy."""
    global np, Image, ImageDraw
    for site in sites or []:
        full = os.path.abspath(site)
        if os.path.isdir(full):
            if full not in sys.path:
                sys.path.append(full)
    import numpy as _np
    from PIL import Image as _Image, ImageDraw as _ImageDraw
    np = _np
    Image = _Image
    ImageDraw = _ImageDraw
    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    return np


# --------------------------------------------------------------------------- paths

def check_name(value, what):
    if not isinstance(value, str) or not SAFE_NAME.match(value) or ".." in value:
        raise ValueError("unsafe %s: %r" % (what, value))
    return value


def data_dir_map(paths):
    out = {}
    for p in paths or []:
        full = os.path.realpath(os.path.abspath(p))
        if not os.path.isdir(full):
            raise ValueError("not a data folder: %s" % full)
        name = os.path.basename(full)
        if name in out and out[name] != full:
            raise ValueError("two --data folders share the name %r" % name)
        out[name] = full
    return out


def resolve(data_dirs, entry):
    """Resolve a sources entry to a real file inside a --data folder."""
    root = entry.get("root")
    if root is not None:
        check_name(root, "root")
    folder = check_name(entry.get("folder"), "folder")
    filename = check_name(entry.get("file"), "file")
    if filename.endswith(".part"):
        raise SkipItem("partial download: %s/%s" % (folder, filename))
    for name, base in data_dirs.items():
        if root is not None and name != root:
            continue
        folder_path = os.path.realpath(os.path.join(base, folder))
        if os.path.commonpath([base, folder_path]) != base:
            raise ValueError("folder escapes its data folder: %s" % folder)
        if not os.path.isdir(folder_path):
            continue
        try:
            meta = read_meta(folder_path)
        except Exception as exc:
            raise SkipItem("unreadable meta.json in %s: %s" % (folder, exc))
        if meta and (meta.get("complete") is False or
                     meta.get("status") not in (None, "complete")):
            raise SkipItem("incomplete item: %s" % folder)
        path = os.path.realpath(os.path.join(folder_path, filename))
        if os.path.commonpath([base, path]) != base:
            raise ValueError("file escapes its data folder: %s" % path)
        if os.path.isfile(path):
            return path, name, folder_path
    raise SkipItem("missing item: %s/%s" % (folder, filename))


def load_json(path):
    with open(path, "r", encoding="utf-8") as handle:
        value = json.load(handle)          # json only: never pickle / eval
    if not isinstance(value, dict):
        raise ValueError("not a JSON object: %s" % path)
    return value


def read_meta(folder_path):
    meta_path = os.path.join(folder_path, "meta.json")
    if os.path.commonpath([folder_path, os.path.realpath(meta_path)]) != folder_path:
        raise ValueError("meta.json escapes its folder")
    if not os.path.isfile(meta_path):
        return {}
    return load_json(meta_path)


def source_url(meta, filename):
    for item in meta.get("files") or []:
        if isinstance(item, dict) and item.get("name") == filename:
            url = item.get("url")
            if isinstance(url, str) and url.startswith(("http://", "https://")):
                return url
    for url in meta.get("urls") or []:
        if isinstance(url, str) and url.startswith(("http://", "https://")):
            return url
    resolved = meta.get("resolvedUrls")
    if isinstance(resolved, dict):
        for url in resolved.values():
            if isinstance(url, str) and url.startswith(("http://", "https://")):
                return url
    return "(url unavailable in meta.json)"


# --------------------------------------------------------------------------- decoding

def read_crop_json(path):
    obj = load_json(path)
    dtype_name = obj.get("dtype")
    if dtype_name not in ALLOWED_DTYPES:
        raise ValueError("unsupported crop dtype %r" % dtype_name)
    width = int(obj.get("width"))
    height = int(obj.get("height"))
    bands = int(obj.get("bands", 1))
    if not (1 <= width <= 100000 and 1 <= height <= 100000 and 1 <= bands <= 16):
        raise ValueError("implausible crop shape")
    count = width * height * bands
    expected = int(obj.get("expected_bytes", count * np.dtype(dtype_name).itemsize))
    if expected < count * np.dtype(dtype_name).itemsize or expected > MAX_RAW_BYTES:
        raise ValueError("implausible crop byte count")
    if int(obj.get("compression", 1)) != 1:
        raise ValueError("only uncompressed crops are supported")
    return np.dtype(dtype_name), width, height, bands, count, expected


def read_pds_label(path):
    """Parse the few PDS label keywords needed for a detached-label raw file."""
    with open(path, "r", encoding="latin-1", errors="replace") as handle:
        text = handle.read(200000)
    fields = {}
    for line in text.splitlines():
        match = re.match(r"^\s*([A-Za-z][A-Za-z0-9_]*)\s*=\s*([^;\s]+)", line)
        if match:
            fields.setdefault(match.group(1).upper(), match.group(2).strip('"\''))
    sample_type = fields.get("SAMPLE_TYPE", "").upper()
    try:
        width = int(fields["SAMPLES"])
        height = int(fields["LINES"])
        if "BYTES" in fields:
            nbytes = int(fields["BYTES"])
        elif "IEEE_REAL" in sample_type or "REAL" in sample_type:
            nbytes = 4
        elif "2" in sample_type:
            nbytes = 2
        else:
            nbytes = 1
    except (KeyError, ValueError):
        raise ValueError("incomplete PDS label: %s" % path)
    if not (1 <= width <= 100000 and 1 <= height <= 100000 and nbytes in (1, 2, 4, 8)):
        raise ValueError("implausible PDS label dimensions")
    little = fields.get("BYTE_ORDER", "MSB").upper() == "LSB"
    endian = "<" if little else ">"
    if nbytes == 1:
        dtype = np.dtype("u1")
    elif nbytes == 2:
        dtype = np.dtype(endian + ("i2" if "IEEE" not in sample_type else "u2"))
    elif nbytes == 4:
        dtype = np.dtype(endian + ("f4" if "IEEE" in sample_type else "i4"))
    else:
        dtype = np.dtype(endian + ("f8" if "IEEE" in sample_type else "i8"))
    return dtype, width, height, 1, width * height


def read_pixels(path, entry):
    """Return a numeric array: (h, w) or (bands, h, w)."""
    ext = os.path.splitext(path.lower())[1]
    if ext in (".jpg", ".jpeg", ".png", ".tif", ".tiff"):
        with Image.open(path) as im:
            if im.mode in ("P", "PA", "RGBA", "LA", "CMYK"):
                im = im.convert("RGB")
            arr = np.array(im)                  # copy; bomb check set in load_deps
            return np.moveaxis(arr, -1, 0) if arr.ndim == 3 else arr   # images are (h, w, bands): match raw files
    if ext not in (".raw", ".img", ".bin"):
        raise ValueError("unsupported file extension: %s" % ext)
    folder = os.path.dirname(path)
    crop_json = os.path.join(folder, "crop.json")
    label = os.path.join(folder, "label.lbl")
    json_expected = None
    if os.path.isfile(crop_json) and os.path.realpath(crop_json).startswith(folder):
        dtype, width, height, bands, count, json_expected = read_crop_json(crop_json)
    elif os.path.isfile(label) and os.path.realpath(label).startswith(folder):
        dtype, width, height, bands, count = read_pds_label(label)
    elif entry.get("raw_shape") and entry.get("raw_dtype") in ALLOWED_DTYPES:
        # Some finer range crops ship only a .state.json; the fixed shape and
        # dtype come from the trusted sources manifest, never from raw bytes.
        shape = entry["raw_shape"]
        if not isinstance(shape, (list, tuple)) or len(shape) != 3:
            raise ValueError("bad raw_shape")
        height, width, bands = (int(value) for value in shape)
        if not (1 <= height <= 100000 and 1 <= width <= 100000 and 1 <= bands <= 16):
            raise ValueError("implausible raw_shape")
        dtype = np.dtype(entry["raw_dtype"])
        count = width * height * bands
        if count * dtype.itemsize > MAX_RAW_BYTES:
            raise ValueError("raw_shape too large")
    else:
        raise ValueError("raw file needs crop.json, label.lbl or raw_shape: %s" % path)
    offset = int(entry.get("raw_offset", 0))
    if offset < 0:
        raise ValueError("bad raw_offset")
    expected = int(entry.get("expected_bytes", json_expected if json_expected is not None
                             else count * dtype.itemsize))
    if expected <= 0 or expected > MAX_RAW_BYTES:
        raise ValueError("bad expected_bytes")
    with open(path, "rb") as handle:
        data = handle.read(MAX_RAW_BYTES + 1)
    if len(data) > MAX_RAW_BYTES:
        raise SkipItem("raw file too large: %s" % path)
    if len(data) != offset + expected:
        raise SkipItem("raw size mismatch for %s: %d bytes, expected %d"
                       % (path, len(data), offset + expected))
    raw = np.frombuffer(data, dtype=dtype, count=count, offset=offset)
    if raw.size != count:
        raise SkipItem("truncated raw file: %s" % path)
    if bands == 1:
        return raw.reshape(height, width)
    return raw.reshape(bands, height, width)


def srgb_to_linear(a):
    a = np.asarray(a, dtype=np.float32)
    return np.where(a <= 0.04045, a / 12.92,
                    np.power((a + 0.055) / 1.055, 2.4)).astype(np.float32)


def linear_to_srgb(a):
    a = np.clip(np.asarray(a, dtype=np.float64), 0.0, 1.0)
    out = np.where(a <= 0.0031308, a * 12.92,
                   1.055 * np.power(a, 1.0 / 2.4) - 0.055)
    return np.clip(out, 0.0, 1.0)


def hex_colour(rgb):
    vals = np.rint(linear_to_srgb(np.asarray(rgb, dtype=np.float64)) * 255.0).astype(int)
    return "#%02x%02x%02x" % (int(vals[0]), int(vals[1]), int(vals[2]))


def crop_box(box, width, height):
    if box is None:
        box = [0.0, 0.0, 1.0, 1.0]
    if not isinstance(box, (list, tuple)) or len(box) != 4:
        raise ValueError("crop must be four fractions")
    left, top, right, bottom = (float(v) for v in box)
    if not (0.0 <= left < right <= 1.0 and 0.0 <= top < bottom <= 1.0):
        raise ValueError("crop fractions out of range")
    x0 = min(width - 1, max(0, int(math.floor(left * width))))
    y0 = min(height - 1, max(0, int(math.floor(top * height))))
    x1 = min(width, max(x0 + 1, int(math.ceil(right * width))))
    y1 = min(height, max(y0 + 1, int(math.ceil(bottom * height))))
    return x0, y0, x1, y1


def trim_black_border(a, valid):
    """Drop uniformly black outer rows/columns (letterboxing, empty insets)."""
    for _ in range(8):
        if a.shape[0] < 16 or a.shape[1] < 16:
            break
        luma = a.mean(axis=2)
        edges = ((0, luma[0], valid[0]), (1, luma[-1], valid[-1]),
                 (2, luma[:, 0], valid[:, 0]), (3, luma[:, -1], valid[:, -1]))
        drop = None
        for axis, strip, mask in edges:
            if not mask.any():
                drop = axis
                break
            if float(np.mean(strip[mask])) < 0.012 and float(np.max(strip[mask])) < 0.05:
                drop = axis
                break
        if drop is None:
            break
        if drop == 0:
            a, valid = a[1:], valid[1:]
        elif drop == 1:
            a, valid = a[:-1], valid[:-1]
        elif drop == 2:
            a, valid = a[:, 1:], valid[:, 1:]
        else:
            a, valid = a[:, :-1], valid[:, :-1]
    return a, valid


def load_source(path, entry):
    """Return (linear-light RGB float32 (h,w,3), valid mask (h,w) bool)."""
    arr = read_pixels(path, entry)
    if arr.ndim == 2:
        arr3 = arr[:, :, None]
    else:
        arr3 = np.moveaxis(arr, 0, -1)          # (h, w, bands)
    order = entry.get("band_order")
    if order is not None:
        if not isinstance(order, list) or not order:
            raise ValueError("bad band_order")
        order = [int(i) for i in order]
        if len(order) > arr3.shape[2] or any(i < 0 or i >= arr3.shape[2] for i in order):
            raise ValueError("band_order does not match band count")
        arr3 = arr3[:, :, order]

    raw = arr3
    valid3 = np.isfinite(raw)
    if np.issubdtype(raw.dtype, np.floating):
        valid3 &= raw > -1e30
    if entry.get("null_65535", False):
        if np.issubdtype(raw.dtype, np.floating):
            valid3 &= np.abs(raw - 65535.0) > 1.0e-3
        else:
            valid3 &= raw != 65535
    nodata = entry.get("nodata")
    if nodata is not None:
        valid3 &= raw != float(nodata)

    # Bound memory for the very large global mosaics before float conversion.
    h0, w0 = arr3.shape[:2]
    if h0 * w0 > 1_600_000:
        step = int(math.ceil(math.sqrt(h0 * w0 / 1_600_000.0)))
        arr3 = arr3[::step, ::step, :]
        valid3 = valid3[::step, ::step, :]
    work = np.asarray(arr3, dtype=np.float32)
    if arr3.dtype == np.uint8:
        work = work / 255.0
        is_srgb = bool(entry.get("srgb", True))
    elif arr3.dtype == np.uint16:
        denom = float(entry.get("scale", 65535.0))
        work = work / max(denom, 1e-6)
        is_srgb = bool(entry.get("srgb", False))
    else:
        valid_all = valid3.all(axis=2)
        lo_pct, hi_pct = (float(v) for v in entry.get("stretch", [2.0, 98.0]))
        if not (0.0 <= lo_pct < hi_pct <= 100.0):
            raise ValueError("bad stretch percentages")
        if valid_all.any():
            lo, hi = np.percentile(work[valid_all], [lo_pct, hi_pct])
        else:
            lo, hi = 0.0, 1.0
        if not np.isfinite(hi) or hi <= lo:
            hi = lo + 1.0
        work = np.clip((work - lo) / (hi - lo), 0.0, 1.0)
        is_srgb = bool(entry.get("srgb", False))
    valid_all = valid3.all(axis=2)

    height, width = work.shape[:2]
    x0, y0, x1, y1 = crop_box(entry.get("crop"), width, height)
    work = work[y0:y1, x0:x1, :]
    valid = valid_all[y0:y1, x0:x1]

    work, valid = trim_black_border(work, valid)
    if work.shape[0] < 2 or work.shape[1] < 2:
        raise ValueError("crop collapsed to nothing: %s" % path)

    if work.shape[2] == 1:
        work = np.repeat(work, 3, axis=2)
    elif work.shape[2] > 3:
        work = work[:, :, :3]
    if is_srgb:
        work = srgb_to_linear(work)
    # Masked nulls (NaN / -3.4e38 / CRISM 65535) must never reach the resampler:
    # one NaN source pixel would contaminate a whole resampled neighbourhood.  Replace
    # invalid pixels with a finite neutral value; `valid` carries the mask.
    clean = np.nan_to_num(np.clip(work, 0.0, 1.0), nan=0.0, posinf=1.0, neginf=0.0)
    clean = np.where(valid[:, :, None], clean, 0.0)
    return clean.astype(np.float32), valid.astype(bool)


# --------------------------------------------------------------------------- derive

def load_sources(path):
    obj = load_json(path)
    if int(obj.get("schema", 0)) != 1:
        raise ValueError("unsupported sources schema")
    section = obj.get("regions")
    if not isinstance(section, dict):
        raise ValueError("sources.regions must be an object")
    for key, entries in section.items():
        check_name(key, "regions key")
        if not isinstance(entries, list) or not entries:
            raise ValueError("sources.regions.%s needs a non-empty list" % key)
        for entry in entries:
            if not isinstance(entry, dict):
                raise ValueError("bad source entry")
            check_name(entry.get("folder"), "folder")
            check_name(entry.get("file"), "file")
            use = entry.get("use", "both")
            if use not in ("colour", "both"):
                raise ValueError("bad use flag: %r" % use)
            for field in ("raw_shape", "band_order"):
                if field in entry and (not isinstance(entry[field], list) or not entry[field]):
                    raise ValueError("bad %s" % field)
            if "raw_dtype" in entry and entry["raw_dtype"] not in ALLOWED_DTYPES:
                raise ValueError("bad raw_dtype")
            for field in ("raw_offset", "expected_bytes"):
                if field in entry:
                    try:
                        int(entry[field])
                    except (TypeError, ValueError):
                        raise ValueError("bad %s" % field)
    return obj


def derive(data_dirs, sources, only=None, limit_samples=200000):
    regions = {}
    used = []
    wanted = (lambda key: only is None or key == only)

    for key, entries in sources["regions"].items():
        if not wanted(key):
            continue
        samples = []
        for entry in entries:
            if entry.get("use", "both") not in ("colour", "both"):
                continue
            try:
                path, root, folder_path = resolve(data_dirs, entry)
                rgb, valid = load_source(path, entry)
            except Exception as exc:
                warn("skipping colour source %s/%s: %s"
                     % (entry.get("folder"), entry.get("file"), exc))
                continue
            values = rgb[valid]
            if values.size == 0:
                continue
            if values.shape[0] > limit_samples:
                pick = np.linspace(0, values.shape[0] - 1, limit_samples).astype(int)
                values = values[pick]
            samples.append(values)
            used.append((root, os.path.basename(folder_path), entry["file"]))
        if not samples:
            warn("skipping region %s: no usable colour source" % key)
            continue
        values = np.concatenate(samples, axis=0).astype(np.float64)
        mean = values.mean(axis=0)
        stops = (5, 20, 40, 60, 80, 95)
        ramp = [hex_colour(np.percentile(values, stop, axis=0)) for stop in stops]
        regions[key] = {"mean": hex_colour(mean), "ramp": ramp}

    return regions, used


# --------------------------------------------------------------------------- output

def render_js(regions):
    lines = [
        "// GENERATED by tools/derive-real.py from approved, untrusted downloads.",
        "// Derived data only: region and ocean colour tables. See REAL-DATA-CREDITS.md.",
        "(function () {",
        "  'use strict';",
        "  const WS = window.WS;",
        "  WS.gen.realData = {",
        "    regions: " + json.dumps(regions, separators=(",", ":"), sort_keys=True) + ",",
        "    ocean: " + json.dumps(OCEAN, separators=(",", ":"), sort_keys=True) + ",",
        "  };",
        "})();",
        "",
    ]
    return "\n".join(lines).encode("utf-8")


def validate_output(text, regions, used):
    if not text.startswith("// GENERATED by tools/derive-real.py"):
        raise AssertionError("missing generated header")
    if "WS.gen.realData = {" not in text:
        raise AssertionError("output shape is wrong")
    match = re.search(r"regions: (\{.*?\}),\n    ocean:", text, re.S)
    if not match:
        raise AssertionError("regions table missing")
    got = json.loads(match.group(1))
    if set(got) != set(regions):
        raise AssertionError("region keys changed")
    for key, value in got.items():
        if not HEX6.match(value.get("mean", "")) or len(value.get("ramp", [])) != 6:
            raise AssertionError("bad region table for " + key)
        if not all(HEX6.match(item) for item in value["ramp"]):
            raise AssertionError("bad ramp hex for " + key)
    for root, folder, filename in used:
        if (folder + "/" + filename) in text:
            raise AssertionError("raw path leaked into generated JS")
    if len(text.encode("utf-8")) > MAX_OUTPUT_BYTES:
        raise AssertionError("generated file exceeds %.1f MB" % (MAX_OUTPUT_BYTES / 1e6))


def write_file(path, data):
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    mode = "wb" if isinstance(data, bytes) else "w"
    with open(path, mode, **({} if isinstance(data, bytes) else {"encoding": "utf-8"})) as handle:
        handle.write(data)


def write_credits(path, used, data_dirs):
    lines = [
        "# Real-data credits",
        "",
        "Generated by `tools/derive-real.py`. Only the derived data listed below "
        "enters the project; raw imagery stays outside it.",
        "",
        "## Used items",
        "",
    ]
    seen = set()
    for root, folder, filename in used:
        key = (root, folder, filename)
        if key in seen:
            continue
        seen.add(key)
        meta = read_meta(os.path.join(data_dirs.get(root, ""), folder)) if root in data_dirs else {}
        url = source_url(meta, filename)
        licence = meta.get("licence")
        suffix = " — " + licence if isinstance(licence, str) else ""
        lines.append("- `%s/%s` — %s%s" % (folder, filename, url, suffix))
    if len(seen) == 0:
        lines.append("- (none)")
    lines.extend([
        "",
        "## Required notices",
        "",
        "- " + EOX_CREDIT,
        "",
        "## Co-credits and residual terms",
        "",
    ])
    lines.extend("- " + item for item in CO_CREDITS)
    lines.extend([
        "",
        "## Airless tone ratios",
        "",
        "- NASA/JHUAPL/Carnegie (MESSENGER Mercury mosaic).",
        "- NASA/GSFC/ASU (LROC lunar products).",
        "",
        "These informed the airless colour ratios in realism.js; no image data "
        "from them ships.",
    ])
    lines.append("")
    write_file(path, "\n".join(lines))


def write_preview(outdir, regions):
    os.makedirs(outdir, exist_ok=True)
    cell = 28
    label_width = 200
    sheet = Image.new("RGB", (label_width + 6 * cell, max(1, len(regions)) * cell),
                      (32, 32, 32))
    draw = ImageDraw.Draw(sheet)
    for row, (name, table) in enumerate(regions.items()):
        y = row * cell
        draw.text((4, y + 6), name, fill=(220, 220, 220))
        for col, hex_code in enumerate(table["ramp"]):
            rgb = tuple(int(hex_code[i:i + 2], 16) for i in (1, 3, 5))
            for dy in range(cell):
                for dx in range(cell):
                    sheet.putpixel((label_width + col * cell + dx, y + dy), rgb)
    sheet.save(os.path.join(outdir, "colour-ramps.png"))


# --------------------------------------------------------------------------- selftest

def selftest():
    """Tiny synthetic inputs exercise every decoder and the full pipeline."""
    with tempfile.TemporaryDirectory(prefix="derive-real-selftest-") as tmp:
        roots = {}
        for name in ("downloads", "downloads-finer-135801"):
            roots[name] = os.path.join(tmp, name)
            os.makedirs(roots[name], exist_ok=True)

        def make_folder(root, folder, url):
            path = os.path.join(roots[root], folder)
            os.makedirs(path, exist_ok=True)
            write_file(os.path.join(path, "meta.json"), json.dumps({
                "folder": folder, "status": "complete",
                "files": [{"name": "image.jpg", "url": url}],
                "urls": [url],
            }, indent=2))
            return path

        # 1. Plain 8-bit JPEG (true colour).
        p1 = make_folder("downloads", "01_synth-colour", "https://example.invalid/colour")
        yy, xx = np.mgrid[0:64, 0:64].astype(np.float32)
        rgb = np.stack([120 + xx * 1.7, 80 + yy * 1.5, 60 + (xx + yy) * 0.8], axis=2)
        Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(
            os.path.join(p1, "image.jpg"), quality=90)

        # 2. Float TIFF with nulls (-3.4e38 and NaN) and black border.
        p2 = make_folder("downloads", "23_synth-float", "https://example.invalid/float")
        dem = np.full((48, 48), -3.4e38, dtype=np.float32)
        dem[4:-4, 4:-4] = 1000.0 + np.mgrid[0:40, 0:40][0] * 9 + np.mgrid[0:40, 0:40][1] * 5
        dem[10, 10] = float("nan")
        Image.fromarray(dem).save(os.path.join(p2, "dem.tif"))

        # 3. crop.raw + crop.json (float32, 3 bands, BSQ, 65535 nulls).
        p4 = make_folder("downloads-finer-135801", "62_synth-raw",
                         "https://example.invalid/raw")
        raw = np.zeros((3, 32, 32), dtype=np.float32)
        for band in range(3):
            raw[band] = 0.2 + 0.02 * band + np.mgrid[0:32, 0:32][0] / 160.0
        raw[:, 0, :] = 65535.0
        raw[1, 16, 16] = float("nan")
        with open(os.path.join(p4, "crop.raw"), "wb") as handle:
            handle.write(raw.tobytes())
        write_file(os.path.join(p4, "crop.json"), json.dumps({
            "dtype": "float32", "width": 32, "height": 32, "bands": 3,
            "expected_bytes": int(raw.nbytes), "compression": 1,
            "band_start": 0, "band_stride": 0, "row_start": 0,
            "row_stride": 32 * 3 * 4, "first_ifd_offset": 16,
            "first_strip_offset": 0, "warnings": [],
        }, indent=2))
        # meta.json made by make_folder already advertises image.jpg; add crop.raw.
        meta4 = load_json(os.path.join(p4, "meta.json"))
        meta4["files"] = [{"name": "crop.raw", "url": "https://example.invalid/raw"}]
        write_file(os.path.join(p4, "meta.json"), json.dumps(meta4, indent=2))

        sources = {
            "schema": 1,
            "regions": {
                "sahara_erg": [
                    {"folder": "01_synth-colour", "file": "image.jpg", "crop": [0.1, 0.1, 0.9, 0.9], "use": "colour"},
                ],
                "mars": [
                    {"folder": "62_synth-raw", "file": "crop.raw", "band_order": [2, 1, 0],
                     "null_65535": True, "use": "colour"},
                ],
                "tundra": [
                    {"folder": "23_synth-float", "file": "dem.tif", "use": "colour"},
                ],
            },
        }

        data_dirs = data_dir_map(list(roots.values()))
        regions, used = derive(data_dirs, sources)
        assert len(regions) == 3, "region count"
        warm = regions["sahara_erg"]["mean"]   # the synthetic JPEG is redder than blue: axes must not be mixed
        assert int(warm[1:3], 16) > int(warm[5:7], 16) + 20, "colour channels lost: " + warm

        output = render_js(regions)
        validate_output(output.decode("utf-8"), regions, used)
        assert len(output) < MAX_OUTPUT_BYTES, "size budget"
        out_path = os.path.join(tmp, "out", "real-data.js")
        write_file(out_path, output)
        assert os.path.getsize(out_path) == len(output), "written bytes"

        credits_path = os.path.join(tmp, "docs", "REAL-DATA-CREDITS.md")
        write_credits(credits_path, used, data_dirs)
        credits = open(credits_path, "r", encoding="utf-8").read()
        assert EOX_CREDIT in credits, "required notices"
        assert "example.invalid" in credits, "per-item URLs"

        preview = os.path.join(tmp, "preview")
        write_preview(preview, regions)
        assert len(os.listdir(preview)) == 1, "preview files"

        print("selftest OK: %d regions, %d bytes of JS"
              % (len(regions), len(output)))


# --------------------------------------------------------------------------- main

def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--site", action="append", default=[],
                        help="append a site-packages folder to sys.path (repeatable)")
    parser.add_argument("--data", action="append", default=[],
                        help="downloads folder (repeatable)")
    parser.add_argument("--sources", help="tools/real-sources.json")
    parser.add_argument("--out", help="generated src/gen/real-data.js")
    parser.add_argument("--credits", help="docs/REAL-DATA-CREDITS.md")
    parser.add_argument("--preview", help="folder for the colour-ramp preview PNG")
    parser.add_argument("--only", help="derive just one region key")
    parser.add_argument("--keep-regions", help="reuse the colour tables of an earlier real-data.js for its keys")
    parser.add_argument("--selftest", action="store_true", help="run the synthetic selftest")
    args = parser.parse_args(argv)
    if not args.selftest:
        missing = [name for name in ("data", "sources", "out", "credits", "preview")
                   if not getattr(args, name)]
        if missing:
            parser.error("missing required options: " + ", ".join("--" + m for m in missing))
    return args


def main(argv=None):
    args = parse_args(argv)
    load_deps(args.site)
    if args.selftest:
        selftest()
        return 0

    data_dirs = data_dir_map(args.data)
    sources = load_sources(args.sources)
    regions, used = derive(data_dirs, sources, only=args.only)
    if args.keep_regions:
        # the Blue Marble / Viking tables are true to nature; the EOX mosaics clip bright sand to neon yellow
        kept = re.search(r'regions: (\{.*?\}),\n', open(args.keep_regions, encoding='utf-8').read(), re.S)
        if not kept:
            raise ValueError('no region table in --keep-regions file')
        regions.update(json.loads(kept.group(1)))
    if args.only is None:
        missing = [key for key in REQUIRED_REGIONS if key not in regions]
        if missing:
            warn("region keys used by realism.js are unavailable: " + ", ".join(missing))
    elif args.only not in regions:
        raise ValueError("unknown --only key: " + args.only)

    output = render_js(regions)
    validate_output(output.decode("utf-8"), regions, used)
    write_file(args.out, output)
    write_credits(args.credits, used, data_dirs)
    if args.preview:
        write_preview(args.preview, regions)
    print("wrote %s: %d bytes (%.3f MB), %d regions"
          % (args.out, len(output), len(output) / 1e6, len(regions)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
