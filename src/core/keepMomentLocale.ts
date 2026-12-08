import moment from "moment";

// vis-timeline sets moment's global language to the browser's language when it
// loads. moment is shared with the app, so that would change the language of
// the app's own moment too. Each entry file imports this file first, so the
// app's language is saved before vis-timeline loads; index.ts and cjs-entry.ts
// then put it back.
const appLocale = moment.locale();

export function restoreMomentLocale(): void {
  moment.locale(appLocale);
}
