// App-wide types for SvelteKit (`App.PageState` for shallow routing).
declare global {
  namespace App {
    interface Error {
      /** `errorRef` of the cause (hooks.client.ts): type and message without links, for screenshots. */
      ref?: string;
    }
    interface PageState {
      /** The participation page's seating plan is open on the whole screen (shallow history entry, so Back leaves it). */
      seatingFullscreen?: boolean;
    }
  }
}

export {};
