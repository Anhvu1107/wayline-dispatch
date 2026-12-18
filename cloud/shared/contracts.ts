import type { ZodType } from "zod";
export type Snapshot<State> = { version: number; state: State };
export type Domain<State, Action> = {
  initial: State;
  schema: ZodType<Action>;
  savedState: ZodType<State>;
  apply: (state: State, action: Action, version: number) => State;
  report: (state: State) => unknown;
};
export type ViewProps<State, Action> = {
  state: State;
  saving: boolean;
  send: (action: Action) => Promise<boolean>;
};
