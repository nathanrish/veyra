# The engine's built files

Veyra's build of Blender for the browser, a folder for each version. The studio's build fetches them from here and checks them against `engine/release.json` on the main branch. They are under the GNU General Public License, version 3 or later.

The exact source of each version is named in its `engine.json`: Veyra's patches, and the pinned sources that they apply to.

This branch shares nothing with the others. `vercel.json` keeps it from being built as a site.
