# Backlog

Follow-up items use the `HIGH-<N>` numbering convention: a 4-character prefix plus an incrementing number. Status lives in the section that holds the item.

## Open

- `HIGH-1` (Open · bug): Exclude `"Wall - Accessory"` (`30GR`/`36GR` wine glass racks) from cabinet door faces in `isCabinetFaceSku`.
- `HIGH-2` (Open · bug): Ignore opposite-wall cabinets outside an island's Y-span when computing island walkway clearance.
- `HIGH-3` (Open · polish): Pick the next unused wall letter instead of a `" 2"` suffix (e.g. `"Wall E 2"`) when removing a polygon corner merges two walls.
- `HIGH-4` (Open · polish): Show an inline notice instead of silently dropping cabinets that exceed a split half-wall width on Add corner.
- `HIGH-5` (Open · polish): Make `clampPanel` minimum panel size degrade gracefully if a cabinet is rendered under 9" tall.

## In Progress

None.

## Done

- `HIGH-6` (Done · feature): Mark exposed end panels (`DEP`) on wall and island cabinets and island back panels (`PNL`) on the overhead plan and elevation, including Crew B&W printouts, `#layout=v2.` share links, and Darryl CLI encode/decode.
