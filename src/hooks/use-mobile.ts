import { useSyncExternalStore } from "react";

const mediaQuery = "(width < 64rem)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(mediaQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function useIsMobile() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(mediaQuery).matches, () => false);
}
