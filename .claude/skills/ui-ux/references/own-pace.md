# At your own pace: nobody is rushed, tricked or locked out

People who started with computers late in life, who see, hear, grip or remember a little less well
than they used to, or who simply do not want to learn a new trick for every app, use the same
screens as everyone else. Think of a grandmother who writes her steps on a slip of paper, taps
carefully, reads every word, and is afraid of breaking something or of being cheated. What helps
her helps the person with a child on one arm, the newcomer and the person in a hurry.

The sub-skills hold the rules as behave keys; this file says **why** and **what they share**.

| Key | Where | In one line |
|---|---|---|
| `touch.target` | `ui-ux` | Everything that can be tapped is large enough and far enough apart to hit with an unsteady finger |
| `control.visible` | `ui-ux` | Every action has a visible control with a word on it; gestures, hover and shortcuts are extras |
| `change.familiar` | `ui-ux` | After an update, things are where they were and are called what they were called; what moved leaves a signpost |
| `time.ownPace` | `ui-ux-passive` | No clock runs against the person; where one must, it warns early, extends in one step and loses nothing |
| `message.genuine` | `ui-ux-passive` | The product's own emails, texts and calls can be told from a scam, and money or access never moves under pressure |
| `flow.steps` | `ui-ux-form` | Long tasks come in named steps, one topic at a time, with a way back, a pause and a summary before it counts |
| `help.trustedPerson` | `ui-ux-active` | A person can let someone they trust help with their own sign-in, instead of handing over the password |

## Seven principles

1. **Slower is normal, not a fault.** In usability tests people of 65 and over needed 43 % more
   time than people of 21 to 55 (7:49 against 5:28 minutes per task) and succeeded less often
   (55 % against 75 %) (Nielsen 2013). A limit tuned to the fast half shuts the careful half out.
   Time belongs to the person (`time.ownPace`).
2. **If it cannot be seen, it does not exist.** Only a third of older people like to learn a
   device by trying things out, against 86 % of younger people; they fear damaging it or running
   up costs (Leung et al. 2012). So a swipe, a long press or a hover menu is never found. Older
   people understood 38 % of unlabelled phone icons and 71 % of labelled ones (Leung et al. 2011).
   Older people can perform gestures, more slowly but not less accurately (Stößel et al. 2010):
   the trouble is finding them, not doing them. Words on visible controls (`control.visible`).
3. **Room for the finger.** With 40 people of 65 to 95, tapping worked well from about 14 mm and
   swiping from about 17.5 mm target size (Leitão and Silva 2012). That is roughly twice the
   usual phone button of 44 points (about 7 mm). Fine motor control declines with age (W3C, Older Users and Web Accessibility);
   a miss on a small target next to "Delete" is an accident the screen has built (`touch.target`).
4. **Memory lives on the screen, not in the head.** Short-term memory and concentration decline
   with age (W3C). Steps are named and counted, the screen says where one is, and stopping halfway
   loses nothing (`flow.steps`). Half of the older test users kept a written list of steps for
   the sites they use; a redesign makes the list worthless (Nielsen 2013) (`change.familiar`).
5. **Trying must be safe, and the screen must say so.** Older users blamed themselves for a
   problem 90 % of the time (younger: 58 %), and 45 % were uncomfortable trying something new
   (Nielsen 2013). The suite answers with undo instead of "Are you sure?" (`action.undo`,
   `ui-ux-active`), with messages that never blame (`helpful-feedback.md`), and with a button that
   says before it is pressed whether it costs money or sends something to other people.
6. **Trust is protected, not tested.** Over 21 days with one simulated phishing email a day, 43 %
   of people clicked at least once; older women clicked most, and older people were more open to
   messages that offer a favour or seem likeable than to threats and deadlines (Lin et al. 2019). Mild
   deceptive patterns doubled and aggressive ones almost quadrupled sign-ups for a paid service
   nobody needed (Luguri and Strahilevitz 2021). The product does not train people to obey
   pressure, and it makes its own messages recognisable (`message.genuine`; masters group 6).
7. **Help from family is real; give it a proper door.** Relatives and friends already help older
   people with online banking, and many of them know the older person's password (Latulipe et al.
   2022; Barber et al. 2025). A helper with their own sign-in, limited rights and a visible trail
   is safer than a shared password and keeps the person in charge (`help.trustedPerson`).

**No "senior mode".** A separate simple version is the one that gets forgotten at the next
release, and it tells people they are a problem. Research on ageing in HCI warns against treating
older people as one group defined by deficits (Vines et al. 2015). The safe behaviour is the
default for everyone; whoever wants it denser, faster or without labels switches that on for
themselves, and the choice is remembered per person.

## Check questions

- Can the task be done with single taps on visible, labelled controls, without a swipe, a long
  press, a double tap, a drag or a hover?
- With a finger that lands a few millimetres off: what is the worst thing that gets hit?
- If the person reads every word, fetches their glasses or answers the door in between: is
  anything gone when they come back?
- Does a slip of paper with last year's steps still work after this release?
- Could a stranger copy the product's emails or texts and be believed? What in the product would
  tell the person that the message is not real?
- Can a granddaughter help from her own phone without knowing the password, and can the
  grandmother see what was done and end it?

## Research this rests on

| Study | Finding | What the suite takes from it |
|---|---|---|
| W3C Web Accessibility Initiative, [Older Users and Web Accessibility: Meeting the Needs of Ageing Web Users](https://www.w3.org/WAI/older-users/) (WAI-AGE project, funded by the European Commission; updated 2025) and [Developing Websites for Older People: How WCAG 2.0 Applies](https://www.w3.org/WAI/older-users/developing/) | Age brings reduced contrast sensitivity and near focus, reduced dexterity and fine motor control, difficulty with higher-pitched sounds, reduced short-term memory and concentration. A literature review found that the existing W3C standards address most needs of older users; the page maps them to text size, contrast, mouse use, sufficient time, pop-ups, distractions, consistent navigation, understandable language and error recovery. | The frame for this group: older people are served by doing WCAG thoroughly, above all the criteria on time, pointer use, consistency and language, not by a separate product. |
| W3C, [Making Content Usable for People with Cognitive and Learning Disabilities](https://www.w3.org/TR/coga-usable/) (Working Group Note, 2021) | Eight objectives, among them "Help users avoid mistakes and know how to correct them", "Ensure processes do not rely on memory" and "Provide help and support", with the patterns "Avoid data loss and timeouts", "Let users go back", "Clearly identify controls and their use", "Use a familiar hierarchy and design" and "Provide human help". | `time.ownPace`, `flow.steps`, `control.visible`, `change.familiar`. A W3C note, not a standard. |
| Nielsen (2013), [Usability for Senior Citizens: Improved, But Still Lacking](https://www.nngroup.com/articles/usability-seniors-improvements/), Nielsen Norman Group | 75 people of 65 and over in two rounds, 46 websites, control groups of 21 to 55. In 2013: success 55.3 % against 74.5 %, time per task 7:49 against 5:28, errors 2.4 against 1.1. Seniors blamed themselves 90 % of the time (58 %), 45 % were uncomfortable trying new things, half kept written step lists that a redesign invalidates. A practitioner study, not peer-reviewed, and from 2013. | Time is not limited to the fast; trying is made safe; names and places stay stable. |
| Leung, Tang, Haddad, McGrenere, Graf, Ingriany (2012), [How older adults learn to use mobile devices: Survey and field investigations](https://doi.org/10.1145/2399193.2399195), *ACM Transactions on Accessible Computing* 4(3) (University of British Columbia) | Survey with 94 analysed answers: 33 % of older respondents chose trial and error as a preferred way to learn, against 86 % of younger ones; older people feared damaging the phone or incurring charges and preferred a manual (63 %), which they found lacking. | What cannot be discovered without experimenting is not offered as the only way; steps are written out. |
| Leung, McGrenere, Graf (2011), [Age-related differences in the initial usability of mobile device icons](https://doi.org/10.1080/01449290903171308), *Behaviour & Information Technology* 30(5), 629–642 (University of British Columbia) | 36 people: adults of 65 and over interpreted 60 % of phone icons correctly, younger adults 75 %; without a label 38 % against 52 %, with a label 71 % against 86 %. Icons far from their meaning were understood by 41 % of older adults. | `control.visible`: a text label on every icon by default. |
| Stößel, Wandke, Blessing (2010), [Gestural interfaces for elderly users: Help or hindrance?](https://doi.org/10.1007/978-3-642-12553-9_24), *Gesture in Embodied Communication and Human-Computer Interaction*, LNCS 5934 (Technische Universität Berlin, Humboldt-Universität zu Berlin) | People of 60 and over performed 42 finger gestures more slowly than younger people, but not necessarily less accurately. | Gestures are not banned; they are a second way for those who know them, never the only one. |
| Pernice and Budiu (2016), [Hamburger menus and hidden navigation hurt UX metrics](https://www.nngroup.com/articles/hamburger-menus/), Nielsen Norman Group | 179 people, six sites, all ages: hidden navigation was used in 27 % of cases on desktop against 48 % when visible, content was found more than 20 % less often, and tasks took at least 39 % longer on desktop and 15 % longer on phones. A practitioner study. | Main navigation stays visible where there is room; a menu button carries the word "Menu". |
| Leitão and Silva (2012), [Target and spacing sizes for smartphone user interfaces for older adults: Design patterns based on an evaluation with users](https://mural.maynoothuniversity.ie/6045/1/PS-Target-Spacing.pdf), *Pattern Languages of Programs (PLoP '12)* | 40 people of 65 to 95 (mean 77) in Porto: tap targets worked best between 14 and 17.5 mm, swipe targets above 17.5 mm; spacing between 0 and 10.5 mm showed no significant effect. | `touch.target`: size matters more than gaps; "Larger controls" aims at about 14 mm. |
| Gao and Sun (2015), Examining the usability of touch screen gestures for older and younger adults, *Human Factors*, as summarised by the W3C in its [Summary of research on touch/pointer target size](https://www.w3.org/WAI/GL/mobile-a11y-tf/wiki/Summary_of_Research_on_Touch/Pointer_Target_Size) | Buttons larger than 15.9 × 9.0 mm led to better performance and higher satisfaction; spacing mattered only for very small or very large buttons. Read from the W3C summary, not the paper. | Supports the same size range. |
| Lin, Capecci, Ellis, Rocha, Dommaraju, Oliveira, Ebner (2019), [Susceptibility to spear-phishing emails: Effects of internet user demographics and email content](https://doi.org/10.1145/3336141), *ACM Transactions on Computer-Human Interaction* 26(5) (University of Florida) | 100 younger and 58 older people received one simulated phishing email a day for 21 days: 43.3 % clicked at least one. Older women had the highest click rate. Older people were more susceptible to reciprocation and liking, younger ones to scarcity and authority. | `message.genuine`: do not rely on people spotting fakes; make real messages recognisable and keep secrets and links out of them. |
| Luguri and Strahilevitz (2021), [Shining a light on dark patterns](https://doi.org/10.1093/jla/laaa006), *Journal of Legal Analysis* 13(1), 43–109 (University of Chicago) | 1,963 people: 11.3 % accepted a dubious paid service without dark patterns, 25.8 % with mild ones, 41.9 % with aggressive ones. Hidden information and trick questions worked best. Less educated people were more affected by the mild ones. The paper reports no separate result for age. | Masters group 6 applies in full; costs and consequences are stated before the button. |
| Latulipe, Dsouza, Cumbers (2022), [Unofficial proxies: How close others help older adults with banking](https://doi.org/10.1145/3491102.3501845), *CHI '22* (University of Manitoba); Barber, Soubutts, Knowles, Singh (2025), [Beyond the "unofficial proxy"](https://eprints.lancs.ac.uk/id/eprint/227768), *CHI '25* (Lancaster University, University College London) | Family, friends and neighbours help older people with banking, often through online banking and often knowing their sign-in details, which opens the door to privacy loss and financial abuse. Replicated in the United Kingdom. The authors ask for systems that recognise the helper's role and are flexible and easy to authenticate. | `help.trustedPerson`: helper access with its own sign-in, limits and a trail. |
| Vaportzis, Giatsi Clausen, Gow (2017), [Older adults' perceptions of technology and barriers to interacting with tablet computers: A focus group study](https://doi.org/10.3389/fpsyg.2017.01687), *Frontiers in Psychology* (Heriot-Watt University, Edinburgh) | 18 people of 65 to 76, new to tablets: instructions were "written by the techies", people felt inadequate and afraid, and helpers tended to do the task for them instead of showing them. | Plain words, steps shown in place ("Show me how"), help that leaves the person in charge. |
| Barnard, Bradley, Hodgson, Lloyd (2013), [Learning to use new technologies by older adults: Perceived difficulties, experimentation behaviour and usability](https://www.research.ed.ac.uk/en/publications/learning-to-use-new-technologies-by-older-adults-perceived-diffic/), *Computers in Human Behavior* 29(4), 1715–1724 | Two case studies with tablets: step-by-step guidance and a friendly space for trial and error strongly helped learning; without them the first use went wrong in ways design could have prevented. | The first use is guided, and errors in it are cheap. |
| Vitale, McGrenere, Tabard, Beaudouin-Lafon, Mackay (2017), [High costs and small benefits: A field study of how users experience operating system upgrades](https://doi.org/10.1145/3025453.3025509), *CHI '17* | In a four-week diary 14 people (aged 23 to 43, so not older people) noted 125 changes after an upgrade: 50 % negative, 23 % positive; every change to settings was negative. They asked for reversible upgrades and control over changes. | `change.familiar`: even young, practised users pay for moved things; settings are never reset by an update. |
| Vines, Pritchard, Wright, Olivier, Brittain (2015), [An age-old problem: Examining the discourses of ageing in HCI and strategies for future research](https://doi.org/10.1145/2696867), *ACM Transactions on Computer-Human Interaction* 22(1) | A critical review of HCI research on ageing: older people are too often treated as one group defined by decline and by needing help. | No "senior mode"; defaults for everyone, choices per person. |

Further reading: Czaja, Boot, Charness, Rogers (2019), *Designing for Older Adults: Principles and
Creative Human Factors Approaches*, 3rd edition, CRC Press (Center for Research and Education on
Aging and Technology Enhancement: Miami, Florida State, Georgia Tech).

Standards behind the keys: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) 2.2.1 Timing Adjustable,
2.2.3 No Timing, 2.2.6 Timeouts, 2.5.1 Pointer Gestures, 2.5.7 Dragging Movements, 2.5.8 Target Size
(Minimum, 24 × 24 CSS px, AA) and 2.5.5 Target Size (Enhanced, 44 × 44 CSS px, AAA), 3.2.3
Consistent Navigation, 3.2.4 Consistent Identification, 3.2.6 Consistent Help, 3.3.4 Error
Prevention (Legal, Financial, Data), 3.3.7 Redundant Entry, 3.3.8 Accessible Authentication.

The numbers come from tests with websites and phones of their time and from small groups; two
sources are practitioner studies. They show direction and size of the problem, not exact values
for every product. Test with older people where the task matters.
