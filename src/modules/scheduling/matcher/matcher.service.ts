
import type {
  EligibleMentorCandidate,
  MatcherResult,
} from "./matcher.types";

/**
 * Memilih satu mentor secara acak dari daftar kandidat valid.
 *
 * Filtering kandidat dilakukan oleh Persistence,
 * bukan oleh Matcher.
 */
export function matchMentor(
  candidates: EligibleMentorCandidate[],
): MatcherResult {
  if (candidates.length === 0) {
    return {
      status: "NO_ELIGIBLE_MENTOR",
      mentorId: null,
    };
  }

  const randomIndex = Math.floor(
    Math.random() * candidates.length,
  );

  const selectedCandidate = candidates[randomIndex];

  return {
    status: "FOUND",
    mentorId: selectedCandidate.mentorId,
  };
}
