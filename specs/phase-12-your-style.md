# Phase 12: your style

Idea 5 of [the six features](the-six-features.md). Veyra learns how your scenes look and gives a new one the same look.

## Decisions

- **Measured habits, not a trained model.** A person has a handful of scenes, far too few to train on. Colours, surfaces, light, edge roundness, lenses and pace can be measured, shown in words and corrected.
- **You choose what it learns from.** Nothing is learned in the background, and scenes that came with Veyra are left out unless changed.
- **Applying is a suggestion with a slider.** It shows before and after, and is one step in the history.
- **It changes the look, never the content.** What things are, where they stand, and the rules of a game stay the same.
- **A habit is what more than half of the scenes share.** They need not be equal, only near one another. Anything less is said to be no habit.
- **Differences come before colours.** Things take the nearest colour of the style. Where that would hide a clear difference, they take a lighter or darker shade, or go only part of the way. A floor or wall that fills most of the scene does not count as what stands out.
- **What others bump into is not rounded.** Only plain boxes and cylinders without a part in a game get rounder edges, so a game goes as before. Games also keep their camera.
- **Pace is for what comes next.** Animations that exist keep their length. New movements and camera stops start with the author's pace.
- **A scene with more than 300 colours keeps them.** It gets everything else.
- **A style is a small file on your device.** It can be shared on purpose. It contains no scene and no model.

## Not in this phase

Copying the style of a named artist, learning from pictures, drawing new textures, changing the shape of models, and learning from other people's scenes without being asked to.

## Stories and criteria

Built. What is left is the blind test with people (P12-11).

### S12-1: Learn my look

As a returning author, I choose some of my scenes and Veyra tells me what my style is.

| ID | Proof | Criterion |
| --- | --- | --- |
| P12-01 | auto | The author picks at least three projects. Veyra makes a style with colours, surfaces, light, edge roundness, camera lenses and pace of movement. |
| P12-02 | auto | Each habit is said in words with its evidence, such as "warm light from the left, in 5 of 6 scenes". Where the scenes disagree, it says that there is no habit. |
| P12-03 | auto | Each habit can be changed, switched off or locked. Learning again never changes a locked one. |
| P12-04 | auto | The same scenes always give the same style. One unusual scene does not take over the rest. |

### S12-2: Use my look

As an author, I give a new scene or an imported model my look in one press.

| ID | Proof | Criterion |
| --- | --- | --- |
| P12-05 | auto | A style can be used on a whole scene, on one thing, or on everything new from now on. |
| P12-06 | auto | Before and after can be compared, with a slider from none to full. Keeping it is one step in the history. |
| P12-07 | auto | Things keep their part in the picture: what stood out still stands out, and things with different colours do not become the same. |
| P12-08 | auto | Places, sizes, names, kinds, rules and lasting time of animations are unchanged. |
| P12-09 | auto | Text and marks on things that could be read before can still be read. Marks on the floor or against the sky stay clearly different, but are not held to a reading contrast. |
| P12-10 | auto | Imported models get the light and their surfaces adjusted. Their painted textures stay as they are, and Veyra says so. |

### S12-3: It feels like mine

As an author, I recognise my own hand in the result.

| ID | Proof | Criterion |
| --- | --- | --- |
| P12-11 | person | In a blind test with an author of at least six scenes, people who have seen those scenes pick the styled one as the author's in at least 7 of 10 tries, where guessing gives 5. |

### S12-4: Keep it and share it

As a team, we use one look, and I keep mine to myself if I like.

| ID | Proof | Criterion |
| --- | --- | --- |
| P12-12 | auto | Learning and using a style send nothing anywhere. A style can be deleted for good. |
| P12-13 | auto | A style can be saved as a file and opened by someone else. It holds no names, models or scenes. A damaged file is refused with the reason. |
| P12-14 | auto | Everything works by keyboard and on a phone, and no habit is shown by colour alone. |

## Test cases

| ID | Proves | Level | Case and expected result |
| --- | --- | --- | --- |
| T12-01 | P12-01, P12-02 | unit | Make five scenes from a known recipe: a warm sun from the left, rough surfaces, small bevels and slow moves. The style names all four, with "5 of 5". |
| T12-02 | P12-02 | unit | Three scenes with three different lights give no habit for light. |
| T12-03 | P12-01 | browser | Choose two projects: Veyra says how many more it needs. The unchanged example scenes cannot be chosen. |
| T12-04 | P12-03 | browser | Lock the colours, switch off light, learn again from other scenes. The colours are the same and light stays off. |
| T12-05 | P12-04 | unit | Learn twice, and with the scenes in another order: equal results. Add one neon scene to nine calm ones: the calm colours stay. |
| T12-06 | P12-05, P12-06 | browser | Use a style on one thing, then on the scene at half strength, then undo twice. The scene is exactly as at first. |
| T12-07 | P12-07 | unit | Over 50 scenes, no two things with clearly different colours end up alike, and the strongest contrast stays on the same thing, floors and walls aside. |
| T12-08 | P12-08 | unit | Compare 50 scenes before and after. Only fields that belong to the look have changed. |
| T12-09 | P12-08 | browser | Style the finished coin game and win it with the same key presses as before. |
| T12-10 | P12-09 | unit | A light sign on a dark board keeps a contrast of at least 4.5 to 1 if it had that before. |
| T12-11 | P12-10 | browser | Style a scene with a textured model. The texture's file is unchanged, and the message is shown. |
| T12-12 | P12-11 | person | Ten blind tries with pairs of scenes, one styled and one with another person's style. At least 7 are right. |
| T12-13 | P12-12 | browser | Learn and apply while watching the network: no requests. Delete the style and reload: it is gone from storage. |
| T12-14 | P12-13 | unit | Save a style and search it for names, texts and models from the scenes: none. Open files with missing, endless and made-up values: each is refused with the reason. |
| T12-15 | P12-14 | browser | Do T12-06 by keyboard and at phone size. The accessibility checker finds nothing. |
