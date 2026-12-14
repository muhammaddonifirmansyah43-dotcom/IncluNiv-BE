
export type EligibleMentorCandidate = {
  mentorId: number;
};

export type MatcherResult =
  | {
      status: "FOUND";
      mentorId: number;
    }
  | {
      status: "NO_ELIGIBLE_MENTOR";
      mentorId: null;
    };
