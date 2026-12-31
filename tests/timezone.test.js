const assert = require("node:assert/strict");
const test = require("node:test");
const { parseChronos } = require("..");

function inZone(t, zone) {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
}

test("local dates use the same clock for items, markers and the initial view", (t) => {
  inZone(t, "Asia/Shanghai");
  const result = parseChronos(
    [
      "- [2026-06-05T09:30~2026-06-05T12:00] Morning",
      "* [2026-06-05T09:30] Start",
      "@ [2026-06-05~2026-06-06] Day",
      "= [2026-06-05T09:30] Marker",
      "> DEFAULTVIEW 2026-06-05|2026-06-06",
      "> NOUTC",
    ].join("\n"),
  );
  const [event, point, period] = result.items;
  assert.equal(event.start.toISOString(), "2026-06-05T01:30:00.000Z");
  assert.equal(event.end.toISOString(), "2026-06-05T04:00:00.000Z");
  assert.deepEqual(point.start, event.start);
  assert.equal(result.markers[0].start, event.start.toISOString());
  assert.equal(period.start.toISOString(), "2026-06-04T16:00:00.000Z");
  assert.deepEqual(result.flags.defaultView, {
    start: period.start.toISOString(),
    end: period.end.toISOString(),
  });
});

test("local ranges use the offset at each end across daylight saving", (t) => {
  inZone(t, "America/New_York");
  const { items } = parseChronos(
    "- [2026-03-08T01:30~2026-03-08T03:30] Shift",
    { settings: { useUtc: false } },
  );
  assert.equal(items[0].start.toISOString(), "2026-03-08T06:30:00.000Z");
  assert.equal(items[0].end.toISOString(), "2026-03-08T07:30:00.000Z");
});

test("UTC remains the default and can override a local host", (t) => {
  inZone(t, "Asia/Kathmandu");
  const source = "- [2026-06-05T09:30] Morning";
  const utc = parseChronos(source).items[0].start;
  const host = { settings: { useUtc: false } };
  assert.equal(utc.toISOString(), "2026-06-05T09:30:00.000Z");
  assert.deepEqual(parseChronos(source + "\n> UTC", host).items[0].start, utc);
  assert.equal(
    parseChronos(source, host).items[0].start.toISOString(),
    "2026-06-05T03:45:00.000Z",
  );
  const marker = parseChronos("= [2026-06-05T09:30Z] UTC", host).markers[0];
  assert.equal(marker.start, utc.toISOString());
});

test("local dates preserve early years and the year zero convention", (t) => {
  inZone(t, "America/Los_Angeles");
  const { items } = parseChronos("> NOUTC\n- [0] A\n- [42] B\n- [-44] C");
  assert.deepEqual(items.map((i) => i.start.getFullYear()), [1, 42, -44]);
  assert.deepEqual(items.map((i) => i.start.getHours()), [0, 0, 0]);
});
