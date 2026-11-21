import type { en } from "./en";

// Recursively widen literal strings to string, and keep arrays/objects in shape.
export type Localized<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly Localized<U>[]
    : T extends object
      ? { [K in keyof T]: Localized<T[K]> }
      : T;

export type Dictionary = Localized<typeof en>;
