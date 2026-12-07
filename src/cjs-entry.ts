// CJS entry point - exports everything as named exports to avoid warning
// Must stay the first import (see keepMomentLocale.ts)
import { restoreMomentLocale } from "./core/keepMomentLocale";
import { ChronosMdParser } from "./core/ChronosMdParser";
import { DEFAULT_LOCALE } from "./utils/constants";
import type {
  ParseResult,
  ChronosSettings,
  CoreParseOptions,
} from "./utils/types";
import { ChronosTimeline } from "./core/ChronosTimeline";
import { CHRONOS_DEFAULT_CSS } from "./ui/defaultStyles";
import { attachVisTimelineStyles } from "./ui/visTimelineStyles";

// Import version from package.json
// @ts-ignore
import pkg from "../package.json";

restoreMomentLocale();

function parseChronos(
  source: string,
  options: CoreParseOptions = {}
): ParseResult {
  const locale = options.selectedLocale || DEFAULT_LOCALE;

  const minimalSettings: ChronosSettings = {
    selectedLocale: locale,
    align: "left",
    clickToUse: false,
    roundRanges: !!options.roundRanges,
    useUtc: true,
    ...options.settings,
  };

  const parser = new ChronosMdParser(locale);
  return parser.parse(source, minimalSettings as ChronosSettings);
}

function renderChronos(
  container: HTMLElement,
  source: string,
  options: CoreParseOptions = {}
) {
  const settings: ChronosSettings = {
    selectedLocale: options.selectedLocale || DEFAULT_LOCALE,
    ...(options.roundRanges !== undefined && {
      roundRanges: options.roundRanges,
    }),
    ...options?.settings,
  } as ChronosSettings;

  // Handle enhanced theme configuration
  const themeConfig = settings?.theme;
  const cssVars = options.cssVars || themeConfig?.cssVariables;
  const disableDefaultStyles = themeConfig?.disableDefaultStyles;

  // Always attach styles unless explicitly disabled
  attachChronosStyles(
    document,
    undefined,
    cssVars,
    options.cssRootClass,
    disableDefaultStyles
  );

  const timeline = new ChronosTimeline({
    container,
    settings,
    callbacks: options?.callbacks,
    cssRootClass: options?.cssRootClass,
  });

  // Parse the data first
  const parsed = parseChronos(source, { ...options, settings });

  // Render using the parsed data
  timeline.renderParsed(parsed);

  return { timeline, parsed };
}

function attachChronosStyles(
  doc: Document = document,
  css: string = CHRONOS_DEFAULT_CSS,
  cssVars?: Record<string, string>,
  cssRootClass?: string,
  disableDefaultStyles?: boolean
) {
  attachVisTimelineStyles(doc);
  // If default styles are disabled, only apply custom CSS variables
  if (disableDefaultStyles) {
    if (cssVars) {
      const existingCustomStyle = doc.querySelector(
        'style[data-chronos-custom="1"]'
      );
      if (!existingCustomStyle) {
        const style = doc.createElement("style");
        style.setAttribute("data-chronos-custom", "1");
        const vars = Object.entries(cssVars)
          .map(([k, v]) => `  --${k}: ${v};`)
          .join("\n");
        style.textContent = `:root {\n${vars}\n}`;
        doc.head.appendChild(style);
      }
    }
    return;
  }

  // Check if styles are already attached to avoid duplicates
  const existingStyle = doc.querySelector('style[data-chronos-core="1"]');
  if (existingStyle) {
    return; // Styles already attached
  }

  const style = doc.createElement("style");
  style.setAttribute("data-chronos-core", "1");
  let finalCss = css ?? CHRONOS_DEFAULT_CSS;
  if (cssVars) {
    // inject css variable declarations at :root
    const vars = Object.entries(cssVars)
      .map(([k, v]) => `  --${k}: ${v};`)
      .join("\n");
    finalCss = `:root {\n${vars}\n}\n` + finalCss;
  }
  style.textContent = finalCss;
  doc.head.appendChild(style);

  // If a cssRootClass is provided, insert a second stylesheet scoped to that class
  // that will be appended after the defaults so it overrides by cascade.
  if (cssRootClass) {
    const scopedStyle = doc.createElement("style");
    scopedStyle.setAttribute("data-chronos-core-scoped", cssRootClass);

    // Create scoped CSS by prefixing the default selectors and moving :root vars into the root class
    const scopedCss = scopeCssForRootClass(finalCss, cssRootClass);
    scopedStyle.textContent = scopedCss;
    doc.head.appendChild(scopedStyle);
  }
}

function scopeCssForRootClass(cssText: string, rootClass: string) {
  // Move :root variables to the scoped root class and prefix chronos selectors.
  // This replaces ":root {" with ".<rootClass> {" and converts
  // ".chronos-timeline-container" selectors to ".<rootClass>.chronos-timeline-container" so
  // the host class can be applied directly to the visible container element.
  // The scoped stylesheet is appended after the default stylesheet so it will override rules
  // in the cascade even when specificity is equal.
  const classSel = `.${rootClass}`;
  let out = cssText.replace(/:root\s*\{/g, `${classSel} {`);
  // Ensure container selectors are targeted at the host-classed container element.
  out = out.replace(
    /\.chronos-timeline-container/g,
    `${classSel}.chronos-timeline-container`
  );
  return out;
}

// Add version to ChronosTimeline class
ChronosTimeline.version = pkg.version;

// Import additional exports for re-export
import * as parser from "./parser";
import * as ui from "./ui";
import * as utils from "./utils";

export type {
  ParseResult,
  ChronosDataItem,
  Marker,
  Group,
  Flags,
  ChronosSettings,
  ChronosTimelineConstructor,
  CoreParseOptions,
} from "./utils/types";

// Export everything as named exports only (no default export for CJS)
export { ChronosTimeline, parseChronos, renderChronos, attachChronosStyles };

// Grouped re-exports for a cleaner public API surface
export { parser, ui, utils };

// Export everything as named exports (CJS build will handle module.exports automatically)
// The tsup CJS build will properly convert these to CommonJS exports
