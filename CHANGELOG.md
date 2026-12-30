# Changelog

## v1.1.1

Cleanup patch for cabinet faces, end-panel marks, and unused code.

- Draw door and drawer faces from the catalog `hasDoorFace` flag, so wine glass racks `30GR` and `36GR` no longer get cabinet faces.
- Show **End panel (left) — DEP** and **End panel (right) — DEP** only on cabinets. Appliances, fixtures, and fillers keep any stray flags when a layout loads, and those flags do not draw.
- Place the island `BACK PNL` label outside the back edge at 0°, 90°, 180°, and 270° so it stays clear of cabinet SKU labels, the island title, and aisle labels, including Crew B&W printouts.
- Use **BACK PNL** wording in this changelog.
- Remove unused layout helpers and fail lint when a dead export comes back.
- Keep one shared copy of `projectHasWork`, `isRecord`, `svgPoint`, `clamp`, and `dist`.

## v1.1.0

Mark finished end panels and island back panels on the layout drawings.

- Check **End panel (left) — DEP** or **End panel (right) — DEP** on a wall or island cabinet to show a finished exposed end on the overhead plan and the elevation.
- Check **Back panel — BACK PNL** on an island to show a finished back panel along the island edge opposite the cabinet fronts.
- Crew black-and-white printouts show the same `DEP` and `BACK PNL` marks in plain black and white.
- Share links and saved jobs keep these marks. Older `#layout=v2.` links still open the same way when the marks are not set.
- Darryl can read and write the end-panel and back-panel flags in layout JSON.

## v1.0.0

First official release of the Highland Cabinetry 2D layout planner.

- Plan kitchens, baths, and other rooms in 2D with Highland Shaker and Nano cabinets.
- Pick from the public 205-SKU Highland catalog and place bases, drawers, sink bases, vanities, uppers, tall cabinets, fillers, and panels.
- Keep a whole house in one project and share every room with a `#layout=v2.` link.
- Draw irregular rooms with a custom polygon of 3 to 12 corners, including angled walls.
- Show MagicPlan-style door-swing arcs for inswing and outswing doors on the overhead plan.
- Draw Shaker door and drawer faces on cabinet elevations, including unmarked sink false fronts and real drawer pulls.
- Print a black-and-white crew sheet for the jobsite.
- Check every change with automated lint, unit tests, production build, and browser tests.
- Publish a preview site after `main` passes checks, and publish production only when a version tag is released.
