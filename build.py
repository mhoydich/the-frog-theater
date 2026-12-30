#!/usr/bin/env python3
"""Build the Pages theater and stories. Pass --standalone for a single-file copy too."""
import argparse, base64, html as h, json, os, re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--standalone", action="store_true")
args = parser.parse_args()

ROOT = os.path.dirname(os.path.abspath(__file__))
SITE = "https://mhoydich.github.io/the-frog-theater/"
PAINTINGS = ["1-river", "2-door", "3-birds", "4-hill", "5-moons", "6-breath", "7-penny", "8-encore"]

_cache = {}
def to_data_uri(rel_or_abs_path):
    path = rel_or_abs_path if os.path.isabs(rel_or_abs_path) else os.path.join(ROOT, rel_or_abs_path)
    if path in _cache:
        return _cache[path]
    ext = os.path.splitext(path)[1].lower()
    mime = {".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}.get(ext, "image/webp")
    with open(path, "rb") as f:
        uri = f"data:{mime};base64," + base64.b64encode(f.read()).decode("ascii")
    _cache[path] = uri
    return uri

def read_text(path):
    with open(path, "r", encoding="utf-8") as f:
        return f.read()

# Read shop.json at build time and embed referenced images as base64 data URIs (reusing deduplicated image map)
with open(os.path.join(ROOT, "shop.json"), "r", encoding="utf-8") as f:
    shop_data = json.load(f)

image_pool = {}
for item in shop_data.get("items", []):
    img_path = item.get("image", "")
    if img_path:
        if img_path not in image_pool:
            image_pool[img_path] = to_data_uri(img_path)

assets = {
    "paintings": [to_data_uri(f"assets/paintings/{p}.webp") for p in PAINTINGS],
    "masks":     [to_data_uri(f"assets/masks/{p}-mask.webp") for p in PAINTINGS],
    "blurs":     [to_data_uri(f"assets/blur/{p}-blur.webp") for p in PAINTINGS],
    "doorClean": to_data_uri("assets/paintings/2-door-clean.webp"),
    "shadowSdf": to_data_uri("assets/masks/2-door-shadow-sdf.webp"),
}

# Store shop items referencing deduplicated imagePool (no double-embedding the paintings!)
paint_path_to_idx = {f"assets/paintings/{p}.webp": i for i, p in enumerate(PAINTINGS)}
shop_extra_images = {}
for item in shop_data.get("items", []):
    img_path = item.get("image", "")
    if img_path in paint_path_to_idx:
        item["paintIdx"] = paint_path_to_idx[img_path]
    elif img_path:
        shop_extra_images[img_path] = image_pool[img_path]

css = read_text(os.path.join(ROOT, "src/styles.css"))
js_content = read_text(os.path.join(ROOT, "src/content.js"))
js_audio = read_text(os.path.join(ROOT, "src/audio-engine.js"))
js_webgl = read_text(os.path.join(ROOT, "src/webgl-engine.js"))
js_app = read_text(os.path.join(ROOT, "src/app.js"))

# Keep the image bytes in a local script so the page stays small and works over file:// too.
images = "window.FROG_ASSETS = " + json.dumps(assets) + ";"
with open(os.path.join(ROOT, "paintings.js"), "w", encoding="utf-8") as f:
    f.write(images + "\n")

html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>The Frog Theater: seven painted rooms with stories and sound</title>
  <meta name="description" content="A small theater in your browser. Choose a door in the dark, read a short frog story, touch the painting and ring bronze singing bowls. Works with a keyboard or a phone." />
  <link rel="canonical" href="{SITE}" />
  <meta property="og:title" content="The Frog Theater" />
  <meta property="og:description" content="Choose a door in the dark. Seven painted rooms, quiet stories, living WebGL2 paintings, and bronze singing bowls." />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="{SITE}" />
  <meta property="og:image" content="{SITE}og-card.jpg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Three arched doors: a frog at a misty river, a wolf's shadow by a lantern, and a frog under five moons." />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="The Frog Theater" />
  <meta name="twitter:description" content="Seven painted rooms, interactive stories, WebAudio singing bowls, and a Cloakroom." />
  <meta name="twitter:image" content="{SITE}og-card.jpg" />
  <style>
{css}
  </style>
</head>
<body class="mode-foyer">
  <div id="live-announcer" class="sr-only" aria-live="polite" aria-atomic="true"></div>
  <div id="matinee-progress" class="matinee-progress" aria-hidden="true"><div id="matinee-progress-fill" class="matinee-progress-fill"></div></div>

  <!-- Full-viewport WebGL2 Living Stage -->
  <canvas id="stage-canvas" aria-label="Interactive theatrical stage"></canvas>

  <!-- Floating Global Top Bar -->
  <header class="top-bar">
    <div class="bar-group">
      <button id="btn-foyer" class="pill-btn" type="button" style="display:none" aria-label="Return to Foyer">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
        <span>Foyer</span>
      </button>
      <div id="act-crumb" class="act-crumb"></div>
    </div>
    <div class="bar-group">
      <button id="btn-matinee-bar" class="pill-btn matinee-pill" type="button" style="display:none" aria-label="Pause or resume seated Matinee">
        <span class="matinee-dot" aria-hidden="true"></span>
        <span id="matinee-bar-label">Matinee · Pause</span>
      </button>
      <button id="btn-story-toggle" class="pill-btn" type="button" style="display:none" aria-pressed="true" aria-label="Toggle story folio (S)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
        <span>Story</span>
      </button>
      <button id="btn-mute" class="pill-btn" type="button" aria-pressed="false" aria-label="Mute or unmute sound (M)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
        <span id="mute-label">Sound</span>
      </button>
    </div>
  </header>

  <!-- Dark Foyer: Six Arched Doors + Small Plain Seventh Door + Hidden Encore Keyhole -->
  <main id="foyer-view" aria-label="The Frog Theater Foyer">
    <div class="foyer-header">
      <p class="foyer-kicker">Seven Painted Rooms &amp; A Cloakroom</p>
      <h1 class="foyer-title">The Frog Theater</h1>
      <p class="foyer-sub">Choose a door in the dark. Each room holds a quiet story, a small thing to touch, and bronze singing bowls tuned to the hour.</p>
    </div>

    <nav id="doors-grid" class="doors-grid" aria-label="Six main theater doors"></nav>

    <div class="penny-door-wrap">
      <span class="penny-door-kicker">A Lower Door At The End Of The Hall</span>
      <div id="penny-door-slot" style="width:100%;display:flex;justify-content:center"></div>
    </div>

    <div id="encore-door-wrap" class="encore-door-wrap">
      <div id="encore-door-slot" style="width:100%;display:flex;justify-content:center"></div>
    </div>

    <div class="foyer-footer">
      <div class="foyer-actions">
        <button id="btn-matinee" class="cloakroom-entry-btn matinee-entry-btn" type="button">
          <span aria-hidden="true">✦</span>
          <span>Seated Matinee</span>
        </button>
        <button id="btn-foyer-cloakroom" class="cloakroom-entry-btn" type="button">
          <span>Visit the Cloakroom</span>
          <span aria-hidden="true">→</span>
        </button>
        <a class="cloakroom-entry-btn" href="stories/" style="text-decoration:none">Read the seven stories</a>
      </div>
      <span id="foyer-progress" class="foyer-note">Sound begins on your first tap · Keyboard &amp; touch ready</span>
    </div>
  </main>

  <!-- Door-Opening Light-Spill Transition -->
  <div id="door-transition" aria-hidden="true">
    <div class="transition-light-spill"></div>
    <div class="transition-door-leaf"></div>
  </div>

  <!-- Act Interactive Controls & Editorial Story Folio -->
  <section id="act-ui" aria-label="Current act controls and story">
    <div class="stage-interactive-layer">
      <button id="lantern-handle" class="lantern-handle" type="button" aria-label="Drag lantern to turn shadow between wolf and frog (or use Left and Right arrows)"></button>

      <button class="moon-hotspot" type="button"><span>1</span></button>
      <button class="moon-hotspot" type="button"><span>2</span></button>
      <button class="moon-hotspot" type="button"><span>3</span></button>
      <button class="moon-hotspot" type="button"><span>4</span></button>
      <button class="moon-hotspot" type="button"><span>5</span></button>

      <div id="breath-guide" class="breath-guide">
        <button id="breath-ring-btn" class="breath-ring-btn" type="button" aria-label="Toggle five-breaths-a-minute breathing guide">
          <div id="breath-orb" class="breath-orb"></div>
        </button>
        <div id="breath-label" class="breath-label">Breathe in</div>
      </div>

      <!-- Act VII: The Penny Interactive Elements -->
      <div id="penny-target" class="penny-target" aria-hidden="true"></div>
      <button id="penny-coin" class="penny-coin" type="button" aria-label="Glowing copper penny. Drag to the ferryman's hand or press Enter to offer.">1¢</button>

      <div id="penny-status-bubble" class="penny-status-bubble" role="status">
        <span class="penny-status-code">402 Payment Required</span>
        <span class="penny-status-msg">Passage is thirty cents.</span>
      </div>

      <div id="penny-receipt" class="penny-receipt" role="dialog" aria-label="Ferryman paper receipt">
        <div class="receipt-top">
          <span id="receipt-date"></span>
          <span id="receipt-num">No. 001</span>
        </div>
        <p class="receipt-main">one cent, received with thanks</p>
        <p class="receipt-fineprint">A theater toy · no wallet, no network calls, no real payment.</p>
        <button id="receipt-fold-btn" class="receipt-fold-btn" type="button">Fold into a paper boat</button>
      </div>

      <div id="stage-hint-pill" class="stage-hint-pill" aria-hidden="true"></div>
    </div>

    <aside id="story-panel" class="story-panel" aria-label="Act Story">
      <div class="story-header">
        <div>
          <div id="story-act-num" class="story-act-num">Act I of VII</div>
          <h2 id="story-title" class="story-title">The Ferryman</h2>
        </div>
      </div>
      <div id="story-body" class="story-body"></div>
      <div class="story-footer">
        <button id="btn-prev-act" class="nav-act-btn" type="button">← Foyer</button>
        <button id="btn-next-act" class="nav-act-btn" type="button">Act II →</button>
      </div>
    </aside>
  </section>

  <!-- Cloakroom Shop Archive (driven by shop.json at build time) -->
  <section id="cloakroom-view" aria-label="The Cloakroom">
    <div class="cloakroom-header">
      <p class="foyer-kicker">Garments · Archival Prints · Digital Editions</p>
      <h2 class="foyer-title">The Cloakroom</h2>
      <p class="foyer-sub">Quiet pieces taken from the seven rooms — garments, cotton-rag prints, and digital editions.</p>
    </div>

    <div class="shop-tabs" role="tablist" aria-label="Filter Cloakroom catalog">
      <button class="shop-tab active" type="button" role="tab" aria-selected="true" data-kind="all">All</button>
      <button class="shop-tab" type="button" role="tab" aria-selected="false" data-kind="garment">Garments</button>
      <button class="shop-tab" type="button" role="tab" aria-selected="false" data-kind="art-print">Art Prints</button>
      <button class="shop-tab" type="button" role="tab" aria-selected="false" data-kind="digital-edition">Digital Editions</button>
    </div>

    <div id="cloakroom-grid" class="cloakroom-grid"></div>

    <div class="foyer-footer">
      <button id="btn-cloakroom-back" class="cloakroom-entry-btn" type="button">
        <span aria-hidden="true">←</span>
        <span>Return to the Foyer</span>
      </button>
    </div>
  </section>

  <!-- Cloakroom Museum Lightbox Modal -->
  <div id="gear-modal" role="dialog" aria-modal="true" aria-hidden="true" aria-labelledby="gear-modal-name">
    <div class="gear-modal-box">
      <div id="gear-modal-img-wrap" class="gear-modal-img-wrap">
        <div class="gear-modal-mat">
          <img id="gear-modal-img" class="gear-modal-img" src="" alt="" />
        </div>
        <button id="gear-modal-frame-toggle" class="gear-frame-toggle" type="button" style="display:none">Full bleed</button>
      </div>
      <div class="gear-modal-detail">
        <div class="gear-modal-nav-top">
          <div id="gear-modal-act" class="gear-act"></div>
          <div class="gear-modal-pager">
            <button id="gear-modal-prev" class="gear-pager-btn" type="button" aria-label="Previous item">←</button>
            <button id="gear-modal-next" class="gear-pager-btn" type="button" aria-label="Next item">→</button>
          </div>
        </div>
        <h3 id="gear-modal-name" class="foyer-title" style="font-size:1.65rem;margin:0"></h3>
        <p id="gear-modal-mat" class="gear-material" style="margin:2px 0 8px"></p>
        <p id="gear-modal-note" class="gear-note" style="font-size:15px;line-height:1.68;flex:0"></p>
        <div class="gear-modal-footer-row">
          <div id="gear-modal-actions"></div>
          <div style="display:flex;gap:8px;align-items:center">
            <button id="gear-modal-visit-act" class="nav-act-btn" type="button" style="display:none">Enter Room →</button>
            <button id="gear-modal-close" class="nav-act-btn" type="button">Close</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <script src="paintings.js"></script>
  <script>
(function() {{
  const extra = {json.dumps(shop_extra_images)};
  const shop = {json.dumps(shop_data)};
  shop.items.forEach((it) => {{
    if (typeof it.paintIdx === "number") it.dataUri = window.FROG_ASSETS.paintings[it.paintIdx];
    else if (it.image && extra[it.image]) it.dataUri = extra[it.image];
  }});
  window.FROG_SHOP = shop;
}})();
  </script>
  <script>
{js_content}
  </script>
  <script>
{js_audio}
  </script>
  <script>
{js_webgl}
  </script>
  <script>
{js_app}
  </script>
</body>
</html>
"""

out_path = os.path.join(ROOT, "index.html")
with open(out_path, "w", encoding="utf-8") as f:
    f.write(html)

if args.standalone:
    folder = os.path.join(ROOT, "scratch")
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, "theater.html"), "w", encoding="utf-8") as f:
        copy = html.replace('<script src="paintings.js"></script>', f"<script>{images}</script>")
        f.write(copy.replace('href="stories/"', f'href="{SITE}stories/"'))

# Read only the public acts. Never substitute the encore for a missing story.
public_acts = js_content.split('slug: "encore"', 1)[0]
acts = re.findall(
    r'slug: "([^"]+)",\s*roman: "([^"]+)",\s*title: "([^"]+)".*?story: (\[.*?\n      \])',
    public_acts, re.S,
)
if [act[0] for act in acts] != [name.split("-", 1)[1] for name in PAINTINGS[:-1]]:
    raise ValueError("Expected the seven public acts in order in src/content.js")
stories = []
for slug, roman, title, story in acts:
    paragraphs = "".join(f"<p>{h.escape(par, quote=False)}</p>" for par in json.loads(story))
    stories.append(
        f'<article id="{h.escape(slug)}"><p class="act">Act {h.escape(roman)}</p>'
        f'<h2>{h.escape(title)}</h2>{paragraphs}</article>'
    )
told = "\n".join(stories)
os.makedirs(os.path.join(ROOT, "stories"), exist_ok=True)
with open(os.path.join(ROOT, "stories", "index.html"), "w", encoding="utf-8") as f:
    f.write(f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Seven short frog stories | The Frog Theater</title>
  <meta name="description" content="The seven stories told in The Frog Theater, as plain text: The Ferryman, The Door, The Birds, The Hill, The Five Moons, The Breath and The Penny." />
  <link rel="canonical" href="{SITE}stories/" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="Seven short frog stories" />
  <meta property="og:description" content="The stories told in The Frog Theater, to read." />
  <meta property="og:url" content="{SITE}stories/" />
  <meta property="og:image" content="{SITE}og-card.jpg" />
  <meta name="twitter:card" content="summary_large_image" />
  <style>
    body {{ margin: 0; background: #0b0b0a; color: #ece6d8; font: 18px/1.7 Georgia, "Times New Roman", serif; }}
    main {{ max-width: 640px; margin: 0 auto; padding: 56px 22px 80px; }}
    h1, h2 {{ font-weight: 400; letter-spacing: 0.03em; line-height: 1.2; }}
    h2 {{ margin: 0 0 14px; }}
    article {{ margin-top: 56px; }}
    .act {{ margin: 0 0 4px; font: 12px/1.4 system-ui, sans-serif; letter-spacing: 0.1em; text-transform: uppercase; color: #b5ad9c; }}
    a {{ color: #d2b278; }}
  </style>
</head>
<body>
<main>
<h1>Seven short frog stories</h1>
<p>These are the stories told behind the seven doors of <a href="../">The Frog Theater</a>, where each one comes with a painting to touch and bowls to ring.</p>
{told}
<p style="margin-top:56px"><a href="../">Back to the theater</a></p>
</main>
</body>
</html>
""")

size_kb = os.path.getsize(out_path) / 1024
print(f"Built {out_path} ({size_kb:.1f} KB), paintings.js and seven stories.")
