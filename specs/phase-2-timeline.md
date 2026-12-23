# Phase 2: timeline and interactions

## Purpose

An author with a model can make it move and react to visitors, without writing code. The scene format from phase 0 already describes animations and reactions. This phase makes them editable.

## Decisions

- **An open animation is always recording.** Changing something while an animation is open writes a key at the playhead. There is no separate record button to forget. The cost is that the author must choose Done before changing the scene itself, so the editor says on screen that it is recording.
- **One row per aspect.** Position X, Y and Z share a row, because people think "it moves", not "its Y moves".
- **The editor and the player draw through the same code**, so what is scrubbed is what visitors get.

## Not in this phase

- Scroll reactions. They depend on how a published page is laid out, so they belong to phase 3.
- Animating colour or opacity on imported models.
- Curve editing beyond the five easings, copying keys, and selecting several keys at once.
- Editing a model's own clips. They can be played, not changed.

## Acceptance criteria

### Recording

| ID | Proof | Criterion |
| --- | --- | --- |
| P2-01 | auto | "New animation" opens an empty animation, and the 3D view names the animation being recorded. |
| P2-02 | auto | While an animation is open, a change to position, rotation, scale, colour or opacity becomes a key at the playhead. The object's resting values do not change. |
| P2-03 | auto | The first key of a property after 0 s also records its resting value at 0 s, so there is a movement to see. |
| P2-04 | auto | Dragging a handle records only what that handle controls, and only the axes that moved. |
| P2-05 | auto | A recorded turn takes the short way round. |
| P2-06 | auto | A named part of a model can be animated on its own. |
| P2-07 | auto | "Use the current view" records a camera move, and "Visitor's view" shows the scene through that camera. |
| P2-08 | auto | Done returns everything to its resting place. |

### Timeline

| ID | Proof | Criterion |
| --- | --- | --- |
| P2-09 | auto | The playhead moves by dragging and by arrow keys, and the 3D view shows that moment. |
| P2-10 | auto | Play runs from the playhead and stops at the end. A looping animation carries on. |
| P2-11 | auto | A key moves by dragging or arrow keys in steps of 0.05 s, stops at its neighbours and at both ends, and one drag is one undo step. |
| P2-12 | auto | Easing can be changed, and a key, a row or a whole animation can be deleted. |
| P2-13 | auto | An animation cannot be made shorter than its last key. |
| P2-14 | auto | Adding a key to a row at the playhead does not change what is on screen at that moment. |
| P2-15 | auto | Undo reverses each of these edits, and animations and reactions survive a reload and a project file. |

### Reactions

| ID | Proof | Criterion |
| --- | --- | --- |
| P2-16 | auto | A click, a mouse arriving, a mouse leaving, a key press or the page opening can play or pause an animation, play a model's clip, show or hide an object, or open a link. A page opening cannot open a link. |
| P2-17 | auto | Only https links are accepted. Anything else is refused with a reason and is not saved. |
| P2-18 | auto | An animation that nothing plays says so, and offers to fix it in one press. |
| P2-19 | auto | A reaction made in the editor works in the preview, which uses the real player. |
| P2-20 | auto | Deleting an animation or an object also deletes the reactions that need it, and nothing else. |

### Quality

| ID | Proof | Criterion |
| --- | --- | --- |
| P2-21 | auto | Any series of edits leaves a scene that passes validation. |
| P2-22 | auto | On a 390 px wide phone, an animation can be made and played, with no sideways scrolling. |
| P2-23 | auto | The timeline and reactions have no accessibility violations that an automated checker can find, at WCAG 2.1 AA. |
| P2-24 | person | Someone who has never seen Veyra makes an object move when it is clicked, without help, in ten minutes. |
