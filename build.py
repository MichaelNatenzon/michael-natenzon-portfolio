#!/usr/bin/env python3
"""Builds the website: content.toml + templates/ + src/ + assets/ + pages/  ->  release/

    release/www          the website
    release/nginx.conf   how the web server serves it
    release/site.conf    names, for server/deploy.sh
    release/server       the scripts that run on the server, so that the signature covers them too

Needs Python 3.11 or newer and no packages.
"""

import hashlib
import json
import re
import shutil
import sys
import tomllib
from html import escape
from pathlib import Path
from string import Template

ROOT = Path(__file__).resolve().parent
RELEASE = ROOT / "release"
WWW = RELEASE / "www"

CONTENT = tomllib.loads((ROOT / "content.toml").read_text("utf8"))
SETTINGS = tomllib.loads((ROOT / "settings.toml").read_text("utf8"))

BASE = f"https://{SETTINGS['site']}"
PORTRAIT = f"{BASE}/images/MichaelNatenzon.jpg"
STYLES = ["base.css", "opening.css", "sections.css", "pages.css", "release.css"]


# ---------- Helpers ----------

def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data.encode("utf8") if isinstance(data, str) else data)


def write_versioned(name, data):
    """Puts a hash in the file name (site.1a2b3c4d.js), so a browser never shows an outdated copy."""
    stem, extension = name.rsplit(".", 1)
    versioned = f"{stem}.{hashlib.sha256(data).hexdigest()[:8]}.{extension}"
    write(WWW / versioned, data)
    return f"/{versioned}"


def fill(template, **values):
    return Template((ROOT / "templates" / template).read_text("utf8")).substitute(values)


def document(key):
    return f"/documents/{CONTENT['documents'][key]['file']}"


def open_in_new_tab(html):
    return html.replace('<a href="http', '<a target="_blank" rel="noreferrer" href="http')


# ---------- Pieces of the home page ----------

def timeline_entry(entry):
    title = f'<b>{escape(entry["title"])}</b> <time>{escape(entry["year"])}</time>'
    text = f'<p>{escape(entry["text"])}</p>'
    if promotion := entry.get("promotion"):
        # The words that both titles end with are left out of the earlier one on phones, so that the line fits.
        old, new = entry["title"].split(), promotion["title"].split()
        same = 0
        while same < min(len(old), len(new)) - 1 and old[-1 - same] == new[-1 - same]:
            same += 1
        split = len(old) - same
        repeated = f'<span class="repeated"> {escape(" ".join(old[split:]))}</span>' if same else ""
        title = (f'<span class="current"><b>{escape(promotion["title"])}</b> <time>{escape(promotion["year"])}</time></span> '
                 f'<span class="earlier"><b>{escape(" ".join(old[:split]))}{repeated}</b> <time>{escape(entry["year"])}</time></span>')
        text = f'<p class="before" aria-hidden="true">{escape(entry["text"])}</p><p class="after">{escape(promotion["text"])}</p>'
    return f'<li><div class="title">{title}</div><div class="texts">{text}</div></li>'


def card(content):
    """A picture with a title; it turns over to show the text."""
    image = f'<img src="/images/{content["image"]}" alt="" width="360" height="400" loading="lazy">'
    title = "<br>".join(escape(content["title"]).split(" "))
    text = "".join(f"<p>{paragraph}</p>" for paragraph in content["text"])
    size = " small-text" if content.get("small_text") else ""
    return f"""<div class="card" role="button" tabindex="0" aria-expanded="false">
  <div class="card-inner">
    <div class="face front">{image}<h3>{title}</h3></div>
    <div class="face back{size}">{image}<div>{text}</div></div>
  </div>
</div>"""


def accordion(heading, group, entries):
    """A list of entries that open one at a time. `group` is what ties them together."""
    rows = []
    for entry in entries:
        title = escape(entry["title"])
        if "subtitle" in entry:
            title += f'<span>{escape(entry["subtitle"])}</span>'
        if "courses" in entry:
            text = "<ul>" + "".join(f"<li>{escape(course)}</li>" for course in entry["courses"]) + "</ul>"
        else:
            text = open_in_new_tab(entry["text"])
        dates = f'<i class="dates">{entry["dates"]}</i>' if entry["dates"] else ""
        rows.append(f"""<details name="{group}">
  <summary><h3>{title}</h3></summary>
  <div class="fold"><div class="fold-text">{text}{dates}</div></div>
</details>""")
    return f'<section class="accordion {group}">\n<h2>{heading}</h2>\n' + "\n".join(rows) + "\n</section>"


def school(number, content):
    heading = f'{escape(content["university"])}<b>{escape(content["name"])}</b>'
    return accordion(heading, f"school-{number}", content["subjects"])


# ---------- Pages ----------

def person():
    """Who the site is about, in the vocabulary of schema.org, for search engines and AI assistants."""
    facts = SETTINGS["facts"]
    return {
        "@type": "Person",
        "name": SETTINGS["name"],
        "url": f"{BASE}/",
        "image": PORTRAIT,
        "description": CONTENT["search"]["description"],
        "jobTitle": facts["job"],
        "worksFor": {"@type": "Organization", "name": facts["employer"]},
        "alumniOf": [{"@type": "CollegeOrUniversity", "name": name} for name in facts["schools"]],
        "knowsAbout": facts["topics"],
        "sameAs": list(SETTINGS["profiles"].values()),
    }


def write_page(path, title, description, body, scripts, css, facts=None, indexed=True):
    url = BASE + path
    facts = facts or {"@type": "WebPage", "name": title, "url": url}
    menu, footer, release = CONTENT["menu"], CONTENT["footer"], CONTENT["release"]
    html = fill(
        "layout.html",
        title=escape(title),
        description=escape(description),
        name=escape(SETTINGS["name"]),
        url=url,
        portrait=PORTRAIT,
        indexing=f'<link rel="canonical" href="{url}">' if indexed else '<meta name="robots" content="noindex">',
        css=css,
        scripts="\n".join(scripts),
        facts=json.dumps({"@context": "https://schema.org", **facts}, ensure_ascii=False).replace("</", "<\\/"),
        menu_home=escape(menu["home"]),
        menu_experience=escape(menu["experience"]),
        menu_resume=escape(menu["resume"]),
        resume_url=document("resume"),
        rights=escape(footer["rights"]),
        year=footer["year"],
        email=footer["email"],
        release_label=escape(release["label"]),
        release_text=escape(release["text"]),
        release_more=escape(release["more"]),
        source=SETTINGS["source"],
        body=body,
    )
    write(WWW / path.lstrip("/") / "index.html" if path.endswith("/") else WWW / path.lstrip("/"), html)


def home_page():
    opening, expertise, documents = CONTENT["opening"], CONTENT["expertise"], CONTENT["documents"]
    first_name, last_name = SETTINGS["name"].split(" ", 1)
    return fill(
        "home.html",
        name=escape(SETTINGS["name"]),
        first_name=escape(first_name),
        last_name=escape(last_name),
        greeting=escape(opening["greeting"]),
        subtitle=escape(opening["subtitle"]),
        statement=" ".join(f"<span>{escape(line)}</span>" for line in opening["statement"]),
        timeline="\n".join(map(timeline_entry, opening["timeline"])),
        summary=escape(opening["summary"]),
        also=escape(opening["also"]),
        expertise_title=escape(expertise["title"]),
        expertise_text=escape(expertise["text"]),
        cards="\n".join(map(card, expertise["cards"])),
        jobs=accordion("Professional Experience", "jobs", CONTENT["jobs"]),
        projects=accordion("Personal Projects", "projects", CONTENT["projects"]),
        schools="\n".join(school(number, content) for number, content in enumerate(CONTENT["schools"], 1)),
        resume_url=document("resume"),
        resume_link=escape(documents["resume"]["link"]),
        courses_url=document("courses"),
        courses_link=escape(documents["courses"]["link"]),
        profiles='<span class="divider"></span>'.join(f'<a href="{url}" target="_blank" rel="me noreferrer">{name}</a>'
                                                for name, url in SETTINGS["profiles"].items()),
    )


# ---------- The release ----------

def build_www():
    for folder in ("images", "documents", "fonts", "icons"):
        shutil.copytree(ROOT / "assets" / folder, WWW / folder)
    shutil.copy(ROOT / "assets/favicon.ico", WWW)
    shutil.copytree(ROOT / "pages", WWW / "pages", ignore=shutil.ignore_patterns("README.md"))

    def script(name, attributes):
        address = write_versioned(name, (ROOT / "src" / name).read_bytes())
        return f'<script src="{address}" {attributes}></script>'

    css = write_versioned("style.css", b"\n".join((ROOT / "src" / name).read_bytes() for name in STYLES))
    keys = re.findall(r"^[^#].*?sk-ssh-ed25519@openssh\.com (\S+)", (ROOT / "signers").read_text("utf8"), re.M)
    scripts = [script("site.js", "defer"), script("release.js", f'defer data-keys="{" ".join(keys)}"')]
    if SETTINGS["analytics"]:
        tag = SETTINGS["analytics"]
        scripts += [f'<script async src="https://www.googletagmanager.com/gtag/js?id={tag}"></script>',
                    script("analytics.js", f'data-id="{tag}"')]

    name, search = SETTINGS["name"], CONTENT["search"]
    write_page("/", search["title"], search["description"], home_page(), scripts, css,
               facts={"@type": "ProfilePage", "url": f"{BASE}/", "mainEntity": person()})
    write_page("/404.html", f"Page not found | {name}", "This page does not exist.",
               fill("404.html"), scripts, css, indexed=False)

    write(WWW / "robots.txt", f"User-agent: *\nAllow: /\n\nSitemap: {BASE}/sitemap.xml\n")
    write(WWW / "sitemap.xml",
          '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          f"<url><loc>{BASE}/</loc></url>\n</urlset>\n")
    write(WWW / "manifest.json", json.dumps({
        "name": name, "short_name": name, "start_url": "/", "display": "standalone",
        "background_color": "#fff", "theme_color": "#12162b",
        "icons": [{"src": f"/icons/homescreen{size}.png", "sizes": f"{size}x{size}", "type": "image/png"}
                  for size in (192, 512)],
    }, indent=2))


def write_server_settings():
    shutil.copytree(ROOT / "server", RELEASE / "server")
    site, forwards = SETTINGS["site"], " ".join(SETTINGS["forwards"])
    slug = re.sub(r"\W", "_", site)
    google = "https://www.googletagmanager.com" if SETTINGS["analytics"] else ""
    collect = "https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com" if google else ""
    policy = {
        "default-src": "'none'", "script-src": f"'self' {google}", "style-src": "'self'", "font-src": "'self'",
        "img-src": f"'self' {collect}", "connect-src": f"'self' {collect}", "manifest-src": "'self'",
        "base-uri": "'none'", "form-action": "'none'", "frame-ancestors": "'none'",
    }
    values = {
        "SITE": site,
        "FORWARDS": forwards,
        "CSP_NAME": f"$csp_{slug}",
        "CACHE_NAME": f"$cache_{slug}",
        "CSP": "; ".join(f"{rule} {sources}".strip() for rule, sources in policy.items()),
        "REDIRECTS": "".join(f"\n  location = {old} {{ return 301 {new}; }}" for old, new in SETTINGS["redirects"].items()),
    }
    config = (ROOT / "templates/nginx.conf").read_text("utf8")
    write(RELEASE / "nginx.conf", re.sub(r"@([A-Z_]+)@", lambda match: values[match[1]], config))
    write(RELEASE / "site.conf", f'SITE="{site}"\nFORWARDS="{forwards}"\nEMAIL="{CONTENT["footer"]["email"]}"\n')


# ---------- Checks and the list of hashes ----------

def problems():
    """What would break on the real server, whose rules forbid inline code and unknown sources."""
    for file in WWW.rglob("*.html"):
        html = file.read_text("utf8")
        page = file.relative_to(WWW)
        if page.parts[0] == "pages":       # custom pages may bring their own scripts and styles
            continue
        if re.search(r"<[^>]+\sstyle=|<style|<[^>]+\son[a-z]+=", html):
            yield f"{page}: inline style or script"
        for link in re.findall(r'(?:src|href)="(/[^"#?]*)', html):
            target = WWW / link.lstrip("/")
            if not (target.is_file() or (target / "index.html").is_file() or link.startswith("/release/")):
                yield f"{page}: broken link {link}"
        for host in re.findall(r'<(?:script|img|iframe)[^>]+src="https?://([^/"]+)', html):
            if host != "www.googletagmanager.com":
                yield f"{page}: loads from {host}"


def write_manifest():
    """One line per file: hash and name. This list is what gets signed."""
    files = sorted((file.relative_to(RELEASE).as_posix(), file) for file in RELEASE.rglob("*") if file.is_file())
    lines = [f"{hashlib.sha256(file.read_bytes()).hexdigest()}  {name}\n" for name, file in files]
    write(RELEASE / "MANIFEST.sha256", "".join(lines))
    write(WWW / "release/MANIFEST.sha256", "".join(lines))
    return len(files)


if __name__ == "__main__":
    shutil.rmtree(RELEASE, ignore_errors=True)
    build_www()
    write_server_settings()
    found = sorted(set(problems()))
    if found:
        sys.exit("Not built:\n" + "\n".join(found))
    print(f"Built {write_manifest()} files in release/")
