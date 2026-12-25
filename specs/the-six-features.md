# The six features

Asked for by Rishinath on 24 December 2026: "I want 1,2,4,5,6. 3 also good. Let's go all in. Research and write stories and test cases to build". The numbers are those of the list they were answering.

This file holds what is shared: the findings, the order and the architecture. Each phase has its own spec with stories, criteria and test cases. What is built so far is in the table of the [README](../README.md).

## Verdict

| # | Idea | Can we build it? | Is it new? | Spec |
| --- | --- | --- | --- | --- |
| 1 | Objects that know what they are | **Yes, for a fixed list of kinds.** Not for any object. | In part. Roblox generates working cars from text, and research models find joints in a mesh. | [Phase 9](phase-9-things-that-work.md) |
| 3 | Build while it runs, for yourself | **Yes.** The player can already take a changed scene without restarting. | No. | [Phase 9](phase-9-things-that-work.md) |
| 4 | Branching time | **Yes, for Veyra's own shapes.** Rigs and clothes that adapt depend on Blender's engine. | In CAD, no. In a tool for scenes and games, rare. | [Phase 10](phase-10-change-the-past.md) |
| 2 | Direct it like a film | **Yes, with limits.** One person, whole body in view. Walking with the phone is built into Chrome on Android. On an iPhone it has to be estimated from the camera picture, which drifts. | Each half exists. Both in one link, with nothing to install, is rarer. | [Phase 11](phase-11-direct-it.md) |
| 5 | Remembers your style | **Yes, as measured habits you can read and change.** Not as a trained model: a few scenes are too few to train one. | We found no tool that does this from your own past scenes. One round of searching does not prove there is none. | [Phase 12](phase-12-your-style.md) |
| 3 | Build while friends play | **Yes, for small rooms.** It needs a server that Veyra does not have. | No. Several tools let people build together. | [Phase 13](phase-13-build-while-they-play.md) |
| 6 | Film a room, get clean parts | **Not yet at the promised quality, and not for free.** One object from one photo can be tried now. | Active research. | [Phase 14](phase-14-from-a-photo.md) |

**No single one of the six is a safe edge by itself.** The edge is that they share one scene: what you film, act, import or let an AI make becomes ordinary steps that you can change later, in a link that already runs. Phase 10 makes that true, so it is the phase to protect if time is short.

## Order

| Order | Phase | What can be shown at the end | Waits for |
| --- | --- | --- | --- |
| 1 | 9, first slice | Drop in a door, a car and a lamp. They work at once, and you change the room while walking in it. | Nothing |
| 2 | 10 | Change step 3 of 40, and everything after it follows. Try two versions side by side. | Nothing. Its rig stories wait for Blender's engine. |
| 3 | 9, the rest | Import a model, and Veyra says "this looks like a door". Cloth, glass and the other kinds. | Nothing |
| 4 | 11 | Act in front of a webcam and a character does it. Then film the scene with a phone. | Nothing. The phone and the computer talk directly |
| 5 | 12 | A plain new scene takes on your own look in one press. | Several finished scenes by one person |
| 6 | 13 | Friends walk around a level while you build it. | The relay |
| 7 | 14 | A photo of a chair becomes a chair in the scene. | Its trial. If that fails, the phase stops. |

Phase 9 goes first because it is the ten-second video. Phase 10 follows at once because every later feature should produce steps. Adding steps afterwards would mean rebuilding each of them.

## Architecture

```
  shape, import, act, film, style, photo, AI          each is a way to make steps
                      |
                      v
        recipe: the ordered steps, with branches      studio only, in the project file
                      |  rebuild
                      v
              scene (today's format + kinds)          the only thing a visitor downloads
                      |
          +-----------+------------+
          v                        v
   stage in the studio       published page           the same player runs both
          |
          v
    relay (phase 13): passes messages on, keeps nothing
```

| Decision | Why | What it costs |
| --- | --- | --- |
| The scene stays the contract, and the recipe sits beside it. | Published pages stay small and do not reveal how a scene was made. Old scenes keep working. | The two must agree. A test rebuilds every recipe and compares. |
| Every feature writes steps through one function. | Undo, branches, live building and the AI co-creator then work for all of them. | Existing edits must move to it first. |
| A step describes its target ("the top of what step 4 pulled out") and never stores a face number. | Numbers silently hit the wrong face. See the measurements. | Some targets become unclear after a change, and Veyra must ask. |
| A kind is data in the scene. Its behaviour is code in the player. | A scene from a stranger stays safe to open. | New kinds need a Veyra release. |
| Camera pictures and photos are handled on the person's own device. | Privacy, and no hosting cost. | Slower on weak computers. Phase 14 may need to break this, and would ask first. |
| The host's browser runs the game for its guests. | No game servers to pay for. | The room pauses when the host leaves. |

**The AI co-creator stays.** It becomes one more thing that makes steps. It may only choose from Veyra's named steps and never sends code to run. It is not specified here, because who pays for the model is not decided.

## What was measured

On 24 December 2026, in a cloud computer with 4 processor cores and no graphics chip. Phones were not tested.

| Question | Result |
| --- | --- |
| Do face numbers survive a change to an earlier step? | **No.** In all three cases tried (an inset added before, a face deleted before, edges bevelled before) the recorded number pointed at a wrong face, without an error. A description found the right one each time. |
| How long does a rebuild take on Veyra's shape code? | 50 steps: 71 ms. 200 steps: 569 ms, ending at 806 faces. Long recipes need saved points along the way. |
| Can the physics engine that Veyra ships do a hinge, a car and cloth? | Yes, all three. The door stopped at 90.5 degrees with a limit of 90. The car drove 25 m in 5 seconds. Cloth took 0.9 ms a step at 12 by 12 points, 1.5 ms at 20 by 20 and 4.1 ms at 32 by 32. A step has 16.7 ms. |

From the separate trial of Blender's engine in a browser tab, reported the same day:

- A script can model, rig, animate and export a character in about 1 second.
- Modifiers rebuild in 3 to 4 ms. Recorded edits can be replayed, with the same trouble with face numbers.
- Merging two versions object by object works. Merging inside one mesh was not tried.
- In that build Subdivision Surface does nothing, voxel Remesh returns an empty mesh, and files saved in the tab need a repair before desktop Blender opens them.

## What others already have

| Idea | Found |
| --- | --- |
| 1 | [Roblox's 4D generation](https://devforum.roblox.com/t/beta-4d-generation-unlock-new-types-of-gameplay/4331818) makes new cars with four wheels, or single-piece objects, from text. [CubePart](https://about.roblox.com/newsroom/2026/05/cubepart-roblox-open-vocabulary-part-controllable-3d-generator) also splits existing models into named parts, and says that telling front-left from rear-right still needs work. [Particulate](https://huggingface.co/rayli/Particulate/blob/main/README.md) finds parts and joints in a model in about 10 seconds by its own account. Its code is Apache-2.0 and its weights CC-BY-4.0. Its setup uses an Nvidia graphics chip, and [its paper](https://arxiv.org/pdf/2512.11798v2) reports weak results on unusual objects. |
| 2 | [Rokoko Vision](https://www.rokoko.com/products/video) turns an uploaded video into motion in the browser. It removed live webcam capture, and its free plan covers 30 seconds a month. [PocketCam](https://superhivemarket.com/products/pocketcam-virtual-camera/faq) films in Blender with a phone's browser, tested on iPhone only. Its paid edition [estimates position from the phone's camera picture](https://superhivemarket.com/products/pocketcam-virtual-camera/docs), and says that some drift is normal. |
| 3 | [PlayCanvas](https://developer.playcanvas.com/user-manual/editor/realtime-collaboration), [Unity Studio](https://unity.com/blog/unity-studio-real-time-collaboration), [Roblox](https://create.roblox.com/docs/projects/collaboration) and [Nilo](https://nilo.io/articles/free-online-game-creators-2026) let people build together. [The Hello Engine](https://www.patreon.com/HelloEngine/posts/modev-online-161467093) shows a world being changed in a live session. |
| 4 | [Onshape](https://onshape.com/en/features/branch-merge-cad) branches and merges CAD models. [Plasticity's request](https://plasticity.canny.io/feature-requests/p/parametric-history) for a changeable history has 354 votes, so people want it. |
| 5 | [PEGAsus](https://arxiv.org/pdf/2602.08198) learns a look from a reference shape, in research. [Spline's style transfer](https://docs.spline.design/spline-ai/ai-style-transfer) made pictures, not scenes, and is marked as deprecated. |
| 6 | [SceneAnything](https://arxiv.org/pdf/2611.25340) turns a video into separate named objects in Blender. Its authors report a median of $47 in model use for one scene, and had not released the code in the version read. [SAM 3D Objects](https://github.com/facebookresearch/sam-3d-objects) rebuilds objects from one photo and [asks for a graphics chip with 32 GB](https://huggingface.co/spaces/HorizonRobotics/EmbodiedGen-Texture-Gen/blob/main/thirdparty/sam3d/doc/setup.md). [TripoSR for the browser](https://huggingface.co/cgb/triposr-onnx-webgpu) is MIT-licensed, handles one object, and downloads about 485 MB. |

## About the numbers in the specs

Limits such as "95 of 100" or "under 300 ms" are targets chosen for this plan, not results. Where a first slice shows that one is wrong, the spec changes with the reason.

## What it costs to run

| Phase | Hosting |
| --- | --- |
| 9, 10, 12 | Nothing new. |
| 11 | The motion model is a file on the site. The phone needs the site for a moment to find the computer, and the free database does that. |
| 13 | The relay. [Cloudflare's free plan](https://developers.cloudflare.com/durable-objects/platform/pricing) allows 100,000 requests a day and counts 20 incoming messages as one. Eight people sending 10 messages a second use 14,400 an hour, so **about 7 hours of full rooms a day**. Its page does not say whether a card is needed. |
| 14 | On the person's own computer: nothing. With rented graphics chips: a cost for every photo, to be decided after the trial. |

## Decisions for Rishinath, when their phase comes

1. **Relay (phase 13):** an account at Cloudflare, or another host. Only Rishinath can open it.
2. **Rented graphics chips (phase 14):** only if the trial on people's own computers fails.
3. **Real people:** a style test needs scenes by one person, and several cases need phones. They are marked `person`.
