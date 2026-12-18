import { z } from "zod";

const stops = [
  "North terminal",
  "Pine Market",
  "Juno Pharmacy",
  "Alder Cafe",
  "Hilltop Press",
  "Lake Bakery",
  "Field Supply",
  "Park Hotel",
  "East Station",
  "Canal House",
];
export const places = [
  [116, 281],
  [206, 108],
  [531, 385],
  [569, 132],
  [214, 362],
  [375, 198],
  [457, 76],
  [336, 433],
  [643, 265],
  [294, 250],
].map(([x, y], id) => ({ id, x, y, name: stops[id] }));
export const dist = (a: number, b: number) =>
  Math.hypot(places[a].x - places[b].x, places[a].y - places[b].y) / 65;
export const length = (ids: number[]) =>
  [...ids, 0].reduce((km, id, i) => km + dist(ids[i - 1] ?? 0, id), 0);
export function solve(ids: number[]) {
  // A bit identifies a stop by its index in the input. Cache the cheapest suffix for each subproblem.
  const memo = new Map<string, { cost: number; order: number[] }>();
  function visit(
    from: number,
    mask: number,
  ): { cost: number; order: number[] } {
    if (!mask) return { cost: dist(from, 0), order: [] };
    const key = from + "-" + mask;
    const hit = memo.get(key);
    if (hit) return hit;
    let answer = { cost: Infinity, order: [] as number[] };
    ids.forEach((id, i) => {
      if (!(mask & (1 << i))) return;
      const next = visit(id, mask ^ (1 << i));
      const cost = dist(from, id) + next.cost;
      if (cost < answer.cost) answer = { cost, order: [id, ...next.order] };
    });
    memo.set(key, answer);
    return answer;
  }
  return visit(0, (1 << ids.length) - 1).order;
}
const departure = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const schema = z.strictObject({
  type: z.literal("dispatch"),
  departure: departure.optional(),
  ids: z.array(z.int().min(1).max(9)).min(2).max(9),
});
export type State = {
  trips: { id: number; ids: number[]; km: number; departure?: string }[];
};
export const initial: State = { trips: [] };
export function apply(
  s: State,
  a: z.infer<typeof schema>,
  revision: number,
): State {
  if (new Set(a.ids).size !== a.ids.length)
    throw new RangeError("Use each stop once.");
  return {
    trips: [
      {
        id: revision,
        ids: a.ids,
        km: length(a.ids),
        departure: a.departure ?? "09:00",
      },
      ...s.trips,
    ].slice(0, 20),
  };
}
export const report = (s: State) =>
  s.trips.map((t) => ({
    trip: t.id,
    actualKm: t.km,
    shortestKm: length(solve(t.ids)),
  }));

// Validate persisted data before it reaches a view.
export const savedState = z.object({
  trips: z
    .array(
      z.object({
        id: z.int(),
        ids: schema.shape.ids,
        departure: departure.optional(),
        km: z.number().nonnegative(),
      }),
    )
    .max(20),
});

export function itinerary(ids: number[], start: string) {
  const [h, m] = departure.parse(start).split(":").map(Number);
  let elapsed = 0;
  return [...ids, 0].map((id, index) => {
    const km = dist(index === 0 ? 0 : ids[index - 1], id);
    elapsed += (km * 60) / 25;
    const minute = h * 60 + m + Math.ceil(elapsed);
    const eta =
      String(Math.floor(minute / 60) % 24).padStart(2, "0") +
      ":" +
      String(minute % 60).padStart(2, "0") +
      (minute >= 1440 ? " (+1d)" : "");
    if (id !== 0) elapsed += 5;
    return { id, name: places[id].name, km, eta };
  });
}
export function runCSV(ids: number[], start: string) {
  return [
    "order,destination,leg_km,arrival",
    ...itinerary(ids, start).map((s, i) =>
      [i + 1, s.name, s.km.toFixed(2), s.eta].join(","),
    ),
  ].join("\r\n");
}
