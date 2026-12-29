# Review a screen

A review checks one screen against the behaves and the principles of the masters. Input: the page,
component path, URL or screenshot the person named. Use the `ui-ux` skill and the matching
sub-skills; the paths below are relative to the `ui-ux` skill folder.

1. Look at it once like a newcomer: what invites a click, and what is visibly different afterwards?
2. List the containers on the screen (page, table, form, dialog, tabs) and check each for its
   required behaves: loading, empty, ready, error, and warning where there is risk.
3. Go through the ten groups in `references/masters.md` (interaction, heuristics, perception,
   language, sound, respect, helpful feedback, seeing and hearing, people decide, at your own pace).
   Check every message on the screen against the four parts and the tone of
   `references/helpful-feedback.md`. Answer the heuristics H1 to H10 one by one, each with a
   finding or "no finding". If the rendered text is available, run the stutter check
   (`references/copy-check.md`). For a core or costly task, offer a walkthrough of it
   (`references/walkthrough.md`).
4. Report findings as a table: severity (critical, high, medium, low), behave key or principle by
   name ("Mapping: toggle acts on another page"), place, fix. Name what already works well.
5. End with numbered acceptance criteria for the fixes, in the forms listed in the entry skill.
