# SNACK FORT: build it, then survive it

> **Changed after the first playtests (the code wins over the text below).** Stars needed grow with the night (`SF.NEED` in core.js). Good nights
> bring extra cheetahs and stars (`dare`), the mirror of the quiet help. Nights 10 and 13 were made harder. The first cheetah comes at 1 s, then
> pairs; from night 3 one cheeky cheetah goes straight for a cupcake. Capy hops toys and walls two high. At night roofs open room by room like a
> dollhouse (13% ghosts). The wind-up cheetah tries every toy. Presents run to dawn 40.

> **New map (24 Dec 2026).** The old island was cluttered. Now nothing stands on the lawn but the four bushes. A wide beach frames it, with one landmark
> per side: palms (north-west), parasol (south-west), jetty and boat (east). Same 24x24 grid, so old forts load. Keep it calm: new scenery goes on the sand.
>
> **Look inside / Clear all (24 Dec 2026).** One press of Look inside shows the highest rooms, the next press a storey lower, then the roof is back
> (`SF.grid.storeys`). Clear all sits beside the broom and in the pause menu; it asks first, keeps nights, pieces and stickers, and one Undo returns everything.

Folder `snack-fort/`, page `snack-fort.html`, global `SF`. 1 unit = 1 cell. Sim is DOM-free, 60 Hz, seeded.

## Pitch
Build a house out of squishy clay blocks. Put a bathtub in it. Ring the moon. Cheetahs tiptoe in for your cupcakes, bounce off your trampoline, take a bath in the bathroom you made, and run home giggling. Your house stays forever.

**Six rules run everything**
1. **Your fort is the path.** A smell ribbon shows the way in, live, all day.
2. **No fort is closed.** A blocked cheetah pushes a piece out or clambers up, slowly.
3. **Every *different* surprise gives a cheetah one star.** Full stars = he goes home. Repeats give none.
4. **Cheetahs can't resist a cosy room.** Baths and beds pull them in.
5. **What it does to them, it does to you.** Ride everything.
6. **Dawn puts every piece back.**

Never add: coins, prices, upgrades, health bars, ranges, or anything that shoots.

## First 3 minutes
No menu, no text. Hints are a ghost hand after 4 s idle; any other play cancels them.

- **0:00** A cupcake stand thumps onto a green island; Capy hugs it. The ribbon runs from a bush to the stand. The hand drags a line of blocks: *plop plop*, rising notes. The ribbon bends as the wall grows.
- **0:40** A door wiggles in the tray. Close a loop with a door in it: chime, the floor glows warm. It is a Room.
- **1:00** Present: 2 trampolines, 1 bath. A wind-up cheetah waddles along the ribbon and tests them.
- **1:30** The moon wiggles (after 5 pieces or 90 s). Tap it.
- **1:35** Night 1: one sleepy Tiptoe needing 1 star. If nothing stops him in 25 s, he trips over his own tail and goes home.
- **2:40** Dawn, slow-motion replay, present. Building again.

## World and grid
- Grid 24×24 columns × 12 levels, `i = x + 24*(z + 24*y)`. Build levels y 0-7; 8-11 are air for flights.
- **Capy is 0.85 tall, Tiptoe 0.80, Boss 0.95. Every body fits one cell**, so one block is a full storey and one drawn loop is a room.
- Yard (buildable, centred): 14×14 (x,z 5-18); 18×18 (3-20) after dawn 5; 22×22 (1-22) after dawn 10. The outer ring is never buildable, so it is always walkable.
- Four bushes, 3 cells outside gate cells W(0,12), E(23,11), N(12,0), S(11,23). They open in that order.
- Flat lawn, 32×32 visible island, water around. No terrain editing. Flights stop at the grid edge; nobody lands in water.
- One piece per cell, max 1200 pieces.

## Pieces
Footprint is 1×1 for **every** piece. "Free" = unlimited. "×n" = copies received at unlock; tray badges show copies left; removing returns the copy. Max 8 copies per toy, 4 beds. `hp` = seconds a normal cheetah needs to push it out; – = cannot be pushed. Unlock "D3" = present at dawn 3.

| id | Name | Height | Cost | Unlock | hp | Tags | Day | Raid |
|---|---|---|---|---|---|---|---|---|
| stand | Cupcake stand | 1 | one, fixed | start | – | solid | Holds 8 cupcakes; move it anywhere | The goal. Grabbing takes 1 s from a side or top |
| block | Block | 1 | free | start | 2 | solid | Stack; 8 colours | Blocks |
| ramp | Ramp | 1 | free | start | 2 | solid, walk | Walk up 1 level; sides block | Same |
| door | Door | 1 | free | start | – | wall, pass | Swings open; holds pieces up | Knocks 1 s, enters. Boss jams 3 s, kicking, +1 star |
| roof | Roof | 1 | free | start | 2 | solid, fill | Tap a room: covers it, eaves on the edges | Blocks from above |
| flowers | Flowers | flat | free | start | – | decor | Sway | None |
| lantern | Lantern | flat | free | D1 | – | decor | Lights 5.5 cells at night | None |
| window | Window | 1 | free | D2 | 2 | solid | See through, glows | Blocks |
| fence | Fence | 0.5 | free | D3 | 1 | solid | Garden walls | Blocks |
| flag | Flag | flat | free | D4 | – | decor | Waves; tap to change symbol | None |
| rug | Rug | flat | free | D6 | – | flat, fill | Tap a room: fills floor | Digger can't surface |
| tramp | Trampoline | flat | ×2 | start | – | toy | Flings you along its arrow | Flight `[2,3,2,0]`, 0.9 s |
| bath | Bath | flat | ×1 | start | – | toy, comfy | Splash | Bathes 4 s; refills 2 s |
| whoopee | Whoopee cushion | flat | ×2 | D1 | – | toy | Toot, hop | Stepper leaps back `[1,0]`; others within 2 cells hop 1 away. All get the star |
| honey | Honey | flat | ×2 | D2 | – | toy | Squelch, 1 s | Stuck 3 s; others step over him |
| glove | Boxing glove | 1 | ×2 | D3 | 2 | toy, solid | Punches you | Whoever enters the cell in front flies `[0,0,0,0]`, 0.5 s |
| soap | Soap | flat | ×3 | D4 | – | toy | Skate | Slides onward at 5 cells/s, max 6, until a wall, drop or toy |
| bed | Bed | flat | ×1 | D5 | – | toy, comfy | Nap, Zzz | A cheetah with ≥1 star sleeps till dawn |
| trapdoor | Trapdoor | 1 | ×2 | D7 | 2 | toy, solid | Drop in | Looks solid; opens after 0.3 s, he falls through; shuts after 1 s |
| pipe | Pipe pair | 1 each | ×1 pair | D9 | 2 | toy, solid | In one, out the other | Entering the mouth cell: 0.4 s, then flies `[1,0]` from the partner |

**One flight function.** `fly(body, dir, profile)`: the profile lists height above take-off per cell travelled. The body stops in the last open cell before a solid (bonk), then drops to the first support. It always lands on a cell centre. Landing on an armed toy triggers it: that is how chains happen.

**Toys**
- Selecting or placing one draws its exact dotted path.
- They re-arm in 1 s, visibly squashed meanwhile.
- Each **kind** works on one raider twice: first a star, second no star. Third time he taps his nose and hops over.
- Any toy hit makes a thief drop his cupcake.

**Star sources (10):** the eight toys except bed, plus **Big Fall** (landing 3+ levels below take-off) and **Pillow**. The Boss adds Door.

**Comfy:** a raider without a cupcake detours to a free bath he hasn't used, or a free bed if he has a star. Pull is 3 walking steps, **10 inside a Room**. Tell: heart eyes and a thought bubble.

**Dawn 8, 11-15 presents:** pastel colours; glow-star colour; crown, wizard hat, pirate hat for Capy; rainbow colour.

## Structure rules
- **Placing:** solids need a face touching ground or another piece. Flat pieces, decor and the stand need a solid or ground beneath.
- **Joining:** each block keeps its own rounded seams (bevel 0.13). Fences and roof eaves join neighbours visually.
- **Collapse: none.** Solids never fall. A cluster with no link to the ground grows a **balloon and a rope**. The rope hangs in the cell on the −x side of the cluster's lowest cell (ties: lowest x, then z), down to the first solid. Cheetahs climb it. Recompute after every edit or push.
- Flat pieces, decor and the stand **drop** to the first support when theirs goes. If that cell is taken, the piece returns to the tray; the stand lands on top.
- **Room:** 1-48 cells on one level, connected sideways, bounded by solids and doors, with at least 1 door, not touching the outer ring. Roof optional. Shown by chime, warm floor glow and lit windows.
- **Pushed pieces** pop out like drawers and leave a glowing outline. Capy restores one by walking within 1 cell. All return at dawn.

## Raiders
They want the cheapest route (Dijkstra; 4 directions; replan at each cell while the fort has changed). Costs steer; times are real.

| Move | Cost | Time |
|---|---|---|
| Walk, or ramp | 1 | 1 / speed |
| Door | 3 | +1 s |
| Drop 1-2 levels | 1 | +0.3 s |
| Drop 3+ by choice, with parasol, no star | 1 + levels/2 | levels / 3 s |
| Push out a solid (sideways or overhead) | 24 | hp |
| Clamber one level up or down a face or rope | 26 | 2 s |

They never plan around toys. Nothing pushes the stand. Bodies don't block each other.

| id | Speed (cells/s) | Stars (hp) | From | Own rule | Tell | Beaten by |
|---|---|---|---|---|---|---|
| tiptoe | 1.6 | 2 (1 on N1-2) | N1 | Basic moves only | Squeaky tiptoe | Two different surprises |
| springs | 1.8 | 2 | N3 | Jumps up 1 level: cost 2, 0.6 s | Coil shoes, bobbing | Walls 2 high; toys on wall tops |
| climber | 1.5 | 2 | N5 | Clambers at cost 1, 0.7 s | Licks sucker gloves | Roofs; pillow him off the wall |
| digger | 1.4 | 3 | N8 | From lawn, tunnels under 1-4 solids at y 0 to the first bare lawn: cost 3+n, time 0.5 + n/1.5 s | Hard hat; moving dirt bump | Rugs, or one bare cell left as bait |
| boss | 1.1 | 5 | N10 | Pushes at cost 3, 0.5 s | Crown, belly, drum music | Doors, deep rooms, variety |

- **Stealing:** one cupcake each, carried home at 75% speed. It is lost only when he leaves the island. Dropped cupcakes glow, can't be re-stolen, and count as saved at dawn.
- **Full stars:** he giggles and runs home at 3.5 cells/s, ignoring everything; after 8 s he vanishes in a puff.
- Empty stars float over each head from the start, so the goal is visible.

## Raid director
Bushes: 1 on N1-3, 2 on N4-8, 3 on N9-11, 4 from N12. Raiders alternate between open bushes. First appears at 3 s; the rest are spread evenly over the first 55% of the night. Max 8 on the island; extras wait. Night length: 60 s (N1-2), 75 s (N3-8), 90 s after. It ends early once nobody is active.

| Night | T | S | C | D | Boss | Night | T | S | C | D | Boss |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 1 | | | | | 9 | 3 | 2 | 1 | 1 | |
| 2 | 2 | | | | | 10 | 3 | | | | 1 |
| 3 | 2 | 1 | | | | 11 | 3 | 3 | 2 | | |
| 4 | 2 | 2 | | | | 12 | 3 | 2 | 2 | 2 | |
| 5 | 3 | | 1 | | | 13 | 2 | 4 | 3 | | |
| 6 | 2 | 2 | 1 | | | 14 | 3 | 2 | 2 | 3 | |
| 7 | 3 | 2 | 1 | | | 15 | 4 | 2 | 2 | 2 | 1, party hats |
| 8 | 4 | | | 1 | | | | | | | |

**Endless (N ≥ 16):** points `B = min(34, 20 + floor((N−15)/2))`. Prices T1, S2, C2, D3, Boss 6. Every fifth night buys a Boss first. Half of what remains goes to a focus type, cycling S, C, D, T. The rest is a seeded even pick. Stop at 14 raiders.

**Quiet help:** losing 6+ cupcakes removes one raider from later nights (max 3, never below 1). Two perfect nights in a row give one back.

**Quiet Night:** the moon offers two pictures, a cheetah or a sleeping Capy. Sleeping Capy gives 8 s of lanterns and a dawn with the same presents as a 1-7 cupcake night. Presents follow dawns; raids follow raid nights.

## Economy
No currency.
- **Every dawn:** the scheduled unlock, then choose 1 of 3 toy pictures. Copies: 8 cupcakes kept = 3, 1-7 = 2, 0 = 1.
- **Boing Book:** 36 stickers, one per pair of the nine toys. Earn it when one raider hits both within 3 s of leaving the first. Each new sticker gives +1 copy of the second toy. Works with the wind-up cheetah too, so inventing is how you grow.
- Cupcakes refill every dawn. Losing never removes pieces, stickers or nights.

## Hero
Capy, third person, day and night.
- 3.2 cells/s, acceleration 0.12 s. Hops up 1 level in 0.25 s. Falls any height unhurt. Never hurt.
- **Pillow spin:** hits every raider within 1.5 cells, knocking each directly away from Capy, snapped to 4 directions, flight `[1,0]`, 0.4 s. Cooldown 0.8 s; the same raider can't be hit again for 1.5 s. One star per raider, ever. *Where you stand aims him into your toys.*
- **Rescue:** touch a dropped cupcake; it flies back.
- **Bubble:** where Capy can't walk (tap an unreachable spot, or push a wall for 0.4 s), he floats through at 2.5 cells/s, no pillow. He can never be trapped.
- Tap-to-walk routes avoid toys unless you tap one.
- Night starts with him beside the stand. No building at night; only restoring.

## Helpers
**Sparkle the unicorn** is player two on one laptop: press Enter at night. Arrows move, Enter swings, same numbers as Capy. Alone, she naps on the lawn. No AI helper. On tablets both people tap; Capy obeys the latest.

**Wind-up cheetah (day):** the top bar shows tonight's faces. Tap one: a wind-up version walks its ribbon and triggers toys, then hugs the stand and runs down. One at a time; it follows live edits and never steals.

## Controls

| Action | Mouse / keyboard | Touch |
|---|---|---|
| Choose | Click tray, 1-9 | Tap, 72 px pictures; swipe tray |
| Place | Left click | Tap; hold shows the ghost, release places |
| Paint | Left drag | One-finger drag |
| Turn | R, or click a placed toy or ramp with the same one selected | Same tap |
| Remove | Right click (moved < 6 px), or broom | Broom, tap or drag |
| Colour | Paint pot, click; fills a room's walls | Same |
| Orbit | Right drag, Q/E | Two fingers, or drag from water/sky |
| Zoom | Wheel | Pinch |
| Undo | Ctrl/Cmd+Z | Button, 50 steps |
| See inside | PgUp/PgDn | Two level buttons |
| Walk by day | WASD | Tap Capy, then ground |
| Night walk | WASD (solo: arrows too), click | Tap ground |
| Night pillow | Space, or click raider | Tap raider: run there and swing |

- Drags stay on the level (or wall face) where they began, lock to one axis until the finger strays 0.75 cell, then follow freely, always edge-connected.
- Taps within 0.4 cell of a legal face snap to it. The target face glows; a shadow drops to the ground.
- New toys point away from the stand. Impossible spots shake their head. No error text.

## Camera
Orbit view, fov 0.8, pitch 52° (25-75), distance 17 (9-30): about 12 cells across, 60+ px each on tablet. Buttons turn 45° in 0.25 s. At night it follows Capy at 4/s, distance 14, never entering a piece. When Capy is under cover, levels above him hide (one chunk rebuilt per frame). Anyone still hidden gets a face badge on the HUD canvas via `cam.project`. No first person.

## Screens and flow
Boot → last fort, day → moon → choose raid or Quiet Night → dusk 2 s → night → dawn 3 s → replay (best chain of 2+ surprises, 0.5× speed, max 8 s, skippable; from 20 Hz recorded positions) → present → photo button → day.

- **Day HUD:** tray bottom; undo, broom, paint left; turn and level buttons right; tonight's faces and moon top. **Night:** 8 cupcakes and a moon-to-sun arc.
- **Pause:** three forts, Boing Book, sound, home. A piece jar appears at 1000 pieces.

## Save data
`localStorage['snackFort.v1']`, about 10 KB per fort:
`{v:1, slot, muted, forts:[{seed, dawns, raidNight, help, perfectRun, yard, stock:{id:n}, book:"36 bits", hat, cells:"base64 RLE of [id, rot|colour<<2]", pipes:[[i,j]], best}]}`
Save 1 s after an edit, at dawn and on `pagehide`. Never during a raid: closing mid-raid returns to that day. Bad data falls back to a fresh fort and keeps the old string under `.bak`.

## Pressure-test outcomes
Cases 1-4 were run in a Node prototype of the route rules (**toys simplified, no hero**) for nights 1, 4, 8, 11, 15 (plus 6 for case 2); cases 5-6 follow from the rules.

| Case | Outcome |
|---|---|
| 1. Sealed box | Allowed, not a win. The first cheetah pushes one block and all follow; grab at 14 s versus 13 s with no fort. A 9×9×5 solid cube: 18 s. Everything stolen. |
| 2. Spamming the best piece | 7 trampolines or 7 honeys in the only corridor: one star each, so nights 4-15 lose nearly everything. Three *different* toys there halve night 4's losses. A two-room house with 6 toys lost 0-1 cupcakes through night 11, and 3 on night 15. |
| 3. Building nothing | Night 4 onward loses all 8, or one per raider. Capy's one pillow star is enough on nights 1-2 only. Fort, unlocks and nights still advance; the present has 1 copy. |
| 4. Tower too tall | They clamber 2 s per level. Stand at level 7: grab at 27 s, 3 of 4 stolen on night 4. Clinging cheetahs are perfect pillow targets and earn Big Fall. Mushroom and floating forts are also reached. 40,000 random routes: 0 unreachable. |
| 5. Only decorates | Never has to ring the moon. Quiet Night brings every unlock. Nothing decorative is locked behind a win. |
| 6. Removes a support | Nothing collapses. The floating part gets a balloon and rope. Toys and stand above plop down safely. Undo works. |

## Cut list for v1
Balloonist, fan, disco, slides, decoy cakes, carrying the stand, night building, weather, block upgrades, multi-cell pieces, water physics, first person, sharing, extra islands, neighbour requests, daytime player two. If late, cut in order: replay (keep photo), pipes, hats, Sparkle.
**First update:** Balloonist plus fan.

## Render budgets
Measured only on a desktop GPU; check a real tablet in week one.

| Item | Draws | Triangles incl. outline |
|---|---|---|
| Sky, water, 9 ground patches | 11 | 10k |
| Fort, 9 chunks (8×8 columns), 1200 pieces | 18 | 75k |
| Resting toys, 9 chunk meshes | 18 | 12k |
| Toys in motion, max 8 | 16 | 5k |
| 8 raiders, one mesh each, 4 swapped poses | 16 | 24k |
| Capy and Sparkle, body + head | 8 | 13k |
| Sprites, ghosts, ribbon | 8 | 2k |
| **Total** | **95 (limit 100)** | **141k (limit 150k)** |

- Raider mesh ≤ 1,500 triangles: Snack Rally's Dash is 3,405 for body plus head, so rebuild with fewer spots.
- Use the probe's mesher (`probe/fort.js`), not `G.builder`, for edits. Rebuild the touched chunk in the same frame (≤ 8 ms at 6× CPU throttle); shadow-only chunks one per later frame.
- Light through the probe's 32×32 lookup texture. `dprCap` 1.5 on touch, 1.25 if frames exceed 20 ms.
- Routes: 0.4 ms average, 8 ms worst in Node. Compute at most one per frame by day.

**Lanes:** `grid.js` (cells, placement, ropes, rooms, save) · `nav.js` · `sim.js` (bodies, toys, director) · `mesh.js` · `models.js` · `render.js` (camera, light, fx) · `input.js` · `ui.js` · `audio.js` · `game.js`. The first three are DOM-free. The sim only emits events: `place remove room push restore toy star land grab drop rescue home sleep dawn`.

**Gate before raiders 2-5:** a 7-year-old builds a roofed room with a door in 60 s unaided, and one grey Tiptoe with four toys makes them laugh. If either fails, fix that first.
