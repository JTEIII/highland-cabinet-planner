# Backlog

Follow-up items use the `HIGH-<N>` numbering convention: a 4-character prefix plus an incrementing number. Status lives in the section that holds the item.

## Open

- `HIGH-2` (Open · bug): Ignore opposite-wall cabinets outside an island's Y-span when computing island walkway clearance.
- `HIGH-3` (Open · polish): Pick the next unused wall letter instead of a `" 2"` suffix (e.g. `"Wall E 2"`) when removing a polygon corner merges two walls.
- `HIGH-4` (Open · polish): Show an inline notice instead of silently dropping cabinets that exceed a split half-wall width on Add corner.
- `HIGH-5` (Open · polish): Make `clampPanel` minimum panel size degrade gracefully if a cabinet is rendered under 9" tall.

## In Progress

None.

## Done

- `HIGH-1` (Done · bug): Drive cabinet door and drawer faces from the catalog `hasDoorFace` flag so `"Wall - Accessory"` (`30GR`/`36GR` wine glass racks) draw zero faces.
- `HIGH-6` (Done · feature): Mark exposed end panels (`DEP`) on wall and island cabinets and island back panels (`BACK PNL`) on the overhead plan and elevation, including Crew B&W printouts, `#layout=v2.` share links, and Darryl CLI encode/decode.
- `HIGH-7` (Done · polish): Hide DEP checkboxes and ignore DEP rendering on appliances, fixtures, and fillers. Layouts with stray flags on those items still load and do not draw the marks.
- `HIGH-8` (Done · polish): Place the island `BACK PNL` label outside the back edge at every rotation so it stays clear of cabinet SKU labels, the island title, and aisle labels, including Crew B&W printouts.
- `HIGH-9` (Done · polish): Use `BACK PNL` consistently in the changelog.
- `HIGH-10` (Done · cleanup): Remove unused layout, storage, and room exports, and fail lint when a dead export returns.
- `HIGH-11` (Done · cleanup): Keep one shared `projectHasWork`, `isRecord`, `svgPoint`, `clamp`, and `dist`.
