/** Resolves after *ms* milliseconds. Pure: the agent connector uses it too. */
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
