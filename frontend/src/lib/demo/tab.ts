/** What marks one tab of the demo build (issue #608); the only demo module normal builds keep. */

/** False outside a demo build, and where the constant is not defined at all (Playwright helpers run by Node). */
export const IS_DEMO: boolean = typeof __IS_DEMO__ !== 'undefined' && __IS_DEMO__;

/** Ends the names of the demo's database and channels, so two demo tabs never share or wipe each other's data; '' outside the demo. */
export const DEMO_TAB: string = IS_DEMO ? `-demo-${crypto.randomUUID()}` : '';
