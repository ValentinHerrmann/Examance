import { faHouse, faServer, faShuffle } from "@fortawesome/free-solid-svg-icons";
import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import type { StorageMode } from "#lib/stores/storagePolicy";

/** One icon per place, shared by the navbar and the settings page. */
export const placeIcons: Record<"local" | "server" | "hybrid", IconDefinition> = {
  local: faHouse,
  server: faServer,
  hybrid: faShuffle,
};

export const dataPlaceIcons: Record<StorageMode, IconDefinition> = {
  "all-server": placeIcons.server,
  hybrid: placeIcons.hybrid,
};

export const latexPlaceIcons: Record<"local" | "server", IconDefinition> = {
  local: placeIcons.local,
  server: placeIcons.server,
};
