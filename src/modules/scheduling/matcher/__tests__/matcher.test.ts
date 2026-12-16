
import test from "node:test";
import assert from "node:assert/strict";

import { matchMentor } from "../matcher.service.js";

test("mengembalikan NO_ELIGIBLE_MENTOR jika kandidat kosong", () => {
  const result = matchMentor([]);

  assert.deepEqual(result, {
    status: "NO_ELIGIBLE_MENTOR",
    mentorId: null,
  });
});

test("memilih mentor jika hanya ada satu kandidat", () => {
  const result = matchMentor([
    { mentorId: 10 },
  ]);

  assert.deepEqual(result, {
    status: "FOUND",
    mentorId: 10,
  });
});

test("memilih salah satu mentor dari daftar kandidat", () => {
  const candidates = [
    { mentorId: 10 },
    { mentorId: 20 },
    { mentorId: 30 },
    { mentorId: 40 },
  ];

  const result = matchMentor(candidates);

  assert.equal(result.status, "FOUND");

  if (result.status === "FOUND") {
    assert.ok(
      candidates.some(
        (candidate) => candidate.mentorId === result.mentorId,
      ),
    );
  }
});

test("tidak mengubah daftar kandidat", () => {
  const candidates = [
    { mentorId: 10 },
    { mentorId: 20 },
    { mentorId: 30 },
  ];

  const original = structuredClone(candidates);

  matchMentor(candidates);

  assert.deepEqual(candidates, original);
});
