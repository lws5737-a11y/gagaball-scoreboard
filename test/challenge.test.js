import test from 'node:test';
import assert from 'node:assert/strict';
import { challengeTally, mergeChallengeLesson } from '../challenge.js';

test('a challenge waits for all referees and only uses the teacher vote to break a tie', () => {
    const review = { referees: [{ no: 1 }, { no: 2 }, { no: 3 }], votes: { 1: 'uphold', 2: 'overturn' }, teacherVote: 'overturn' };
    assert.equal(challengeTally(review).decision, null);
    review.votes[3] = 'unsure';
    assert.equal(challengeTally({ ...review, teacherVote: null }).decision, null);
    assert.equal(challengeTally(review).decision, 'overturn');
    review.votes[3] = 'uphold';
    assert.equal(challengeTally(review).decision, 'uphold');
});

test('the teacher makes the final decision when every referee abstains or no referee is appointed', () => {
    for (const referees of [[], [{ no: 1 }]]) {
        const review = { referees, votes: { 1: 'unsure' }, teacherVote: null };
        assert.equal(challengeTally(review).tied, true);
        assert.equal(challengeTally(review).decision, null);
        assert.equal(challengeTally({ ...review, teacherVote: 'uphold' }).decision, 'uphold');
    }
});

test('lesson usage is combined across paired screens and stale state cannot undo a new lesson', () => {
    const tv = { startedAt: 10, used: [1, 2] };
    const phone = { startedAt: 10, used: [2, 3] };
    const next = { startedAt: 20, used: [] };
    assert.deepEqual(mergeChallengeLesson(tv, phone), { startedAt: 10, used: [1, 2, 3] });
    assert.deepEqual(mergeChallengeLesson(tv, next), next);
    assert.deepEqual(mergeChallengeLesson(next, phone), next);
});
