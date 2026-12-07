import test from 'node:test';
import assert from 'node:assert/strict';
import {avatarPaths, pickAvatarStudents, confirmStudentAvatar} from '../app-utils.js';

test('avatar reward selects highest attending unfinished scores and draws only the cutoff tie', () => {
    const roster = [9,8,7,6,5,5,4,99,100].map((score,i) => ({
        no:i+1, score, attendance:i!==7, avatarSelfChosen:i===8
    }));
    assert.deepEqual(pickAvatarStudents(roster, () => 0).map(s => s.no), [1,2,3,4,5]);
    assert.deepEqual(pickAvatarStudents(roster, () => .99).map(s => s.no), [1,2,3,4,6]);
    assert.equal(pickAvatarStudents(roster.slice(-2)).length, 0);
});

test('confirmation rejects occupied avatars without consuming eligibility and records a successful choice once', () => {
    const [first,second] = avatarPaths('여');
    const roster = [1,2].map(no => ({no, gender:'여', attendance:true, score:0}));
    roster[1].customAvatar=first;
    assert.throws(() => confirmStudentAvatar(roster,1,first));
    assert.equal(roster[0].avatarSelfChosen,undefined);
    confirmStudentAvatar(roster,1,second);
    assert.equal(roster[0].customAvatar,second);
    assert.deepEqual(pickAvatarStudents(structuredClone(roster)).map(s=>s.no),[2]);
    assert.throws(() => confirmStudentAvatar(roster,1,second));
});
