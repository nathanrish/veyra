# Phase 9: things that work

Ideas 1 and 3 (for one person) of [the six features](the-six-features.md). You put a door in a room and it opens. You change the room while walking through it.

## Decisions

- **A kind is a word on a thing, with a few settings.** A door has a hinge side and a widest angle. Everything else about doors is in the player.
- **Ten kinds, not everything:** door, drawer, car, lamp, switch, fan, ball, cloth, glass and character. A short list that always works beats a long one that sometimes does.
- **Ready-made things first, recognition second.** Veyra's own door cannot be recognised wrongly, so the first slice does not depend on guessing.
- **Veyra guesses with rules before it uses a model.** Names inside the file, then the shape and place of the parts. This is free, works offline and can be explained. A trained model is a later addition if the rules miss too much.
- **Only a sure guess acts by itself.** It says so and undoes in one press. An unsure one asks. No guess is better than a wrong one.
- **Parts must be separate to move.** Loose pieces inside one mesh are split. A car whose wheels are melted into its body stays a plain model, and Veyra says why.
- **You can play inside the studio.** This replaces the decision in phase 4 that games run only in Preview. Nothing moves until the author presses Play here, and Preview stays for seeing the published page.
- **One press decides who has the hands.** While it runs, the bar over the picture has Play it and Change it. In Play it, presses and keys go to the game. In Change it, the game runs on while the author turns the view and moves things by their handles.
- **E uses what is near.** So does a press on it. A scene without a player can be used too: everything answers to a press, or to Tab and Enter.
- **A switch takes over.** A door that is joined to a switch waits for the switch instead of opening for whoever walks up. A new switch is joined to the nearest lamp or fan, so it does something at once. It turns everything off if anything is on, and otherwise turns everything on.
- **Cloth is Veyra's own small net of threads, not part of the physics.** So it can never push anybody, and a page with a curtain does not download the physics. It sleeps when nobody is near. Wind keeps it awake.
- **Glass is hit, not touched.** A ball, a car or something falling breaks it. Walking into it does not. "When it breaks" is a reaction, as "when it opens" is for doors and drawers.
- **A character uses the clips that came with it,** found by their names. A walk that leaves its place is made to stay there, since moving is up to the player. Without clips it still moves and turns, but its legs stay still. A character that nobody plays only stands.
- **Whoever asked for less movement** sees fans off, still air and still bystanders. What they set off themselves still moves.
- **A door waits.** It never shuts on someone in its way, and never pushes them.
- **Only what the author changes is kept.** Where play has pushed things is forgotten when it stops.

## Not in this phase

Kinds made by users, objects with several kinds, steering that feels like a racing game, water, ropes, splitting melted meshes, and other people in the scene (phase 13).

## Slices

**9A, the demo:** S9-1 to S9-3, with door, car and lamp. **9B:** S9-4 and S9-5. **9C:** S9-6, the other seven kinds.

## How recognition was built

- **It reads names and shapes, and no AI is asked.** A rule per kind looks at the names in the file, the size of each part, whether it is flat or round, and whether it shines or can be seen through. That is instant, private, free, and can say why. The cost is that a model with no names in it is mostly left alone.
- **It would rather miss than be wrong.** Only a sure guess is applied. The rest is offered in the panel.
- **The set of models has fewer of some kinds than was planned.** Openly licensed switches, balls and drawers are rare, so there are 3, 4 and 7 of those, and more of the others. There are 162 models in all. Only what their files look like is kept ([models.json](../apps/editor/test/models.json)), with [where they are from](../apps/editor/test/models.md).
- **79 of them were chosen and labelled before any rule had run on them.** They come from other packs than the 83 that the rules were written with.

| | Applied and right | Kinds found or offered |
| --- | --- | --- |
| The 83 models used to write the rules | 48 of 50 | 51 of 59 |
| The 79 that were new to them | 23 of 23 | 37 of 54 |
| All, without the name of the file | 32 of 36 | 50 of 113 |

- **What moves becomes an object of its own inside the model**, which shows only its part of the same file. So it can be selected, coloured and animated, and undo brings the plain model back. A file is only written anew when loose pieces have to be split.
- **A hinge jumps to one of the two upright edges of its leaf, and an axle to one of three directions.** Anywhere in between, a leaf would go through its frame.
- **"Try it" is for what works without physics:** doors, drawers, fans, lamps and switches. Cars, balls and glass need Play here.

## Stories and criteria

All three slices are built. The other kinds (9C) came before recognition (9B), because there has to be something to recognise.

### S9-1: Ready-made things

As someone building a room, I add a door, a car or a lamp and it works, so I never set up hinges or wheels.

| ID | Proof | Criterion |
| --- | --- | --- |
| P9-01 | auto | The add bar offers a door, a car and a lamp. Each works in play with no further setting. |
| P9-02 | auto | A door opens when the player walks up to it or clicks it, away from the player, stops at its widest angle, and closes again. It never passes through its frame. |
| P9-03 | auto | The player can get into a car, drive and steer it with the movement keys, and get out. Its wheels turn as far as it travels, and the front ones steer. |
| P9-04 | auto | A lamp turns on and off when clicked, and lights what is near it. It counts towards the limit of eight lamps. |

### S9-2: Settings that make sense

As an author, I change how a thing behaves in its own words, so I never see physics numbers.

| ID | Proof | Criterion |
| --- | --- | --- |
| P9-05 | auto | A thing's panel says what it is and offers only its own settings, such as hinge side and widest angle for a door, and top speed for a car. |
| P9-06 | auto | The kind can be changed or removed. Every such change is one undo step, and saving, reopening and publishing keep it. |
| P9-07 | auto | A thing with a kind can still have reactions, such as "when the door opens, count one". |

### S9-3: Build while it runs

As an author, I change the scene while I walk around in it, so I feel each change at once.

| ID | Proof | Criterion |
| --- | --- | --- |
| P9-08 | auto | "Play here" starts the scene inside the studio's 3D view, with the panels still in use. Escape stops it. |
| P9-09 | auto | While it runs, things can be added, moved, recoloured, reshaped, deleted and given a kind. Each change shows within 100 ms, and the player, the counters and everything not changed carry on. |
| P9-10 | auto | Stopping puts everything back where the author left it. Only the author's changes are kept, and each one can be undone, also while it runs. |
| P9-11 | auto | Deleting what the player stands on, drives or is, never breaks play. The player falls, stands beside the car, or play stops and says why. |
| P9-12 | auto | Keys go either to the game or to the studio, and the screen says which. Typing in a field never moves the player. |

### S9-4: Imported models that are recognised

As someone with a model from elsewhere, I drop it in and Veyra knows that it is a door, so other people's models work too.

| ID | Proof | Criterion |
| --- | --- | --- |
| P9-13 | auto | On import, Veyra names the kind it sees and what made it think so. A sure guess is applied, with one press to undo it. An unsure one is only offered. |
| P9-14 | auto | On a fixed set of 162 openly licensed models (113 of the ten kinds and 49 of none), at least 95 of 100 guesses that are applied are right, and at least 70 of 100 models with a kind are recognised or offered. |
| P9-15 | auto | Loose pieces in one mesh are split when a kind needs them. If the pieces cannot be told apart, the model stays as it was, with the reason. |
| P9-16 | auto | Recognition sends nothing anywhere, and takes under 2 seconds for a model at the size limit. |

### S9-5: Correcting a guess

As an author, I put a wrong guess right in a few presses, so a mistake never costs me the model.

| ID | Proof | Criterion |
| --- | --- | --- |
| P9-17 | auto | The author can choose another kind or "just a model", and press the part that is the leaf, a wheel or the bulb. |
| P9-18 | auto | The hinge or axle shows in the 3D view and can be dragged. The movement can be tried without starting play. |
| P9-19 | auto | A correction is remembered for the same file on this device. |

### S9-6: The other kinds

As an author, I have enough kinds to make a room feel alive.

| ID | Proof | Criterion |
| --- | --- | --- |
| P9-20 | auto | A drawer slides and stops. A switch works the lamps, doors and fans that it is joined to. A fan spins. A ball bounces and rolls. |
| P9-21 | auto | Cloth hangs from its top edge and moves out of the player's way. It holds still when nothing touches it. |
| P9-22 | auto | Glass breaks into pieces when hit hard enough. Playing again makes it whole. |
| P9-23 | auto | A character with a skeleton stands, walks and turns when it is the player, using its own walking clip if it has one. |

### S9-7: Safe and light

As a visitor, I open a page with working things as quickly and safely as before.

| ID | Proof | Criterion |
| --- | --- | --- |
| P9-24 | auto | Older scenes open unchanged. The first download stays within 250 KB, and pages without kinds do not load their code. |
| P9-25 | auto | A scene with a damaged or made-up kind is refused with the reason, and never runs anything. |
| P9-26 | auto | Everything works by keyboard alone, and by touch at the size of a phone. |
| P9-27 | person | A room with 20 working things runs at 30 frames a second or better on a mid-range phone. |

## Test cases

| ID | Proves | Level | Case and expected result |
| --- | --- | --- | --- |
| T9-01 | P9-01 | browser | In an empty project, add each ready-made thing, press Play here and use it. The door angle, car position and lamp brightness change, with no panel opened. |
| T9-02 | P9-02 | unit | Walk at the door from the front and from the back. It opens away both times, stays within 1 degree of its limit, and is shut 3 seconds after the player leaves. |
| T9-03 | P9-02 | unit | Stand in the doorway while it closes. It stops at the player, never pushes them into a wall, and closes when they leave. |
| T9-04 | P9-03 | unit | Drive straight for 5 seconds. Wheel turns times wheel size equals the distance within 5%. Steer left, and the car's heading turns left. |
| T9-05 | P9-03 | browser | Get in, drive, and get out next to a wall. The player stands on the free side, never inside the wall. |
| T9-06 | P9-04 | browser | Click the lamp twice. A wall near it gets brighter, then returns to its first brightness. With eight lamps in the scene, adding another is refused with the reason. |
| T9-07 | P9-05, P9-06 | browser | Change the hinge side, undo, redo, save, reload and publish. The published door opens on the chosen side. |
| T9-08 | P9-07 | browser | Join "door opens" to a counter and open it twice. The counter shows 2. |
| T9-09 | P9-08, P9-12 | browser | Press Play here and walk. Click a number field and type "wasd12": the player stays still. Press Escape: play stops and the scene is as before. |
| T9-10 | P9-09 | browser | With a counter at 3 and a ball in the air, recolour a wall and add a box. The change shows within 100 ms, the counter stays 3, and the ball's path has no jump. |
| T9-11 | P9-09 | unit | Reshape the floor under a resting crate during play. The crate settles on the new surface. |
| T9-12 | P9-10 | unit | Push a crate, move a chair as author, undo that, redo it and stop. The crate is back, and only the chair's change is in the project. |
| T9-13 | P9-11 | unit | During play, delete the floor, the car being driven, and the player. No error, and each ends as P9-11 says. |
| T9-14 | P9-11 | browser | Random edits for 60 seconds while the player runs about, from a fixed seed. No error, and the saved scene is valid. |
| T9-15 | P9-13 | browser | Import a model whose parts are named "Frame" and "Door_Leaf". It is applied as a door and names the reason. One undo leaves a plain model. |
| T9-16 | P9-13, P9-14 | unit | Run recognition over the fixed set. The two rates are met, and the report lists every miss. The set is in two parts, and only one may be used to tune the rules. |
| T9-17 | P9-14 | unit | A picture frame, a book and a phone, all flat upright boxes, are not applied as doors. |
| T9-18 | P9-15 | unit | A car in one mesh with loose wheels is split into five pieces that look the same as before. One with melted wheels stays untouched, with the reason. |
| T9-19 | P9-16 | browser | Recognise a model of 500,000 triangles. It takes under 2 seconds with no network request, and the page answers a click meanwhile. |
| T9-20 | P9-17, P9-18 | browser | Turn a wrong "drawer" into a door by pressing its leaf, drag the hinge to the other side, and try it. It swings around the new line. |
| T9-21 | P9-19 | browser | Import the same file again, in another project. The correction is used. |
| T9-22 | P9-20 | unit | Pull a drawer past its end: it stops. A switch joined to a lamp and a fan changes both. A deleted lamp leaves the switch working for the fan. |
| T9-23 | P9-21 | unit | Walk through a curtain. No point goes further than 2 cm inside the player, no number is broken, and it is at rest 5 seconds later. |
| T9-24 | P9-22 | unit | A slow ball leaves glass whole and a fast one breaks it. The pieces fill the same outline. Play again makes it whole. |
| T9-25 | P9-23 | browser | A character with a walking clip plays it while moving and stops when standing. One without a clip still moves and turns. |
| T9-26 | P9-24 | browser | Open the saved projects from every earlier phase. Pictures match, and the size check passes. |
| T9-27 | P9-25 | unit | Unknown kinds, endless angles, a missing part, extra fields and a script in a part's id are each refused, with a message that says where. A name is only ever shown as plain text. |
| T9-28 | P9-26 | browser | Do T9-01 by keyboard only, then by touch at phone size. The accessibility checker finds nothing. |
| T9-29 | P9-27 | person | Rishinath's Android phone runs the 20-thing room at 30 frames a second or better. |
