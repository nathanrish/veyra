# The engine: Veyra's own build of Blender

The studio is to model, rig and animate with Blender's own engine, compiled to run in the browser. The public build it was tried with has faults that lose people's work without saying so. This is our build of the same source, with those faults fixed, and a test that compares it with desktop Blender.

It is not part of the studio, the playground or a published page yet.

## Decisions

- **Build from pinned sources, and keep only our changes here.** `engine/patches` holds the difference from the public sources, so a new Blender version means applying a few patches again.
- **Fix saved files in the engine, not afterwards.** Blender's own answer to a gap between fields is an explicit padding field. Every build can read a file with one, and the build now stops if a gap appears anywhere else.
- **Desktop Blender is the judge.** The same scene is built in both, and the shapes must have equal counts of points and faces, and equal boxes, centres and areas.
- **The engine stays apart from the rest.** Blender is GPL, and so is everything in `engine/`. The rest of the repository does not import it.

## Not in this step

Sending only the changed part of a large shape, physics, sound, video, other browsers, and connecting it to the studio.

## Criteria

These are proved by `engine/test/run.mjs`, which needs a finished build and desktop Blender. They are not part of `npm run verify`.

| ID | Criterion |
| --- | --- |
| EN-01 | A file saved in the tab, compressed or not, opens in desktop Blender with every object, modifier, material and animation in it. |
| EN-02 | A desktop file that is opened and saved in the tab is unchanged when desktop Blender opens it again. |
| EN-03 | Smooth subdivision gives the same shapes as desktop Blender: as a modifier at levels 1 to 3, simple, with creases, on an open sheet, on a rigged shape, in Multires and in geometry nodes. |
| EN-04 | Voxel remesh gives the same shapes as desktop Blender, as a modifier at three sizes and as a command, and a shape survives becoming a volume and back in geometry nodes. |
| EN-05 | What worked in the public build still matches: arrays, bevels, text, shape keys, and a rig that moves a shape. |
| EN-06 | The tab reads a desktop file, and a file it saved itself, as they were. |
