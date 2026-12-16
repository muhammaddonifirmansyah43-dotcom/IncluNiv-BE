import { matchMentor } from "../scheduling/matcher/matcher.service";

import type {
  ReplacementMatcherPort,
} from "./replacement.ports";

/**
 * Adapter untuk menghubungkan Matcher dengan Replacement Orchestrator.
 *
 * Pemilihan kandidat tetap menjadi tanggung jawab Matcher.
 */
export const replacementMatcherAdapter: ReplacementMatcherPort = {
  matchMentor,
};
