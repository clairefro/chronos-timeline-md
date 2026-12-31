import { Timeline, TimelineOptions } from "vis-timeline";
import { DataSet } from "vis-data";
import crosshairsSvg from "../assets/icons/crosshairs.svg";
import {
  Marker,
  Group,
  ChronosSettings,
  ChronosTimelineConstructor,
  ChronosDataItem,
  ChronosDataSetDataItem,
} from "../utils/types";
import { toCalendarISO } from "../parser/utcUtil";
import { smartDateRange } from "../parser/smartDateRange";
import { ChronosMdParser } from "./ChronosMdParser";
import { resolveSettings, ChronosSettingOverrides } from "./resolveSettings";
import { orderFunctionBuilder } from "../flags";
import { chronosMoment } from "./chronosMoment";
import {
  cheatsheet,
  templateBlank,
  templateBasic,
  templateAdvanced,
} from "../ui/snippets";
import { systemPrompt } from "../utils/prompts";
import { CHRONOS_DEFAULT_CSS } from "../ui/defaultStyles";
import { attachVisTimelineStyles } from "../ui/visTimelineStyles";

const MS_UNTIL_REFIT = 100;

function setTooltipFallback(el: Element, text: string) {
  // simple tooltip fallback using title attribute for portability
  (el as HTMLElement).setAttribute("title", text);
}

export class ChronosTimeline {
  // Static version property (will be set in index.ts)
  static version: string;

  // Static collection of named templates/snippets and prompts for hosts to reuse.
  static cheatsheet: string = cheatsheet;
  static templates: Record<string, string> = {
    blank: templateBlank,
    basic: templateBasic,
    advanced: templateAdvanced,
  };
  static prompts: { system: string } = { system: systemPrompt };
  private container: HTMLElement;
  private settings: ChronosSettings;
  // host settings merged with overrides from flags in the rendered document
  private resolvedSettings: ChronosSettings;
  private parser: ChronosMdParser;
  private callbacks:
    | {
        setTooltip?: (el: Element, text: string) => void;
      }
    | undefined;
  private cssRootClass: string | undefined;
  // Tooltip setter used by the class (injected or fallback)
  private setTooltip: (el: Element, text: string) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private eventHandlers: { [key: string]: (event: any) => void } = {};
  items: ChronosDataItem[] | undefined;
  timeline: Timeline | undefined;

  constructor(
    containerOrOptions: HTMLElement | ChronosTimelineConstructor,
    optionsOrUndefined?: ChronosSettings,
  ) {
    // Support both constructor signatures:
    // new ChronosTimeline(container, options)
    // new ChronosTimeline({container, settings, ...})

    let container: HTMLElement;
    let settings: ChronosSettings;
    let callbacks:
      | { setTooltip?: (el: Element, text: string) => void }
      | undefined;
    let cssRootClass: string | undefined;

    if (containerOrOptions instanceof HTMLElement) {
      // Method 2: new ChronosTimeline(container, options)
      container = containerOrOptions;
      settings = optionsOrUndefined || {
        selectedLocale: "en",
        align: "left",
        clickToUse: false,
        roundRanges: false,
        useUtc: true,
      };
      callbacks = undefined;
      cssRootClass = undefined;
    } else {
      // Original constructor: new ChronosTimeline({container, settings, ...})
      const options = containerOrOptions;
      container = options.container;
      settings = options.settings;
      callbacks = options.callbacks;
      cssRootClass = options.cssRootClass;
    }

    this.container = container;
    this.settings = settings;
    this.resolvedSettings = settings;
    this.parser = new ChronosMdParser(this.settings.selectedLocale);
    this.callbacks = callbacks;
    this.cssRootClass = cssRootClass;
    // cssRootClass will be applied after render to the visible container element
    // Initialize tooltip setter: prefer injected callback, fallback to local helper
    this.setTooltip =
      (this.callbacks && this.callbacks.setTooltip) || setTooltipFallback;

    // Ensure default styles are attached for this container/document.
    this._attachStylesIfMissing();
  }

  // Ensure default styles are attached to the container's document (best-effort).
  private _attachStylesIfMissing() {
    try {
      const doc =
        (this.container && (this.container as any).ownerDocument) ||
        (typeof document !== "undefined" ? document : undefined);

      const themeConfig = this.settings?.theme;
      const cssVars = themeConfig?.cssVariables;
      const disableDefaultStyles = themeConfig?.disableDefaultStyles;

      if (doc) {
        attachVisTimelineStyles(doc);
        if (disableDefaultStyles) {
          if (cssVars) {
            const existingCustomStyle = doc.querySelector(
              'style[data-chronos-custom="1"]',
            );
            if (!existingCustomStyle) {
              const style = doc.createElement("style");
              style.setAttribute("data-chronos-custom", "1");
              const vars = Object.entries(cssVars)
                .map(([k, v]) => `  --${k}: ${v};`)
                .join("\n");
              style.textContent = `:root {\n${vars}\n}`;
              doc.head && doc.head.appendChild(style);
            }
          }
        } else {
          const existingStyle = doc.querySelector(
            'style[data-chronos-core="1"]',
          );
          if (!existingStyle) {
            const style = doc.createElement("style");
            style.setAttribute("data-chronos-core", "1");
            let finalCss = CHRONOS_DEFAULT_CSS;
            if (cssVars) {
              const vars = Object.entries(cssVars)
                .map(([k, v]) => `  --${k}: ${v};`)
                .join("\n");
              finalCss = `:root {\n${vars}\n}\n` + finalCss;
            }
            style.textContent = finalCss;
            doc.head && doc.head.appendChild(style);
          }
        }
      }
    } catch (e) {
      // best-effort
    }
  }

  // Static render method for Method 1: ChronosTimeline.render(container, source, options)
  static render(
    container: HTMLElement,
    source: string,
    options?: ChronosSettings,
  ): ChronosTimeline {
    const timeline = new ChronosTimeline(container, options);
    timeline.render(source);
    return timeline;
  }

  render(source: string) {
    try {
      const result = this.parser.parse(source, this.settings);
      this._renderFromResult(result);
    } catch (error) {
      this._handleParseError(error as Error);
    }
  }

  renderParsed(result: {
    items: ChronosDataItem[];
    markers: Marker[];
    groups: Group[];
    flags: any;
    overrides?: ChronosSettingOverrides;
  }) {
    this._renderFromResult(result);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(eventType: string, handler: (event: any) => void) {
    this.eventHandlers[eventType] = handler;
    if (this.timeline) {
      this._setupEventHandlers(this.timeline);
    }
  }

  private _setupEventHandlers(timeline: Timeline) {
    Object.keys(this.eventHandlers).forEach((eventType) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      timeline.on(eventType, (event: any) => {
        this.eventHandlers[eventType](event);
      });
    });
  }

  private _getTimelineOptions(): TimelineOptions {
    return {
      zoomMax: 2.997972e14,
      zoomable: true,
      selectable: true,
      minHeight: "200px",
      align: this.resolvedSettings.align,
      orientation: { axis: this.resolvedSettings.axisPosition ?? "bottom" },
      moment: (date: any) => chronosMoment(date, this.resolvedSettings),
    };
  }

  // vis-timeline applies item.style only to the box; the connector dot/line
  // are separate elements that share className, so color them via a class.
  private _applyItemColorClasses(items: ChronosDataItem[]): ChronosDataItem[] {
    const doc = this.container.ownerDocument;
    const prefix = `chronos-ic-${Math.random().toString(36).slice(2, 8)}`;
    const colorToClass = new Map<string, string>();

    const result = items.map((item: any) => {
      const color = /--chronos-item-color:\s*([^;]+);/.exec(
        item.style || "",
      )?.[1];
      if (!color) return item;
      let cls = colorToClass.get(color);
      if (!cls) {
        cls = `${prefix}-${colorToClass.size}`;
        colorToClass.set(color, cls);
      }
      return { ...item, className: `${item.className || ""} ${cls}`.trim() };
    });

    const rules = [...colorToClass].map(
      ([color, cls]) =>
        `.chronos-timeline-container .vis-item.${cls}.vis-line,.chronos-timeline-container .vis-item.${cls}.vis-dot{background-color:${color};border-color:${color};color:${color};}`,
    );
    this.container
      .querySelectorAll("style[data-chronos-item-colors]")
      .forEach((el) => el.remove());
    const style = doc.createElement("style");
    style.setAttribute("data-chronos-item-colors", "1");
    style.textContent = rules.join("\n");
    this.container.appendChild(style);
    return result;
  }

  private _renderFromResult({
    items,
    markers,
    groups,
    flags,
    overrides,
  }: {
    items: ChronosDataItem[];
    markers: Marker[];
    groups: Group[];
    flags: any;
    overrides?: ChronosSettingOverrides;
  }) {
    this.resolvedSettings = resolveSettings(this.settings, overrides);
    // Ensure default styles are attached to the correct document (useful when
    // hosts render inside iframes or when consumer didn't call attachChronosStyles).
    try {
      const doc =
        (this.container && (this.container as any).ownerDocument) ||
        (typeof document !== "undefined" ? document : undefined);

      const themeConfig = this.settings?.theme;
      const cssVars = themeConfig?.cssVariables;
      const disableDefaultStyles = themeConfig?.disableDefaultStyles;

      if (doc) {
        attachVisTimelineStyles(doc);
        if (disableDefaultStyles) {
          if (cssVars) {
            const existingCustomStyle = doc.querySelector(
              'style[data-chronos-custom="1"]',
            );
            if (!existingCustomStyle) {
              const style = doc.createElement("style");
              style.setAttribute("data-chronos-custom", "1");
              const vars = Object.entries(cssVars)
                .map(([k, v]) => `  --${k}: ${v};`)
                .join("\n");
              style.textContent = `:root {\n${vars}\n}`;
              doc.head && doc.head.appendChild(style);
            }
          }
        } else {
          const existingStyle = doc.querySelector(
            'style[data-chronos-core="1"]',
          );
          if (!existingStyle) {
            const style = doc.createElement("style");
            style.setAttribute("data-chronos-core", "1");
            let finalCss = CHRONOS_DEFAULT_CSS;
            if (cssVars) {
              const vars = Object.entries(cssVars)
                .map(([k, v]) => `  --${k}: ${v};`)
                .join("\n");
              finalCss = `:root {\n${vars}\n}\n` + finalCss;
            }
            style.textContent = finalCss;
            doc.head && doc.head.appendChild(style);
          }
        }
      }
    } catch (e) {
      // swallow — style injection is a best-effort convenience
    }
    // Add the chronos-timeline-container class to the container
    this.container.classList.add("chronos-timeline-container");
    this.container.classList.toggle(
      "chronos-range-overflow",
      this.resolvedSettings.overflowRangeTitles !== false,
    );
    this.container.classList.toggle(
      "chronos-translucent",
      !!this.resolvedSettings.translucentItems,
    );

    // Apply theme configurations
    this._applyThemeConfig();

    const options = this._getTimelineOptions();
    if (flags?.orderBy) {
      options.order = orderFunctionBuilder(flags);
    }

    const hasDefaultViewFlag =
      flags?.defaultView?.start && flags?.defaultView?.end;

    if (hasDefaultViewFlag) {
      options.start = flags?.defaultView?.start;
      options.end = flags?.defaultView?.end;
    }

    if (flags?.noToday) {
      options.showCurrentTime = false;
    }
    if (flags?.noStack) {
      options.stack = false;
    }
    if (flags?.gap) {
      options.margin = {
        ...(options.margin as object),
        item: {
          ...(flags.gap.horizontal !== undefined && {
            horizontal: flags.gap.horizontal,
          }),
          ...(flags.gap.vertical !== undefined && {
            vertical: flags.gap.vertical,
          }),
        },
      };
    }
    if (flags?.height) {
      options.height = `${flags.height}px`;
      options.verticalScroll = true;
    }

    // Apply cssRootClass to the visible container element if provided
    if (this.cssRootClass) {
      const containerEl = this.container.querySelector(
        ".chronos-timeline-container",
      ) as HTMLElement | null;
      if (containerEl) {
        containerEl.classList.add(this.cssRootClass);
      } else {
        // fallback: add to container itself
        this.container.classList.add(this.cssRootClass);
      }
    }

    // Colored items are copies; the tooltip must use the same objects the
    // timeline DataSet normalized (e.g. start/end converted to Date).
    const coloredItems = this._applyItemColorClasses(items);
    const timeline = this._createTimeline(coloredItems, groups, options);
    this._addMarkers(timeline, markers);
    this._setupTooltip(timeline, coloredItems);
    this._createRefitButton(timeline, markers);
    this._handleZoomWorkaround(timeline, groups);

    // Hosts should attach timeline event handlers directly using timeline.on(...)

    this.timeline = timeline;

    !hasDefaultViewFlag &&
      setTimeout(() => this._fit(timeline, markers), MS_UNTIL_REFIT);
  }

  // timeline.fit() ignores custom-time markers, so include them manually.
  private _fit(timeline: Timeline, markers: Marker[]) {
    if (!markers.length) return timeline.fit();

    const times = markers.map((m) => new Date(m.start).getTime());
    const range = timeline.getItemRange();
    if (range.min) times.push(range.min.getTime());
    if (range.max) times.push(range.max.getTime());

    const min = Math.min(...times);
    const max = Math.max(...times);
    // Single point: pad by a year so it is centered with context.
    const pad = max > min ? (max - min) * 0.1 : 365 * 24 * 60 * 60 * 1000;
    timeline.setWindow(min - pad, max + pad);
  }

  private _handleParseError(error: Error) {
    const errorMsgContainer = document.createElement("div");
    errorMsgContainer.className = "chronos-error-message-container";
    errorMsgContainer.innerText = this._formatErrorMessages(error);
    this.container.appendChild(errorMsgContainer);
  }

  private _formatErrorMessages(error: Error): string {
    return `Error(s) parsing chronos markdown.\n\n${error.message
      .split(";;")
      .map((msg) => `  - ${msg}`)
      .join("\n\n")}`;
  }

  private _createTimeline(
    items: ChronosDataItem[],
    groups: Group[] = [],
    options: TimelineOptions,
  ): Timeline {
    let timeline: Timeline;
    if (groups.length) {
      const { updatedItems, updatedGroups } = this.assignItemsToGroups(
        items,
        groups,
      );
      this.items = updatedItems;
      timeline = new Timeline(
        this.container,
        updatedItems,
        this._createDataGroups(updatedGroups),
        options,
      );
    } else {
      timeline = new Timeline(this.container, items, options);
      this.items = items;
    }
    return timeline;
  }

  private _addMarkers(timeline: Timeline, markers: Marker[]) {
    markers.forEach((marker, index) => {
      const id = `marker_${index}`;
      timeline.addCustomTime(new Date(marker.start), id);
      // vis-timeline supports custom marker labels in some builds; fallback to title set later
      try {
        // @ts-ignore
        timeline.setCustomTimeMarker(marker.content, id, true);
      } catch (e) {
        // ignore if method missing in bundled timeline
      }
    });
    // Marker elements are rendered asynchronously; color them in DOM order.
    setTimeout(() => {
      this._updateTooltipCustomMarkers(markers);
      const els =
        this.container.querySelectorAll<HTMLElement>(".vis-custom-time");
      markers.forEach((marker, i) => {
        const el = els[i];
        if (!marker.color || !el) return;
        el.style.backgroundColor = marker.color;
        el.querySelectorAll<HTMLElement>(".vis-custom-time-marker").forEach(
          (l) => {
            l.style.backgroundColor = marker.color!;
          },
        );
      });
    }, MS_UNTIL_REFIT);
  }

  private _setupTooltip(timeline: Timeline, items: ChronosDataItem[]) {
    // Store items for lookup
    const itemsDataSet = new DataSet(items);

    // Primary approach - use vis-timeline events
    timeline.on("itemover", (event) => {
      this._showTooltipForItem(event.item, event.event.target, itemsDataSet);
    });

    timeline.on("itemout", (event) => {
      this._hideTooltipForItem(event.event.target);
    });

    this._setupPeriodTooltip(timeline, items);
    this._setupStickyTitles(timeline);
    this._setupPeriodTitleClip(timeline);

    // Fallback approach - direct DOM event handling
    // This handles cases where vis-timeline events don't fire properly for layered items
    setTimeout(() => {
      const timelineContainer = this.container.querySelector(".vis-timeline");
      if (timelineContainer) {
        // Add event listeners to all timeline items
        const allItems = timelineContainer.querySelectorAll(".vis-item");
        allItems.forEach((itemElement) => {
          const itemId = itemElement.getAttribute("data-id");
          if (itemId) {
            itemElement.addEventListener("mouseenter", (e) => {
              this._showTooltipForItem(
                itemId,
                e.target as HTMLElement,
                itemsDataSet,
              );
            });

            itemElement.addEventListener("mouseleave", (e) => {
              this._hideTooltipForItem(e.target as HTMLElement);
            });
          }
        });
      }
    }, 150); // Small delay to ensure timeline is fully rendered
  }

  // vis positions a range title against the whole box, so it scrolls out of
  // view with the box's clipped edge. Re-place it within the visible part of
  // the box (per the ALIGN setting) so it stays readable until the item exits.
  // vis rewrites each item's transforms on every redraw, so a MutationObserver
  // (microtask, before paint) re-applies the placement without a visible frame.
  private _setupStickyTitles(timeline: Timeline) {
    const root = this.container.querySelector<HTMLElement>(".vis-timeline");
    const win = this.container.ownerDocument.defaultView || window;
    if (!root || !win.MutationObserver) return;

    const apply = () => {
      const view = this.container.querySelector<HTMLElement>(
        ".vis-timeline .vis-panel.vis-center",
      );
      if (!view) return;
      const v = view.getBoundingClientRect();
      const align = this.resolvedSettings.align;
      const overflowOn = this.resolvedSettings.overflowRangeTitles !== false;

      const moves: { content: HTMLElement; x: number }[] = [];
      this.container
        .querySelectorAll<HTMLElement>(
          ".vis-item.vis-range, .vis-item.vis-background",
        )
        .forEach((el) => {
          const content = el.firstElementChild?.firstElementChild as
            | HTMLElement
            | null;
          if (!content) return;
          const r = el.getBoundingClientRect();
          // Fully visible boxes are already placed correctly by vis
          if (r.left >= v.left && r.right <= v.right) return;

          const cw = content.offsetWidth;
          const visLeft = Math.max(v.left - r.left, 0);
          const visWidth = Math.max(Math.min(v.right - r.left, r.width) - visLeft, 0);
          const free = Math.max(visWidth - cw, 0);
          let x =
            align === "center"
              ? visLeft + free / 2
              : align === "right"
                ? visLeft + free
                : visLeft;
          // Slide out with the item instead of outliving it
          x = Math.min(x, overflowOn ? r.width : Math.max(r.width - cw, 0));
          moves.push({ content, x: Math.max(x, 0) });
        });

      moves.forEach(({ content, x }) => {
        content.style.transform = `translateX(${x}px)`;
      });
    };

    const observer = new win.MutationObserver(() => {
      apply();
      // Discard the mutations caused by our own writes
      observer.takeRecords();
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["style"],
    });
    timeline.on("destroy", () => observer.disconnect());
  }

  // With overflowing titles, a period's title must stop where the next period
  // (by start time) begins instead of running over it. Re-applied after redraws,
  // at most once per frame: all layout reads first, then all style writes.
  private _setupPeriodTitleClip(timeline: Timeline) {
    const win = this.container.ownerDocument.defaultView || window;
    let frame = 0;

    const apply = () => {
      frame = 0;
      const overflowOn = this.resolvedSettings.overflowRangeTitles !== false;
      const els = this.container.querySelectorAll<HTMLElement>(
        ".vis-item.vis-background",
      );
      if (!els.length) return;

      const periods: {
        content: HTMLElement;
        left: number;
        top: number;
        bottom: number;
        textRight: number;
      }[] = [];
      els.forEach((el) => {
        const content = el.firstElementChild?.firstElementChild as
          | HTMLElement
          | null;
        if (!content) return;
        const r = el.getBoundingClientRect();
        periods.push({
          content,
          left: r.left,
          top: r.top,
          bottom: r.bottom,
          textRight: overflowOn ? content.getBoundingClientRect().right : 0,
        });
      });

      periods.sort((a, b) => a.left - b.left);
      const clips = periods.map((p, i) => {
        if (!overflowOn) return "";
        // Sorted by start: the first later period in the same row that begins
        // before the title ends is the nearest cut point
        for (let j = i + 1; j < periods.length; j++) {
          const o = periods[j];
          if (o.left >= p.textRight) break;
          if (o.left > p.left + 0.5 && o.top < p.bottom && o.bottom > p.top) {
            return `inset(-1em ${p.textRight - o.left}px -1em -1em)`;
          }
        }
        return "";
      });

      periods.forEach((p, i) => {
        if (p.content.style.clipPath !== clips[i]) {
          p.content.style.clipPath = clips[i];
        }
      });
    };

    const schedule = () => {
      if (!frame) frame = win.requestAnimationFrame(apply);
    };

    timeline.on("changed", schedule);
    timeline.on("rangechange", schedule);
    timeline.on("rangechanged", schedule);
  }

  // Background items (periods) live in a separate vis panel under the center
  // panel, so vis never emits itemover for them. Hit-test them by time/group.
  private _setupPeriodTooltip(timeline: Timeline, items: ChronosDataItem[]) {
    const periods = items.filter(
      (i: any) => i.type === "background" && i.start,
    ) as any[];
    if (!periods.length) return;

    const center = this.container.querySelector(
      ".vis-timeline .vis-panel.vis-center",
    ) as HTMLElement | null;
    const host = center || this.container;

    let activeEl: HTMLElement | null = null;
    let activePeriod: any = null;

    const clear = () => {
      if (activeEl) this._hideTooltipForItem(activeEl);
      activeEl = null;
      activePeriod = null;
      host.style.cursor = "";
    };

    host.addEventListener("mousemove", (e: MouseEvent) => {
      const props = timeline.getEventProperties(e);
      const t = props.time ? props.time.getTime() : NaN;
      if (props.item !== null && props.item !== undefined) return clear();
      if (Number.isNaN(t)) return clear();

      const period = periods.find((p) => {
        const start = new Date(p.start).getTime();
        const end = p.end ? new Date(p.end).getTime() : start;
        const sameGroup =
          p.group === undefined || p.group === null || p.group === props.group;
        return sameGroup && start <= t && t <= end;
      });
      if (!period) return clear();

      host.style.cursor = period.cLink ? "pointer" : "";
      const target = e.target as HTMLElement;
      if (period === activePeriod && target === activeEl) return;
      if (activeEl && activeEl !== target) this._hideTooltipForItem(activeEl);
      activePeriod = period;
      activeEl = target;
      this.setTooltip(target, this._tooltipText(period));
    });
    host.addEventListener("mouseleave", clear);
  }

  private _tooltipDate(value: Date | string) {
    return toCalendarISO(new Date(value), this.resolvedSettings.useUtc);
  }

  private _tooltipText(item: ChronosDataSetDataItem) {
    return `${item.content} (${smartDateRange(
      this._tooltipDate(item.start),
      item.end ? this._tooltipDate(item.end) : null,
      this.settings.selectedLocale,
    )})${item.cDescription ? " \n " + item.cDescription : ""}`;
  }

  private _showTooltipForItem(
    itemId: string,
    targetElement: HTMLElement,
    itemsDataSet: any,
  ) {
    const item = itemsDataSet.get(itemId) as unknown as ChronosDataSetDataItem;
    if (item) {
      const text = this._tooltipText(item);

      // Find the actual timeline item element for better targeting
      const timelineElement = this.container.querySelector(".vis-timeline");
      let tooltipTarget = targetElement;

      if (timelineElement) {
        const itemElement =
          timelineElement.querySelector(`[data-id="${itemId}"]`) ||
          timelineElement.querySelector(`.vis-item[data-id="${itemId}"]`);
        if (itemElement) {
          tooltipTarget = itemElement as HTMLElement;
        }
      }

      this.setTooltip(tooltipTarget, text);
    }
  }

  private _hideTooltipForItem(targetElement: HTMLElement) {
    // Clear tooltip - handle both title attribute and any custom tooltip systems
    if (targetElement) {
      targetElement.removeAttribute("title");
      // If the host has provided a custom tooltip system that needs cleanup,
      // they can override this method or handle it in their setTooltip callback
    }
  }

  private _createRefitButton(timeline: Timeline, markers: Marker[]) {
    const refitButton = document.createElement("button");
    refitButton.className = "chronos-timeline-refit-button";

    const parser = new DOMParser();
    const svgDoc = parser.parseFromString(crosshairsSvg, "image/svg+xml");
    const svgElement = svgDoc.documentElement;

    refitButton.appendChild(document.importNode(svgElement, true));
    this.setTooltip(refitButton, "Fit all");
    refitButton.addEventListener("click", () => this._fit(timeline, markers));

    this.container.appendChild(refitButton);
  }

  private _updateTooltipCustomMarkers(markers: Marker[]) {
    const customTimeMarkers =
      this.container.querySelectorAll(".vis-custom-time");
    customTimeMarkers.forEach((m, index) => {
      const titleText = m.getAttribute("title");
      if (titleText) {
        let text = titleText;
        if (this.settings.selectedLocale === "en" && markers[index]) {
          text = smartDateRange(
            this._tooltipDate(markers[index].start),
            null,
            this.settings.selectedLocale,
          );
        } else {
          text = titleText.replace(", 0:00:00", "").replace(/^.*?:/, "").trim();
        }
        this.setTooltip(m as HTMLElement, text);

        const observer = new MutationObserver((mutationsList) => {
          for (const mutation of mutationsList) {
            if (
              mutation.type === "attributes" &&
              mutation.attributeName === "title"
            ) {
              m.removeAttribute("title");
            }
          }
        });
        observer.observe(m, { attributes: true });
      }
    });
  }

  private assignItemsToGroups(items: ChronosDataItem[], groups: Group[]) {
    const DEFAULT_GROUP_ID = 0;
    let updatedItems = [...items];
    const updatedGroups = groups.length
      ? [...groups, { id: DEFAULT_GROUP_ID, content: " " }]
      : groups;

    updatedItems = items.map((item) => {
      if (groups.length && !item.group) item.group = DEFAULT_GROUP_ID;
      return item;
    });

    return { updatedItems, updatedGroups };
  }

  private _createDataGroups(rawGroups: Group[]) {
    return new DataSet<Group>(
      rawGroups.map((g) => ({ id: g.id, content: g.content })),
    );
  }

  private _handleZoomWorkaround(timeline: Timeline, groups: Group[]) {
    if (groups.length) {
      setTimeout(() => this._jiggleZoom(timeline), MS_UNTIL_REFIT + 50);
    }
  }

  private _jiggleZoom(timeline: Timeline) {
    const range = timeline.getWindow();
    const zoomFactor = 1.02;
    const newStart = new Date(
      range.start.valueOf() -
        ((range.end.valueOf() - range.start.valueOf()) * (zoomFactor - 1)) / 2,
    );
    const newEnd = new Date(
      range.end.valueOf() +
        ((range.end.valueOf() - range.start.valueOf()) * (zoomFactor - 1)) / 2,
    );

    timeline.setWindow(newStart, newEnd, { animation: true });
    setTimeout(() => {
      timeline.setWindow(range.start, range.end, { animation: true });
    }, 200);
  }

  destroy() {
    if (this.timeline && typeof this.timeline.destroy === "function") {
      this.timeline.destroy();
      this.timeline = undefined;
    }
  }

  private _applyThemeConfig() {
    const themeConfig = this.settings?.theme;
    if (!themeConfig) return;

    // Apply custom CSS class if specified
    if (themeConfig.customClass) {
      this.container.classList.add(themeConfig.customClass);
    }

    // Apply CSS variable overrides
    if (themeConfig.cssVariables) {
      Object.entries(themeConfig.cssVariables).forEach(([property, value]) => {
        // Ensure the property starts with -- for CSS custom properties
        const cssProperty = property.startsWith("--")
          ? property
          : `--${property}`;
        this.container.style.setProperty(cssProperty, value);
      });
    }

    // If default styles are disabled, add a class to indicate this
    if (themeConfig.disableDefaultStyles) {
      this.container.classList.add("chronos-no-default-styles");
    }
  }
}
