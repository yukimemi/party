/// <reference types="vite/client" />

/** WebKit's Audio Session API, not in lib.dom yet. */
interface Navigator {
  readonly audioSession?: { type: "auto" | "playback" | "ambient" | "play-and-record" };
}

/** Short commit hash of this build, injected by vite.config.ts. */
declare const __BUILD__: string;
