# Partyline

House music events across the UK: tonight, this weekend and the weeks ahead. You can filter by genre, region and city.

The site is static and hosted free on GitHub Pages. A GitHub Actions job runs every 3 hours. Each run pulls fresh listings from the **Skiddle** and **Ticketmaster** APIs, merges them with hand-picked nights from `data/manual.json`, and redeploys the site.

## One-time setup

1. **Get two free API keys**
   - Skiddle: request a key on Skiddle's developer page (skiddle.com/api).
   - Ticketmaster: create an account at developer.ticketmaster.com. Your Consumer Key under "My Apps" is the API key.
2. **Add them to the repo:** go to Settings → Secrets and variables → Actions → New repository secret, and add:
   - `SKIDDLE_API_KEY`
   - `TICKETMASTER_API_KEY`
3. **Turn on Pages:** go to Settings → Pages → Build and deployment → Source, and pick **GitHub Actions**.
4. **Run it once:** go to Actions → "Update events and deploy" → Run workflow. The site's address appears in the run's deploy step. It's normally `https://<your-username>.github.io/partyline/`.

After that it refreshes on its own every 3 hours. If a key is missing or an API is down, the site still deploys with the other sources. The "Feed status" box on the page shows what happened.

## Adding nights by hand

Resident Advisor has no public API, so RA-only nights go in `data/manual.json`. Copy an existing line and edit it:

```json
{"id":"m-my-night","d":"2027-01-09","t":"Night name","v":"Venue","c":"Manchester","g":["House"],"lu":"DJ One · DJ Two","time":"23:00 – 05:00","p":"from £15","url":"https://ra.co/events/…","src":"Resident Advisor"}
```

- `c` must be a city from `data/places.json` so the region filter can place it.
- `g` takes any of: House, Tech House, Deep House, Minimal, Techno, Disco, UK Garage.
- Past events drop off automatically.

## How events are chosen

- **Skiddle:** all club events in the next 35 days, kept only when their genres or description mention house, tech house, deep house, minimal, techno, disco or UK garage.
- **Ticketmaster:** all Dance/Electronic events in Great Britain. Drum & bass, trance, hard dance and similar are dropped. Anything without a sub-genre is shown under "Electronic".
- Venues are matched to the nearest UK city, so Clifton counts as Bristol and Enfield as London.
- The same night listed by both sources becomes one card with both ticket links.

## Running locally

```bash
SKIDDLE_API_KEY=… TICKETMASTER_API_KEY=… node scripts/fetch.mjs
python3 -m http.server
```

Then open http://localhost:8000. You need Node 20 or newer, and there are no packages to install.
