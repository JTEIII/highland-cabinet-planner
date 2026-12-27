# Highland 2D Cabinet Layout

Fast 2D cabinet planner for Highland Cabinetry Shaker & Nano (June 2025). Built for phone, iPad, and desktop browsers as a 4-step room setup wizard.

- Inch math accepts decimals and fractions (`120.5`, `120 1/2`)
- Default uppers are **42"** so they run flush to a 96" ceiling with a 36" counter and 18" backsplash
- Fillers include Highland stock SKUs plus cut-down rips mapped to `WF342` / `WF642` (and matching 30"/36" stock)
- Top-down plan and front elevation stay in sync
- Crew sheet print, BOM copy/CSV, local save, JSON import/export

## Scripts

```bash
npm install
npm run dev
npm test
npm run test:e2e
npm run test:all
npm run typecheck
npm run build
npm run --silent darryl -- schema
```

Production builds default to `base: '/highland-cabinet-planner/'` for GitHub Pages. Set `VITE_BASE` to override that path, including `/highland-cabinet-planner/preview/` for the preview site.

## Share links and Darryl CLI

Layouts can travel as a compact `#layout=v1.<token>` URL, and whole-house projects as `#layout=v2.<token>`. Opening either link loads the project on Step 3. Existing v1 links still open as a one-room project. The header **Copy share link** button copies the current page URL with the project hash.

Darryl can convert MagicPlan measurements and notes into layout JSON, then encode or decode links locally:

```bash
npm run --silent darryl -- schema
npm run --silent darryl -- encode ./example-layout.json
npm run --silent darryl -- encode ./example-layout.json --base-url https://jteiii.github.io/highland-cabinet-planner/
npm run --silent darryl -- decode 'https://jteiii.github.io/highland-cabinet-planner/#layout=v1....' --out ./decoded-layout.json
```

`encode` checks walls, openings, appliances, every Highland SKU, and collision/clearance/bounds before printing a share URL. Single-room JSON still encodes as a v1 link. A house file `{ "name", "finish", "rooms": [ ... ] }` encodes as one v2 link for every room. `decode` accepts a full URL, `#layout=...` hash, or raw token. `schema` prints a fictional example layout with the fields Darryl should write. No backend or API keys are required.

Catalog data is public SKU dimensions only. No prices, customer names, or job addresses.
