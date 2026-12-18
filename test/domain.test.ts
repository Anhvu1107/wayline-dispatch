import { test } from "node:test";
import assert from "node:assert/strict";
import * as d from "../src/domain";

test("exact solver agrees with all permutations of three stops", () => {
  const tours = [
    [1, 2, 3],
    [1, 3, 2],
    [2, 1, 3],
    [2, 3, 1],
    [3, 1, 2],
    [3, 2, 1],
  ];
  assert.ok(
    Math.abs(d.length(d.solve(tours[0])) - Math.min(...tours.map(d.length))) <
      1e-8,
  );
});
test("all nine stops are retained and the tour never grows", () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const order = d.solve(ids);
  assert.ok(d.length(order) <= d.length(ids));
  assert.deepEqual(order.sort(), ids);
});
test("round trip includes depot return", () =>
  assert.equal(d.length([3]), 2 * d.dist(0, 3)));

test("stored snapshots reject malformed state", () => {
  assert.ok(d.savedState.safeParse(d.initial).success);
  assert.equal(d.savedState.safeParse({}).success, false);
});

test("driver itinerary contains the return, preserves distance and rolls into tomorrow", () => {
  const legs = d.itinerary([1, 2], "23:59");
  assert.ok(legs.every((l) => l.eta.endsWith("(+1d)")));
  assert.equal(legs.at(-1)!.id, 0);
  assert.equal(
    legs.reduce((km, l) => km + l.km, 0),
    d.length([1, 2]),
  );
  assert.equal(d.runCSV([1, 2], "09:00").split("\r\n").length, 4);
});
test("exhaustive reference agrees through six stops and every subset of the fixture", () => {
  function brute(ids: number[], route: number[] = []): number {
    if (!ids.length) return d.length(route);
    return Math.min(
      ...ids.map((id) =>
        brute(
          ids.filter((x) => id !== x),
          [...route, id],
        ),
      ),
    );
  }
  for (let mask = 1; mask < 64; mask++) {
    const subset = [2, 7, 1, 5, 3, 9].filter((_, i) => mask & (1 << i));
    assert.ok(Math.abs(brute(subset) - d.length(d.solve(subset))) < 1e-8);
  }
});
