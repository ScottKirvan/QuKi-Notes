# Reference material

Files here are copies of outside material kept for reference. They are not part of the build, are not loaded by the app, and are not among the sources of truth listed in `notes/dev/README.md`.

## GitHubDHC-theme.css

Copy of `theme.css` from [ScottKirvan/GitHubDHC](https://github.com/ScottKirvan/GitHubDHC) (MIT), an Obsidian theme implementing GitHub's Primer Dark High Contrast colour scheme. It is the style reference for QuKi Notes' default theme: by default the app should look like this theme.

| | |
|---|---|
| Theme version | 2.3.0 (`manifest.json`) |
| Source commit | `dc8b301` on `main` (2026-09-21) |
| File blob (original) | `70b8e6fff2fd02776aef581a57a6ddba7ec8eea0` (`git hash-object` of the original `theme.css`; this copy adds only the licence notice at the top) |
| Copied | 2026-09-21, at Scott's direction |

The theme is MIT licensed. The licence notice at the top of the copy names its copyright holders (Vladimir Kidyaev and Scott Kirvan for GitHubDHC, GitHub Inc. for the Primer Primitives colour values) and carries the licence text. Keep it when refreshing the copy.

Do not edit the copy otherwise. To refresh it, re-copy from the source repo, put the notice back at the top, and update the table above.

The theme end-to-end test (`project/e2e/theme.e2e.ts`) reads this file to compare the app's default colours with it; the app itself does not load it.
