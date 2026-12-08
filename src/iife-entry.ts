// IIFE entry point - exports all necessary functions for sandbox usage
// Must stay the first import (see keepMomentLocale.ts); index.ts restores
import "./core/keepMomentLocale";
import { ChronosTimeline } from "./core/ChronosTimeline";
import { parseChronos, renderChronos, attachChronosStyles } from "./index";
import * as ui from "./ui";

// Import version from package.json
// @ts-ignore
import pkg from "../package.json" assert { type: "json" };

// Add version to ChronosTimeline class
ChronosTimeline.version = pkg.version;

// Create a complete library object with all the exports the sandbox expects
const ChronosTimelineLibrary = {
  ChronosTimeline,
  parseChronos,
  renderChronos,
  attachChronosStyles,
  ui,
};

// Export the complete library for IIFE build
export default ChronosTimelineLibrary;
