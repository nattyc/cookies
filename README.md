# Coleman Christmas Cookies: the website

The web edition of the zine: 17 recipes in zine order (No. 01–17), a contents page, a family album, and a page per recipe. It's set in one green ink on green paper, just like the print.

It's a plain static site. The output is a folder of HTML, CSS, JS, fonts and images in `dist/`, with no framework and no server code.

## Run it locally

Needs Node 20+.

```bash
cd website
npm install          # once: installs sharp (images) and the three font packages
npm run dev          # builds, then serves dist/ at http://localhost:4173
```

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Rebuilds `dist/` from `content/` and `src/` (takes about a second) |
| `npm run serve` | Serves the existing `dist/` on port 4173 (`PORT=8080 npm run serve` for another port) |
| `npm run qr` | Remakes the QR codes in `qr/` and checks each one scans |
| `npm run images` | Makes web copies of the photos from `../images/` into `public/img/`. Only missing ones are made. Add `-- --force` to remake all of them. |

You only need `npm run images` again if a photo changes or a new one is added. The generated images are already in `public/img/`.

## Where things live

```
website/
  content/recipes.json   recipe text (title, source, meta, ingredients, steps)
  content/zine.json      zine order, which photo goes with which recipe, captions,
                         alt text, cover text, sign-off, eggnog transcription
  content/images.json    image sizes (written by `npm run images`, don't edit)
  src/site.css           all styling (colours, type, layout, print styles)
  src/site.js            check-offs, timers, keep-screen-on, page turns
  src/sw.js              offline support
  scripts/build.mjs      builds dist/
  scripts/images.mjs     makes the web photos
  scripts/serve.mjs      local server
  public/img/            generated web photos (copied into dist/)
  dist/                  the finished site: this folder is what you deploy
```

- **Change a recipe's wording:** edit `content/recipes.json`, then `npm run build`.
- **Change the order or the photos:** edit `content/zine.json`. Recipes are matched by exact title, and their position in `order` sets the No.
- **Add a photo:** put it in `../images/`, reference it in `zine.json`, then `npm run images && npm run build`.

## What's in it

- **Cover:** the halftone cover "prints" onto the page dot by dot as it loads.
- **Contents:** each row inverts to solid ink on hover. On desktop, a preview of that recipe's photo sits beside the list.
- **Recipe pages:** big halftone No., oven/pan/yield facts, the photo, then ingredients and method. On desktop the ingredients stay pinned while you scroll the method.
- **For cooking from a phone:**
  - Tap an ingredient to check it off.
  - Tap a step's number to mark it done. The next step is labelled **Now**.
  - Progress is saved on that device per recipe. **Clear checks** resets it.
  - Every time in a step (like "Bake for 40 min") is a button that starts a kitchen timer. Timers keep running across pages and beep and vibrate when done. Use +1 to add a minute.
  - **Keep screen on** stops the phone from sleeping (in browsers that support it).
  - A bottom bar jumps between Ingredients and Method.
  - The site works offline once it's been opened, and can be added to the home screen.
- **Print:** prints a clean one-recipe page: no photos or navigation, with empty circles to tick by hand.
- **Page turns:** Previous and Next (or the ← → keys) slide between recipes like pages. In browsers that support cross-page view transitions (current Chrome and Safari), the recipe title and number move from the contents into the page.
- **Album:** every recipe without its own food photo carries a family photo, marked "From the album". All the family photos are also collected on the home page. Which photo goes where is set in `content/zine.json`. These pairings were chosen for the website, so change them to match the printed zine if you like.
- Motion is switched off for anyone who sets "reduce motion".

### Design notes

- **Ink:** `#184c27` on paper `#e3ead6`. Tints of that one ink are the only other colours. Every photo was re-inked into exactly that ink-to-paper ramp, so the photos sit on the page like printed halftones instead of pasted-in pictures. The cover keeps its real halftone dots, sharpened back to solid ink.
- **Type** (all free, SIL Open Font License, self-hosted from `@fontsource`):
  - **Bodoni Moda** for display. It stands in for Butler, which I couldn't confirm is licensed for the web.
  - **Crimson Pro** for text, in place of Hoefler Text.
  - **Jost** for the small tracked labels, in place of Campton.
- **Fractions** (½, ⅓ …) are built as stacked fractions, because the web versions of the fonts leave some of them out.

## QR code

The `qr/` folder has a QR code for https://nattyc.github.io/cookies/, drawn in the zine style: halftone dots in the green ink with a cranberry-star cookie in the middle.

| File | What it's for |
| --- | --- |
| `cookies-qr-card.png` / `.svg` | Card with "Scan for the recipes" and the address, for sharing or printing |
| `cookies-qr.png` / `.svg` | Just the code, on the paper colour |
| `cookies-qr-transparent.png` / `.svg` | Just the code with no background, for placing on the printed zine |

- The SVGs have their text converted to outlines, so they open anywhere, including Illustrator, without needing the fonts.
- The code uses the highest level of error correction, so the cookie in the middle doesn't stop it scanning. `npm run qr` remakes the files and decodes each one to check it, including at 160px.
- When printing, keep the code at least about 2 cm (¾ in) wide.

## Deploy

**Live:** https://nattyc.github.io/cookies/

The site is public to anyone with the link. The source, including the photos, is in the public repo https://github.com/nattyc/cookies.

**Updating it:** commit and push to `main` from this `website/` folder. The workflow in `.github/workflows/pages.yml` builds the site and publishes it, usually within a minute or two.

```bash
git add -A && git commit -m "Update recipes" && git push
```

`dist/` isn't committed, because GitHub builds it. `public/img/` is committed, so GitHub never has to remake the photos. If you change a photo, run `npm run images` locally before you push.

**Other hosts work too.** All links are relative.

- **Netlify Drop:** run `npm run build`, then drag `dist/` onto https://app.netlify.com/drop.
- **Netlify or Cloudflare Pages with git:**
  - Build command: `npm run build`
  - Output directory: `dist`

`404.html` needs absolute links. They default to the domain root. For a sub-folder, build with `SITE_BASE=/folder/ npm run build`. The GitHub workflow already does this.

**Taking it down:** in the repo, go to Settings → Pages, or delete the repo.

### Offline caching after an update

The service worker downloads fresh pages whenever there's a connection. Each build gives it a new version, so returning visitors get updates automatically. To test without it locally, add `?nosw` to the URL.
