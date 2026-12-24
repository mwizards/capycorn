# Moving Day

Two capybaras, one couch, and a ferry waiting outside the furniture shop. The first job is to get the couch aboard with the little orange cushion still perched on its arm. When the couch lands, both movers climb on and the ferry pulls away.

## What the player figures out

Momo, in blue overalls, pushes from either short end. Pip, in a red kerchief, works the brass turntables set into the floor. Put the front couch foot on a turntable and the back swings around it. Put the back foot there and the front swings instead. That choice gives us a whole game with one piece of furniture.

Show the shop, crooked loading route and ferry in one fixed overhead view. Keep the warm wood, teal water and market awnings from the visual reference. Rain falls on the dock and ferry. Keep the shop warm and dry, and keep the edges of the wet walkable floor visible. Show the couch's two feet and the pin that catches a foot. Convey weight through Momo leaning in, Pip planting both back paws, and the cushion landing a beat after the couch. It stays on for the entire job.

## First job

Coordinates start at the top left at (0,0). Each character occupies one cell. The couch occupies two. The ferry stays moored while playing.

```text
###########
#.........#
#.....P...#
#M[]o.....#
###..###.##
###...##.##
###.o...FF#
###.......#
###########
```

`#` blocks movement, `.` is clear floor, `M` and `P` are the movers, `[]` is the starting couch, `o` is a turntable, and `FF` is the painted couch outline on the ferry.

- Both movers walk one cell in the four cardinal directions. Switch instantly. The other mover stays put and occupies their square.
- Walking Momo into a short end pushes the couch one cell lengthwise if the leading cell is free. Momo steps into the vacated cell. A shove against the long side gives a brief lean and leaves the board state alone.
- When Pip stands beside an occupied turntable, show both quarter-turn destinations around its pin. A turn requires a free destination and a free diagonal corner swept by the moving end. Walls and either mover can block the turn. Highlight the obstruction when blocked. Pip stays on the same square.
- Touch or click clear floor to walk the selected mover there by a shortest free path. Walking to a cell never implicitly pushes. Tap a short-end push arrow or a turn preview to move the couch. Keyboard equivalents are arrows to walk or push, Space to switch, Q/E to turn, and Z to undo. Provide visible switch and undo buttons.
- One undo restores the entire state before the last successful command, including both movers and the selection. Treat one tap-to-walk as one command. Invalid commands leave history alone. Win when the couch covers both ferry cells.

### Verified solution for the implementer

1. Push east once. The leading foot catches the shop pin at (4,3).
2. Walk Pip to (5,3). Swing the west end south into (4,4).
3. Walk Momo to (4,2) and push south twice. The leading foot reaches the dock pin at (4,6).
4. Walk Pip down the east walkway to (4,7). Swing the north end east into (5,6).
5. Walk Momo around the left side to (3,6). Push east four times onto the ferry.

The two walking routes, collision clearances and final footprint were checked against this board. Keep the clearance cells (3,4) and (5,5) open when dressing the scene.

## Handoff for Medium or Sol

1. Build the first room as a standalone `moving-day.html`, following the arcade's single-page game pattern. Start with legible silhouettes, visible feet and a painted ferry target. Use the same movement rules for touch and keyboard. Keep logical moves discrete and animate between their endpoints.
2. Play the route above through both control schemes. Also try a broadside push, a turn with Momo in the sweep, undo immediately after a turn, and undo after a multi-cell walk. Check the board on a phone in portrait with both hands clear of the puzzle.
3. Playtest with fresh players. Prompt only “Get the couch onto the ferry.” Watch whether they can predict the second swing after seeing the first. If they understand the turn but spend most of the job ferrying the movers around, shorten the service walkway or improve tap-to-walk before adding another room.
4. Once playable, add its card to `index.html` and include the page and any new local assets in the versioned cache in `sw.js`. Both files already had local edits at design time. Merge with their current contents.

For the first build, budget for one room and solo switching. A second human controlling Pip is a natural follow-up if two people enjoy solving the prototype together. Test a second delivery with the same rules before investing in other furniture, multiplayer or more detailed art.
