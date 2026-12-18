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
