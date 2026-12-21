import { tick } from "svelte";

// Latest props handed over by PropsProbe.svelte.
export const probe = () => (globalThis as { __probeProps?: Record<string, unknown> }).__probeProps!;

export const settle = async (ticks = 5) => {
  for (let i = 0; i < ticks; i++) await tick();
};
