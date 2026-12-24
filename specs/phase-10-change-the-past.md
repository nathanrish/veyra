# Phase 10: change the past

Idea 4 of [the six features](the-six-features.md). Every scene keeps its recipe. You can change step 3, and the steps after it are done again on top.

This replaces the decision in phase 6 that steps can only be undone.

## Decisions

- **The recipe is the project, and the scene is its result.** Published pages get only the scene.
- **Steps describe their targets.** First by origin ("the end face of what step 4 pulled out"), then by direction, place and size. If two faces fit equally well, Veyra asks. It never picks silently.
- **A step that no longer fits is kept and marked.** Later steps that do not need it still run. Nothing is thrown away.
- **Saved points make long recipes quick.** A rebuild starts from the nearest one before the change.
- **Branches are cheap copies of the recipe, merged thing by thing.** Merging inside one shape is left out: nobody could check the result.
- **Veyra's own shapes come first.** Skeletons and clothes need Blender's engine, and are stories of their own.

- **A change is stored as the values it sets.** Moving a box sets only the axes that moved, so an earlier change to the others stays. When two steps set the same value, the later one wins. Deleting, duplicating and work on shapes are stored as what they do, because their effect depends on what is there.
- **A face is known by the step that made it and the faces it came from.** The names stand beside the shape and never in the scene. An edge is where two such faces meet.
- **A step that breaks something is left out whole.** After each step, the scene has to be valid.
- **The saved scene wins.** If the steps do not lead to it, it becomes the first step of a new history, and the author is told.
- **Ids are never given out twice in one history.** Otherwise an old step could change a new thing.
- **A branch is called a version, and one of them is open.** Playing, publishing and the saved scene are about the open one.
- **Two versions remember what they last had in common.** That is where they parted, or what was brought in last, so the same question is not asked twice.
- **What belongs together is picked together.** A door with its parts is one thing. So is a group that was added or deleted as one.
- **A merge is one step, holding what it changed.** Later changes in the other version do not follow by themselves. They come in with the next merge.
- **Up to ten versions.** Ids are shared by all of them, so the same id never means two things.

## Not in this phase

Merging inside one shape, several people changing one recipe at the same moment, formulas between numbers, and recipes on published pages.

## Slices

**10A:** S10-1 to S10-3. **10B:** S10-4. **10C, waits for Blender's engine:** S10-5.

## Stories and criteria

10A and 10B are built. P10-20 waits for a run in Firefox and Safari's engine. Every other criterion is `later` until its slice is built.

### S10-1: See how it was made

As an author, I look back through the steps of a scene, so I understand how I or someone else made it.

| ID | Proof | Criterion |
| --- | --- | --- |
| P10-01 | auto | The history lists every step in words, such as "Pull out top, 0.4". It can be filtered to the selected thing. |
| P10-02 | auto | Choosing a step shows the scene as it was then, and changes nothing. A slider moves through all of them. |
| P10-03 | auto | Every way of changing a scene makes a step: shaping, colours, lights, animation, cameras, rules, kinds and import. |

### S10-2: Change an earlier step

As an author, I change a number from forty steps ago, so I never have to redo the work after it.

| ID | Proof | Criterion |
| --- | --- | --- |
| P10-04 | auto | A step's numbers can be changed, and the step can be turned off, deleted, moved, or have a new one put before it. The later steps are done again. |
| P10-05 | auto | Later steps hit the same part as before, even when an earlier change adds, removes or renumbers faces. |
| P10-06 | auto | The change can be seen while a number is dragged. With 100 steps, a rebuild takes under 300 ms on an ordinary laptop. |
| P10-07 | auto | Animations, rules, cameras and kinds that use a changed thing stay joined to it. |
| P10-08 | auto | Changing the past is itself one undo step. |

### S10-3: When a step no longer fits

As an author, I am told what a change has broken, so that nothing goes wrong behind my back.

| ID | Proof | Criterion |
| --- | --- | --- |
| P10-09 | auto | A step whose target is gone or unclear is marked, with the reason and the likely parts lit up. The author can press the right one, turn the step off, or take the change back. |
| P10-10 | auto | Steps that do not depend on a marked step are still done. |
| P10-11 | auto | A scene with marked steps can be saved, played and published, after saying what is marked. |

### S10-4: Two versions of the same scene

As an author, I try another version without losing the first, so I can be bold.

| ID | Proof | Criterion |
| --- | --- | --- |
| P10-12 | auto | A branch can begin at any step, have a name, and be opened, renamed and deleted. The last one cannot be deleted. |
| P10-13 | auto | Two branches can be seen side by side from the same camera, with what differs marked. |
| P10-14 | auto | A branch can be merged into another. Things changed in only one of them are taken over. For a thing changed in both, the author picks one, and sees both before choosing. |
| P10-15 | auto | A merge never leaves a rule, an animation or a camera pointing at something that is gone. It is one undo step. |

### S10-5: Characters that adapt

As an animator, I make a character taller at step 3, and its skeleton, clothes and movements still fit.

These need Blender's engine in Veyra. The trial has shown that rigging by script and rebuilding modifiers work in a tab. It has not tried clothes, or a changed body under a finished rig.

| ID | Proof | Criterion |
| --- | --- | --- |
| P10-16 | later | After a change of height or limb length, joints lie inside the limbs they move, and existing movements play without the feet sliding or sinking. |
| P10-17 | later | Clothes made on the character follow the new body, and do not cut through it in its resting pose. |
| P10-18 | later | If the change is too large to follow, the step is marked as in S10-3. |

### S10-6: Old and large projects

As an author, I keep my old projects, and new ones do not grow without end.

| ID | Proof | Criterion |
| --- | --- | --- |
| P10-19 | auto | A project from an earlier phase opens with its scene as the first step, and looks the same. |
| P10-20 | later | Rebuilding a recipe gives exactly the saved scene, every time and in every browser that Veyra supports. If not, the saved scene is kept and the author is told. |
| P10-21 | auto | A recipe of 1,000 steps with ten branches stays under 5 MB, without models. The author can fold old steps into one, after a warning that it cannot be undone later. |
| P10-22 | auto | A published page contains no recipe. An author who shares a project file is told that it does. |

## Test cases

| ID | Proves | Level | Case and expected result |
| --- | --- | --- | --- |
| T10-01 | P10-01, P10-02 | browser | Make ten different changes. The list has ten readable lines. Slide to the third: the picture matches one taken then, and the project is unchanged. |
| T10-02 | P10-03 | unit | Walk through every change the studio can make. Each adds one step, and rebuilding gives the same scene. The test fails if a new kind of change has no step. |
| T10-03 | P10-04 | unit | Turn off, delete, move and insert each kind of step in a fixed recipe. The result equals the same steps done by hand. |
| T10-04 | P10-05 | unit | Pull out the side of a box, then the top of that arm. Then, before both: inset the front, delete the bottom, bevel all edges. The second pull is still on the arm's top in all three. These are the cases that failed with face numbers on 24 December 2026. |
| T10-05 | P10-05 | unit | 1,000 random recipes from a fixed seed, each with one earlier change. Every step hits the part of the same origin or is marked. None hits another part. |
| T10-06 | P10-05 | unit | Pull out two equal faces of a turned box, then change the first. Symmetry never swaps the two. |
| T10-07 | P10-06 | unit | 100 steps ending near 400 faces. Changing step 3 takes under 300 ms, and changing step 95 under 50 ms. |
| T10-08 | P10-06 | browser | Drag a number of step 3. The picture follows, and the page never freezes for longer than 100 ms. |
| T10-09 | P10-07 | browser | Animate a box, make it the goal of a rule, aim a camera at it and make it a door. Then change its first size. All four still work. |
| T10-10 | P10-08 | unit | Change step 3 of 40 and undo once. The scene and the recipe are exactly as before. |
| T10-11 | P10-09, P10-10 | browser | Delete the step that made an arm which a later bevel uses. The bevel is marked and says why, and a later recolouring of the floor still happens. Press another edge: the mark goes. |
| T10-12 | P10-09 | unit | Make two faces fit a description equally well. The step is marked as unclear, and both are named. |
| T10-13 | P10-11 | browser | Publish with one marked step. The dialog names it, and the page shows the scene without it. |
| T10-14 | P10-12, P10-13 | browser | Branch at step 5, move one box and compare. Only that box is marked. Changing either branch leaves the other's file unchanged. |
| T10-15 | P10-14 | unit | One side moves A, the other recolours B: both are in the merge. Both sides change C: nothing is merged until C is chosen. Merging the same branch twice changes nothing. |
| T10-16 | P10-15 | unit | One side deletes a lamp, the other adds a switch for it. The merge asks. Either answer gives a valid scene. |
| T10-17 | P10-16 | browser | Make a rigged character 30% taller. Every joint lies inside its limb, and a standing foot moves less than 1 cm in the walking clip. |
| T10-18 | P10-17, P10-18 | browser | The same with a shirt: no part of the body shows through at rest. At five times the height the step is marked, and nothing is broken. |
| T10-19 | P10-19 | browser | Open the saved projects from every earlier phase. The pictures match, and the history has one step. |
| T10-20 | P10-20 | unit | Rebuild every recipe in the test set twice and compare it with the saved scene. Change one number in the saved file: Veyra keeps the saved scene and says so. |
| T10-21 | P10-20 | browser | Rebuild one long recipe in Chrome, Firefox and Safari's engine. The scenes are equal. |
| T10-22 | P10-21 | unit | Make 1,000 steps and ten branches. The file is under 5 MB. Folding the first 900 leaves the scene the same. |
| T10-23 | P10-22 | browser | Publish, and search the files for step names and old values. There are none. |
| T10-24 | P10-04 | person | Someone new to 3D makes a change to an early step without help, and says what happened to the later ones. |
