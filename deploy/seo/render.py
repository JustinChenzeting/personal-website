"""Render the public metadata from the approved copy and the catalogue record."""
from datetime import date
from html import escape
import json
from pathlib import Path
import re
import shutil
from string import Template
import struct

SEO = Path(__file__).resolve().parent
DOI = "https://doi.org/10.61173/hvjgfa19"


def render(dist, record, public, font, origin):
    meta = json.loads((SEO / "metadata.json").read_text())
    paper, = (p for p in record["publications"] if p["doi"] == DOI)
    citation = re.fullmatch(r".+? \((\d{4})\)\. (.+)\.", paper["cite"])
    if citation is None:
        raise ValueError("Cannot extract the publication title and year from its citation")
    year, title = citation.groups()
    person = {**meta["person"], "@id": origin + "/#person", "url": origin + "/"}
    article = {"@type": "ScholarlyArticle", "@id": DOI, "url": DOI, "identifier": DOI,
               "name": title, "headline": title, "datePublished": year,
               "isPartOf": {"@type": "Periodical", "name": paper["venue"]},
               "author": {"@id": person["@id"]}}
    graph = json.dumps({"@context": "https://schema.org", "@graph": [person, article]},
                       indent=2, ensure_ascii=False).replace("<", r"\u003c")
    template = Template((SEO / "head.html").read_text().strip())
    for page, name, route in (("index.html", "home", "/"), ("cv.html", "cv", "/cv")):
        path = dist / page
        html = path.read_text()
        copy = {k: escape(v, quote=True) for k, v in meta[name].items()}
        head = template.substitute(**copy, origin=origin, canonical=origin + route)
        if name == "home":
            head += '\n  <script type="application/ld+json">\n' + graph + '\n  </script>'
        html = re.sub(r"<title>.*?</title>", "<title>" + copy["title"] + "</title>", html, count=1)
        favicon = '<link rel="icon" href="data:,">'
        if html.count(favicon) != 1:
            raise ValueError(f"Missing metadata insertion point in {page}")
        path.write_text(html.replace(favicon, head))
    for name in ("favicon.ico", "icon-192.png", "icon-512.png", "apple-touch-icon.png",
                 "site.webmanifest"):
        shutil.copyfile(SEO / name, dist / name)
    robots = Template((SEO / "robots.txt").read_text())
    (dist / "robots.txt").write_text(robots.substitute(origin=origin))
    (dist / "404.html").write_text(Template((SEO / "404.html").read_text()).substitute(font=font))
    today = date.today().isoformat()
    entries = [f"  <url><loc>{origin}{path}</loc><lastmod>{today}</lastmod></url>" for path in ("/", "/cv", "/mh370")]
    (dist / "sitemap.xml").write_text('\n'.join(['<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', *entries, '</urlset>', '']))
    facts = [f"{person['name']} ({', '.join(person['alternateName'])})", "Undergraduate at Cornell University.",
             "Physics, mathematics and Asian studies.", "", "Pursuits"]
    facts.extend(f"{p['title']} — {p['line']}" for p in public["pursuits"])
    facts.extend(["", "MH370 research — flight timeline, satellite evidence, search models and 18 hypotheses.",
                  origin + "/mh370"])
    facts.extend(["", f"{paper['cite']} {paper['venue']}. {DOI}", "", public["person"]["email"],
                  origin + "/", origin + "/cv", *person["sameAs"], ""])
    (dist / "llms.txt").write_text("\n".join(facts))


def social_image(dist):
    path = SEO.parent / "og/og.png"
    if not path.is_file():
        raise ValueError("Missing deploy/og/og.png. Render deploy/og/og.html in Chrome at 1200 × 630, save the PNG there, and rebuild.")
    with path.open("rb") as f:
        header = f.read(24)
    if (header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR"
            or header[16:24] != struct.pack(">II", 1200, 630)):
        raise ValueError("deploy/og/og.png must be a 1200 × 630 PNG")
    shutil.copyfile(path, dist / "og.png")
