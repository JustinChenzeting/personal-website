#!/usr/bin/env python3
"""Build the static Worker and its R2 film objects from the live page."""
from collections import deque
from contextlib import contextmanager
import fcntl
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import sys
from string import Template
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit, urlunsplit
from xml.etree import ElementTree

sys.dont_write_bytecode = True
from seo.render import render, social_image

DEPLOY = Path(__file__).resolve().parent
PROTOTYPES = DEPLOY.parent / "prototypes"
V9 = PROTOTYPES / "v9"
PAGE = V9 / "r2/page"
RECORD = PROTOTYPES / "shared/content.json"
CV = PROTOTYPES / "v8-materials/cv.html"
ENTRIES = {RECORD: "data/content.json", V9 / "stage.css": "base-stage.css",
           V9 / "linen.png": "linen.png"}
CSS_URL = re.compile(r"""url\(\s*(?P<q>['"]?)(?P<url>[^'")]+)(?P=q)\s*\)""", re.I)
# Literal filenames (including inline script and ES module imports). Directory
# and filename builders for the sequence and film are expanded separately.
JS_REFERENCE = re.compile(
    r"""(?P<call>\b(?:from\s+|import\s*(?:\(\s*)?|fetch\s*\(\s*|location\.replace\(\s*))"""
    r"""(?P<quote>['"])(?P<literal>[^'"\n]+)(?P=quote)|"""
    r"""(?P<q>['"])(?P<url>[.\w/-]+\.(?:js|mjs|css|json|html|svg|png|webp|avif|woff2|ttf)(?:\?[^'"\s]*)?)(?P=q)"""
)
HTML_ATTR = re.compile(r"""(?P<key>\s(?:href|src|poster|style|srcset)\s*=\s*)(?P<q>['"])(?P<val>.*?)(?P=q)""",
                       re.I | re.S)
TEXT = {".html", ".css", ".js", ".json", ".svg", ".txt", ".webmanifest", ".xml"}


def public_path(source):
    if source.suffix in {".woff2", ".ttf"} or source.name.endswith("-OFL.txt"):
        digest = sha256(source.read_bytes()).hexdigest()[:12]
        return "type/" + digest + "-" + source.name
    if source in ENTRIES:
        return ENTRIES[source]
    if source.is_relative_to(PAGE):
        return source.relative_to(PAGE).as_posix()
    if source.parent == V9 / "vendor":
        return "vendor/" + source.name
    if source.is_relative_to(PROTOTYPES):
        return "cv-assets/" + source.relative_to(PROTOTYPES).as_posix()
    raise ValueError(f"Reference outside the site source: {source}")


class Markup(HTMLParser):
    """Preserve source markup and inline JS/CSS, rewriting only URL-bearing spans."""
    def __init__(self, text, owner, crawl):
        super().__init__(convert_charrefs=False)
        self.text, self.owner, self.crawl = text, owner, crawl
        self.offsets = [0] + [m.end() for m in re.finditer("\n", text)]
        self.edits = []
        self.inline = None

    def edit(self, old, new):
        if old != new:
            line, column = self.getpos()
            start = self.offsets[line - 1] + column
            self.edits.append((start, start + len(old), new))

    def handle_starttag(self, tag, attrs):
        original = self.get_starttag_text()
        def attribute(match):
            key, quote, value = match.group("key", "q", "val")
            name = key.split("=")[0].strip().lower()
            if name == "style":
                value = self.crawl.css(self.owner, value)
            elif name == "srcset":
                candidates = []
                for item in value.split(","):
                    url, *scale = item.split()
                    candidates.append(" ".join([self.crawl.url(self.owner, url), *scale]))
                value = ", ".join(candidates)
            else:
                value = self.crawl.url(self.owner, value)
            return key + quote + value + quote
        rewritten = HTML_ATTR.sub(attribute, original)
        if tag == "video" and self.owner == PAGE / "index.html" and "crossorigin" not in dict(attrs):
            rewritten = rewritten.replace("<video", '<video crossorigin="anonymous"', 1)
        self.edit(original, rewritten)
        if tag in {"style", "script"}:
            self.inline = tag

    def handle_endtag(self, tag):
        if tag == self.inline:
            self.inline = None

    def handle_data(self, data):
        if self.inline == "script":
            self.edit(data, self.crawl.js(self.owner, data))
        elif self.inline == "style":
            self.edit(data, self.crawl.css(self.owner, data))

    def rewrite(self):
        self.feed(self.text)
        self.close()
        result = self.text
        for start, end, new in reversed(self.edits):
            result = result[:start] + new + result[end:]
        return result


class Bundle:
    def __init__(self, stage, site):
        self.origin = "https://" + site["domain"]
        self.media_origin = "https://" + site["mediaHost"]
        self.dist = stage / "dist"
        self.upload = stage / "r2-upload"
        self.dist.mkdir()
        self.upload.mkdir()
        self.queue = deque()
        self.seen = set()
        self.outputs = {}
        self.record = json.loads(RECORD.read_text())
        home = (PAGE / "index.html").read_text()
        self.pictures = re.findall(r'data-file="([^"]+)"', home)
        slugs = re.findall(r'<article\b[^>]*\bdata-slug="([^"]+)"', home)
        rows = {row["slug"]: row for row in self.record["pursuits"]}
        self.public = {"person": {k: self.record["person"][k] for k in ("name", "nameZh", "email")},
                       "pursuits": [{k: rows[slug][k] for k in ("slug", "title", "line", "where", "when")}
                                    for slug in slugs if slug != "contact"]}

    def enqueue(self, source):
        source = source.resolve()
        if source in self.seen:
            return
        if not source.is_file():
            raise FileNotFoundError(f"Missing referenced input {source}")
        relative = source.relative_to(PROTOTYPES)
        if any(re.match(r"^(?:review|source|tools|_retired)(?:[-_]|$)", part) for part in relative.parts):
            raise ValueError(f"Private input referenced by public page: {source}")
        self.seen.add(source)
        self.queue.append(source)

    def url(self, owner, raw):
        parts = urlsplit(raw)
        if parts.scheme or parts.netloc or not parts.path:
            return raw
        if parts.path == "./":
            if owner == CV and parts.fragment == "contact":
                return "mailto:" + escape(self.public["person"]["email"], quote=True)
            return "/#envelope" if parts.fragment == "contact" else "/"
        source = (owner.parent / parts.path).resolve()
        try:
            self.enqueue(source)
        except FileNotFoundError as error:
            raise ValueError(f"{owner.name} references missing {raw}") from error
        path = "/" + public_path(source)
        if source in (PAGE / "cv.html", PAGE / "mh370.html"):
            path = "/" + source.stem
        return urlunsplit(("", "", path, parts.query, parts.fragment))

    def css(self, owner, text):
        text = CSS_URL.sub(lambda m: 'url("' + self.url(owner, m["url"].strip()) + '")', text)
        return re.sub(r"""(@import\s+)(['"])([^'"]+)\2""",
                      lambda m: m[1] + '"' + self.url(owner, m[3]) + '"', text)

    def js(self, owner, text):
        if owner.parent == V9 / "vendor":
            return re.sub(r"(?m)^//# sourceMappingURL=.*$", "", text)
        def reference(m):
            prefix = m["call"] or ""
            quote = m["quote"] or m["q"]
            return prefix + quote + self.url(owner, m["literal"] or m["url"]) + quote
        text = JS_REFERENCE.sub(reference, text)
        if owner.name == "sequence.js":
            text = text.replace("'frames/'", "'/frames/'")
        if owner.name == "opening.js":
            text = text.replace("'frames/800/'", "'/frames/800/'")
            # The source resolves poster and hold filenames beside the video.
            # In production only video moves. Linen remains beside these pictures.
            for device in ("phone", "desktop"):
                old = "new URL(media." + device + ", document.baseURI)"
                if text.count(old) != 1:
                    raise ValueError("Opening picture URL changed; check manifest film rewrites")
                text = text.replace(old, "new URL(media.linen" + device.title() + ", document.baseURI)")
        return text

    def cv_page(self, source):
        # Keep the prototype's fetch fallback for local previews. Ship the same CV as HTML.
        shell = source.read_text()
        start, end = "<!-- build:cv -->", "<!-- /build:cv -->"
        before, rest = shell.split(start)
        _, after = rest.split(end)
        main = re.search(r"<main\b[^>]*>.*?</main>", CV.read_text(), flags=re.S)
        if not main:
            raise ValueError("Missing CV content")
        content = re.sub(r"<nav\b[^>]*>.*?</nav>", "", main.group(), count=1, flags=re.S)
        return (Markup(before, source, self).rewrite() +
                Markup(content, CV, self).rewrite() +
                Markup(after, source, self).rewrite())

    def manifest(self, source):
        data = json.loads(source.read_text())
        sizes = set(data["sizes"])
        if "fallbackSize" in data:
            sizes.add(data["fallbackSize"])
        def expand(pattern):
            for size in sorted(sizes):
                for frame in range(1, data["count"] + 1):
                    self.url(source, pattern.format(size=size, n=frame))
            parts = urlsplit(pattern)
            name = public_path((source.parent / parts.path).resolve())
            return urlunsplit(("", "", "/" + name, parts.query, parts.fragment))
        formats = data.get("formats", {})
        patterns = {p: expand(p) for p in dict.fromkeys([data["pattern"], *formats.values()])}
        data["pattern"] = patterns[data["pattern"]]
        if formats:
            data["formats"] = {key: patterns[p] for key, p in formats.items()}
        film = data["film"]
        for key in ("desktop", "desktopWide", "phone"):
            if key not in film:
                continue
            stem = film[key]
            for ext in (".mp4", ".webm"):
                self.url(PAGE / "index.html", stem + ext)
            for picture in self.pictures:
                if picture.endswith("-" + key + ".webp"):
                    self.url(PAGE / stem, picture)
            film[key] = self.media_origin + "/" + public_path((PAGE / stem).resolve())
        for key in ("linenPhone", "linenDesktop"):
            film[key] = self.url(PAGE / "index.html", film[key])
        return json.dumps(data, ensure_ascii=False, indent=2) + "\n"

    def assemble(self):
        for name in ("index.html", "cv.html"):
            self.enqueue(PAGE / name)
        while self.queue:
            source = self.queue.popleft()
            root = self.upload if source.suffix in {".webm", ".mp4"} else self.dist
            target = root / public_path(source)
            if target in self.outputs:
                if self.outputs[target].read_bytes() != source.read_bytes():
                    raise ValueError(f"Conflicting sources for {target}")
                continue
            self.outputs[target] = source
            target.parent.mkdir(parents=True, exist_ok=True)
            if source == RECORD:
                target.write_text(json.dumps(self.public, ensure_ascii=False, indent=2) + "\n")
            elif source == PAGE / "cv.html":
                target.write_text(self.cv_page(source))
            elif source.parent == PAGE / "frames" and source.suffix == ".json":
                target.write_text(self.manifest(source))
            elif source.suffix in {".html", ".svg"}:
                target.write_text(Markup(source.read_text(), source, self).rewrite())
            elif source.suffix == ".css":
                target.write_text(self.css(source, source.read_text()))
            elif source.suffix == ".js":
                target.write_text(self.js(source, source.read_text()))
                if source.name == "lenis-1.1.20.min.js":
                    self.enqueue(source.with_name("lenis-1.1.20-LICENSE"))
            else:
                shutil.copyfile(source, target)
                if source.suffix in {".woff2", ".ttf"}:
                    family = source.name.split("-")[0]
                    self.enqueue(PAGE / "type" / (family + "-OFL.txt"))
        font = "/" + public_path(PAGE / "type/garamond-roman.woff2")
        render(self.dist, self.record, self.public, font, self.origin)
        shutil.copyfile(DEPLOY / "_headers", self.dist / "_headers")
        shutil.copyfile(DEPLOY / "_redirects", self.dist / "_redirects")


def verify(dist):
    files = [p for p in dist.rglob("*") if p.is_file()]
    scanned = 0
    for p in files:
        if p.suffix in TEXT or p.name == "_headers" or p.name.endswith("-LICENSE"):
            scanned += 1
            content = p.read_text()
            contact_text = content
            if p.suffix == ".svg":
                # Phone-shaped coordinates appear in both hand-drawn seal paths.
                svg = ElementTree.fromstring(content)
                for node in svg.iter():
                    for key in ("d", "points", "transform", "viewBox"):
                        node.attrib.pop(key, None)
                contact_text = ElementTree.tostring(svg, encoding="unicode")
            for line, value in enumerate(content.splitlines(), 1):
                if re.search(r"⟨check|TODO|/Users/|localhost|127\.0\.0\.1|approved\s+by|\bCodex\b", value, re.I):
                    raise ValueError(f"Private text in {p.relative_to(dist)} on line {line}")
            for line, value in enumerate(contact_text.splitlines(), 1):
                emails = re.findall(r"[\w.+%-]+@[\w.-]+\.[A-Z]{2,}", value, re.I)
                address = re.search(r"\b\d{1,6} (?:[A-Za-z.'’-]+ ){1,5}(?:Street|Avenue|Road|Lane|Drive|Boulevard)\b", value, re.I)
                phone = re.search(r"(?<!\d)(?:\+1[ .-]?)?(?:\(\d{3}\) ?|\d{3}[- ])\d{3}[- ]\d{4}(?!\d)|tel:\+?\d{7,}", value, re.I)
                if address or phone or any(email.lower() != "zc565@cornell.edu" for email in emails):
                    raise ValueError(f"Unexpected contact details in {p.relative_to(dist)} on line {line}")
    largest = max(files, key=lambda f: f.stat().st_size)
    size = largest.stat().st_size
    total = sum(f.stat().st_size for f in files)
    print(f"{len(files):,} static files, {total:,} bytes. Largest {largest.relative_to(dist)} ({size:,} bytes).")
    print(f"Privacy scan passed for {scanned} text files.")
    if len(files) > 20_000 or size > 25 * 1024**2:
        raise ValueError("Worker exceeds 20,000 files or 25 MiB per asset")


@contextmanager
def build_lock():
    fd = os.open(DEPLOY, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def publish(stage):
    moved, installed = [], []
    try:
        for name in ("wrangler.jsonc", "r2-cors.json", "r2-upload", "dist"):
            if (DEPLOY / name).exists():
                (DEPLOY / name).rename(stage / ("old-" + name))
                moved.append(name)
            (stage / name).rename(DEPLOY / name)
            installed.append(name)
    except BaseException:
        for name in reversed(installed):
            (DEPLOY / name).rename(stage / name)
        for name in moved:
            (stage / ("old-" + name)).rename(DEPLOY / name)
        raise


def main():
    with build_lock(), TemporaryDirectory(prefix=".build-", dir=DEPLOY) as tmp:
        stage = Path(tmp)
        site = json.loads((DEPLOY / "site.json").read_text())
        bundle = Bundle(stage, site)
        bundle.assemble()
        social_image(bundle.dist)
        verify(bundle.dist)
        for name in ("wrangler.jsonc", "r2-cors.json"):
            template = Template((DEPLOY / "templates" / name).read_text())
            (stage / name).write_text(template.substitute(site))
        publish(stage)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as error:
        sys.exit(f"Build failed: {error}")
