import test from 'node:test';
import assert from 'node:assert/strict';
import { challengeParticipants, challengePanel, challengeTally, mergeChallengeLesson, nextChallengeVote } from '../challenge.js';

test('an even panel waits for the teacher, and an odd panel counts student votes only', () => {
    const review = { referees: [{ no: 1 }, { no: 2 }], votes: { 1: 'out', 2: 'noOut' }, teacherVote: null };
    assert.equal(challengeTally(review).decision, null);
    review.teacherVote = 'noOut';
    assert.equal(challengeTally(review).decision, 'noOut');
    review.referees.push({ no: 3 });
    assert.equal(challengeTally(review).decision, null);
    review.votes[3] = 'out';
    assert.equal(challengeTally(review).decision, 'out');
});

test('the teacher votes alone with no student referees and taps cycle through all three choices', () => {
    const review = { requester: { name: '선수' }, referees: [], votes: {}, teacherVote: null };
    const panel = challengePanel(review, [], { used: [] });
    assert.match(panel, /data-challenge-action="teacher"/);
    assert.doesNotMatch(panel, /data-challenge-action="vote"/);
    assert.equal(challengeTally(review).decision, null);
    review.teacherVote = nextChallengeVote(review.teacherVote);
    assert.equal(challengeTally(review).decision, 'out');
    review.teacherVote = nextChallengeVote(review.teacherVote);
    assert.equal(challengeTally(review).decision, 'noOut');
});

test('the result banner and resume control follow the final tally, including a corrected vote', () => {
    const review = { requester: { name: '선수' }, referees: [{ no: 1 }, { no: 2 }],
        votes: { 1: 'out', 2: 'noOut' }, teacherVote: null };
    const lesson = { used: [] };
    const waiting = challengePanel(review, [], lesson);
    assert.doesNotMatch(waiting, /class="challenge-result"/);
    assert.match(waiting, /data-challenge-action="resume" disabled/);
    review.teacherVote = 'out';
    const decided = challengePanel(review, [], lesson);
    assert.match(decided, /class="challenge-result" data-decision="out" role="status">\s*<span>최종 판정<\/span><strong>아웃<\/strong>/);
    assert.doesNotMatch(decided, /data-challenge-action="resume" disabled/);
    review.teacherVote = 'noOut';
    assert.match(challengePanel(review, [], lesson), /data-decision="noOut"[^>]*>\s*<span>최종 판정<\/span><strong>노아웃<\/strong>/);
});

test('only attending match participants appear and used request avatars are disabled', () => {
    const students = [
        { no: 1, name: '참가 학생', attendance: true, customAvatar: 'images/player.webp' },
        { no: 2, name: '대기 학생', attendance: true },
        { no: 3, name: '불참 학생', attendance: false },
    ];
    const numbers = [1, 3];
    assert.deepEqual(challengeParticipants(students, numbers), [students[0]]);
    const html = challengePanel({ requester: null, participantNos: numbers }, students, { used: [1] });
    assert.match(html, /data-student="1"[^>]*disabled/);
    assert.match(html, /images\/player\.webp/);
    assert.doesNotMatch(html, /대기 학생|불참 학생/);
});

test('lesson usage is combined across paired screens and stale state cannot undo a new lesson', () => {
    const tv = { startedAt: 10, used: [1, 2] };
    const phone = { startedAt: 10, used: [2, 3] };
    const next = { startedAt: 20, used: [] };
    assert.deepEqual(mergeChallengeLesson(tv, phone), { startedAt: 10, used: [1, 2, 3] });
    assert.deepEqual(mergeChallengeLesson(tv, next), next);
    assert.deepEqual(mergeChallengeLesson(next, phone), next);
});

test('abstention counts as submitted and ties keep the original ruling', () => {
    const review = { referees: [{ no: 1 }, { no: 2 }], votes: { 1: 'out', 2: 'noOut' }, teacherVote: nextChallengeVote('noOut') };
    assert.equal(review.teacherVote, 'abstain');
    assert.equal(challengeTally(review).decision, 'uphold');
    review.votes[2] = 'abstain';
    assert.equal(challengeTally(review).decision, 'out');
    review.votes[1] = 'abstain';
    assert.equal(challengeTally(review).decision, 'uphold');
    assert.equal(nextChallengeVote('abstain'), 'out');
});
