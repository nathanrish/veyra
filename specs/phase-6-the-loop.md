# Phase 6: shape, look, animate, play, in one scene

Decided by Rishinath on 23 December 2026: "I need a blender combined with unreal engine in browser", as a proof of concept, with cameras "so user can set one or more camera angles and decide the journey".

## Purpose

One person makes one small scene from nothing, in the studio, in under ten minutes:

1. **Shape** a thing by pulling, extruding, insetting and bevelling its faces and edges.
2. **Look:** give it materials and light.
3. **Animate** it on the timeline, which phase 2 built.
4. **Frame** it with several cameras, and order them into a journey.
5. **Play** it, with controls, physics and rules, which phase 4 began.

It is a thin version of each step, joined up. It does not try to match either program.

## Decisions

| Question | Choice | Why, and what it costs |
| --- | --- | --- |
| Own mesh code or a library? | Our own small set of operations in `packages/core`, with no 3D code in it. | No maintained library with an open licence does this. See below. Costs us tests for every operation. |
| How is an edited shape stored? | As corners and many-sided faces in the scene, not as triangles or as a list of steps. | Faces stay whole, so they can be edited again. A scene grows by about 1 KB for every 30 faces. Phase 10 keeps the steps beside the scene, so they can be changed. |
| When does a box become editable? | On its first change in shape mode. Until then it stays a plain box. | Old scenes stay as they are, and physics keeps its exact, cheap outline for plain shapes. |
| What do edited shapes bump with? | Standing still: their real surface. Falling: the tightest outline without hollows. | Hollow falling things act as if they were filled. |
| Is a journey part of the timeline? | No. It is its own list of stops. A stop names a camera, how to get there, and what moves on to the next one. | A timeline has one clock, and a journey may wait for a click. A scene uses a journey or an animated camera, not both. |
| Who has the camera in a game? | The journey runs first, as an opening. Then the player's camera takes over, unless a rule shows another. | One owner at a time, so they never fight. |
| Can a visitor hurry the opening? | Yes. A tap, Enter or Space goes to its next stop, and Play again skips it. | Nobody should wait through it twice, and a stop that waits for something impossible can never trap a visitor. |
| How does scrolling lead a journey? | The page's length is shared evenly between the stops that wait for it, and scrolling back goes back. | With one section for each stop, every section gets its own picture without any settings. |

### Libraries looked at on 23 December 2026

| Library | Licence, last release | Finding |
| --- | --- | --- |
| [three-mesh-halfedge](https://www.npmjs.com/package/three-mesh-halfedge) | MIT, 2022 | A data structure with adding, removing and cutting. No extrude or bevel. Not maintained. |
| [@amanyadev/half-edge](https://www.npmjs.com/package/@amanyadev/half-edge) | MIT, 2025 | The closest fit, but version 0.1.0 with a single release. |
| [manifold-3d](https://www.npmjs.com/package/manifold-3d) | Apache-2.0, December 2026 | Maintained. Joins and cuts whole solids, but does not edit faces. |
| [three-bvh-csg](https://www.npmjs.com/package/three-bvh-csg) | MIT, November 2026 | The same, and it works on three.js shapes directly. A candidate if cutting holes comes later. |

### Size

A visitor's first download is 186 KB of the 250 KB allowed. Visitors need only to draw an edited shape, which uses code three.js already has. The operations load in the studio alone. The limit stays at 250 KB.

### Limits

2,000 faces in one shape, and 20 cameras and 40 stops in a scene. Past a limit, the operation is refused with the reason.

## Not in this phase

Sculpting, curves, joining and cutting solids, skeletons, painted textures, film-quality rendering, large worlds, playing together, and code or node graphs for rules.

## Acceptance criteria

### Shape

| ID | Proof | Criterion |
| --- | --- | --- |
| P6-01 | auto | In shape mode, a click chooses a face, an edge or a corner of a shape. Shift adds to the choice. The chosen parts are plain to see. |
| P6-02 | auto | Chosen parts can be moved, turned and resized, by dragging or by typing a number, and the faces around them follow. |
| P6-03 | auto | Extruding a face or several touching faces pulls them out with new sides around them. |
| P6-04 | auto | Insetting makes a smaller face inside a chosen one, never larger than fits. |
| P6-05 | auto | Bevelling chosen edges, or all of them, cuts or rounds them by a chosen width, never wider than fits. |
| P6-06 | auto | Chosen faces can be deleted, and a hole can be filled. |
| P6-07 | auto | After any series of these on a closed shape, it is still closed, with no face inside out, except where faces were deleted. |
| P6-08 | auto | Each operation is one undo step. Saving, reopening and publishing keep the shape exactly. |
| P6-09 | auto | Everything in shape mode can be done by keyboard, and on a phone. |

### Look

| ID | Proof | Criterion |
| --- | --- | --- |
| P6-10 | auto | A shape's surface can be set from rough to mirror-like, from plastic to metal, and made to glow. Six ready-made materials set all of these at once. |
| P6-11 | auto | Chosen faces can have a colour of their own. They keep it while the shape is edited, when the shape's own colour changes, and when published. |
| P6-12 | auto | Lamps can be placed in a scene, next to sunlight and soft light. A lamp lights what is near it, can be pressed in the 3D view, and can be carried by something that moves. A scene can have up to eight. They cast no shadows. Metal has surroundings to reflect. |

### Cameras and the journey

| ID | Proof | Criterion |
| --- | --- | --- |
| P6-13 | auto | "Add camera" keeps the present view as a new camera. Each one can be named, looked through, moved, copied and deleted, and shows in the scene where it stands. |
| P6-14 | auto | A camera can look at a thing, and keeps it in view while the thing moves. |
| P6-15 | auto | Cameras can be ordered into a journey. Each stop has a way to arrive, either a cut or a smooth move with its length and pace. |
| P6-16 | auto | Each stop says what leads on to the next: a time, a click, the page's scroll, or something happening in the scene. The same camera can be used by several stops. |
| P6-17 | auto | A smooth move never flips, tips over or jumps, even between cameras that face opposite ways. |
| P6-18 | auto | The journey can be played from any stop in the studio, and looks the same on a published page. |
| P6-19 | auto | A rule can show a camera, such as when a coin is touched. |
| P6-20 | auto | With reduced motion, smooth moves become cuts. On a phone held upright, each camera still shows its whole subject. |
| P6-21 | auto | Deleting a camera that is in use says where, and undo brings back its stops too. |

### Play

The criteria for making games in the studio are P4-15, P4-16, P4-19 and P4-20 in [phase 4](phase-4-games.md). They are released with this phase.

### The whole

| ID | Proof | Criterion |
| --- | --- | --- |
| P6-22 | auto | A test in a real browser goes the whole way: a box becomes a new shape, gets a material and an animation, is framed by three cameras in a journey, and is played as a game on a published page. |
| P6-23 | auto | Scenes from earlier phases open unchanged, and a visitor's first download stays within 250 KB. |
| P6-24 | person | Rishinath goes from an empty scene to a playable one in under ten minutes. |

## Order of work

Cameras and the journey first, since they were asked for by name and stand on code that exists. Then shape, look, and making games. Each is released when its own criteria pass.
