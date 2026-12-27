# The engine: Veyra's own build of Blender

The studio is to model, rig and animate with Blender's own engine, compiled to run in the browser. The public build it was tried with has faults that lose people's work without saying so. This is our build of the same source, with those faults fixed, and a test that compares it with desktop Blender.

It is not part of the studio, the playground or a published page yet.

## Decisions

- **Build from pinned sources, and keep only our changes here.** `engine/patches` holds the difference from the public sources, so a new Blender version means applying a few patches again.
- **Fix saved files in the engine, not afterwards.** Blender's own answer to a gap between fields is an explicit padding field. Every build can read a file with one, and the build now stops if a gap appears anywhere else.
- **Desktop Blender is the judge.** The same scene is built in both, and the shapes must have equal counts of points and faces, and equal boxes, centres and areas.
- **Send what changed, not the shape.** After an edit, the engine compares blocks of 256 triangles with what the page has and sends the blocks that differ, straight from Blender's memory. The page never has to know how Blender stores a shape.
- **The page never waits inside the engine.** An edit is a promise. A worker that waits can't start threads, and Blender starts threads when it likes.
- **A missing library is a fault, not a smaller build.** Without some of them Blender gives a wrong shape and no error: cuts with holes, a coarse skin, an empty rebuild. So every one that changes a shape is built in, or named under "Not in this step".
- **Show the page only what it needs.** The first builds exported all 226,000 functions of Blender, and every thread made a JavaScript object for each. Exporting what numpy's extensions import, and nothing else, halved the memory and took the start in Safari's engine from a minute to seven seconds.
- **The engine stays apart from the rest.** Blender is GPL, and so is everything in `engine/`. Only the studio imports it, so the studio is GPL too. `packages/` never does.

## Not in this step

The Ocean modifier (it gives back the shape unchanged), fluid simulation, sound and video. Connecting it to the studio is planned in [phase 15](phase-15-the-engine-in-the-studio.md).

## Criteria

EN-01 to EN-06 and EN-13 are proved by `engine/test/run.mjs`, which needs a finished build and desktop Blender. EN-07 to EN-12 are proved by `engine/test/edits.mjs`, which needs only the build and runs under the studio's own security rules. They are not part of `npm run verify`. All pass in Chromium, in Firefox 153 and in WebKitGTK 2.52, which is the engine of Safari on Linux. Safari itself has not been tried.

| ID | Criterion |
| --- | --- |
| EN-01 | A file saved in the tab, compressed or not, opens in desktop Blender with every object, modifier, material and animation in it. |
| EN-02 | A desktop file that is opened and saved in the tab is unchanged when desktop Blender opens it again. |
| EN-03 | Smooth subdivision gives the same shapes as desktop Blender: as a modifier at levels 1 to 3, simple, with creases, on an open sheet, on a rigged shape, in Multires and in geometry nodes. |
| EN-04 | Voxel remesh gives the same shapes as desktop Blender, as a modifier at three sizes and as a command, and a shape survives becoming a volume and back in geometry nodes. |
| EN-05 | What worked in the public build still matches: arrays, bevels, text, shape keys, and a rig that moves a shape. |
| EN-06 | The tab reads a desktop file, and a file it saved itself, as they were. |
| EN-07 | After every one of 120 random edits, undos and redos, the page has exactly the shape that Blender has. |
| EN-08 | A typical bevel on an open shape of 50,000 faces reaches the page in less than 300 ms in Chromium, and 500 ms in other browsers. |
| EN-09 | That bevel sends under 1,000 of 100,000 triangles, and a place that is drawn leads back to its face. |
| EN-10 | An edit that fails says why, and the engine goes on. A saved file opens again. |
| EN-11 | Undo, redo and saving keep the texture layout and the colours of 300 shapes. |
| EN-12 | An edit that starts twelve threads of its own comes back. |
| EN-13 | Cutting, joining and overlapping with both exact methods, Skin and convex hulls give the same shapes as desktop Blender. Even quads (QuadriFlow) give a closed shape within 5% of its faces and 1% of its area, because rounding decides where the quads go. |
