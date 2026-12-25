# Phase 15: Blender's engine in the studio

Veyra's own shapes stop at 2,000 faces and know a handful of tools. This phase lets an author work on a shape with Blender's engine, in the same scene and with the same buttons. The engine itself is described in [its own spec](engine.md) and is built and tested apart from the studio.

## What we know

Measured on 24 December 2026, in Chromium unless it says otherwise, on a computer with four cores and no graphics chip.

| Question | Answer |
| --- | --- |
| How long does it take to start? | About 3 seconds in Chromium and Firefox and 7 in Safari's engine, once it is downloaded. The download is 49 MB, packed so that the page itself can check it and show how far it is. |
| How much memory does it take? | The Chromium tab takes 0.7 GB once the engine has started and 0.9 GB with a shape of 50,000 faces open. |
| Does it fit in a computer with 8 GB? | It should. A session with 50,000 faces, 200,000 smoothed faces and a heavy cut ran with two processor cores and a memory limit for the whole browser: 2 GB in Chromium and Firefox, 2.5 GB in Safari's engine. With 1.5 GB, or 2 GB in Safari's engine, the tab is stopped. |
| Does it run in other browsers? | All of the engine's tests pass in Firefox 153 and in WebKitGTK 2.52, Safari's engine on Linux. The bevel takes 0.3 to 0.45 seconds there. |
| How long does an edit take? | In the studio a bevel on 49,000 faces takes 0.2 to 0.35 seconds from the press to the finished picture, and up to 0.5 the first time. The page is never busy for longer than 0.1 seconds. Drawing is left out, because this computer has to do that without a graphics chip. |
| Does it run under the studio's security rules? | Yes. |
| What does cross-origin isolation break? | Nothing found. All browser suites pass with the page isolated. By reading: Google's fonts send the header it needs, and signing in leaves the page instead of opening a window. |
| Does the same edit give the same shape every time? | Pulling out, bevelling, smoothing and cutting do, to 0.0001 units, but **the faces are numbered differently each time**. Simplifying gives a slightly different shape each time. Desktop Blender does the same. |

## Decisions

- **The engine is an extra, not the floor.** Simple shapes stay Veyra's own and open at once. The engine is fetched when an author first asks for something that needs it. The playground and published pages never load it.
- **No new kind of shape in the scene.** What the engine makes is a model, like an imported GLB, and the node points at it. The `.blend` it can be edited from is kept beside the scene. So the format and the player stay as they are, and a published page can't contain the source.
- **Colours are steps too.** Veyra can't recolour a model, so for an engine shape the studio sets the material in the engine and makes the model again. Animating the colour of such a shape stays impossible in this phase, and the author is told before converting one that does it.
- **The page asks for work by name, never with code.** A request is data: what to do, on which part, how much. The engine's side checks it and knows how to do it. This keeps scenes free of code, and it is the only way a step can be stored, read and done again.
- **A step describes its target and never holds a face number.** Phase 10 already does so for Veyra's own shapes. For the engine it is not a preference: the numbers differ between two runs.
- **A saved result wins over doing the step again.** Otherwise a simplified shape would change by itself each time the project is opened.
- **The engine is GPL, so the studio that contains it is too.** `packages/core` and `packages/player` stay MIT and never import from `engine/`. The studio shows its licence and links to the exact source of what it runs.

## How it fits together

```
apps/editor ── asks for work by name ──> engine/host (page) ──> worker ──> Blender
     │                                        │
     │ <───── the shape as plain numbers ─────┘
     │
     ├─ packages/core    Step { do: 'engine', node, target, work, by }    no engine import
     └─ project          models/<key>.glb     drawn, played and published
                         sources/<key>.blend  to go on editing, never published
```

**A step names its result.** `perform()` in `recipe.ts` works at once, and the engine does not. So core never waits for it. An engine step always leads to a key, made from the key before it on that shape, the target, the work, the shape's scale and the engine's version. The node then shows the model `detail-<key>`. Whether its file is there is for the studio to find out, not for the history. Keys are not made from files, because the same work gives files that differ.

**The engine remembers nothing that matters.** The studio knows only these calls, so another engine could take its place. Each names the shapes it works with by their keys, so there is no order to keep and no second undo.

| Call | Meaning |
| --- | --- |
| `begin(key, shape)` | Begins with one of Veyra's own shapes. |
| `do(before, key, target, work)` | Does one step on a copy. Answers with the parts it made, or with why the target is lost, or by how much the limit is passed. |
| `look(key)` | Gives the shape as plain numbers, for drawing and for choosing parts. |
| `save(key)`, `load(key, file)` | The `.blend` of a shape, and back. |

The engine keeps the last 16 shapes. If it is asked about another one, the studio brings it back from its `.blend`, or does the steps again that lead to it.

**An edit.** The studio describes the chosen parts, works out the key, asks the engine, writes the model file, and only then adds the step to the history. So a crash or an undo in the middle leaves nothing half done. While a number is dragged, only its newest value waits for the engine.

**Choosing parts** happens on the page, with the numbers from `look`. It needs no trip to the engine.

**Colours.** Each face points at one of the shape's surfaces, and surface 0 is that of the whole shape. It goes along in the model file, so the panel can show it without the engine.

**Versions of a scene.** Two versions share the keys of what they have in common. Bringing a shape in from another version copies the whole node in one "change" step. Its key comes along, so the next engine step goes on from it.

**The exception to P10-20.** Phase 10 promises that doing all steps again gives exactly the saved scene. Engine steps keep that promise only through saved results. If a result is missing:

- The engine makes it again from the nearest `.blend` that is there, or from the first step. Until then the last picture or an outline stands in for it. Every tool gives the same shape within 0.0001 units, except simplifying, so the author is told when that was among the steps.
- A step may not fit any more, because an earlier one was changed. Then the change is taken back and the author is told. Marking such steps as in S10-3 comes with 15C.
- The browser has no engine: the outline stays, and a sentence says what is missing. The shape's place, name and rules stay too. Saving keeps the steps, so another browser can still restore it. Preview and Publish wait until nothing is missing.

**What is kept.** The last result of each shape, one before every tenth step, those of marked steps, and those that came without a step, such as from another version. Everything else can be worked out again. `detailFilesIn(recipe)` names all of these for every version.

**Where it is served from.** `/studio/engine/<version>/`, never changed once published. The build takes it from the branch `engine-files` of this repository, which holds nothing else, and checks its SHA-256 against `engine/release.json`. So the code's own branches hold no files of this size, and that branch can go if the files move. The files are packed with gzip, which every browser can undo itself.

## Not in this phase

Rigs and clothes (S10-5), sculpting, painting on a shape, geometry nodes, rendering with Cycles, animating the colour of engine shapes, phones, and scripts written by an author or an AI.

## Slices

**15A:** S15-1 to S15-3, one shape from start to publishing. **15B:** S15-4 and S15-5. **15C:** S15-6.

15A changes `store.ts` and `recipe.ts` only by adding the new step. It builds on the steps of phase 10 and the versions in `packages/core/src/versions.ts`, both of which are on `staging`.

## Stories and criteria

Slice 15A is built. The criteria of the others are `later` until theirs is.

### S15-1: It is there when I need it

As an author, I use the bigger tools without installing anything, and pay for them only in the scenes that need them.

| ID | Proof | Criterion |
| --- | --- | --- |
| P15-01 | auto | The studio opens as fast as before and downloads nothing of the engine until it is asked for. The playground and published pages never do. |
| P15-02 | auto | Signing in, fonts, import, Preview, Play here and publishing to GitHub work as before on the isolated page. |
| P15-03 | auto | The first time, the author sees how much is being fetched and how far it is, can go on working, and can cancel. The next time, it comes from the browser's own storage and is ready within 10 seconds. |
| P15-04 | auto | If the browser can't run it, or the download fails, the author is told why, and everything else works. |
| P15-05 | auto | If the engine stops, no finished step is lost. It starts again by itself and opens the shape where it was. |
| P15-06 | auto | The studio shows its licence, and links to the source of the engine version that it runs. |

### S15-2: Work on a detailed shape

As an author, I go on with a shape beyond 2,000 faces with the tools I know.

| ID | Proof | Criterion |
| --- | --- | --- |
| P15-07 | auto | "Add detail" turns a Veyra shape into an engine shape that looks the same, keeps its place, name, rules and movements, and is one undo step. If something can't come along, such as an animated colour, the author is told first. |
| P15-08 | auto | Pull out, inset, bevel, round, move, turn, resize, delete, fill and paint work on faces, edges and corners as they do on Veyra's own shapes. Smooth, divide and simplify work on the whole shape. |
| P15-09 | auto | On 50,000 faces, a finished edit is on screen within half a second, and the page never freezes for longer than 100 ms. |
| P15-10 | auto | Hovering and choosing parts on such a shape follow the pointer without a visible delay. |
| P15-11 | auto | Colour, roughness, metal and glow can be changed, for the whole shape or for chosen faces. |
| P15-12 | auto | Undo and redo go through engine steps and other steps in one order, and never lose a texture layout or a colour. |

### S15-3: Save, play and publish

As an author, I treat an engine shape like everything else in my scene.

| ID | Proof | Criterion |
| --- | --- | --- |
| P15-13 | auto | A saved project and a project file open again with the shape, and it can be edited further. A browser without the engine still shows and plays it. |
| P15-14 | auto | It is solid, falls, opens as a door and can be clicked, like an imported model. |
| P15-15 | auto | A published page shows it and contains neither the `.blend` nor any part of the engine. |
| P15-16 | auto | The limits for models hold. An author who goes over one is told by how much, and offered to simplify. |
| P15-17 | auto | Files that no step or version needs any more are cleared, and an author who is short of space is told what takes it. |
| P15-27 | auto | If a saved result is missing on opening, the shape is worked out again, and the author is told when it may look slightly different. Without the engine, an outline stands in for it and nothing is lost on saving. |
| P15-28 | auto | An engine shape brought in from another version can be edited further, and saving in one version never deletes a file that another needs. |

### S15-4: Shapes that build themselves

As an author, I use the tools that make Blender worth having.

| ID | Proof | Criterion |
| --- | --- | --- |
| P15-18 | later | Smooth, mirror, repeat, thickness, cut with another shape, simplify and rebuild evenly can be added, changed, switched off and put in another order. Editing goes on underneath. |
| P15-19 | later | Each gives the same shape as desktop Blender. Cutting leaves no holes. |
| P15-20 | later | A tool that can't do its work says so. It never gives back the old shape without a word. |

### S15-5: Bring work from Blender, and take it there

As a Blender user, I move between the two without losing anything.

| ID | Proof | Criterion |
| --- | --- | --- |
| P15-21 | later | A `.blend` can be dropped on the studio. The author sees what is in it and chooses what to take. What Veyra can't use is listed, not dropped silently. |
| P15-22 | later | Scripts inside a `.blend` never run. |
| P15-23 | later | An engine shape can be saved as a `.blend`, and desktop Blender opens it with its materials, texture layout and changeable tools. |

### S15-6: Change the past of an engine shape

As an author, I change step 3 of a detailed shape, and the rest follows, as in phase 10.

| ID | Proof | Criterion |
| --- | --- | --- |
| P15-24 | later | After a change to an early step, later engine steps are done again on the same parts, or marked as in S10-3. |
| P15-25 | later | Opening, looking back, undoing and switching versions use saved results where there are some, and never change a shape that nobody touched. |
| P15-26 | later | While steps are being done again, the author sees that it is going on and can stop it. The scene is never half done. |

## Test cases

| ID | Proves | Level | Case and expected result |
| --- | --- | --- | --- |
| T15-01 | P15-01 | browser | Open studio, playground and a published page and record all requests. None is for the engine. The size check of the player is unchanged. |
| T15-02 | P15-02 | browser | Serve the studio with the isolation headers and run every existing browser suite. All pass, and the page reports that it is isolated. |
| T15-03 | P15-03 | browser | Slow the network and press "Add detail". Progress moves, a box can still be moved, and Cancel stops the download. Finish it, reload, press again with the network off: ready within 10 seconds. |
| T15-04 | P15-04 | browser | Take away isolation, then WebAssembly, then let the download fail and arrive damaged, then pretend to be a phone. Each time a sentence says why, and the box can still be edited. |
| T15-05 | P15-04 | trial | Run the engine's own tests in Firefox and in Safari's engine: done, both pass. Left for a person: open the test page in Safari on a Mac, and in Chrome on a computer with 8 GB that has a mail program and ten other tabs open. This decides which browsers get the button. |
| T15-06 | P15-05 | browser | Do three steps and stop the worker during a fourth. The shape with three steps is back within 15 seconds, and the fourth can be done again. |
| T15-07 | P15-06 | browser | Open About. The licence is named, and the link leads to the commit that the engine's version file names. |
| T15-08 | P15-07 | browser | Convert each plain shape and an edited one with painted faces. Pictures before and after match. A door made of it still opens. With an animated colour, a warning comes first. One undo brings the old shape back. |
| T15-09 | P15-08 | browser | Do each tool with the same target and amount on a small shape in Veyra's code and in the engine. Corners agree to 0.001. Round agrees to 0.02, because Blender follows an exact circle. |
| T15-10 | P15-09 | browser | Bevel ten edges of a 50,000-face shape one after another. The middle time is under half a second, and no frame takes longer than 100 ms. |
| T15-11 | P15-10 | browser | Move the pointer over that shape. Finding the part under it takes less than a frame. It lights up, and it is the part that a click then chooses. |
| T15-12 | P15-11 | browser | Give the shape a colour, then three faces another, then make it metal. The picture shows each, and so does the published page. |
| T15-13 | P15-12 | browser | Mix ten engine steps with moves and colours of other things. Undo all and redo all. Scene, shape, texture layout and colours are the same as before. |
| T15-14 | P15-13 | browser | Save, close, open and edit once more. Do the same through a project file in a new browser. Then open it where the engine is blocked: it shows and plays. |
| T15-15 | P15-14 | browser | Make an engine shape solid, falling, a door and a click target in turn. Each behaves like an imported model. |
| T15-16 | P15-15 | browser | Publish and search all files for `BLENDER`, `.blend`, step names and engine code. There are none. |
| T15-17 | P15-16 | browser | Smooth a shape until it goes over the limit. The message has the numbers, and "Simplify" brings it under. |
| T15-18 | P15-17 | unit, browser | Make thirty engine steps. Exactly the files that the rules name are left. Then let the browser run out of space: the message says what takes it. |
| T15-19 | P15-18 | browser | Add mirror and smooth, change the shape underneath, swap their order, and switch one off. Each picture matches desktop Blender's. |
| T15-20 | P15-19 | trial | The engine's own suite: every tool against desktop Blender on ten shapes. Counts, boxes, volumes and open edges agree. |
| T15-21 | P15-20 | unit | Cut with a shape that has a hole, and rebuild with a size far too large. Each answers with a reason. |
| T15-22 | P15-21 | browser | Drop a `.blend` with two shapes, a light, a sound and a rig. Shapes and light are offered. The sound and the rig are listed as left out. |
| T15-23 | P15-22 | browser | Open a `.blend` with a script set to run on opening and one behind a driver. Neither leaves a trace, and no request leaves the page. |
| T15-24 | P15-23 | trial | Save, open in desktop Blender and compare, as EN-01 does. |
| T15-25 | P15-24 | browser | Repeat T10-04 with engine steps on a rounded, smoothed box. The second pull is on the same arm each time. |
| T15-26 | P15-24 | trial | Do 200 random recipes twice in fresh engines, with faces numbered differently. Every step hits the same part both times or is marked both times. |
| T15-27 | P15-25 | browser | Simplify a shape, save, and open it five times. Its model file is the same each time. Switching versions and back changes nothing. |
| T15-28 | P15-26 | browser | Change step 1 of 40 engine steps and press Stop half-way. The scene is as before the change. Do it again and wait: all steps are done. |
| T15-29 | P15-27 | browser | Delete the last result, then all results of a shape, and open the project each time, with the engine and without. The shape is back, or an outline and a sentence stand in for it. Save without the engine and open with it: the shape is back. |
| T15-30 | P15-28 | browser | Edit an engine shape in version B, bring it into A, and pull out one more face there. Save in A and open B: its shape is unchanged. |
| T15-31 | P15-27 | unit | Build a scene from its steps without any file. It is the same scene, and each key leads back to the step that can make it again. |

## Risks

| Risk | What we do about it |
| --- | --- |
| Safari itself, and a Mac, were never tried. Its engine on Linux passes, after two faults were worked around. | T15-05 ends with a person opening a test page in Safari. Until that passes, the button shows in Chrome, Edge and Firefox. |
| Memory. When a computer runs out, the browser stops the tab without a warning. | Every finished step is stored before the next one starts (P15-05). One engine for each page. It is stopped after ten minutes without use, and never offered on phones. T15-05 repeats the measurement on a real computer with 8 GB. |
| Too little traffic may be free. The host's free plan had 100 GB a month when we looked, which is about 2,000 first downloads. | A browser fetches it once. Everybody who can open the studio was approved. The engine's address is one setting, so it can move to another host. |
| Two histories, Blender's and ours, drift apart. | There is only ours. Blender's undo is not used. |
| Updating the engine changes results. | Its version is part of every key, old results stay valid, and a project says which version it used. |
