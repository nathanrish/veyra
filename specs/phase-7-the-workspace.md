# Phase 7: the workspace

The first five phases made the features work. This one makes Veyra look and feel like a professional 3D tool, because that is what "Blender combined with Unreal Engine, in a browser" promises before anyone has pressed anything.

The direction is an Unreal-style dark workspace with the simplicity of Spline. It comes before materials and game making, since both add tools to the same layout.

## Decisions

- **The picture comes first.** The 3D view gets the largest share of the screen, and nothing in the frame around it competes with it. The frame is a true neutral grey, with no tint, because a tinted frame changes how the colours in the picture look.
- **Four modes, one for each step of the loop: Shape, Look, Animate, Play.** A mode decides which tools are on screen. It never changes the scene. Each mode has one colour, used for its tab, what is selected and what is active, so a glance says which mode it is.
- **Every panel shows only what its mode is about.** The scene list stays the same in all of them, so nobody loses their place.
- **Words stay next to symbols that are not universal.** A symbol alone is used only where 3D tools agree on it, and it still has a name for a pointer resting on it and for a screen reader.
- **Light comes from surroundings, not from a flat number.** A scene's soft light now becomes a small studio with a sky, a ground and a few light panels. Things get highlights, metal has something to reflect, and the scene format does not change.
- **Colours are kept.** The picture is tone mapped with the neutral curve made for product pictures, so a chosen colour stays that colour, and only very bright light is rolled off.
- **What a visitor sees is what an author sees.** The new light is in the shared drawing code, so the playground and published pages get it too. Pages that are already published keep the look they were published with.

- **A computer without a graphics chip gets simpler light.** There the surroundings would make each picture take three times as long, so soft light falls back to a plain one from above and below. Scenes with metal keep the surroundings, since metal is black without them.

## Not in this phase

Panels that can be moved or torn off, a light theme for the studio, and several 3D views at once.

## Criteria

### The picture

| ID | Proof | Criterion |
| --- | --- | --- |
| P7-01 | auto | Soft light has a direction: a grey ball under soft light alone is brighter at its top than at its bottom, and a shiny one shows highlights. |
| P7-02 | auto | A shape in bright light keeps the colour that was chosen for it, instead of turning white. |
| P7-03 | auto | Hiding, deleting or changing the soft light changes the picture at once. A scene without any is lit by its other lights alone. |

### The workspace

| ID | Proof | Criterion |
| --- | --- | --- |
| P7-04 | auto | On a 1440 by 900 screen the 3D view covers at least 60% of the window in Shape, Look and Play, and 40% while an animation is open. |
| P7-05 | auto | The four modes are one press away, and also on the keys 1 to 4. Changing mode keeps the scene and the selection. |
| P7-06 | auto | Leaving Animate closes the open animation, so nothing is recorded by accident. Leaving Shape ends the editing of a shape. |
| P7-07 | auto | Shapes, lights, cameras and models are added from one bar in the 3D view. |
| P7-08 | auto | The scene list hides and shows each object without selecting it. |
| P7-09 | auto | The 3D view shows which way it is turned, and pressing an axis there looks along it. |
| P7-10 | auto | The floor grid reaches the horizon, marks the two axes, and can be read on dark and on light backgrounds. |
| P7-11 | auto | A list of the shortcuts opens with the question mark key. |
| P7-12 | auto | Everything works with the keyboard alone and on a phone, and an automated checker finds no accessibility violations at WCAG 2.1 AA in any mode. |

### The same style everywhere

| ID | Proof | Criterion |
| --- | --- | --- |
| P7-13 | auto | The playground, login and admin pages use the same colours, type and controls as the studio, with fewer of them. |
| P7-14 | auto | Everything the earlier phases promise still works, and a visitor's first download stays within 250 KB. |
| P7-15 | person | Rishinath says the studio looks like a professional 3D tool. |
