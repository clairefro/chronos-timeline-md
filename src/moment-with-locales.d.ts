// moment ships no types for this file, which is moment plus every locale.
// The import keeps its .js extension because the ESM build leaves it for
// Node to load, and Node's ESM loader needs the full file name.
declare module "moment/min/moment-with-locales.js" {
  import moment from "moment";
  export default moment;
}
