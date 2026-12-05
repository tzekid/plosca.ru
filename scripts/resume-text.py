"""Generate selectable text in the same MediaBox coordinates as pdftoppm."""
import hashlib
import json
from pathlib import Path
from statistics import median
import sys
import unicodedata
import xml.etree.ElementTree as ET


def box(node):
    return [float(node.attrib[k]) for k in ("xMin", "yMin", "xMax", "yMax")]


def is_margin_heading(line):
    left, top, right, bottom = box(line)
    text = "".join(word.text or "" for word in line)
    return len(text) > 2 and text.isupper() and bottom - top > 2 * (right - left) and all(
        abs(box(word)[0] - left) < 0.1 for word in line
    )


def page_text(page):
    lines = page.findall(".//{*}line")
    if not lines:
        raise ValueError("This page has no selectable PDF text")

    # Poppler can place a rotated section label between a heading and its body.
    # Move it ahead of that heading when the two horizontal lines are adjacent.
    for i in range(1, len(lines) - 1):
        if not is_margin_heading(lines[i]):
            continue
        before, after = box(lines[i - 1]), box(lines[i + 1])
        if abs(before[0] - after[0]) < 1 and 0 <= after[1] - before[3] < 4:
            lines[i - 1], lines[i] = lines[i], lines[i - 1]

    result = []
    for line in lines:
        left, top, right, bottom = box(line)
        rotated = is_margin_heading(line)
        words = []
        for word in line:
            if not word.text:
                raise ValueError("A PDF word has no Unicode mapping")
            x, y, end_x, end_y = box(word)
            start, end = (bottom - end_y, bottom - y) if rotated else (x - left, end_x - left)
            # Expand presentation ligatures only. Preserve accents and punctuation.
            text = "".join(unicodedata.normalize("NFKC", c) if "\ufb00" <= c <= "\ufb06" else c
                           for c in word.text)
            words.append([round(start, 2), round(end - start, 2), text])
        # Poppler may emit each cell of a skills or contact row as a separate
        # line. Keep its visual gap and read the row from left to right.
        prev = result[-1] if result else None
        if prev and not rotated and not prev.get("rotated") and abs(prev["y"] - top) < 1:
            origin = min(prev["x"], left)
            combined = [(prev["x"], prev["words"]), (left, words)]
            prev["words"] = sorted([round(x - origin + start, 2), width, text]
                                   for x, cell in combined for start, width, text in cell)
            prev["x"] = round(origin, 2)
            continue
        result.append(dict(x=round(left, 2), y=round(bottom if rotated else top, 2),
                           h=round(right - left if rotated else bottom - top, 2),
                           **({"rotated": True} if rotated else {}), words=words))
    # The PDF is untagged. Its body size, leading and printed bullets identify
    # headings and wrapped paragraphs without a second, authored transcript.
    body_height = median(line["h"] for line in result)
    for i, line in enumerate(result):
        prev = result[i - 1]
        if i == 0:
            line["block"] = "h1"
        elif line.get("rotated"):
            line["block"] = "h2"
        elif line["h"] > 1.07 * body_height:
            line["block"] = "h3"
        elif line["words"][0][2] == "•":
            line["block"] = "item"
        elif (prev.get("block") in ("h1", "h2", "h3") or
              abs(line["h"] - prev["h"]) > .1 or abs(line["x"] - prev["x"]) > 1 or
              line["y"] - prev["y"] > 1.25 * line["h"] or
              # Successive pipe-delimited records (e.g. qualification | date).
              all(any(word[2] == "|" for word in row["words"]) for row in (prev, line)) or
              any(word[0] - prior[0] - prior[1] > line["h"]
                  for prior, word in zip(line["words"], line["words"][1:]))):
            line["block"] = "p"
    blocks = []
    for line in result:
        if "block" in line:
            blocks.append({"kind": line.pop("block"), "lines": []})
        blocks[-1]["lines"].append(line)

    # The native accessibility frame must cover the paragraph it reads. This
    # also lets Safari place its selection handles on the ink at every zoom.
    for block in blocks:
        bounds = []
        for line in block["lines"]:
            x, y, h = line["x"], line["y"], line["h"]
            start, width, _ = line["words"][-1]
            length = start + width
            bounds.append((x, y - length, x + h, y) if line.get("rotated") else
                          (x, y, x + length, y + h))
        left, top = min(b[0] for b in bounds), min(b[1] for b in bounds)
        block["box"] = [round(v, 2) for v in (left, top, max(b[2] for b in bounds) - left,
                                              max(b[3] for b in bounds) - top)]
    width, height = float(page.attrib["width"]), float(page.attrib["height"])
    if abs(width / height - 595.5 / 842.25) > .001:
        raise ValueError("Update the résumé reader proportions for this new page format")
    return dict(width=width, height=height, blocks=blocks)


pages = [page_text(p) for p in ET.parse(sys.stdin).findall(".//{*}page")]
if len(pages) != 2:
    raise ValueError("Expected text for both résumé pages")
digest = hashlib.sha256(Path(sys.argv[2]).read_bytes()).hexdigest()
for i, page in enumerate(pages, 1):
    page["pdfSha256"] = digest
    with open(f"{sys.argv[1]}/text-{i}.json", "w", encoding="utf-8") as out:
        json.dump(page, out, ensure_ascii=False, separators=(",", ":"))
        out.write("\n")
