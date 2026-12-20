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
npm run typecheck
npm run build
```

Production builds use `base: '/highland-cabinet-planner/'` for GitHub Pages.

Catalog data is public SKU dimensions only. No prices, customer names, or job addresses.
