# Phase 3: publishing and scroll

## Purpose

An author turns a project into a web page they own. The page needs nothing from Veyra once it exists: no account, no server, no watermark.

## Decisions

- **The site folder comes first.** It works on any static host and needs no account. GitHub Pages is a shortcut that uploads the same files.
- **GitHub access is one short-lived token for one repository.** Signing in properly would need a server to hold a secret, and Veyra has none. The author makes a token on GitHub, limited to one repository, and pastes it in. Veyra keeps it in memory until the tab closes.
- **The author switches Pages on, once.** Doing it for them would need the Administration permission, which could also delete the repository. One extra click is the better trade.
- **Veyra owns the `gh-pages` branch or leaves it alone.** It refuses a branch it did not create, and never rewrites history.
- **A scrolling animation follows the page.** The top of the page is its first moment and the bottom is its last. The author writes sections of text, and those give the page its length.
- **Text is real HTML**, so search engines and screen readers get it without running the 3D scene.

## Not in this phase

- Signing in to GitHub with a button.
- Publishing to other hosts directly. The downloaded folder covers them.
- Page styling beyond which side the text is on.
- Embedding a scene inside an existing page. It works, since the player is a plain module, but there is no snippet for it yet.

## Acceptance criteria

### The page

| ID | Proof | Criterion |
| --- | --- | --- |
| P3-01 | auto | An author can add, edit, reorder and remove sections with a heading, text and a side, and write a description. Undo covers all of it. |
| P3-02 | auto | The page shows its sections as ordinary HTML headings and paragraphs, and anything typed appears as text, never as markup. |
| P3-03 | auto | "When the page scrolls" ties an animation to the page: its start at the top, its end at the bottom, and back again. |
| P3-04 | auto | With reduced motion, a scrolling animation changes in steps, one for each section, instead of moving continuously. |
| P3-05 | auto | If an animation follows scrolling and the page has too few sections to scroll, the editor says so. |
| P3-06 | auto | The preview shows the page as visitors will get it, with its sections and scrolling. |

### The site folder

| ID | Proof | Criterion |
| --- | --- | --- |
| P3-07 | auto | "Download the site" gives a zip that works when unpacked into any folder of a static host, with working reactions. |
| P3-08 | auto | The published page makes no request to any other site. |
| P3-09 | auto | The published page carries its own content rules, so it cannot run code from anywhere else. |
| P3-10 | auto | The folder includes the licences of the software in it. |
| P3-11 | auto | Someone who opens the page straight from disk, where browsers block it, is told why it stays empty. |
| P3-12 | auto | What a visitor downloads before the models stays under 250 KB compressed. |

### GitHub Pages

| ID | Proof | Criterion |
| --- | --- | --- |
| P3-13 | auto | With a repository and a token, one press puts the same files on the `gh-pages` branch, also when the repository is empty. |
| P3-14 | auto | Publishing again replaces the page, removes files it no longer needs, keeps a custom domain, and does not upload unchanged files. |
| P3-15 | auto | A `gh-pages` branch that Veyra did not make is refused and left untouched. |
| P3-16 | auto | If Pages is off, the author gets a direct link to the setting and is told what to choose. If it is on, they get the page's address. |
| P3-17 | auto | A wrong token, a missing repository, a lost connection and a change by someone else each give a message that says what to do. |
| P3-18 | auto | The token is sent only to GitHub, and is never saved in the browser, the project or the published files. |

### Quality

| ID | Proof | Criterion |
| --- | --- | --- |
| P3-19 | auto | The publish window and the published page have no accessibility violations that an automated checker can find, at WCAG 2.1 AA. |
| P3-20 | auto | On a 390 px wide phone, the published page scrolls, shows its text and has no sideways scrolling. |
| P3-21 | auto | The live editor changes only after every test, including the browser tests, has passed. |
| P3-22 | person | Someone publishes to a real GitHub repository. The automated tests use a stand-in for GitHub. |
| P3-23 | person | Five people each publish an animated, clickable page in under 15 minutes without help. |
