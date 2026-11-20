import type { Locale } from "../config";
import type { Dictionary } from "./types";
import { en } from "./en";
import { ru } from "./ru";
import { kk } from "./kk";

export const dictionaries: Record<Locale, Dictionary> = { en, ru, kk };
export type { Dictionary } from "./types";
