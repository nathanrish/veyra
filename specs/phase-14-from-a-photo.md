# Phase 14: from a photo

Idea 6 of [the six features](the-six-features.md), cut down to what might work. The wish is to film a room and get separate, clean, editable parts.

**That is not possible yet at a price Veyra can carry.** The best result found has no released code and a median cost of $47 a scene. So this phase begins with a trial of one object from one photo, and stops there if the trial fails.

## Decisions

- **A trial decides.** The limits are written down before the test, so nobody argues with the result afterwards.
- **One object, then several, then a room.** Each step is useful by itself.
- **The person's own computer does the work, if it can.** The free candidate is TripoSR in the browser, a download of about 485 MB. Better models need a graphics chip with about 32 GB, which must be rented.
- **"Editable" is said exactly.** The result can be moved, sized, recoloured, given a kind and animated. Pulling its faces needs a cleaned-up mesh, which waits for Blender's engine: Remesh, the tool for it, returned an empty mesh in the build that was tried.
- **What the photo does not show is a guess,** and is marked as one.

## Not in this phase

Video of a whole room, people and pets, exact measurements, clear or shiny objects, and copying a protected design on purpose.

## Slices

**14A, the trial:** S14-1. **14B, one object:** S14-2 and S14-4. **14C, several objects:** S14-3. 14B starts only if 14A passes.

## Stories and criteria

Every criterion is `later` until its slice is built.

### S14-1: Find out if it is good enough

As Rishinath, I see honest results on real photos before we build anything around them.

| ID | Proof | Criterion |
| --- | --- | --- |
| P14-01 | later | A fixed set of 20 photos of household objects, taken with an ordinary phone, is run through each candidate. For each the time, memory, cost and result are kept. |
| P14-02 | later | A candidate passes if Rishinath calls at least 14 of the 20 good enough to put in a scene, each takes under 60 seconds after loading, and the licence allows Veyra's use. |
| P14-03 | later | If none passes on the person's own computer, the cost of rented chips for each photo is shown, and Rishinath decides. If none passes at all, the phase stops. |

### S14-2: One object from one photo

As an author, I photograph my chair and it stands in my scene.

| ID | Proof | Criterion |
| --- | --- | --- |
| P14-04 | later | The author chooses or takes a photo and presses the object. Veyra shows its outline, which can be corrected. |
| P14-05 | later | The result stands upright on the floor at a sensible size, within the limits for models, with one undo to remove it. |
| P14-06 | later | The result can be moved, recoloured, animated and given a kind, and the rest of Veyra treats it like any model. |
| P14-07 | later | The large download is announced with its size before it starts, can be stopped, goes on where it stopped, and happens once. A computer that cannot run it is told before downloading. |
| P14-08 | later | A photo with no clear object, or with a person, is refused kindly and with advice. |

### S14-3: Several objects from one photo

As an author, I photograph a corner of a room and get its things one by one.

| ID | Proof | Criterion |
| --- | --- | --- |
| P14-09 | later | The author presses up to eight objects. Each becomes a thing of its own, placed roughly as in the photo, and none is melted into another. |
| P14-10 | later | One that fails does not stop the others, and can be tried again. |
| P14-11 | later | Floor and walls become plain shapes that can be edited. |

### S14-4: Private

As someone photographing my home, I decide where the picture goes.

| ID | Proof | Criterion |
| --- | --- | --- |
| P14-12 | later | On the person's own computer, no photo leaves it. If a rented chip is used, Veyra asks each time, says who receives the photo, and it is deleted afterwards. |
| P14-13 | later | The place and time inside a photo are removed. Published pages do not contain the photo. |

## Test cases

| ID | Proves | Level | Case and expected result |
| --- | --- | --- | --- |
| T14-01 | P14-01, P14-02 | trial | Run the 20 photos through TripoSR in the browser on a laptop with a graphics chip. Record all four numbers for each, and show the results next to the photos. |
| T14-02 | P14-02 | person | Rishinath marks each result as good enough or not, without seeing which candidate made it. |
| T14-03 | P14-03 | trial | If T14-01 fails, run the same photos on a rented chip and write down the price for each photo. |
| T14-04 | P14-04, P14-05 | browser | With a small stand-in for the model, go from photo to placed object. It touches the floor within 1 cm, is under 500,000 triangles, and one undo removes it. |
| T14-05 | P14-04 | browser | Press the wrong thing, then correct the outline by adding and taking away. The outline changes as asked. |
| T14-06 | P14-06 | browser | Recolour, animate, give a kind and publish the result. The page shows all of it. |
| T14-07 | P14-07 | browser | Stop the download half way, reload and go on: only the rest is fetched. Open it again: nothing is fetched. |
| T14-08 | P14-07 | browser | Without WebGPU, or with too little memory, the message comes before any download. |
| T14-09 | P14-08 | browser | A blank wall, a very dark photo and a portrait are each refused with their own advice. |
| T14-10 | P14-09, P14-10 | browser | Mark three objects and let the second fail. Two separate things appear in the right left-to-right order, and "try again" works for the third. |
| T14-11 | P14-11 | browser | The floor from a photo can be selected and shaped like any plane. |
| T14-12 | P14-12 | browser | Watch the network during a run on the own computer: the photo is in no request. With the rented way and "no" as the answer, nothing is sent. |
| T14-13 | P14-13 | unit | Save a project made from a photo with a place in it, and publish it. Neither file contains the place, the time or the photo. |
| T14-14 | P14-09 | person | Rishinath photographs their desk and recognises the things in the scene. |
