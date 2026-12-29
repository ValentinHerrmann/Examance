# Seeing and hearing: nobody is left out

People who are blind, have low vision, are deaf, hard of hearing or late-deafened use the same
screens as everyone else, with a screen reader, a magnifier, large text, captions or vibration.
So does anyone in bright sun, in a loud room, on a train without headphones or with tired eyes.
The suite designs for them from the start, not as an add-on at the end of a flow.

The sub-skills hold the rules as behave keys; this file says **why** and **what they share**.

| Key | Where | In one line |
|---|---|---|
| `media.altText` | `ui-ux-form` | The image description is asked for at the image, while it is added, not at the end |
| `media.captions` | `ui-ux-form` | Speech gets captions (with speakers and sounds) and audio gets a transcript, both checked by the person who adds them |
| `signal.redundant` | `ui-ux-passive` | No information only by sound, colour, vibration or motion; each person chooses which extra channels they want |
| `contact.textRoute` | `ui-ux-passive` | Help, sign-in and verification never need hearing or speech alone, nor sight alone |
| `view.zoom` | `ui-ux` | Large text, zoom, contrast and dark mode from the system are respected; nothing is cut off or lost |

## Five principles

1. **Ask at the moment it matters.** Accessibility that is offered at the end of a flow, behind
   "Advanced settings" or as an opt-in in the settings is mostly not used. On Twitter only 0.1 %
   of image tweets had a description while the feature was opt-in, and the people who used it
   forgot it when in a hurry (Gleason et al. 2019). The field belongs where the content is created.
2. **Two senses, at least.** Whatever is said by sound is also shown; whatever is shown by colour
   is also said in text or shape; a vibration is never the only sign. Almost all deaf and
   hard-of-hearing people asked wanted both visual and haptic feedback (92 %, Findlater et al. 2019).
3. **Defaults plus choice, not one size.** Screen-reader users differ in how long a description
   should be (Mack et al. 2021); hard-of-hearing people differ in caption style and which sounds
   they want shown (Findlater et al. 2019). Set a safe default, let each person change it, and
   remember the choice per person on the server.
4. **Machines draft, people decide.** Automatic descriptions and captions are a starting point the
   person reviews, never content published unchecked. Authors wrote worse descriptions when they
   started from an automatic one than from a blank box (Mack et al. 2021), and deaf and
   hard-of-hearing users worry about the accuracy of automatic captions (Berke et al. 2017).
   So a suggestion is offered on request and clearly marked, not prefilled.
5. **Keep the context close.** People with low vision see a small part of the screen at a time and
   need many gestures to see it comfortably, which makes them slower and more error-prone
   (Szpiro et al. 2016). Messages, labels and results sit next to what they belong to, and fixed
   bars do not eat the enlarged screen.

## Screen readers in short

- Headings carry the page: 71.6 % of screen-reader users navigate a long page by headings first
  (WebAIM survey #10, 2024). One `h1` per page, no skipped levels, headings that name the content.
- Landmarks (`header`, `nav`, `main`, `aside`, `footer`) and one "Skip to content" link.
- Every image either has a description or is marked decorative (`alt=""`); file names and
  "image" are not descriptions.
- 91.3 % use a screen reader on a phone as well (same survey): gestures, focus order and touch
  targets are tested on a phone, not only on a desktop.

## Check questions

- Can the person add a description, caption or transcript in the same step as the content,
  without opening settings?
- If the sound is off, the colours cannot be told apart or the phone does not vibrate, is
  anything missed?
- Can a deaf person reach help, sign in and verify without a phone call, and a blind person without
  a picture puzzle?
- At 200 % text size and 400 % zoom, is everything still there, in one column, without cut-off
  text?
- Does the system's large text, high contrast, dark mode, reduced motion and caption style setting
  change the screen?

## Research this rests on

| Study | Finding | What the suite takes from it |
|---|---|---|
| Gleason, Carrington, Cassidy, Morris, Kitani, Bigham (2019), ["It's almost like they're trying to hide it": How user-provided image descriptions have failed to make Twitter accessible](https://doi.org/10.1145/3308558.3313605), *The Web Conference (WWW '19)*, Carnegie Mellon / Microsoft Research | Of 1.09 million image tweets, 0.1 % had a description; the feature had to be switched on in the accessibility settings. People forgot it when posting quickly; those who used it relied on the prompt under the photo. Participants asked for it to be on by default, visible to the author and editable after posting. The authors recommend guidance at image upload. | `media.altText`: the description field is part of adding the image, on for everyone, visible to the author and editable after posting. |
| Gleason, Pavel, McCamey, Low, Carrington, Kitani, Bigham (2020), [Twitter A11y: A browser extension to make Twitter images accessible](https://doi.org/10.1145/3313831.3376728), *CHI '20* | In the timelines of 50 blind users, only 7.6 % of images had a description; automatic methods raised coverage to 78.5 % before people filled the rest. | Missing descriptions are the normal case unless the product asks for them; automatic help is useful as a draft. |
| Mack, Cutrell, Lee, Morris (2021), [Designing tools for high-quality alt text authoring](https://doi.org/10.1145/3441852.3471207), *ASSETS '21* (University of Washington, Microsoft Research) | Interfaces that help authors decide what to include led to better descriptions. Starting from an automatic description gave significantly lower quality (mean 2.38) than starting from a blank box (2.96). Screen-reader users ranged from wanting very short to very detailed descriptions. | Guidance next to the field; an automatic suggestion only on request, marked, and edited by the person; one size does not fit all. |
| Gernsbacher (2015), [Video captions benefit everyone](https://doi.org/10.1177/2372732215602130), *Policy Insights from the Behavioral and Brain Sciences* 2(1), 195–202 (University of Wisconsin–Madison) | A review of more than 100 studies: same-language captions improve comprehension, attention and memory for children, students and adults, not only for deaf and hard-of-hearing viewers. | `media.captions` is not a niche feature; captions and transcripts are offered for all speech. |
| Berke, Caulfield, Huenerfauth (2017), [Deaf and hard-of-hearing perspectives on imperfect automatic speech recognition for captioning one-on-one meetings](https://doi.org/10.1145/3132525.3132541), *ASSETS '17* (Rochester Institute of Technology) | With 21 and 107 deaf and hard-of-hearing participants: concern about the accuracy of automatic captions; changing the text's look to show confidence could distract. | Automatic captions are reviewed by the person who uploads them before they are published; no distracting markings in the captions themselves. |
| May, Ohshiro, Dang, Sridhar, Pai, Fuentes, Lee, Cartwright (2024), [Unspoken sound: Identifying trends in non-speech audio captioning on YouTube](https://doi.org/10.1145/3613904.3642162), *CHI '24* | Music, sound effects, manner of speaking and speaker identification are essential for deaf and hard-of-hearing viewers, yet automatic captions omit many of them (715,000 videos analysed). | Captions name the speaker and the sounds that matter ("[door slams]", "[laughter]"), which automatic captions usually miss. |
| Findlater, Chinh, Jain, Froehlich, Kushalnagar, Lin (2019), [Deaf and hard-of-hearing individuals' preferences for wearable and mobile sound awareness technologies](https://doi.org/10.1145/3290605.3300276), *CHI '19* | Survey of 201 people: 92 % wanted both visual and haptic feedback; preferences on which sounds to show and how varied widely, so customisation or easy toggles are needed. | `signal.redundant`: visual always, vibration and sound as extra channels each person switches; settings per person. |
| Szpiro, Hashash, Zhao, Azenkot (2016), [How people with low vision access computing devices: Understanding challenges and opportunities](https://doi.org/10.1145/2982142.2982168), *ASSETS '16* (Cornell Tech) | Eleven people with low vision preferred seeing over listening, combined several tools, and had to make constant gestures to see content comfortably; they were slow, made mistakes and felt not in control. | `view.zoom`: the system's text size and zoom work everywhere, related things stay close, fixed bars stay small. |
| WebAIM (2024), [Screen Reader User Survey #10](https://webaim.org/projects/screenreadersurvey10/) | 71.6 % navigate a long page by headings first; 91.3 % use a screen reader on a mobile device. A practitioner survey, not a peer-reviewed study. | Heading structure is the main navigation; test on phones. |

Standards behind the keys: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) 1.1.1 Non-text Content,
1.2.1 to 1.2.4 (transcripts, captions), 1.3.3 Sensory Characteristics, 1.4.1 Use of Color,
1.4.3 and 1.4.11 contrast, 1.4.4 Resize Text, 1.4.10 Reflow, 1.4.12 Text Spacing, 2.4.6 Headings
and Labels, 3.3.8 Accessible Authentication; the W3C
[Media Accessibility User Requirements](https://www.w3.org/TR/media-accessibility-reqs/) for
caption settings. The studies come from social media, meetings and lab settings; their numbers do
not transfer one to one to every product. Test with people who use these tools where the task
matters.
