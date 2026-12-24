# GULP! Build-ready spec

Folder `gulp/`, page `gulp.html`, global `GU`, card key `G`. Vanilla JavaScript, Canvas 2D, WebAudio. No build step, no libraries, no network.

**How to read this.** Parts 1-6 are the game. Part 7 is the contract between files. Part 8 is finished, tested code for every file without a DOM, plus the drawing of the 36 jelly friends: paste it as it is. Where words and Part 8 disagree, Part 8 wins.

---

## 1. The game

**Pitch.** A big wobbly jelly full of oranges lands on the table. Hungry guests pop up holding numbers. One swipe slices the jelly in two, and any piece that is exactly somebody's number gets slurped up by a long pink tongue. The trick everybody chases is the one slice that feeds two guests at once: the **DOUBLE**.

**Seven rules run everything**
1. **One swipe is one straight slice, right through one piece.**
2. **An exact piece is eaten by itself.** Nobody presses OK.
3. **The jelly shows its sides. The guests show totals.** Times tables are the only bridge.
4. **The guests' numbers always add up to the whole jelly**, so both halves of every slice matter.
5. **Slice what you know.** A guest will take one smaller bite, then waits for exactly the rest: 42 is 35 and 7.
6. **Pip undoes anything**, one slice per tap, free, for ever.
7. **A slice that feeds nobody shows its true totals**, and the child is already cutting again.

**Never add:** timers, lives, scores, stars out of three, coins, shops, streaks, "wrong" sounds, a sum with a box to fill in.

### Decisions where the judges disagreed or left a gap

Both picked *Gulp!*. So do I: it is the only concept where one finger stroke is a division, the leftover is the other half of a split product, and the reward lands in the same second.

| Question | Decision | Why |
|---|---|---|
| Knife or hand? | A finger that starts on a guest's **head** is his tongue. A finger that starts anywhere else, jelly included, is the knife. | One rule, nothing to mix up. |
| Where do loose pieces live? | **They stay where they were cut**, with a gap between them. No dragging, no parking shelf, no fusing. | A phone has no room for a shelf, cubes keep their size, and the child still sees 7 x 8 as 5 x 8 beside 2 x 8. |
| Undo: everything, or one piece? | **Tap Pip: the last slice heals**, and whoever ate from it hiccups it back. Tap again for the slice before. | Covers both requests with one control. |
| Shredding | One lick each, then he waits for an exact piece. | Eight strips of 9 no longer feed 27, 15 and 30. |
| When are totals shown? | Never while aiming. Always after a slice that feeds nobody. On a leftover only while that jelly is clear. | The child commits first, and a miss always tells the truth. |
| Hard facts were never really asked | **The Roll** (one guest, one chop, no spare half), plus made-to-measure tables whose only way in is the hard fact. | The most important graft. |
| Sock Duel | **Out.** | It is good strategy with no times tables in it. **Secret Jelly** is the two-player mode. |
| 36 jars | **36 jelly friends** you can count: 7 is seven rainbow stripes, 8 is eight tentacles. | It is a zoo, not a chart. |
| Dead ends (feeding somebody can spoil the rest) | None in the first 8 parties and none in made-to-measure tables. In the few that have one, the game notices and Pip fidgets. | A right fact should never feel like a broken game. |

---

## 2. The first three minutes

No menu and no words except "Gulp!" and "DOUBLE!". Times are targets, not measurements. "Phone" means the long side stands up; on a wide screen the same jelly lies down.

| Time | On the table | What happens |
|---|---|---|
| 0:00 | Cloth, sky, Pip the capybara sitting bottom left | "Gulp!" wobbles in the middle for 1 s while the first two heads load. |
| 0:01 | **1a.** Jelly 2 x 2. Waddles 2, Doodle 2 | It slides in and jiggles. After 2.5 s without a touch, a ghost hand swipes down through it, and again every 5 s. **Every possible slice is a DOUBLE.** First swipe, best trick, big burp, hats fly, the cloth is blown off. |
| 0:14 | **1b.** 3 across, 4 down. Squeak 4, Capy 8 | Two of the five slices work (4 and 8). The others give 3 and 9, or 6 and 6: nobody opens a mouth and both totals pop up. After the **first miss ever**, 1.6 s later, the ghost hand taps Pip. |
| 0:32 | **1c.** 4 across, 5 down. Coin Cat 5, Waddles 15 | Slicing down works: 5 and 15. |
| 0:50 | **1d.** The **same** jelly, the same two guests, now 8 and 12 | Slicing down gives 5s and does not work. Come in from the side: 2 x 4 = 8 and 3 x 4 = 12. Direction matters, learned by hand. |
| 1:12 | **The first Roll.** A long jelly 5 high slides out | One guest at a time shouts 10, 20, 15, 25, 30. One chop each, no clock. Then the Boss swallows the last ten strips by himself: 5, 10, 15 ... 50. |
| 1:50 | **1e.** 4 x 6. Squeak 4, Doodle 8, Biscuit 12 | First three guests. Six of the eight slices feed somebody and none of them is a dead end. |
| 2:20 | **1f.** 4 x 6. Momo and Capy both hold **=** | They want the same as each other. Halfway, either direction: 12 and 12. |
| 2:45 | End of the party | About eight small jelly friends have hatched. They dance along the table edge for 2.5 s (tap skips) and hop into the corner. |
| 2:55 | **2a.** The next jelly is already sliding in | It comes ready sliced: 25 and 5. Waddles wants 30. The ghost hand pulls his tongue to the 25. His plate says 5 and the 5 flies in. |

---

## 3. Mechanics

### 3.1 The table
- A jelly is `w` across by `h` down, 2 x 2 up to 10 x 10. Everything is whole cells. The wobble is paint.
- 1 to 4 guests. The wanted numbers add up to `w x h`.
- `GU.rules.newTable(spec, tall, who)` stands the long side up on upright screens and lays it down on wide ones. If the device turns during a table, keep the same `w` and `h` and only lay it out again.
- **"=" guests** (`spec.same`): plates show **=**. The number is fixed underneath. When the first one is fed, the other plates turn to that number.

### 3.2 The knife (`knife.js`)
| Moment | Rule |
|---|---|
| Down on the cloth | Nothing yet. The first piece the finger **enters** is the one being cut. Entering through top or bottom cuts down (`v`); through a side cuts across (`h`). |
| Down on jelly | After 12 px of movement the bigger direction decides. |
| Moving | The wire snaps to the nearest groove, right across that piece only. Sliding sideways moves it groove by groove, one tick per groove. Outside the piece the groove stops changing. |
| Ready | The wire turns from dotted to solid once the finger has travelled 35% of the piece along the cut, at least 28 px. |
| Lift | Solid: slice. Dotted: the jelly jiggles, nothing happens. |
| Cancel | Slide back the way you came until the wire is dotted, then lift. |
| Fast flick | Under 220 ms and 80% of the piece: use the middle between where it entered and where it left. |
| Touch and lift, under 12 px | A tap: the piece counts itself (3.6). |
| Piece one strip thick | It cannot be cut that way: no wire, it shivers. |

One finger at a time. Ignore a second finger. `pointercancel` cancels. For touch, ignore a finger that lands within 14 px of the left or right screen edge.

Expected accuracy from a simple finger model (4,000 flicks each, both ends off by the error shown): 33 px cubes, 10 px error: about 98% on the right groove. 37 px, 14 px error: 95%. 28 px, 14 px error: 86%. Slow aiming has no such error, because the wire is visible before the lift.

### 3.3 What is written on the jelly
"A x B" always means **A strips, each B long**. On screen use the real × sign.
- **Uncut:** `w` above, `h` to the left, outside the jelly. If it has been tapped, its total stands in the middle.
- **Aiming:** both halves show their size, `3 x 9 | 5 x 9`. Never a total.
- **A piece after a cut:** `5 x 9`. If it is `seen`, or the jelly look is `clear`, the total stands underneath, larger: `45`.
- **Size:** 34 px (tablet 44), total 44 px (tablet 60), white with a dark outline. Piece narrower than 90 px: 20 px and 28 px, and the text may hang over the outer edge but never over the wire. Piece lower than 64 px: one line, `5 x 9 = 45`, 24 px.

### 3.4 Eating
- The cut happens in the state at once. The animation never blocks the next slice.
- Each new piece goes to an unfed guest who wants exactly that total, smaller piece first, guests left to right.
- The tongue shoots out, sticks, and the strips go in **one by one in the direction of the cut**: a 3 x 9 piece counts 9, 18, 27 on the plate, one rising note each, a deeper bell on the 5th and 10th.
- Both halves eaten by one slice is a **DOUBLE**. It must look and sound at least three times bigger than one feed (6.4).

### 3.5 A slice that feeds nobody
Both pieces light up strip by strip and their totals pop out. Then one of two things:
- **`setup`**: the plate can still be finished perfectly. The guests lean in: "ooh!". Example: 24 and 32 for guests 9, 12, 15, 20.
- **`miss`**: it cannot. Tummies rumble and the heads tilt towards the pieces. That is all.

### 3.6 Tap to count
Tap any piece, any time. It counts itself strip by strip with a running total and shows its oranges. The next tap counts the other way: 9, 18, 27 and then 3, 6, 9 ... 27. It is free help. The only effect is that the next feed does not count as proof of knowing.

### 3.7 The tongue
- Finger down on an unfed guest's head, drag 12 px: the tongue follows. The tip is drawn 44 px above a finger, exactly on a mouse pointer.
- Lift with the tip on a piece, or within 28 px of one:

| Piece | Result |
|---|---|
| Smaller, first lick | He eats it. His plate shows the rest with a bite out of the rim. A chip `35 + 7` floats for 1.2 s. If another piece is now exactly right, it flies in too. |
| Smaller, second lick | He shakes his head and bounces his plate. He is waiting for exactly that. |
| Too big | He tugs, it stretches 18% towards him, the extra cubes glow, chip `27 + 3`, and the tongue snaps back. |
| No piece | It twangs back. |

- An equal piece cannot be lying there; it was already eaten.
- Tap an unfed guest: he hops and shouts his number. Tap a full one: a small burp.

### 3.8 Pip
Tap Pip: he bounces on the table, the last slice (or lick) heals, and whoever ate from it goes "hic!" and gives it back. Keep tapping and the jelly becomes whole. With nothing to undo he just bounces.

### 3.9 When a child is stuck
Counted from the last touch, while nothing is moving. Any feed resets it.

| When | What |
|---|---|
| 10 s still, or 2 misses in a row | `R.hint` says **undo** (dead end): Pip fidgets and the last guest who ate hiccups; tapping that guest also undoes until he is hungry again. `R.hint` says **cut**: the jelly counts itself in the useful direction, 9, 18, 27, 36 and on to the end. It does **not** stop on the answer. |
| 12 s more, or 4 misses | The ghost hand draws the slice, or taps Pip. |

Both set `dirty`, so the next feed is not taken as proof. For the counting hint set `p.dir = hint.axis` first, then call `R.count`. On a dead end `R.hint` never offers a lick, but the child may still use one. If the plate is a dead end, the fidget comes after 4 s. In the tongue lesson (2a) `R.hint` says **lick**: the ghost hand pulls the tongue, first time after 1.2 s.

### 3.10 The end of a table

| Burp | When | Show |
|---|---|---|
| 1 | Somebody needed a lick | Everyone else burps, the lickers hum along. |
| 2 | One bite each, Pip helped | The whole choir burps a chord. Hats fly off. |
| 3 | One bite each, Pip not needed | Choir, hats, **and the tablecloth is blown away**, showing the next colour. The new cloth stays. |

One bite each is always the fewest slices, so there is nothing to count or explain. The next jelly slides in while they are still burping. After burp 1 or 2 a round arrow sits at the bottom centre until the first slice of the next jelly, at most 8 s: tap it to play the last jelly again. A replay does not move the campaign and changes no strengths. Tables only; a Roll already brings its slips back.

### 3.11 The Roll
- A long jelly `S` high slides out of a wooden box on the right. The box starts right after the **tenth** strip, so exactly ten are ever in view (on an upright phone only a sliver of the box shows). Only downward chops count.
- One guest is up, the next waits behind, smaller, number visible. The left end is the piece. A new chop is accepted 250 ms after the last.
- 8 guests (5 in the first Roll). No clock: it moves when the child moves.

| Chop for 56 on a roll of 8s | Result |
|---|---|
| 7 strips | Clean. 8, 16 ... 56, gulp, next guest. The band gains a player after every second clean chop. |
| 6 strips | He eats 48. Chip `48 + 8`, the plate says 8, his mouth stays open. One more strip: 56. |
| 8 strips | He stuffs it all in, one strip pokes out and slides back onto the roll. Chip `56 + 8`. He is full. |

- After a slip the same number comes back two guests later, once, for at most 2 extra guests.
- **Finale:** the Boss swallows all ten strips in view by himself, and the whole table is sung: 8, 16, 24 ... 80.
- Tap the roll, or wait 10 s, or slip twice on one guest: it counts from the left end across all ten strips. 12 s more: the ghost hand chops.
- Burp: 3 if every guest was fed clean, 2 for at least half, otherwise 1.

### 3.12 A party
Two tables, a Roll, two tables, a big table: 6 courses, target 4 to 5 minutes. Stopping is safe after any jelly. At the end the friends that grew dance for 2.5 s, then the next jelly is there. When the place changes, the backdrop cross-fades over 1.2 s.

### 3.13 Secret Jelly
Opens after the first party, from the silver dome on the friends screen. For two people and one device.
1. A 5 x 6 jelly with a round knob (44 px) on its corner, in the middle. Drag the knob: 2-9 across, 2-10 down. The knob hides once there is a slice.
2. Slice it freely, 3 slices at most. Totals always show. For each piece a guest pops up holding it; the layout changes with the number of guests, so ease it over 200 ms.
3. Tap the big dome, bottom centre, 84 px. It is asleep until there is a slice. It drops, the pieces melt together, the guests swap places. Now hand it over.
4. Tap the dome: it lifts and it is a normal table. It can always be finished, because somebody just cut it.
5. After the burp the dome returns and the other player makes one.

It never changes what the game believes a child knows.

### 3.14 Jelly friends
36 friends, one per fact from 2 x 2 to 9 x 9; 3 x 7 and 7 x 3 share one. Every number is a part you can count:

| 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | same twice |
|---|---|---|---|---|---|---|---|---|
| two feelers | three eyes | four feet | five-point star | six freckles | seven rainbow stripes | eight tentacles | nine petals | a crown |

So 7 x 8 is always the rainbow octopus and always 56. A friend hatches the first time its shape is eaten and grows with the fact (sizes .72, .82, .92, 1). Stage 4 also sparkles. It never shrinks. The friends screen shows all 36 on shelves, unmet ones as faint shapes. Tap one: it hops, its jelly counts itself below, then `7 x 8 = 56`. Tap again: `8 x 7 = 56`. A grown-up can read the whole year on this screen. There are no numbers on it until you tap.

### 3.15 Controls

| Action | Finger or mouse | Keyboard |
|---|---|---|
| Slice | Swipe across the jelly | Left/Right place a downward wire, Up/Down an across wire, starting at the first groove. Space or Enter slices, Esc puts the wire away |
| Choose a piece | Just swipe that piece | Tab, Shift+Tab |
| Count a piece | Tap it | C |
| One lick | Pull a head's tongue to a piece | 1-4: that guest licks the chosen piece |
| Undo | Tap Pip | Backspace or Z |
| Chop on a Roll | Swipe down | 1-9 or Left/Right, then Space |
| Again | Round arrow | R |
| Friends, sound, home | Corner buttons | F, M, H |

The chosen piece gets a white rim only after a key has been used.

### 3.16 Edge cases
- Two guests want the same number: the left one eats first. One guest and two equal pieces: he eats one, the other stays.
- A slice on a piece that has just been eaten: the piece is gone from the state, so the finger passes over cloth.
- Tapping Pip after the last bite of a table: he only bounces. The round arrow is the way back.
- Leaving the page mid-jelly: the same jelly comes back whole.
- A head image is not loaded yet: draw a plain round face in that guest's colour, swap when ready.
- Reduced motion: no slow motion, no shaking, wobble at 40%, the cloth fades instead of flying.

---

## 4. The math

### 4.1 What it teaches
Multiplication and division within 100 as arrays and area; finding the missing factor; 3 x 7 = 7 x 3; splitting a product into two easier ones; sharing equally (= guests); all facts from 2 x 2 to 9 x 9 from memory. Adding and subtracting within 100 come along, because the numbers must add up to the jelly.

### 4.2 Why knowing facts wins
On the 49 hand-made tables with a first slice to choose, on average about 22% of the possible first slices keep a perfect table. A child who sees 27 as 3 nines makes one cut. A child who does not can count oranges, try and look, or lick, and still finishes.

### 4.3 Facts and places

| Place | Facts that open there |
|---|---|
| Orange Grove, parties 1-4 | 2s and 5s, 3x3, 3x4, 4x4 (18) |
| Duck Pond, 5-8 | 3s and 4s up to 9, 6x6 (9) |
| Moonlight Picnic, 9-12 | 6x7, 6x8, 6x9, 7x7, 7x8, 7x9, 8x8, 8x9, 9x9 (9) |
| After that | All 36, places take turns |

### 4.4 What counts as knowing
- **Proof** is a feed with no miss, no counting, no hint and no undo since the last feed. If both halves are eaten, only the **smaller half** is proved: the other may be a free leftover. Strips of 1 or 10 prove nothing.
- Strength 0-4. First sight proof gives 2, then one step per party at most.
- **Tables lift a fact to 3. Only a clean chop on a Roll, on a later day than it reached 3, lifts it to 4.**
- A slip on a Roll takes one step down and brings the fact straight back. **Nothing on a table ever takes a fact down.**
- A fact comes back 1, 2, 4 or 10 parties after strength 1, 2, 3 or 4. The clock is parties played, not days, so a month away costs nothing.

### 4.5 The jelly clouds as the fact gets strong
| Weakest fact on the table's best path | Look |
|---|---|
| 0-1 | **clear**: an orange in every cube, thick line after 5 |
| 2 | **edge**: oranges only in the first row and column |
| 3-4 | **cloudy**: no cubes, no lines, just the side numbers |

Always clear in parties 1-2, never cloudy in 3-4. On a Roll the look changes per guest, fading over 250 ms. A tap or a hint clears that piece.

### 4.6 Tables made for this child
- The fifth course of parties 2-12, and every table but the last of each endless party, is built for the fact this child needs most.
- `GU.solve.make` looks at every jelly up to 10 x 10 and keeps only **fair** tables (whatever order the child feeds people in, it never ends in a dead end) **where the only way in is that fact**. All 36 facts have at least one.
- For 7 x 8 it deals, for example, 8 x 9 with 6, 10, 56: neither 6 nor 10 comes off a side of 8 or 9, so 56 = 7 x 8 must go first, and what stays is 2 x 8, which gives 6 and 10.
- Guests: 2, 3 or 4. Two big burps (3) in a row add one; a table with 3 misses removes one.
- **Pace.** If fewer than 60% of the Grove's or the Pond's own facts are at 2 when it ends, the child gets up to 3 practice parties there first. A child already on four guests with that 60% skips one party in each.
- Making a table took under 10 ms on this Mac. Do it while the guests are burping.

A model season (invented children with a chance of knowing each fact that rises with use; it shows the machine works, not what real children do): the campaign lasts 10-13 parties, every fact reaches 3 after 14-20 parties and 4 after 22-30, and in the first 20 parties even the least-asked fact comes up about 4 times (middle result of 20 runs for a strong, a middling and a shaky child).

### 4.7 What each mistake shows

| The child | Sees | The true thing |
|---|---|---|
| Cuts 35 and 21 for guests 42 and 14 | 7, 14, 21, 28, 35 and 7, 14, 21 count up, no mouth opens | 5 sevens is 35. One more seven is 42 |
| Believes 9 x 7 is 69 | From ten 7s only a whole strip comes away, and 63 stays | 70 - 7, not 70 - 1 |
| Cuts sixes to find 16 | 12 and 18, never 16 | 16 is not in the 6s. Try the other side |
| Takes the tempting 12 first on 6 x 8 | He eats it, then Pip fidgets | 12 was right. It just has to wait |
| Offers 30 to the guest who wants 27 | Three cubes glow, `27 + 3` | 3 too many |
| Chops 48 for 56 | `48 + 8`, mouth still open | One more 8 |
| Chops 64 for 56 | One strip slides back out, `56 + 8` | One 8 too many |

### 4.8 Worked examples (all run through the code in Part 8)
1. **Basic, 12b.** 8 across, 9 down, guests 27, 15, 30. Slice down after 3: 3 x 9 = 27, eaten. 5 x 9 = 45 stays. Slice across after 3: 3 x 5 = 15 and 6 x 5 = 30, DOUBLE.
2. **Not knowing is a way through.** 7 across, 8 down, guests 42 and 14. Across after 5: 35 and 21, a miss. Pull the 42 guest's tongue to the 35: his plate says 7. One strip off the 21: 7 and 14, DOUBLE. He hums at the end, because he needed two bites. 42 = 5 x 7 + 1 x 7.
3. **Tempting, 10c.** 6 across, 8 down, guests 12, 16, 20. Two rows of 6 is 12, eaten, but 6 x 6 is left and neither 16 nor 20 is in the 6s. Tap Pip. Two columns of 8 is 16; 4 x 8 stays; three rows of 4 is 12 and five rows is 20, DOUBLE.
4. **Set-up, 11d.** 7 across, 8 down, guests 9, 12, 15, 20. Nobody is in the 7s or 8s. Down after 3: 24 and 32, "ooh!". Then 3 x 8 gives 9 and 15, DOUBLE, and 4 x 8 gives 12 and 20, DOUBLE.
5. **Nines, 9a.** 7 across, 10 down, guests 7 and 63. One strip off ten 7s: 7 and 63.
6. **Fair shares, 3b.** 5 across, 6 down, three = guests. Two rows, two rows, two rows: 10 each.
7. **The hardest fact, 12a.** 9 across, 10 down, guests 4, 5, 81. One row off: 9 and 9 x 9 = 81. The row of 9 gives 4 and 5, DOUBLE.

---

## 5. The campaign
The data is in `levels.js` (Part 8): 12 parties, 50 hand-made tables, 12 Rolls and 11 made-to-measure slots, then endless. All are checked by the test: right number of guests, solvable in one bite each, ending in a DOUBLE.

| Party | New | Big table |
|---|---|---|
| 1 | Slice, direction, Roll, = | 4 x 6: = = |
| 2 | One lick | 5 x 6: 4, 10, 16 |
| 3 | Three = guests, twins (6 and 6) | 5 x 8: 10, 12, 18 |
| 4 | 4 x 9 and 6 x 7 | 5 x 9: 8, 12, 25 |
| 5 | **Duck Pond.** Ten strips take away one. Jelly may cloud from here | 5 x 8: 4, 12, 24 |
| 6 | Four guests | 7 x 8: 6, 9, 16, 25 |
| 7 | Bigger = guests (28 and 28) | 8 x 8: 6, 9, 24, 25 |
| 8 | Jellies of 60 and more, 6 x 6 | 7 x 9: 12, 15, 36 |
| 9 | **Moonlight.** 9s from 10s, big numbers first | 9 x 9: 6, 12, 63 |
| 10 | The first tempting dead end | 9 x 9: 12, 15, 54 |
| 11 | A slice that feeds nobody and is right | 7 x 8: 9, 12, 15, 20 |
| 12 | 81 | 9 x 10: 12, 14, 28, 36 |

---

## 6. Look, sound and time

### 6.1 Sizes
`GU.layout(W, H, safe, o)` gives every position. Cubes below come from running it.

| | Phone 390 x 844, installed | Tablet 1180 x 820 |
|---|---|---|
| Heads (image square) | 169 px for 2 guests, 138 for 3, 103 for 4 | 164 px |
| Table edge, from the top | 182 / 166 / 148 | 157 |
| Plates | 101 x 44, 83 x 44, 64 x 44 | 98 x 54 |
| 7 x 8 jelly | 43 px cubes, 301 x 344 | 73 px cubes, 584 x 511 |
| 8 x 9 jelly | 37 px cubes, 296 x 333 | 64 px cubes, 576 x 512 |
| 9 x 10 jelly | 33 px cubes, 297 x 330 | 57 px cubes, 570 x 513 |
| Roll of 8s, ten strips | 33 px cubes, 330 x 264 | 64 px cubes, 640 x 512 |
| Pip, bottom left | 84 px high | 120 px |
| Friends button, bottom right | 56 px | 72 px |
| Home, sound, top corners | 44 px | 44 px |

Smallest cubes anywhere in the campaign: 33 px in Safari on a 390 px phone, 26 px on an iPhone SE with Safari's bars (the 3 x 10 table), 30 px on a small phone on its side, 43 px on an old iPad. On a phone on its side the guests sit left and right of the jelly (`L.edge` is null and a head is the image above its plate) and Pip is 48 px. There the friends button moves to the top, left of the sound button, 44 px, so it never covers a plate.

Friends screen: 6 columns on upright screens (62 x 69 px per friend on a phone), 9 on wide ones (130 px). Panel below, 210 px high on a phone, 190 on a tablet, with the dome at its right end (84 px).

### 6.2 Colours

| | Sky | Cloth | Jelly top, bottom, rim, outline |
|---|---|---|---|
| Orange Grove | `#8fd6f2` to `#d9f3e0` | `#fff7e6`, `#f6c9c9` | `#ff9cc0` `#ff5f96` `#c93a70` `#5a1f3a` |
| Duck Pond | `#9fe3ee` to `#e6f7d8` | `#f3fbe4`, `#bfe3c8` | `#d3f58a` `#8fd444` `#4f9a2c` `#24511b` |
| Moonlight | `#2b2560` to `#6a5bb8`, stars | `#efe9ff`, `#c9bdf2` | `#aebfff` `#6d7df0` `#4350b8` `#2b2560` |

- After each big burp the check colour (42% opacity over the pale one) moves on: `#f6c9c9` `#ffd9a0` `#bfe3c8` `#b9dcf5` `#d9c8f5` `#ffc7dd`. Checks 44 px, tablet 56.
- Oranges `#ff9d2e`, shine `#ffd28a`, radius .22 of a cube. Plates `#fffdf4`, line `#5a3a22`. Tongue `#ff7d8f`. Mouth `#6b1730`. DOUBLE! `#ffe067`, 64 px on phones, 110 on tablets, outline 14 px.
- Font: `900 ui-rounded, "Trebuchet MS", system-ui, sans-serif`.
- Jelly: rounded corners min(16, .38 cube), rim .2 cube below, 3 px outline, pale square in each cube, white shine top left. Cloudy: no cubes, 33% white veil and a few soft swirls.

### 6.3 Cast
All existing art. Guests are `assets/snack-rally/racers/<name>.png`, drawn as a square of side `s x z` with its 53% line on the table edge; the table hides the kart. Numbers are fractions of the image, read off a 10% grid. Fine-tune by eye.

| Name | Centre x | Mouth x, y | Hat x, y | z | Burp note |
|---|---|---|---|---|---|
| capy | .60 | .68, .41 | .60, .05 | 1 | C3 131 Hz |
| waddles | .48 | .575, .40 | .48, .07 | 1 | C4 262 |
| doodle | .47 | .52, .33 | .49, .04 | 1 | C5 523 |
| coincat | .50 | .545, .425 | .49, .11 | 1 | G4 392 |
| sparkle | .55 | .62, .47 | .47, .13 | 1 | E5 659 |
| squeak | .47 | .47, .46 | .52, .17 | 1 | **C2 65**, the tiny mouse burps lowest |
| biscuit | .54 | .64, .435 | .53, .06 | 1 | G3 196 |
| momo | .50 | .45, .37 | .50, .10 | 1 | E3 165 |
| dash | .53 | .605, .385 | .50, .07 | 1 | E4 330 |
| boss | .55 | .63, .335 | none, he has a crown | 1.22 | G2 98 |

- **Mouth:** an ellipse drawn over the painted one, .165 s by .16 s when wide open, tongue inside. The head stretches 10% taller. Clip at the table edge.
- **Hats:** paper cones, base .22 s, purple `#7c6cf0`, yellow bobble.
- **Pip:** `assets/moving-day/pip.png` (198 x 256).
- **Backdrops:** Grove: two `orange-squad/prop-orange-tree.png` and a hill. Pond: `landmarks/snack-palace.png` small and far, water and reeds in code. Moonlight: two `orange-squad/prop-lantern.png` and stars.
- **Friends:** `buddies.js`, Part 8.

### 6.4 Time, in ms after the finger lifts

| Event | Timeline |
|---|---|
| Any slice | 0 shlup, halves spring apart; 40 mouth opens |
| One feed | 120 tongue out, 260 first strip, then each strip `clamp(420 / strips, 55, 90)`, gulp 160. 3 strips: 690. 9 strips: 915 |
| **DOUBLE** | 0-160 freeze, then .35 speed until 300. 120 the word pops, stays 900. Both tongues at 300, two notes per strip a third apart, both gulps land together. Table jumps 14 px, both hats jump |
| Miss, setup | 160 both pieces count at 60 per strip, totals pop. Rumble or "ooh" at 400 |
| Lick | As one feed, then the bitten plate and the chip |
| Refused | 260 tug, 140 snap back, glow and chip 900 |
| Pip | 240 jump, thump, 250 hiccup, 200 heal. 480 in all |
| Burp 1 / 2 / 3 | 800 / 1100 / 1600. Next jelly starts sliding at 700 / 900 / 1000 and can be cut 350 later |
| New table | Jelly in from the right over 450 with a wobble, guests pop up 80 apart |
| Chop | 200 fly, 45-80 per strip, roll moves up 260, next guest 220 |
| Finale | 75 per strip, 10 strips, then the burp |
| Friend grew | From 300: hops from the plate to the corner in 600. Two at once at most, the rest wait on the shelf |

**Wobble.** A grid of (w+1) x (h+1) points per piece. Per point, at 120 steps a second: acceleration = -90 x own offset - 6 x piece speed + 260 x sum(neighbour - self); speed x .965. The piece itself: spring 220, damping 18. A finger pushes with 240 px/s, falling off over one cube. A cut gives the new edges 120 px/s apart. No point moves more than .35 of a cube, so rows can always be counted. **New pieces inherit position and speed of every point**, or the cut will pop.

### 6.5 Sound
WebAudio only. Unlock on the first touch. Master at .8 through a compressor.

| Name | Recipe |
|---|---|
| tick | 8 ms noise and a 1 kHz sine, pitch up one scale step per groove |
| slice | noise swept 3 kHz to 500 Hz in 90 ms, sine 320 to 140 Hz in 140 ms, wet |
| strip (i) | triangle, C major pentatonic from C4, step i; bell an octave lower on 5 and 10 |
| gulp | sine 220 to 90 Hz, 120 ms, with a click |
| double | both strip tunes a third apart, then a C major hit |
| rumble / ooh | 70 Hz wobble, 350 ms, quiet / two sines gliding up a fourth |
| thwip, hic, thump | saw 200 to 900 Hz in 80 ms / sine 400 to 700 in 60 ms / 60 Hz drum |
| burp (who, size) | saw at the guest's note, dropping 15%, band-pass 500 Hz wobbling at 9 Hz, .7 s. A chord, because all the notes are C, E and G. Round and silly, never wet |
| hum | sine at the note, .8 s |
| band (0-4) | 2-bar loop at 100 beats a minute: bass, pluck, shaker, tune. It gains a player with every burp 2 or 3 and every second clean chop, up to 4, and loses none until the next party |

---

## 7. Files and contracts

### 7.1 Files
Load in this order. The first seven must run in Node and never touch `window`, time or `Math.random`.

| File | Job | State |
|---|---|---|
| `gulp.html` | Page shell, as `snack-fort.html`: `#gu-stage` with `#gu-canvas` and `#gu-ui` | write |
| `gulp/core.js` `solve.js` `rules.js` `learn.js` `levels.js` `layout.js` `knife.js` | Rules, facts, campaign, positions, finger | **done, Part 8** |
| `gulp/buddies.js` | The 36 friends | **done, Part 8** |
| `gulp/jelly.js` | Wobble, slabs, wire, labels on jelly | write |
| `gulp/guests.js` | Heads, mouths, plates, tongues, hats, chips | write |
| `gulp/scene.js` | Backdrop, cloth, Pip, words, ghost hand, sparkles, shaking | write |
| `gulp/audio.js` | All sound | write |
| `gulp/show.js` | Turns event lists into timed calls (6.4) | write |
| `gulp/input.js` | Pointer and keys into intents | write |
| `gulp/ui.js`, `ui.css` | Corner buttons, friends screen, Secret Jelly maker | write |
| `gulp/game.js` | The loop, the only file that changes state | write |
| `gulp/dev/test.js` | Node tests | **done, Part 8** |
| `gulp/dev/stage.html` | Every pose on one page, with buttons for each event | write first |

### 7.2 Rules for everyone
- **Only `game.js` calls `GU.rules`, `GU.learn` or writes the save.** Everyone else reads.
- State changes at once and returns events. Animation plays events. A dropped frame can never change a result.
- Finger and drawing use the same box: `L.rect(piece)`.
- All times in ms, all positions in CSS px, canvas scaled by `min(devicePixelRatio, 2)`.

### 7.3 State
```
table  { kind:'table', id, w, h, look, demo, secret, done, dirty, misses, missRun, undos,
         pieces:[{ id, x, y, w, h, dir:'v'|'h', seen, d, gx, gy }],     // cells; dir = how its strips run
         guests:[{ id, who, n, want, bites, fed, same }], hist:[json] }
roll   { kind:'roll', S, asks:[{ who, k, n, left, bites, missed, again }], i, first, clean, dirty, done }
secret { kind:'secret', w, h, pieces, guests:[], hist }
```
`look` is set by `game.js` from `GU.nextCourse(sv).look`.

### 7.4 Events (from `GU.rules`)

| Event | Fields | From |
|---|---|---|
| `cut` | piece, axis, k, a, b (new ids) | cut, carve |
| `eat` | guest, piece, strips, len, total, fact | cut, lick |
| `double` | guests [2] | cut |
| `miss`, `setup` | pieces [2] | cut |
| `proof` | fact, roll | cut, chop. Not shown |
| `slip` | fact | chop. Not shown |
| `nibble` | guest, piece, strips, len, total, left, fact | lick |
| `refuse` | why 'big' or 'waits', guest, piece, extra | lick |
| `undo` | hic [guest ids] | undo |
| `bounce` | | undo with nothing to undo |
| `count` | piece, strips, len, total, axis | count, countRoll |
| `chop` | ask, strips, len, total, res 'clean', 'finish', 'short' or 'long', left, extra, fact | chop |
| `feast` | strips 10, len, total | last chop |
| `done` | burp 1-3, hum [ids] | cut, lick, chop |

### 7.5 Modules to write

```
GU.jelly   set(state, L, look)              build slabs, slide in from the right
           sync(state)                      after an undo: missing pieces weld from the slabs that overlap them,
                                            or pop out of the mouth given by GU.guests.mouth(i)
           cut(ev)                          split a slab, points inherited
           eat(id, {strips, axis, x, y, ms, from, onStrip(i), onEnd})   strips fly to (x, y), i from 1
           count(id, axis, ms, onStrip(i))  light strips with a running total
           wire(w | null)                   {piece, axis, k, n, armed} from GU.knife: dent, wire, two labels
           look(name)  lean(id, x, y, amount)  glow(id, cubes)  shiver(id)  poke(x, y, fx, fy)
           roll(advance, giveBack)          move the roll along out of its box; giveBack strips slide on again
           select(id | null)  step(dt)  draw(g)
GU.guests  set(list, L)                     list of {who, n, same}
           next(ask, after)                 the Roll: the small one moves up, `after` appears behind (or null)
           plate(i, text, bitten)  chip(i, a, b)  open(i, 0..1)  eat(i)  mouth(i) -> {x, y}
           face(i, 'idle'|'look'|'ooh'|'no'|'lick'|'hic'|'full')  tongue(i, x, y) / tongue(i, null)
           hats('on'|'jump'|'fly')  at(x, y) -> i or -1 (heads only, above the edge)  plateAt(x, y) -> i or -1
           step(dt)  drawHeads(g)  drawPlates(g)  drawTongues(g)
GU.scene   place(0|1|2, ms)  cloth(i, 'fly'|'fade')  pip('idle'|'bounce'|'fidget'|'dance')  hitPip(x, y) -> bool
           word(text)  hand(null | {tap:[x,y]} | {path:[[x,y],...]})  shake(px)  slow(factor, ms)
           hop(fact, stage, x, y)  dance([facts])  dome('up'|'down')  step(dt)  back(g)  table(g)  front(g)
GU.audio   unlock()  mute(bool)  play(name, {i, who, size, delay})  band(0..4)
GU.show    play(events, state, L) -> ms until the next course may slide in    at(ms, fn)    clear()    step(dt)
GU.input   start(canvas, onIntent)   use(state, L)      the boxes to hit come from L.rect and GU.guests.at
GU.ui      start(root, onIntent)   friends(sv | null)   again(bool)   maker(state | null)   mute(bool)
GU.game    start()   act(intent)   for tests: GU.game.sv, GU.game.X (current state), GU.game.L
```
Intents: `{t:'aim', wire}` `{t:'cut', piece, axis, k}` `{t:'tap', piece}` `{t:'tongue', guest, x, y}` `{t:'lick', guest, piece|null}` `{t:'guest', guest}` `{t:'pip'}` `{t:'again'}` `{t:'friends', open}` `{t:'maker', open}` `{t:'size', w, h}` `{t:'serve'}` `{t:'lift'}` `{t:'mute'}` `{t:'home'}`.

**Hit order:** corner buttons (DOM), Pip, a **head** (tongue), everything else is the knife. A **plate** answers a tap (he shouts his number), but a drag that starts on a plate is the knife. On tablets the jelly sits close under the plates.

**The knife's boxes:** `state.pieces.map(p => ({id: p.id, w: p.w, h: p.h, r: L.rect(p)}))`. For the Roll one box, `{id: 0, w: 10, h: S, r: {x: L.jelly.x, y: L.jelly.y, w: W - L.jelly.x, h: S * L.cell}}`, and `only = 'v'`.

**Draw order:** scene.back, heads, scene.table (cloth and edge), jelly, plates, tongues and flying strips, scene.front.

### 7.6 `game.js` in outline
```
sv = GU.load(localStorage[GU.SAVE]) || GU.fresh(Date.now())
course():  c = GU.nextCourse(sv); tall = GU.tall(W, H)
           X = c.kind === 'roll' ? R.newRoll(c.spec.S, c.spec.ks, c.spec.who) : R.newTable(c.spec, tall, c.spec.who); X.look = c.look
act(cut):  ev = X.kind === 'roll' ? R.chop(X, k) : X.kind === 'secret' ? R.carve(X, piece, axis, k) : R.cut(X, piece, axis, k)
           grew = X.secret || X.kind === 'secret' || replay ? [] : GU.learn.apply(sv, ev, today); save(); free = GU.show.play(ev, X, L)
           on 'done': if not secret and not replay: GU.courseDone(sv, X, burp) -> true at the end of a party
                      GU.show.at(free, course)
today = local day number: Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5)
```
Roll look per guest: `GU.learn.rollLook(sv, ask.k, X.S)`. A replay (`again`) uses the kept spec and never touches the save.

**iPhone and iPad:** `touch-action: none` on the stage; `touchstart` and `gesturestart` with `{passive: false}` and `preventDefault()`, or Safari's back swipe and zoom steal the knife. Use `getCoalescedEvents()` where it exists. Re-layout on `resize` and `orientationchange`. Stop loop and sound on `visibilitychange`.

**Budget:** at most 4 slabs, 121 points each; 4 ms of script per frame on an iPad from 2018. Skip frames when nothing moves and no finger is down.

### 7.7 Arcade page and offline list (last step)
Another job is editing files in this repository now. Merge into what is there then.
- `index.html`: a card with `data-key="g"`, number `G`, genre "Slice puzzle", title "Gulp!", text "Slice the giant jelly so every hungry guest gets exactly their number. Can one swipe feed two?". Add `G` to the keyboard line and one to the number of worlds. Card picture: save one frame of `dev/stage.html` (Waddles, mouth wide open over a jelly) as `assets/gulp/card.png`, 512 px.
- `sw.js`: add `./gulp.html`, every file in `gulp/` except `dev/`, and the card. The racers, `pip.png`, `snack-palace.png`, the orange tree and the lantern are already listed. Raise the cache number.

### 7.8 Who builds what
Five lanes can start on day one, because Part 8 already gives real states and events.
1. **Jelly:** `jelly.js`, `dev/stage.html`.
2. **Guests and scene:** `guests.js`, `scene.js`.
3. **Sound:** `audio.js`.
4. **Hands and flow:** `input.js`, `show.js`, `game.js`.
5. **Screens:** `gulp.html`, `ui.js`, `ui.css`, friends, Secret Jelly.

---

## 8. Finished code

Tested in Node 22. Paste as it is.

### `gulp/core.js`
```js
// core.js: namespace, constants, seeded random, save. No DOM.
(function () {
  const GU = globalThis.GU = globalThis.GU || {};
  GU.WHO = ['capy', 'waddles', 'doodle', 'coincat', 'sparkle', 'squeak', 'biscuit', 'momo', 'dash', 'boss'];
  GU.SAVE = 'gulp.v1';
  // small seeded generator: same seed, same table, so a reload brings the same jelly back
  GU.rng = seed => { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  GU.pick = (a, r) => a[Math.floor(r() * a.length)];
  GU.fact = (a, b) => (a < 2 || b < 2 || a > 9 || b > 9) ? null : Math.min(a, b) + 'x' + Math.max(a, b);
  // n = parties played (the clock for bringing facts back), party = place in the campaign, extra = practice parties before a new place
  GU.fresh = seed => ({ v: 1, seed: seed >>> 0, n: 0, party: 0, course: 0, extra: 0, ease: 0, run: 0, lastS: 0, asked: [], facts: {}, taught: {}, mute: false, secret: null });
  GU.load = txt => { try { const s = JSON.parse(txt); if (!s || s.v !== 1 || !(s.party >= 0) || !(s.course >= 0) || !(s.n >= 0) || typeof s.facts !== 'object' || !s.facts) return null; return Object.assign(GU.fresh(s.seed || 1), s); } catch (e) { return null; } };
})();
```

### `gulp/solve.js`
```js
// solve.js: what a table allows. No DOM.
(function () {
  const GU = globalThis.GU, S = GU.solve = {}, memo = new Map();
  const sum = o => o.reduce((s, x) => s + x, 0);
  const without = (o, x) => { const i = o.indexOf(x); return i < 0 ? null : o.slice(0, i).concat(o.slice(i + 1)); };
  // every way to take some wants that add up to t: [[taken, left], ...]
  function picks(o, t) {
    const out = [], seen = new Set();
    for (let m = 1; m < (1 << o.length); m++) {
      const L = [], R = []; o.forEach((x, i) => ((m >> i) & 1 ? L : R).push(x));
      if (sum(L) !== t) continue;
      const k = [...L].sort((x, y) => x - y).join(); if (!seen.has(k)) { seen.add(k); out.push([L, R]); }
    }
    return out;
  }
  // can one w x h piece be sliced into exactly one piece per want?
  S.can = (w, h, o) => {
    if (sum(o) !== w * h) return false; if (o.length === 1) return true;
    const a = Math.min(w, h), b = Math.max(w, h), key = a + 'x' + b + ':' + [...o].sort((x, y) => x - y);
    if (memo.has(key)) return memo.get(key);
    let r = false;
    for (const [n, l] of [[a, b], [b, a]]) for (let i = 1; i < n && !r; i++) for (const [L, R] of picks(o, i * l))
      if (R.length && S.can(i, l, L) && S.can(n - i, l, R)) { r = true; break; }
    memo.set(key, r); return r;
  };
  // can the pieces on the plate still feed every want in one bite each?
  S.ok = (ps, o) => !ps.length ? !o.length : picks(o, ps[0].w * ps[0].h).some(([L, R]) => S.can(ps[0].w, ps[0].h, L) && S.ok(ps.slice(1), R));
  // every possible cut: {id, axis, k, n, len, fed:[[strips,len]], good, rest, left}. good = the plate can still be finished
  S.cuts = (ps, o) => {
    const out = [];
    for (const p of ps) for (const axis of ['v', 'h']) {
      const n = axis === 'v' ? p.w : p.h, len = axis === 'v' ? p.h : p.w;
      for (let k = 1; k < n; k++) {
        let left = o, rest = ps.filter(q => q !== p); const fed = [];
        for (const s of [k, n - k]) { const q = without(left, s * len); if (q) { left = q; fed.push([s, len]); } else rest = rest.concat(axis === 'v' ? { w: s, h: len } : { w: len, h: s }); }
        out.push({ id: p.id, axis, k, n, len, fed, good: S.ok(rest, left), rest, left });
      }
    }
    return out;
  };
  // the cut a good player makes next, or null when the plate is a dead end
  S.best = (ps, o) => S.cuts(ps, o).filter(c => c.good).sort((x, y) => y.fed.length - x.fed.length || Math.min(x.k, x.n - x.k) - Math.min(y.k, y.n - y.k))[0] || null;
  // fair: whatever order the child feeds people in, it never ends in a dead end
  S.fair = (ps, o) => S.cuts(ps, o).every(c => !c.fed.length || (c.good && S.fair(c.rest, c.left)));
  // the fact a feeding cut proves is its SMALLER half; the other half may be a free leftover
  S.proves = fed => { if (!fed.length) return null; const f = [...fed].sort((x, y) => x[0] - y[0])[0]; return GU.fact(f[0], f[1]); };
  S.study = (w, h, o) => {
    const c = S.cuts([{ id: 0, w, h }], o), feed = c.filter(x => x.fed.length), good = feed.filter(x => x.good);
    return { ok: S.can(w, h, o), cuts: c.length, good: c.filter(x => x.good).length, feeds: feed.length, traps: feed.length - good.length, asks: [...new Set(good.map(x => S.proves(x.fed)))] };
  };
  // all fair tables whose ONLY way in is fact a x b
  S.tables = (a, b, guests, cap) => {
    const out = [], seen = new Set(), f = GU.fact(a, b);
    for (const [p, q] of [[a, b], [b, a]]) for (let N = p + 1; N <= 10; N++) {
      if (N * q > cap) break;
      const rest = (N - p) * q, sets = [];
      if (guests === 2) sets.push([rest]);
      if (guests === 3) for (let x = 4; x <= rest / 2; x++) sets.push([x, rest - x]);
      if (guests === 4) for (let x = 4; x <= rest / 3; x++) for (let y = x; y <= (rest - x) / 2; y++) sets.push([x, y, rest - x - y]);
      for (const s of sets) {
        const o = [p * q, ...s].sort((x, y) => x - y), key = Math.min(N, q) + 'x' + Math.max(N, q) + ':' + o;
        if (o[0] < 4 || seen.has(key)) continue; seen.add(key);
        if (!S.can(N, q, o)) continue;
        const t = S.study(N, q, o); if (t.traps === 0 && t.asks.length === 1 && t.asks[0] === f && S.fair([{ w: N, h: q }], o)) out.push({ w: Math.min(N, q), h: Math.max(N, q), g: o });
      }
    }
    return out;
  };
  S.make = (f, guests, cap, rng) => {
    const [a, b] = f.split('x').map(Number);
    for (const c of [cap, 100]) for (const n of [guests, 3, 2]) { const t = S.tables(a, b, n, c); if (t.length) return Object.assign({ id: 'a-' + f, star: f }, GU.pick(t, rng)); }
    return null;
  };
})();
```

### `gulp/rules.js`
```js
// rules.js: tables and rolls. No DOM, no time, no pixels. Every function changes the state and returns events.
(function () {
  const GU = globalThis.GU, R = GU.rules = {}, area = p => p.w * p.h;
  R.area = area;
  R.strips = p => p.dir === 'v' ? [p.w, p.h] : [p.h, p.w];            // [how many strips, how long each one is]
  R.wants = T => T.guests.filter(g => !g.fed).map(g => g.want);
  R.dead = T => T.pieces.length > 0 && !GU.solve.ok(T.pieces, R.wants(T));
  // tall=true stands the long side up (phones held upright, 4:3 portrait)
  R.newTable = (spec, tall, who) => {
    const flip = tall ? spec.w > spec.h : spec.w < spec.h, w = flip ? spec.h : spec.w, h = flip ? spec.w : spec.h;
    const T = { kind: 'table', id: spec.id, demo: !!spec.demo, secret: !!spec.secret, w, h, nid: 1, pieces: [{ id: 0, x: 0, y: 0, w, h, dir: 'h', seen: false, d: 0, gx: 0, gy: 0 }],
      guests: spec.g.map((n, i) => ({ id: i, who: who[i], n, want: n, bites: 0, fed: false, same: !!spec.same })),
      hist: [], dirty: false, missRun: 0, misses: 0, undos: 0, done: false };
    for (const [i, axis, k] of spec.pre || []) split(T, T.pieces[i], flip ? (axis === 'v' ? 'h' : 'v') : axis, k);
    return T;
  };
  function split(T, p, axis, k) {
    const v = axis === 'v', o = [1, .6][p.d] || .4;                   // o: how far the halves drift apart, in gap units (drawing only)
    const half = (x, y, w, h, s) => ({ id: T.nid++, x, y, w, h, dir: axis, seen: false, d: p.d + 1, gx: p.gx + (v ? s * o : 0), gy: p.gy + (v ? 0 : s * o) });
    const A = half(p.x, p.y, v ? k : p.w, v ? p.h : k, -1), B = half(p.x + (v ? k : 0), p.y + (v ? 0 : k), v ? p.w - k : p.w, v ? p.h : p.h - k, 1);
    T.pieces.splice(T.pieces.indexOf(p), 1, A, B); return [A, B];
  }
  const remember = T => T.hist.push(JSON.stringify([T.pieces, T.guests]));
  function swallow(T, g, p, ev) {
    const [strips, len] = R.strips(p); T.pieces.splice(T.pieces.indexOf(p), 1); g.fed = true; g.want = 0;
    ev.push({ t: 'eat', guest: g.id, piece: p.id, strips, len, total: area(p), fact: GU.fact(strips, len) }); return [strips, len];
  }
  function finish(T, ev) {
    if (T.pieces.length) return; T.done = true; const hum = T.guests.filter(g => g.bites).map(g => g.id);
    ev.push({ t: 'done', burp: T.demo ? 3 : hum.length ? 1 : T.undos ? 2 : 3, hum: T.demo ? [] : hum });
  }
  R.cut = (T, id, axis, k) => {
    const p = T.pieces.find(q => q.id === id), n = p && (axis === 'v' ? p.w : p.h); if (T.done || !p || !(k >= 1 && k < n)) return [];
    remember(T); const two = split(T, p, axis, k), ev = [{ t: 'cut', piece: id, axis, k, a: two[0].id, b: two[1].id }], fed = [], who = [];
    for (const q of [...two].sort((x, y) => area(x) - area(y))) { const g = T.guests.find(z => !z.fed && z.want === area(q)); if (g) { fed.push(swallow(T, g, q, ev)); who.push(g.id); } }
    if (fed.length) {
      if (fed.length === 2) ev.push({ t: 'double', guests: who });
      const f = GU.solve.proves(fed); if (f && !T.dirty && !T.secret) ev.push({ t: 'proof', fact: f, roll: false });
      T.dirty = false; T.missRun = 0;
    } else {
      two.forEach(q => { q.seen = true; });                            // a slice that feeds nobody always shows its totals
      if (R.dead(T)) { T.dirty = true; T.missRun++; T.misses++; ev.push({ t: 'miss', pieces: two.map(q => q.id) }); } else ev.push({ t: 'setup', pieces: two.map(q => q.id) });
    }
    finish(T, ev); return ev;
  };
  // the guest pulls a piece in with his tongue. One bite each, then he waits for exactly the rest
  R.lick = (T, gid, pid) => {
    const g = T.guests[gid], p = T.pieces.find(q => q.id === pid); if (T.done || !g || !p || g.fed) return []; const a = area(p);
    if (a > g.want) return [{ t: 'refuse', why: 'big', guest: gid, piece: pid, extra: a - g.want }];
    if (g.bites) return [{ t: 'refuse', why: 'waits', guest: gid, piece: pid, extra: 0 }];
    remember(T); const [strips, len] = R.strips(p); g.bites = 1; g.want -= a; T.pieces.splice(T.pieces.indexOf(p), 1);
    const ev = [{ t: 'nibble', guest: gid, piece: pid, strips, len, total: a, left: g.want, fact: GU.fact(strips, len) }];
    const q = T.pieces.find(z => area(z) === g.want); if (q) swallow(T, g, q, ev);
    T.dirty = false; T.missRun = 0; finish(T, ev); return ev;
  };
  R.undo = T => {
    if (T.done || !T.hist.length) return [{ t: 'bounce' }];
    const was = new Set(T.guests.filter(g => g.fed || g.bites).map(g => g.id)); [T.pieces, T.guests] = JSON.parse(T.hist.pop()); T.undos++; T.dirty = true;
    return [{ t: 'undo', hic: [...was].filter(i => !(T.guests[i].fed || T.guests[i].bites)) }];
  };
  // tap a piece: it counts itself up, strip by strip. The next tap counts the other way
  R.count = (T, id) => {
    const p = T.pieces.find(q => q.id === id); if (!p) return []; const [strips, len] = R.strips(p);
    p.seen = true; T.dirty = true; p.dir = p.dir === 'v' ? 'h' : 'v'; return [{ t: 'count', piece: id, strips, len, total: strips * len, axis: p.dir === 'v' ? 'h' : 'v' }];
  };
  R.hint = T => {
    if (T.done) return null; if (T.demo && !T.hist.length) return { do: 'lick', guest: 0, piece: T.pieces[0].id };
    if (R.dead(T)) return { do: 'undo' };
    const c = GU.solve.best(T.pieces, R.wants(T)); return c && { do: 'cut', piece: c.id, axis: c.axis, k: c.k, len: c.len, total: c.fed.length ? c.fed[0][0] * c.fed[0][1] : 0 };
  };
  // ---- the Secret Jelly: slice freely (4 pieces at most), then serve it to a friend. Pip undoes here too
  R.newSecret = (w, h) => ({ kind: 'secret', w, h, nid: 1, pieces: [{ id: 0, x: 0, y: 0, w, h, dir: 'h', seen: true, d: 0, gx: 0, gy: 0 }], guests: [], hist: [], undos: 0, done: false });
  R.carve = (M, id, axis, k) => {
    const p = M.pieces.find(q => q.id === id), n = p && (axis === 'v' ? p.w : p.h); if (!p || M.pieces.length > 3 || !(k >= 1 && k < n)) return [];
    remember(M); const two = split(M, p, axis, k); two.forEach(q => { q.seen = true; }); return [{ t: 'cut', piece: id, axis, k, a: two[0].id, b: two[1].id }];
  };
  R.serve = (M, rng) => M.pieces.length < 2 ? null : { id: 'secret', secret: true, w: M.w, h: M.h, g: M.pieces.map(area).map(v => [rng(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1]) };
  // ---- the Roll: a long jelly S cells high, 10 strips in view, one guest at a time, one chop each (1-9).
  // When everyone is fed the Boss swallows the last 10 strips by himself: 'feast'
  R.newRoll = (S, ks, who) => ({ kind: 'roll', S, first: ks.length, asks: ks.map((k, i) => ({ who: who[i % who.length], k, n: k * S, left: k, bites: 0, missed: false, again: false })), i: 0, clean: 0, dirty: false, done: false });
  R.chop = (r, c) => {
    const a = r.asks[r.i]; if (r.done || !a || !(c >= 1 && c <= 9)) return []; const S = r.S, need = a.left, f = GU.fact(a.k, S), ev = [];
    const res = c === need ? (a.bites ? 'finish' : 'clean') : c < need ? 'short' : 'long';
    ev.push({ t: 'chop', ask: r.i, strips: c, len: S, total: c * S, res, left: c < need ? (need - c) * S : 0, extra: c > need ? c - need : 0, fact: f });
    if (res === 'clean' && !r.dirty) { r.clean++; if (f) ev.push({ t: 'proof', fact: f, roll: true }); }
    if ((res === 'short' || res === 'long') && !a.missed && !r.dirty) {
      a.missed = true; if (f) ev.push({ t: 'slip', fact: f });
      if (!a.again && r.asks.length < r.first + 2) r.asks.splice(Math.min(r.i + 3, r.asks.length), 0, { who: a.who, k: a.k, n: a.n, left: a.k, bites: 0, missed: false, again: true });
    }
    if (c < need) { a.left -= c; a.bites++; return ev; }
    r.dirty = false; r.i++;
    if (r.i === r.asks.length) { r.done = true; ev.push({ t: 'feast', strips: 10, len: S, total: 10 * S }, { t: 'done', burp: r.clean >= r.first ? 3 : r.clean * 2 >= r.first ? 2 : 1, hum: [] }); }
    return ev;
  };
  R.countRoll = r => { r.dirty = true; return [{ t: 'count', strips: 10, len: r.S, total: 10 * r.S, axis: 'v' }]; };
})();
```

### `gulp/learn.js`
```js
// learn.js: what this child knows, and what to bring back. No DOM.
(function () {
  const GU = globalThis.GU, L = GU.learn = {};
  L.PLACES = [
    ['2x2', '2x5', '5x5', '2x3', '2x4', '3x5', '4x5', '2x6', '5x6', '2x7', '5x7', '2x8', '5x8', '2x9', '5x9', '3x3', '3x4', '4x4'],
    ['3x6', '4x6', '3x7', '4x7', '3x8', '4x8', '3x9', '4x9', '6x6'],
    ['6x7', '6x8', '7x7', '6x9', '7x8', '7x9', '8x8', '8x9', '9x9']];
  L.ALL = [].concat(...L.PLACES);                                    // also the order of the friends on the shelf
  L.place = party => party < 12 ? party >> 2 : party % 3;            // which backdrop
  const upTo = party => Math.min(2, party >> 2);
  L.open = party => [].concat(...L.PLACES.slice(0, upTo(party) + 1)); // facts in play
  // s strength 0-4 | top = best ever, which is how big the friend is drawn | due = party when it should come back | up = party of its last change | d = day it reached 3
  L.get = (sv, f) => sv.facts[f] || { s: 0, top: 0, due: 0, up: -1, d: -1 };
  // how much of the jelly you can count: 'clear' every orange, 'edge' only the first row and column, 'cloudy' none
  L.look = (sv, s) => sv.party < 2 || s < 2 ? 'clear' : s === 2 || sv.party < 4 ? 'edge' : 'cloudy';
  L.rollLook = (sv, k, S) => { const f = GU.fact(k, S); return f ? L.look(sv, L.get(sv, f).s) : 'clear'; };
  const put = (sv, f, s, today) => {
    const r = Object.assign({}, L.get(sv, f)); if (s === 3 && r.s < 3) r.d = today;
    r.s = s; r.top = Math.max(r.top, s); r.up = sv.n; r.due = sv.n + [1, 1, 2, 4, 10][s]; sv.facts[f] = r;
  };
  // feed it the events of every cut, lick or chop; it returns the friends that GREW: [{fact, stage}]. Going down is never shown
  L.apply = (sv, evs, today) => {
    const out = [], note = f => { if (!sv.asked.includes(f)) sv.asked.push(f); }, set = (f, to) => { const top = L.get(sv, f).top; put(sv, f, to, today); if (to > top) out.push({ fact: f, stage: to }); };
    for (const e of evs) {
      if (e.t === 'proof') {                                         // found it unaided, first try
        note(e.fact); const r = L.get(sv, e.fact); if (r.up === sv.n && r.s) continue;               // one step per party
        const top = e.roll ? 4 : 3;                                  // tables lift to 3; only a clean chop, on a later day, lifts to 4
        if (r.s === 4 ? e.roll : r.s < top && !(r.s === 3 && r.d === today)) set(e.fact, r.s === 0 ? 2 : Math.min(4, r.s + 1));
      } else if (e.t === 'slip') { note(e.fact); const r = L.get(sv, e.fact); set(e.fact, Math.max(1, r.s - 1)); sv.facts[e.fact].due = sv.n; }
    }
    for (const e of evs) if ((e.t === 'eat' || e.t === 'nibble' || (e.t === 'chop' && e.res !== 'short')) && e.fact && L.get(sv, e.fact).s === 0) { set(e.fact, 1); sv.facts[e.fact].up = -1; }
    return out;
  };
  L.need = (sv, f) => { const r = L.get(sv, f); return (4 - r.s) + (r.s > 0 && r.due <= sv.n ? 3 : 0); };
  // one times table per roll: hardest facts in the middle, easy ones first and last
  L.roll = (sv, rng) => {
    if (sv.party === 0) return { S: 5, ks: [2, 4, 3, 5, 6] };
    const open = new Set(L.open(sv.party)), pool = sv.party < 4 ? [2, 5, 3, 4] : sv.party < 8 ? [3, 4, 6] : sv.party < 12 ? [6, 7, 8, 9] : [2, 3, 4, 5, 6, 7, 8, 9];
    let top = null;
    for (const S of pool) {
      const ks = [2, 3, 4, 5, 6, 7, 8, 9].filter(k => open.has(GU.fact(k, S))).map(k => [k, L.need(sv, GU.fact(k, S)) + rng() * .5]).sort((a, b) => b[1] - a[1]);
      const n = ks.slice(0, 4).reduce((a, k) => a + k[1], 0) - (S === sv.lastS ? 6 : 0);
      if (!top || n > top.n) top = { S, n, ks: ks.map(k => k[0]) };
    }
    const k = top.ks, z = k.length, order = z >= 8 ? [7, 0, 4, 1, 2, 5, 3, 6] : [z - 1, 0, 2, 1, 3 % z, 0, z - 1];
    return { S: top.S, ks: order.map(i => k[i]).filter((x, i, a) => i === 0 || x !== a[i - 1]) };
  };
  // the fact the next made-to-measure table should ask for
  L.want = (sv, rng) => { const all = L.open(sv.party), left = all.filter(f => !sv.asked.includes(f)); return (left.length ? left : all).map(f => [f, L.need(sv, f) - (L.get(sv, f).s > 2 ? 2.5 : 0) + rng()]).sort((a, b) => b[1] - a[1])[0][0]; };
  // how much of a table's jelly is see-through: decided by the weakest fact on its best path
  L.tableLook = (sv, spec) => {
    let ps = [{ id: 0, w: spec.w, h: spec.h }], o = [...spec.g], low = 9; if (spec.pre || spec.secret) return 'clear';
    while (ps.length) {
      const c = GU.solve.best(ps, o); if (!c) break; const p = ps.find(q => q.id === c.id), f = GU.solve.proves(c.fed); if (f) low = Math.min(low, L.get(sv, f).s);
      ps = ps.filter(q => q !== p);
      for (const s of [c.k, c.n - c.k]) { const i = o.indexOf(s * c.len); if (i >= 0) o.splice(i, 1); else ps.push(c.axis === 'v' ? { id: p.id * 2 + 1 + ps.length, w: s, h: c.len } : { id: p.id * 2 + 1 + ps.length, w: c.len, h: s }); }
    }
    return L.look(sv, low === 9 ? 0 : low);
  };
  // more guests after two big burps in a row, fewer after a messy table
  L.after = (sv, burp, misses) => {
    if (misses >= 3) { sv.ease = Math.max(0, sv.ease - 1); sv.run = 0; } else if (burp === 3) { if (++sv.run >= 2) { sv.ease = Math.min(2, sv.ease + 1); sv.run = 0; } } else sv.run = 0;
  };
  L.ready = sv => { const p = L.PLACES[upTo(sv.party)]; return p.filter(f => L.get(sv, f).s >= 2).length >= p.length * .6; };
})();
```

### `gulp/levels.js`
```js
// levels.js: the campaign. w x h cells, g = what the guests want. No DOM.
(function () {
  const GU = globalThis.GU;
  const t = (id, w, h, g, who, more) => Object.assign({ id, w, h, g, who }, more || {});
  const ROLL = 'roll', MADE = 'made', BIG = 'big';
  GU.PARTIES = [
    // ORANGE GROVE: 2s, 5s, then 3s and 4s
    [t('1a', 2, 2, [2, 2], 'waddles doodle'), t('1b', 3, 4, [4, 8], 'squeak capy'), t('1c', 4, 5, [5, 15], 'coincat waddles'), t('1d', 4, 5, [8, 12], 'coincat waddles'), ROLL,
      t('1e', 4, 6, [4, 8, 12], 'squeak doodle biscuit'), t('1f', 4, 6, [12, 12], 'momo capy', { same: true })],
    [t('2a', 5, 6, [30], 'waddles', { demo: true, pre: [[0, 'h', 5]] }), t('2b', 5, 7, [14, 21], 'sparkle doodle'), ROLL, t('2c', 3, 7, [9, 12], 'coincat biscuit'), MADE, t('2d', 5, 6, [4, 10, 16], 'squeak capy dash')],
    [t('3a', 4, 7, [12, 16], 'capy waddles'), t('3b', 5, 6, [10, 10, 10], 'momo capy coincat', { same: true }), ROLL, t('3c', 4, 5, [6, 6, 8], 'doodle squeak sparkle'), MADE, t('3d', 5, 8, [10, 12, 18], 'biscuit coincat dash')],
    [t('4a', 6, 7, [14, 28], 'doodle biscuit'), t('4b', 4, 9, [16, 20], 'sparkle waddles'), ROLL, t('4c', 6, 6, [8, 12, 16], 'squeak momo capy'), MADE, t('4d', 5, 9, [8, 12, 25], 'coincat dash boss')],
    // DUCK POND: 3s, 4s, 6 x 6
    [t('5a', 3, 10, [3, 27], 'squeak waddles'), t('5b', 6, 7, [18, 24], 'capy doodle'), ROLL, t('5c', 7, 7, [21, 28], 'biscuit sparkle'), MADE, t('5d', 5, 8, [4, 12, 24], 'squeak coincat boss')],
    [t('6a', 4, 10, [4, 36], 'squeak dash'), t('6b', 7, 8, [24, 32], 'momo waddles'), ROLL, t('6c', 6, 6, [18, 18], 'momo capy', { same: true }), MADE, t('6d', 7, 8, [6, 9, 16, 25], 'squeak doodle sparkle boss')],
    [t('7a', 7, 8, [28, 28], 'capy momo', { same: true }), t('7b', 6, 9, [24, 30], 'biscuit coincat'), ROLL, t('7c', 7, 7, [12, 16, 21], 'doodle waddles dash'), MADE, t('7d', 8, 8, [6, 9, 24, 25], 'squeak sparkle capy boss')],
    [t('8a', 8, 8, [12, 20, 32], 'coincat momo biscuit'), t('8b', 7, 9, [16, 20, 27], 'doodle dash waddles'), ROLL, t('8c', 6, 10, [8, 16, 36], 'squeak sparkle capy'), MADE, t('8d', 7, 9, [12, 15, 36], 'dash coincat boss')],
    // MOONLIGHT PICNIC: 6s, 7s, 8s, 9s
    [t('9a', 7, 10, [7, 63], 'squeak biscuit'), t('9b', 7, 8, [4, 10, 42], 'doodle sparkle capy'), ROLL, t('9c', 8, 8, [6, 10, 48], 'coincat waddles momo'), MADE, t('9d', 9, 9, [6, 12, 63], 'squeak dash boss')],
    [t('10a', 7, 9, [6, 8, 49], 'doodle squeak biscuit'), t('10b', 8, 9, [6, 10, 56], 'waddles coincat sparkle'), ROLL, t('10c', 6, 8, [12, 16, 20], 'capy momo dash'), MADE, t('10d', 9, 9, [12, 15, 54], 'doodle sparkle boss')],
    [t('11a', 8, 9, [4, 4, 64], 'momo capy waddles'), t('11b', 7, 8, [12, 16, 28], 'coincat biscuit dash'), ROLL, t('11c', 9, 10, [6, 12, 72], 'squeak doodle sparkle'), MADE, t('11d', 7, 8, [9, 12, 15, 20], 'squeak capy momo boss')],
    [t('12a', 9, 10, [4, 5, 81], 'squeak doodle biscuit'), t('12b', 8, 9, [15, 27, 30], 'coincat waddles capy'), ROLL, t('12c', 8, 9, [16, 20, 36], 'sparkle momo dash'), MADE, t('12d', 9, 10, [12, 14, 28, 36], 'squeak waddles capy boss')]
  ];
  GU.AFTER = [MADE, MADE, ROLL, MADE, MADE, BIG];                   // every party after the twelfth
  // big tables that need planning; the endless game deals them in turn
  GU.BIGS = [[6, 8, [12, 16, 20]], [7, 8, [9, 12, 15, 20]], [8, 9, [12, 16, 20, 24]], [7, 9, [18, 21, 24]], [7, 9, [12, 15, 16, 20]], [8, 8, [6, 15, 18, 25]], [8, 9, [12, 15, 20, 25]], [7, 8, [12, 16, 28]], [8, 9, [10, 15, 20, 27]], [9, 10, [12, 14, 28, 36]], [9, 9, [10, 14, 21, 36]], [8, 9, [16, 20, 36]]];
  const list = sv => sv.extra ? [MADE, MADE, ROLL, MADE, MADE] : GU.PARTIES[sv.party] || GU.AFTER;
  // the same save always gives the same course, so closing the page loses at most one jelly
  GU.nextCourse = sv => {                                           // {kind:'table'|'roll', spec, look?}
    const c = list(sv)[sv.course], rng = GU.rng(sv.seed + sv.n * 101 + sv.course * 7 + 1), table = spec => ({ kind: 'table', spec, look: GU.learn.tableLook(sv, spec) });
    const crowd = n => { const a = GU.WHO.slice(0, 9); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
    if (c === ROLL) return { kind: 'roll', spec: Object.assign({ who: crowd(9) }, GU.learn.roll(sv, rng)) };
    if (c === MADE) { const s = GU.solve.make(GU.learn.want(sv, rng), 2 + sv.ease, sv.party < 4 ? 50 : sv.party < 8 ? 72 : 100, rng); s.who = crowd(s.g.length); return table(s); }
    if (c === BIG) { const b = GU.BIGS[(sv.party - 12) % GU.BIGS.length]; return table({ id: 'big' + (sv.party - 12) % GU.BIGS.length, w: b[0], h: b[1], g: b[2], who: crowd(b[2].length - 1).concat('boss') }); }
    return table(Object.assign({}, c, { who: c.who.split(' ') }));
  };
  // call once when a table or roll is done; true = that was the end of a party
  GU.courseDone = (sv, X, burp) => {
    if (X.kind === 'roll') sv.lastS = X.S; else GU.learn.after(sv, burp, X.misses);
    if (++sv.course < list(sv).length) return false;
    sv.course = 0; sv.asked = []; sv.n++;
    const gate = sv.party === 3 || sv.party === 7;                   // before a new place: is this one solid enough?
    if (gate && sv.extra < 3 && !GU.learn.ready(sv)) { sv.extra++; return true; }
    sv.extra = 0; sv.party += sv.ease === 2 && (sv.party === 1 || sv.party === 5) && GU.learn.ready(sv) ? 2 : 1; return true;   // a flying child skips one party
  };
})();
```

### `gulp/layout.js`
```js
// layout.js: where everything goes, in CSS pixels. Pure numbers, no DOM.
(function () {
  const GU = globalThis.GU, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // o = {kind:'table'|'roll', w, h, n, S}; safe = {t,r,b,l}. heads: x = middle of the face, y = the line the table hides, s = image size.
  // pip: x = left, y = bottom, s = height (width is .77 of it)
  GU.layout = (W, H, safe, o) => {
    const side = W > H && H < 480, big = Math.min(W, H) >= 700, n = o.kind === 'roll' ? 2 : o.n, L = { W, H, side, big, heads: [], plates: [] };
    const cols = o.kind === 'roll' ? 10 : o.w, rows = o.kind === 'roll' ? o.S : o.h;
    let x0, x1, y0, y1;
    if (side) {                                                   // phone on its side: guests left and right
      const s = clamp(H * .36, 96, 132), cx = [safe.l + 70, W - safe.r - 70];
      for (let i = 0; i < n; i++) { const col = o.kind === 'roll' ? 0 : i % 2, row = o.kind === 'roll' ? i : i >> 1, y = (o.kind === 'table' && n <= 2) ? H * .52 : H * (row ? .84 : .40); L.heads.push({ x: cx[col], y, s }); L.plates.push({ x: cx[col], y: y + 16, rx: 40, ry: 19 }); }
      L.edge = null; x0 = safe.l + 165; x1 = W - (o.kind === 'roll' ? 0 : safe.r + 165); y0 = 40; y1 = H - Math.max(10, safe.b);
      L.pip = { x: x0 - 41, y: H - 8 - Math.max(0, safe.b - 8), s: 48 };
    } else {                                                      // guests along the far edge of the table
      const s = o.kind === 'roll' ? clamp(H * .2, 110, big ? 200 : 170) : clamp(Math.min(W / n * 1.06, H * .2), 88, big ? 200 : 170);
      L.edge = Math.round(safe.t + 46 + .53 * s);
      const xs = o.kind === 'roll' ? [W * .36, W * .78] : [...Array(n)].map((_, i) => big ? W / 2 + (i - (n - 1) / 2) * Math.min(W / n, s * 1.35) : W * (i + .5) / n);
      xs.forEach((x, i) => { const q = o.kind === 'roll' && i ? s * .62 : s; L.heads.push({ x, y: L.edge, s: q }); L.plates.push({ x, y: L.edge + 24, rx: clamp(q * .3, 32, 54), ry: big ? 27 : 22 }); });
      const pip = big ? 120 : 84; L.pip = { x: 14 + safe.l, y: H - safe.b - 12, s: pip };
      x0 = o.kind === 'roll' ? 44 : big ? 150 : 44; x1 = o.kind === 'roll' ? W : W - (big ? 150 : 44); y0 = L.edge + 24 + (big ? 27 : 22) + 36; y1 = H - safe.b - (big ? 40 : pip + 18);
    }
    L.cell = Math.floor(Math.min((x1 - x0) / (cols + (o.kind === 'roll' ? .3 : 0)), (y1 - y0) / rows, big ? 76 : 60));
    L.jelly = { x: Math.round(o.kind === 'roll' ? x0 : (x0 + x1 - cols * L.cell) / 2), y: Math.round((y0 + y1 - rows * L.cell) / 2) };
    L.rim = Math.max(6, Math.round(L.cell * .2)); L.zone = { x0, x1, y0, y1 };
    // where a piece sits: drawing and finger use the same box
    L.rect = p => ({ x: L.jelly.x + p.x * L.cell + (p.gx || 0) * 7, y: L.jelly.y + p.y * L.cell + (p.gy || 0) * (7 + L.rim / 2), w: p.w * L.cell, h: p.h * L.cell }); return L;
  };
  GU.tall = (W, H) => !(W > H);                                    // stand the long side up unless the screen is wide
})();
```

### `gulp/knife.js`
```js
// knife.js: turns a finger path into "this piece, this groove". Pure, so Node can test it.
(function () {
  const GU = globalThis.GU, K = GU.knife = {}, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const inside = (r, x, y, m) => x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m;
  // slabs = [{id, r:{x,y,w,h}, w, h}] in pixels and cells; only='v' on the Roll
  K.start = (slabs, x, y, t, cell, only) => { const p = slabs.find(q => inside(q.r, x, y, 0)); return { slabs, cell, only: only || null, x0: x, y0: y, x, y, t0: t, p: p || null, from: p ? 'in' : 'out', axis: null, wire: null, moved: 0 }; };
  K.move = (k, x, y, t) => {
    if (!k.p) {                                                    // still on the cloth: which piece does this step enter first?
      const d = Math.hypot(x - k.x, y - k.y), n = Math.max(1, Math.ceil(d / 5));
      for (let i = 1; i <= n && !k.p; i++) {
        const px = k.x + (x - k.x) * i / n, py = k.y + (y - k.y) * i / n, s = k.slabs.find(q => inside(q.r, px, py, 0));
        if (s) { k.p = s; const r = s.r, gx = Math.min(Math.abs(px - r.x), Math.abs(px - r.x - r.w)), gy = Math.min(Math.abs(py - r.y), Math.abs(py - r.y - r.h)); lock(k, k.only || (gy <= gx ? 'v' : 'h'), px, py, t); }
      }
    }
    k.moved = Math.max(k.moved, Math.hypot(x - k.x0, y - k.y0)); k.x = x; k.y = y;
    if (k.p && !k.axis && k.moved >= 12) lock(k, k.only || (Math.abs(x - k.x0) > Math.abs(y - k.y0) ? 'h' : 'v'), k.x0, k.y0, t);
    if (k.axis) track(k, x, y, t); return k.wire;
  };
  function lock(k, axis, x, y, t) { const v = axis === 'v', r = k.p.r; k.axis = axis; k.n = v ? k.p.w : k.p.h; k.len = v ? r.h : r.w; k.a0 = v ? r.y : r.x; k.b0 = v ? r.x : r.y; k.s0 = clamp((v ? y : x), k.a0, k.a0 + k.len); k.uIn = k.u = v ? x : y; k.t1 = t; }
  function track(k, x, y, t) {
    const v = k.axis === 'v', s = v ? y : x, u = v ? x : y; if (s >= k.a0 - 10 && s <= k.a0 + k.len + 10) k.u = u;
    const go = Math.abs(clamp(s, k.a0, k.a0 + k.len) - k.s0), need = Math.max(28, k.len * (k.only ? .25 : .35));
    const swift = t - k.t1 < 220 && go > k.len * .8, at = swift ? (k.uIn + k.u) / 2 : k.u;
    k.wire = k.n < 2 && !k.only ? null : { piece: k.p.id, axis: k.axis, k: clamp(Math.round((at - k.b0) / k.cell), 1, k.only ? 9 : k.n - 1), n: k.n, armed: go >= need };
  }
  // lift: null = nothing happened (a tap when moved < 12 and the piece is known)
  K.end = k => k.wire && k.wire.armed ? { t: 'cut', piece: k.wire.piece, axis: k.wire.axis, k: k.wire.k } : k.moved < 12 && k.p ? { t: 'tap', piece: k.p.id } : null;
})();
```

### `gulp/buddies.js`
```js
// buddies.js: 36 jelly friends drawn from their two numbers. Each number is a body part you can COUNT.
(function () {
  const GU = globalThis.GU, B = GU.buddies = {}, T = Math.PI * 2, INK = '#4a1a33';
  B.COLOR = { 2: '#ff9dbd', 3: '#ffb65c', 4: '#ffe067', 5: '#a6e36a', 6: '#6fdcc0', 7: '#7cc4ff', 8: '#a79bff', 9: '#e79bf2' };
  const dark = (h, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
  // g canvas, (x,y) middle of the feet, s height in px, f 'axb' with a<=b, o {t seconds, stage 0-4, gulp 0-1}
  B.draw = (g, x, y, s, f, o) => {
    const [a, b] = f.split('x').map(Number), t = o.t || 0, st = o.stage === undefined ? 4 : o.stage, has = n => a === n || b === n, body = B.COLOR[b], trim = a === b ? '#ffd84d' : B.COLOR[a];
    const grow = [.72, .72, .82, .92, 1][st], wob = Math.sin(t * 3 + a + b * 2) * .03, u = s / 100;
    g.save(); g.translate(x, y); g.scale(u * grow * (1 + wob), u * grow * (1 - wob)); g.lineJoin = g.lineCap = 'round'; g.lineWidth = 4; g.strokeStyle = INK;
    const blob = (cx, cy, rx, ry, fill) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, T); g.fillStyle = fill; g.fill(); g.stroke(); };
    if (st === 0) g.globalAlpha = .28;                             // not met yet: a faint shape
    if (has(9)) for (let i = 0; i < 9; i++) { const q = -Math.PI / 2 + i * T / 9; g.save(); g.translate(Math.cos(q) * 36, -46 + Math.sin(q) * 34); g.rotate(q); blob(0, 0, 13, 9, b === 9 && a !== 9 ? dark(body, .82) : trim); g.restore(); }           // 9 petals
    if (has(8)) for (let i = 0; i < 8; i++) { const x0 = -28 + i * 8, x1 = -57 + i * 16.3, sw = Math.sin(t * 4 + i) * 2.5, y1 = -4 - Math.abs(i - 3.5) * 3.2 + sw; for (const [w, c] of [[13, INK], [7, b === 8 ? dark(body, .85) : trim]]) { g.beginPath(); g.moveTo(x0, -20); g.quadraticCurveTo(x1 * .95, -16, x1, y1); g.lineWidth = w; g.strokeStyle = c; g.stroke(); } g.lineWidth = 4; g.strokeStyle = INK; }   // 8 tentacles
    if (has(4)) for (let i = 0; i < 4; i++) blob(-24 + i * 16, -5, 7, 7, dark(b === 4 ? body : trim, .92));                                                      // 4 feet
    if (has(2)) for (const d of [-1, 1]) { g.beginPath(); g.moveTo(d * 9, -76); g.quadraticCurveTo(d * 12, -92, d * 21, -94 + Math.sin(t * 5 + d) * 2); g.stroke(); blob(d * 22, -95, 6, 6, trim); }                                              // 2 antennae
    g.beginPath(); g.moveTo(-34, -24); g.bezierCurveTo(-42, -66, -26, -82, 0, -82); g.bezierCurveTo(26, -82, 42, -66, 34, -24); g.bezierCurveTo(32, -6, -32, -6, -34, -24); g.closePath(); g.fillStyle = body; g.fill();
    g.save(); g.clip();
    if (has(7)) ['#ff6b6b', '#ff9f43', '#ffd93d', '#6bcb77', '#4dabf7', '#7c6cf0', '#e06bd8'].forEach((c, i) => { g.fillStyle = c; g.fillRect(-45, -82 + i * 5.2, 90, 5.2); });          // 7 rainbow stripes (hair)
    g.fillStyle = '#ffffff55'; g.beginPath(); g.ellipse(-18, -62, 9, 6, -.6, 0, T); g.fill(); g.restore();
    if (has(6)) for (let i = 0; i < 6; i++) { g.beginPath(); g.arc((i < 3 ? -1 : 1) * [26, 30, 26][i % 3], -40 + (i % 3) * 9, 3.6, 0, T); g.fillStyle = dark(b === 6 ? body : trim, .62); g.fill(); }                                                  // 6 freckles
    g.beginPath(); g.moveTo(-34, -24); g.bezierCurveTo(-42, -66, -26, -82, 0, -82); g.bezierCurveTo(26, -82, 42, -66, 34, -24); g.bezierCurveTo(32, -6, -32, -6, -34, -24); g.closePath(); g.stroke();
    const eye = (ex, r) => { g.beginPath(); g.arc(ex, -38, r, 0, T); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.stroke(); const bl = (t + a * .7 + b) % 4 < .12; g.beginPath(); if (bl) { g.moveTo(ex - r, -38); g.lineTo(ex + r, -38); g.stroke(); } else { g.arc(ex + 1, -37, r * .55, 0, T); g.fillStyle = INK; g.fill(); g.beginPath(); g.arc(ex + 3, -40, r * .2, 0, T); g.fillStyle = '#fff'; g.fill(); } g.lineWidth = 4; };
    if (has(3)) { eye(-17, 7.5); eye(0, 7.5); eye(17, 7.5); } else { eye(-12, 8.5); eye(12, 8.5); }                                                              // 3 eyes
    g.beginPath(); g.ellipse(0, -25, 5 + 8 * (o.gulp || 0), 3 + 9 * (o.gulp || 0), 0, 0, T); g.fillStyle = '#7a1f3c'; g.fill(); g.lineWidth = 3; g.stroke(); g.lineWidth = 4;
    if (has(5)) { g.beginPath(); for (let i = 0; i < 10; i++) { const q = -Math.PI / 2 + i * T / 10, r = i % 2 ? 5 : 11.5, m = i ? 'lineTo' : 'moveTo'; g[m](Math.cos(q) * r, -66 + Math.sin(q) * r + (has(7) ? 0 : 2)); } g.closePath(); g.fillStyle = '#ffd84d'; g.fill(); g.lineWidth = 3; g.stroke(); g.lineWidth = 4; }   // 5-point star
    if (a === b) { g.beginPath(); g.moveTo(-14, -82); g.lineTo(-17, -99); g.lineTo(-7, -90); g.lineTo(0, -103); g.lineTo(7, -90); g.lineTo(17, -99); g.lineTo(14, -82); g.closePath(); g.fillStyle = '#ffd84d'; g.fill(); g.lineWidth = 3.5; g.stroke(); }          // a square number wears a crown
    g.restore();
  };
})();
```

---

## 9. Save
`localStorage['gulp.v1']`, about 2 KB with all 36 facts.
```
{ v:1, seed, n: parties played, party: 0-..., course: 0-6, extra: 0-3, ease: 0-2, run: 0-1, lastS: last Roll's table,
  asked: [facts asked this party],
  facts: { '7x8': { s: strength 0-4, top: best ever, due: party number, up: party number, d: day it reached 3 } },
  taught: { swipe:1, pip:1, lick:1 }  (ghost-hand lessons already given), mute: false, secret: null | { w, h } }
```
- Save after every slice that teaches something, after every course, and on `pagehide`.
- The course is rebuilt from `seed`, `n` and `course`, so a jelly is the same after a reload unless a fact changed in between.
- `GU.load` returns `null` for anything broken. Then copy the old text to `gulp.v1.bak` and start fresh. If `localStorage` throws (private mode), play on without saving.

---

## 10. Tests

### 10.1 Node: `node gulp/dev/test.js`
```js
// node gulp/dev/test.js
for (const f of ['core', 'solve', 'rules', 'learn', 'levels', 'layout', 'knife']) require('../' + f + '.js');
const R = GU.rules, L = GU.learn, S = GU.solve, K = GU.knife; let n = 0;
const ok = (x, m) => { n++; if (!x) { console.error('FAIL ' + m); process.exit(1); } }, eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' got ' + JSON.stringify(a));
const tables = GU.PARTIES.flat().filter(c => typeof c === 'object'), types = e => e.map(x => x.t).join(' ');

// 1. every hand-made table: right cast, solvable, one bite each, ends in a Double; no dead ends before Moonlight
ok(GU.PARTIES.length === 12 && tables.length === 50, 'campaign size ' + tables.length);
for (const c of tables) {
  const who = c.who.split(' '), s = S.study(c.w, c.h, c.g); ok(who.length === c.g.length && new Set(who).size === who.length && who.every(w => GU.WHO.includes(w)), 'cast ' + c.id);
  if (c.pre) continue; ok(s.ok, 'solvable ' + c.id); if (parseInt(c.id) < 9) ok(S.fair([{ w: c.w, h: c.h }], c.g), 'fair ' + c.id);
  for (const tall of [true, false]) { const T = R.newTable(c, tall, who); let e = []; while (!T.done) { const h = R.hint(T); ok(h && h.do === 'cut', 'hint ' + c.id); e = R.cut(T, h.piece, h.axis, h.k); } ok(e.some(x => x.t === 'double') && e[e.length - 1].burp === 3, 'double ' + c.id); }
}
for (const b of GU.BIGS) ok(S.can(...b), 'big ' + b);
// 2. a made-to-measure, trap-free table exists for all 36 facts
ok(L.ALL.length === 36 && new Set(L.ALL).size === 36, '36 facts');
for (const f of L.ALL) for (const g of [2, 3, 4]) { const t = S.make(f, g, 100, GU.rng(g)), s = t && S.study(t.w, t.h, t.g); ok(t && S.fair([{ w: t.w, h: t.h }], t.g) && s.asks.length === 1 && s.asks[0] === f, 'make ' + f); }
// 3. worked examples
{ const T = R.newTable({ w: 8, h: 9, g: [27, 15, 30] }, true, ['a', 'b', 'c']); eq(types(R.cut(T, 0, 'v', 3)), 'cut eat proof', '27 = 3 x 9'); eq(types(R.cut(T, T.pieces[0].id, 'h', 3)), 'cut eat eat double proof done', '15 | 30'); }
{ const T = R.newTable({ w: 7, h: 8, g: [42, 14] }, true, ['a', 'b']); let e = R.cut(T, 0, 'h', 5); eq(types(e), 'cut miss', '35 | 21 feeds nobody'); e = R.lick(T, 0, T.pieces[0].id); eq([types(e), e[0].left], ['nibble', 7], '42 = 35 + 7'); eq(types(R.lick(T, 0, T.pieces[0].id)), 'refuse', '21 is too big for 7'); e = R.cut(T, T.pieces[0].id, 'h', 1); ok(e[e.length - 1].burp === 1 && e.some(x => x.t === 'double'), '7 | 14'); }
{ const T = R.newTable({ w: 6, h: 8, g: [12, 16, 20] }, true, ['a', 'b', 'c']); eq(types(R.cut(T, 0, 'h', 2)), 'cut eat proof', '12 is tempting, and true'); ok(R.dead(T) && R.hint(T).do === 'undo', 'dead end is seen'); eq(R.undo(T)[0].hic, [0], 'hiccup'); eq(types(R.cut(T, 0, 'v', 2)), 'cut eat', '16 first (no proof after an undo)'); eq(types(R.cut(T, T.pieces[0].id, 'h', 3)).slice(0, 18), 'cut eat eat double', '12 | 20'); }
{ const T = R.newTable({ w: 7, h: 8, g: [9, 12, 15, 20] }, true, ['a', 'b', 'c', 'd']); eq(types(R.cut(T, 0, 'v', 3)), 'cut setup', '24 | 32 is a set-up'); ok(R.cut(T, 1, 'h', 3).some(x => x.t === 'double'), '9 | 15'); ok(R.cut(T, 2, 'h', 3).some(x => x.t === 'double') && T.done, '12 | 20'); }
{ const c = GU.PARTIES[1][0], T = R.newTable(c, true, ['waddles']); eq([T.pieces.map(R.area), R.hint(T).do], [[25, 5], 'lick'], 'the tongue lesson'); eq(types(R.lick(T, 0, T.pieces[0].id)), 'nibble eat done', '30 = 25 + 5'); }
{ const r = R.newRoll(8, [7, 3], ['a', 'b']); let e = R.chop(r, 6); eq([e[0].res, e[0].total, e[0].left, types(e)], ['short', 48, 8, 'chop slip'], '56 = 48 + 8'); eq(R.chop(r, 1)[0].res, 'finish', 'one more 8'); eq(R.chop(r, 4)[0].res, 'long', '32 for 24'); eq(r.asks.map(a => a.k), [7, 3, 7, 3], 'both come back'); }
// 4. fuzz: the numbers always add up and undo is exact
{ const r = GU.rng(5); for (let g = 0; g < 3000; g++) {
  const sv = GU.fresh(g); sv.party = Math.floor(r() * 30); sv.ease = g % 3; sv.course = [0, 1, 3, 4, 5][g % 5]; const c = GU.nextCourse(sv); if (c.kind !== 'table') continue; const T = R.newTable(c.spec, r() < .5, c.spec.who);
  for (let m = 0; m < 50 && !T.done; m++) { const was = JSON.stringify([T.pieces, T.guests]), p = GU.pick(T.pieces, r), x = r(); let e;
    if (x < .7) { const a = r() < .5 ? 'v' : 'h', q = a === 'v' ? p.w : p.h; e = R.cut(T, p.id, a, 1 + Math.floor(r() * (q - 1))); } else e = x < .85 ? R.lick(T, Math.floor(r() * T.guests.length), p.id) : R.undo(T);
    ok(T.pieces.reduce((s, q) => s + R.area(q), 0) === R.wants(T).reduce((a, b) => a + b, 0), 'area = wants'); ok(T.done === !T.pieces.length && (!T.done || T.guests.every(q => q.fed)), 'done'); ok(!T.guests.some(q => !q.fed && T.pieces.some(z => R.area(z) === q.want)), 'exact pieces are always eaten');
    if (!T.done && ['cut', 'nibble'].includes((e[0] || {}).t)) ok(T.hist[T.hist.length - 1] === was, 'undo'); } } }
// 5. learning
{ const sv = GU.fresh(1), up = (roll, day) => L.apply(sv, [{ t: 'proof', fact: '7x8', roll }], day); up(false, 0); ok(L.get(sv, '7x8').s === 2, 'known at first sight = 2'); up(false, 0); ok(L.get(sv, '7x8').s === 2, 'one step per party'); sv.n++; up(false, 0); ok(L.get(sv, '7x8').s === 3, '3'); sv.n++; up(true, 0); ok(L.get(sv, '7x8').s === 3, 'not 4 on the same day'); sv.n++; up(false, 1); ok(L.get(sv, '7x8').s === 3, 'a table never gives 4'); sv.n++; up(true, 1); ok(L.get(sv, '7x8').s === 4, '4'); L.apply(sv, [{ t: 'slip', fact: '7x8' }], 1); ok(L.get(sv, '7x8').s === 3 && L.get(sv, '7x8').top === 4 && L.need(sv, '7x8') === 4, 'a slip brings it back, the friend stays big'); }
{ const sv = GU.fresh(1), k = GU.PARTIES[4][1], at = s => { sv.facts['3x6'] = { s, top: s, due: 0, up: -1, d: -1 }; return L.tableLook(sv, k); }; sv.party = 4; eq([at(1), at(2), at(3)], ['clear', 'edge', 'cloudy'], 'the jelly clouds as the fact gets strong'); sv.party = 0; eq(at(4), 'clear', 'never in the first two parties'); }
for (let p = 0; p < 40; p++) { const sv = GU.fresh(p); sv.party = sv.n = p; const r = L.roll(sv, GU.rng(p)); ok(r.ks.length >= 5 && r.ks.every((k, i) => k >= 2 && k <= 9 && k !== r.ks[i - 1]), 'roll ' + p); }
{ const sv = GU.fresh(3), txt = JSON.stringify(sv); eq(GU.load(txt), sv, 'save round trip'); for (const bad of ['', '{', 'null', '{"v":2}', '{"v":1}', '{"v":1,"party":-1,"course":0,"n":0,"facts":{}}']) ok(GU.load(bad) === null, 'bad save ' + bad); }
// a secret jelly can always be finished, because somebody just cut it
{ const r = GU.rng(8); for (let i = 0; i < 400; i++) { const M = R.newSecret(2 + Math.floor(r() * 8), 2 + Math.floor(r() * 9)); for (let c = 0; c < 3; c++) { const p = GU.pick(M.pieces, r), a = p.w > 1 && (p.h < 2 || r() < .5) ? 'v' : 'h', q = a === 'v' ? p.w : p.h; if (q > 1) R.carve(M, p.id, a, 1 + Math.floor(r() * (q - 1))); if (r() < .2) R.undo(M); } const sp = R.serve(M, r); if (sp) ok(S.can(sp.w, sp.h, sp.g), 'secret'); } }
// 6. screens: every table fits, clear of the plates, with cubes big enough to aim at
const L1 = (Y, a) => Y.pip.x + Y.pip.s * .77 <= a.x || Y.pip.y - Y.pip.s >= a.y + a.h;                 // Pip never covers jelly
const SCREENS = [[390, 844, 47, 34, 0], [390, 664, 0, 0, 0], [375, 553, 0, 0, 0], [844, 390, 0, 21, 47], [750, 331, 0, 21, 47], [1180, 820, 24, 20, 0], [820, 1180, 24, 20, 0], [1024, 690, 0, 0, 0], [1440, 800, 0, 0, 0]];
for (const [W, H, t, b, s] of SCREENS) { const safe = { t, b, l: s, r: s };
  for (const c of tables) { const T = R.newTable(c, GU.tall(W, H), c.who.split(' ')), Y = GU.layout(W, H, safe, { kind: 'table', w: T.w, h: T.h, n: c.g.length }), a = Y.rect({ x: 0, y: 0, w: T.w, h: T.h });
    ok(Y.cell >= 25, `cell ${Y.cell} ${W}x${H} ${c.id}`); ok(a.x >= 40 && a.x + a.w <= W - 40 && a.y >= 34 && a.y + a.h <= H - 8, `fits ${W}x${H} ${c.id}`); if (!Y.side) ok(Y.plates.every(q => q.y + q.ry + 30 <= a.y), `plates ${W}x${H} ${c.id}`); ok(L1(Y, a), `pip ${W}x${H} ${c.id}`); }
  for (let S1 = 2; S1 <= 9; S1++) { const Y = GU.layout(W, H, safe, { kind: 'roll', S: S1 }); ok(Y.cell >= 28 && Y.jelly.x + 9 * Y.cell <= W - 24 && Y.jelly.y + S1 * Y.cell <= H - 8, `roll ${W}x${H} ${S1} ${Y.cell}`); } }
// 7. fingers: 7 across, 9 down, 37 px cubes at (50, 200)
{ const c = 37, sl = [{ id: 0, w: 7, h: 9, r: { x: 50, y: 200, w: 7 * c, h: 9 * c } }], go = (p, only) => { const k = K.start(sl, p[0][0], p[0][1], 0, c, only); p.slice(1).forEach((q, i) => K.move(k, q[0], q[1], (i + 1) * 100)); return K.end(k); };
  const cut = (axis, k) => ({ t: 'cut', piece: 0, axis, k });
  eq(go([[235, 170], [235, 240], [235, 400], [167, 420]]), cut('v', 3), 'slow aim: down at 5, slide to 3'); eq(go([[20, 274], [110, 279], [250, 270]]), cut('h', 2), 'from the side'); eq(go([[130, 250], [132, 320], [126, 460]]), cut('v', 2), 'starts on the jelly'); eq(go([[170, 348], [450, 351]]), cut('h', 4), 'one flick out of the side');
  eq(go([[130, 170], [130, 400], [130, 180]]), null, 'backing out cancels'); eq(go([[130, 250], [130, 280]]), null, 'too short'); eq(go([[130, 250], [133, 252]]), { t: 'tap', piece: 0 }, 'tap'); eq(go([[10, 10], [12, 12]]), null, 'tap on cloth'); }
console.log('gulp: ' + n + ' checks passed');
```

### 10.2 In the browser (Playwright, as the other games do)
1. At 390 x 844 and 1180 x 820, a scripted finger plays party 1 from an empty save. No console errors, and `sv.party` becomes 1.
2. On table 12b, 50 slow aims and 50 flicks at chosen grooves all give the piece asked for.
3. A slice made while the last piece is still being eaten works.
4. Turn the device in the middle of a table: same pieces, nothing off screen.
5. Reload in the middle of a table: same jelly, whole.
6. Offline, after one visit: the game opens and all heads show.
7. All of party 1 with the keyboard only.
8. With reduced motion on: no shake, no slow motion.
9. A 9 x 10 cloudy jelly being cut: script time per frame under 4 ms with the CPU slowed 4 times.

### 10.3 Gates with real children. Stop if one fails
Nothing here has been touched by a child yet, so these come before the art is finished.

1. **Only the jelly.** Poke, slice, tap Pip. No numbers, no guests. An 8-year-old, a real phone and a real iPad.
   Pass: still slicing for fun after two minutes, and at least 9 slices in 10 land where they meant. Fail: fix the feel and build nothing else.
2. **Party 1 in grey boxes with sound.** Three children, nobody explains.
   Pass: all make the first slice unaided; all find Pip after the first miss; at least two slide along the grooves or say a number **before** lifting by table 1e; they ask for the next jelly.
   Fail on Pip: move him nearer the jelly. Fail on thinking first: make the DOUBLE bigger before adding anything.
3. **Parties 1-3 against Snack Rally**, the next day, both cards on the screen. At least half open Gulp! by themselves.

---

## 11. Left out, on purpose

**Math:** fractions, adding and subtracting to 1000, rounding, perimeter, telling time, word problems, remainders, tables beyond 9 x 9. Each needs its own move. Fractions with the same knife (a jelly 6 across, guests holding 1/3 and 4/6) and L-shaped jellies are the first update. *Skip, Skip, Splash!* deserves to be the next math game, for number lines.

**Game:** fusing pieces, Capy's squash, free kitchen, Sock Duel, five guests, one swipe through two pieces, a map, a level editor, a parents' report, voices.

**If time runs short, cut in this order:** Secret Jelly, the flying cloth, the band, the replay arrow. **Never cut** the Roll, the clouding jelly or Pip.

---

## 11b. Changed after the review

The code is right where these lines and an older section differ.

- **Two slices astray.** Pip's undo goes on until the table can be finished again. After two slices in a row that leave a spoiled table spoiled, Pip does it by himself about 1.7 seconds later, never while a finger is down.
- **A miss looks like a miss.** Mouths stay shut: a small crooked line, one big eye and one narrow one on the pieces. When the totals have popped, tummies rumble. Only a slice that feeds nobody but is right gets an open mouth and an "ooh".
- **A piece can be carried to a guest.** Once a stroke that began on a piece is over a hungry head it is an offer (`{t:'offer'}`), and letting go is a lick with `brought: true`. It never cuts. Quick strokes still cut.
- **A refused piece (`big`) makes the table dirty**, so the answer it gives away is not counted as proof. A guest who shows `=` never gives his number away.
- **The course on the table is kept in the save** as `deal: {at, c}` and dropped when it is finished. A replay never writes to the save.
- **A damaged save** is repaired field by field. Without a valid party it is set aside as `gulp.v1.bak`.
- **Buttons** are placed by `layout.js` (`L.btn`), never by the style sheet. On a sideways phone home, sound and friends share the left corner.
- **Small jellies have bigger cubes**: up to 136 px on tablets, 90 px on phones.
- **Five is a colour, not a line.** Cubes past the fifth are paler.
- **Labels.** One strip shows only its total, a single cube shows none, oranges behind a number fade, and the numbers outside go away while a wire is on the piece.
- **DOUBLE!** The halves spring apart with their totals on them, stand still, and the word goes off below the jelly.
- **A resting palm** gives way to the next finger.

## 12. What is known and what is not

**Checked by running code:** every table and example above; all 36 facts have a fair made-to-measure table; 3,000 random tables played at random without the sums ever breaking; the campaign fits nine screen sizes; the finger rules on scripted paths. I also looked at still pictures of the layout at phone, sideways and tablet size, and of all 36 friends.

**Not checked:** how it feels. There is no playable version, the wobble values come from a still mock, nothing has run on a real phone or iPad, and no child has seen it.

**Odds, my judgement only.** Bad, 30%: the jelly feels ordinary and this is a times table with a duck on it. Middle, 45%: children return for a few weeks and really learn the facts. Good, 25%: it is asked for by name, and "I did it in two" becomes a thing to show. The first gate decides most of it, and it is the cheapest thing to build.
