import type { apply } from "../src/domain";
type Action = Parameters<typeof apply>[1];
export const example: Action = { type: "dispatch", ids: [2, 1, 3] };
export const rejected: Action = { type: "dispatch", ids: [1, 1] };
