// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
  namespace App {
    interface PageState {
      /** The participation page's seating plan is open on the whole screen (shallow history entry, so Back leaves it). */
      seatingFullscreen?: boolean;
    }
  }
}

export {};
