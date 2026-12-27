# Phase 16: ready-made characters

Rishinath asked for a library of rigged characters from existing free sources, not built from scratch, and chose cartoon characters first and realistic people next. You press Knight, and a knight stands in the scene who can walk, sit, cheer and copy what you do in front of a webcam.

Phase 15 is the Blender engine in the studio, planned on its own branch.

## Decisions

- **The first set is KayKit, by Kay Lousberg:** the Adventurers and Skeletons packs, nine characters that share one skeleton. They are in the public domain (CC0), so they can sit in an open-source repository and in anybody's published page, without credit.
- **The everyday people are Microsoft Rocketbox's:** twelve of its 115, with an MIT licence. That licence asks to be in every copy, so it is written into each file. Their FBX files go through Blender once, on the way to ours ([people.py](../scripts/people.py), then [people.mjs](../scripts/people.mjs)).
- **Mixamo and Quaternius are left out.** [Adobe](https://community.adobe.com/questions-696/mixamo-faq-licensing-royalties-ownership-eula-and-tos-589400) does not let Mixamo's files be handed out, and [Quaternius' licence](https://quaternius.com/license.html) has not allowed it since August 2026, though some pack pages still say CC0. A library hands files out.
- **Our copies are made by a script** ([characters.mjs](../scripts/characters.mjs)) from KayKit's own repositories, and kept in ours. A build needs nothing from elsewhere, and nobody's browser asks another site for a character.
- **Each has 16 or 17 animations with plain names,** such as Walk, Sit down and Cheer, instead of KayKit's 76 or 95. That takes a character from 3.5 MB or more to under 0.4 MB.
- **Their hands are empty.** KayKit's come with every weapon in their hands at once. Empty hands suit any story.
- **They stand instead of holding their arms out,** also while the scene is being built.
- **A character that is added is not the player yet.** Many scenes need bystanders. The studio says how to walk as it.
- **Two of the same character share one file,** so a crowd stays small.

## Not in this phase

Changing clothes, faces or colours, things to hold, characters made by users for others, and moving animations from one character to another. Characters in the open playground.

## Slices

**16A:** S16-1 and S16-2, with KayKit's nine. **16B:** S16-3, realistic people, which begins with a trial of [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (115 people, MIT licence, FBX files).

## Stories and criteria

### S16-1: Pick a character

As someone making a scene, I pick a character from pictures and it is there, alive, so I never have to find, rig or animate one.

| ID | Proof | Criterion |
| --- | --- | --- |
| P16-01 | auto | "Characters" in the add bar shows the characters with pictures and names. One press puts that one on the floor, standing, in a free place, selected. |
| P16-02 | auto | It is a character at once: made the player, it stands, walks and runs with its own animations. |
| P16-03 | auto | Every character has the animations Idle, Walk, Run, Jump, Cheer and Sit, and a reaction can play each of them. |
| P16-04 | auto | "Act it" works on it with no joint to press. |
| P16-05 | auto | Adding one is a single step to undo. Saving, reopening and publishing keep it, and a published page asks no other site for it. |
| P16-06 | auto | The same character twice is one file in the project and in the published page. |

### S16-2: Light, safe and honest

As the owner of Veyra, I can hand these files to anybody.

| ID | Proof | Criterion |
| --- | --- | --- |
| P16-07 | auto | Each of KayKit's files is under 500 KB, and every file is between 1.4 and 2.1 units tall in the scene, stands on the floor and can be opened by the player's own rules for models. |
| P16-08 | auto | Characters and pictures are fetched only when they are asked for. If one cannot be fetched, the studio says so, and the scene stays as it was. |
| P16-09 | auto | The licence is beside the files, and the picker says who made them. |
| P16-10 | auto | The picker works by keyboard alone and at the size of a phone. |
| P16-11 | person | Rishinath picks characters for a scene and is happy with how they look and move. |

### S16-3: Realistic people

As someone making a scene about today, I pick everyday people.

| ID | Proof | Criterion |
| --- | --- | --- |
| P16-12 | auto | At least eight everyday people, of different ages, builds and skin colours, are in the picker, and do all that S16-1 says. They have no Jump, which Rocketbox has no animation of, and Wave and Talk instead. |
| P16-13 | auto | Each is under 1.5 MB, with pictures sharp enough to look like a person from two metres away. |
| P16-14 | auto | The MIT licence asks to be in every copy, so each file carries it, also into a published page. |

## Test cases

| ID | Proves | Level | Case |
| --- | --- | --- | --- |
| T16-01 | P16-01, P16-02 | browser | In an empty project, add each of them. None stands in another or in the box, and each stands on the floor. Make the knight the player and hold a key: it walks, then runs, then stands again. So do an older woman and a boy. |
| T16-02 | P16-03, P16-07, P16-09 | unit | Open every file of the list. Its size, height, foot, skeleton and animations are as promised, the licence names KayKit and CC0, and no file is there that the list does not have. |
| T16-03 | P16-04, P16-12 | browser | Record a take with the knight from the test video, and one with the older man. The right hand goes over its shoulder and the left one does not. |
| T16-04 | P16-05, P16-06 | browser | Add two knights, undo one and redo it. Reopen the project: both are there. The published page has one knight.glb, and shows both. |
| T16-05 | P16-08 | browser | Open the studio: no character was fetched. Block the knight's file and add it: a message says so, and the scene is unchanged. Let it through: it works. |
| T16-06 | P16-10 | browser | Open the picker and add a mage by keyboard, then again by touch at phone size. The accessibility checker finds nothing. |
| T16-07 | P16-11 | person | Rishinath adds three characters to a scene and plays it. |
| T16-08 | P16-12, P16-13 | trial | Convert three Rocketbox people, one of them a child. Compare size, look and movement with the limits, before the rest are made. |
| T16-09 | P16-12, P16-13, P16-14 | unit | As T16-02, for the people. Their walk and run stay on the spot, and each file holds the MIT licence. |
