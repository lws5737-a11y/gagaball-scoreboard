import { buildBalancedTeams, getTeamRefereePlan, isValidMatchPair, pickIndividualPlayers } from '../app-utils.js';
import { hasOpposingMatchPair } from '../match-pairs.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('class picker, participant actions, and roulette timer controls are wired into their screens', async () => {
    const [html, script, css] = await Promise.all([
        readFile(new URL('../index.html', import.meta.url), 'utf8'),
        readFile(new URL('../app.js', import.meta.url), 'utf8'),
        readFile(new URL('../style.css', import.meta.url), 'utf8')
    ]);
    assert.match(script, /rowDiv\.className = "startup-grade-row"/);
    assert.match(css, /\.startup-grade-row\s*\{[^}]*grid-template-columns:\s*repeat\(3/);
    assert.doesNotMatch(html, /id="participant-actions-fab"/);
    assert.match(html, /window\.openPlayerPicker\('champions'\)/);
    assert.match(script, /window\.assignSelectedReferees = function\(\)/);
    assert.match(script, /window\.startChampionsTournament = function\(\)/);
    assert.match(script, /getIndividualRefereeLimit\(classData\[currentClass\]\)/);
    assert.match(script, /pickIndividualPlayers\(available, drawCount, refereeLimit, Object.values\(getCurrentMatchPairs\(\)\)\)/);
    assert.match(script, /buildBalancedTeams\(refereePlan\.participants, numTeams, Object.values\(getCurrentMatchPairs\(\)\)\)/);
    assert.match(script, /getTeamRefereePlan\(available, numTeams, refereeRotation\)/);
    assert.match(html, /id="team-referee-status"/);
    assert.match(script, /2팀전 예외: 모든 심판이 출전/);
    assert.doesNotMatch(html, /champions-fab-container/);
    assert.doesNotMatch(script, /toggleChampionSelection|window\.toggleReferee/);
    assert.match(html, /id="gaga-draw-mission-result"/);
    assert.match(html, /id="team-global-mission-result"/);
    assert.doesNotMatch(html, /openTimerFromRoulette|roulette-timer-actions/);
    assert.match(script, /rouletteAutoCloseTimer = setTimeout\(\(\) => window\.closeRouletteModal\(true\), 3000\)/);
    assert.match(script, /pendingWantedReveal = isWantedMission\(result\)/);
    assert.match(script, /revealWantedStudent\(\)/);
    const drawCardMarkup = script.slice(script.indexOf('const generateGridCards'), script.indexOf('let wantedRevealInterval'));
    assert.match(drawCardMarkup, /draw-result-avatar[\s\S]*wanted-mark[\s\S]*draw-result-name/);
    assert.doesNotMatch(drawCardMarkup, /wanted-overlay|wanted-subtitle/);
    assert.match(script, /toggleTeamKingSelection\(team\.members, memberNo\)/);
    assert.match(html, /id="wanted-reveal-overlay"/);
    assert.match(css, /\.roulette-result-summary\.roulette-winning/);
    assert.match(css, /#timerSelectModal\s*\{\s*z-index:\s*10000/);
    assert.match(script, /id="modal-score-\$\{s\.no\}"[^`]*\$\{s\.score \|\| 0\}<\/span>/);
    assert.match(script, /\$\{m\.score \|\| 0\}\$\{animHTML\}<\/span>/);
    assert.doesNotMatch(html, /룰렛 돌리기!/);
    assert.match(script, /rouletteStartTimer = setTimeout\(\(\) => \{/);
    assert.match(script, /window\.drawRoulette\(\);\s*window\.spinRoulette\(\);/);
    assert.doesNotMatch(script, /window\.openTimerFromRoulette/);
    assert.match(script, /teamMissionResults\[spinMatchupId \|\| 'global'\] = result/);
    assert.match(script, /class="premium-score-btn minus"/);
    assert.match(script, /class="premium-score-btn plus"/);
    assert.match(css, /\.king-crown\s*\{[^}]*top:\s*-25%/);
});

test('team draws spread each point tier and keep referees available', () => {
    for (const count of [2, 4, 6, 8]) {
        for (let n = count; n <= 50; n++) {
            const students = Array.from({ length: n }, (_, i) => ({ no: i + 1, attendance: true,
                score: n - i, gender: i % 2 ? '남' : '여', isReferee: i < 2 }));
            const plan = getTeamRefereePlan(students, count);
            if (plan.participants.length < count) continue;
            const teams = buildBalancedTeams(plan.participants, count);
            const top = new Set(plan.participants.slice(0, count).map(s => s.no));
            assert.ok(teams.every(t => t.members.filter(s => top.has(s.no)).length === 1));
            const sizes = teams.map(t => t.members.length);
            assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
            assert.equal(new Set(teams.flatMap(t => t.members.map(s => s.no))).size, plan.participants.length);
            for (let i = 0; i < count; i += 2) {
                const playing = new Set([...teams[i].members, ...teams[i + 1].members].map(s => s.no));
                assert.ok(students.some(s => s.isReferee && !playing.has(s.no)));
            }
        }
    }
});

test('referee swaps preserve score balance within the same point tier', (t) => {
    t.mock.method(Math, 'random', () => 0.5);
    const students = [0, 22, 29, 16, 7, 26, 27].map((score, index) => ({
        no: index + 1, score, attendance: true, gender: index % 2 ? '남' : '여',
        isReferee: index === 1 || index === 4
    }));
    const teams = buildBalancedTeams(students, 4);
    const totals = teams.map(team => team.members.reduce((sum, student) => sum + student.score, 0));
    assert.equal(Math.max(...totals) - Math.min(...totals), 12);
    for (const pair of [teams.slice(0, 2), teams.slice(2)]) {
        assert.equal(pair.flatMap(team => team.members).filter(student => student.isReferee).length, 1);
    }
});

test('the individual draw fills available spots without drawing the pair or using the last referee', () => {
    const students = [
        { no: 2, gender: '여', isReferee: true },
        { no: 1, gender: '남' },
        { no: 3, gender: '여', isReferee: true },
        { no: 4, gender: '남' },
    ];
    assert.equal(isValidMatchPair(students, [1, 2]), true);
    assert.equal(isValidMatchPair(students, [1, 4]), false);
    assert.equal(isValidMatchPair(students, [2, 1]), false);
    const picked = pickIndividualPlayers(students, 3, 1, [[1, 2]]);
    assert.deepEqual(picked.map(s => s.no), [1, 3, 4]);
    assert.equal(pickIndividualPlayers(students.slice(0, 2), 2, 1, [[1, 2]]).length, 1);
    assert.deepEqual(pickIndividualPlayers(students.slice(1, 3), 2, 1, [[1, 2]]), students.slice(1, 3));
    const ranked = [5, 6, 7, 8, 3, 9].map(no => ({ no, isReferee: [5, 7, 3].includes(no) }));
    const multi = pickIndividualPlayers(ranked, 4, 1, [[5, 6], [7, 8]]);
    assert.deepEqual(multi.map(s => s.no), [6, 8, 3, 9]);
});

test('2, 4, 6 and 8 team draws keep the pair out of opposing teams and preserve available referees', (t) => {
    t.mock.method(Math, 'random', () => 0.5);
    for (const count of [2, 4, 6, 8]) {
        for (const size of [count, count + 1, count + 2, count * 3 + 1]) {
            for (const referees of [0, 1, 2, size]) {
                const roster = Array.from({ length: size }, (_, i) => ({ no: i + 1, attendance: true,
                    isReferee: i < referees, gender: i % 2 === 0 ? '남' : '여', score: size - i }));
                const { participants } = getTeamRefereePlan(roster, count);
                if (participants.length < count) continue;
                for (const boy of roster.filter(student => student.gender === '남')) {
                    for (const girl of roster.filter(student => student.gender === '여')) {
                        const pair = [boy.no, girl.no];
                        const teams = buildBalancedTeams(participants, count, [pair]);
                        if (participants.length === 2 && participants.every(s => pair.includes(s.no))) {
                            assert.equal(teams, null);
                            continue;
                        }
                        const members = teams.flatMap(team => team.members).map(s => s.no).sort((a, b) => a - b);
                        assert.deepEqual(members, participants.map(s => s.no));
                        assert.ok(Math.max(...teams.map(team => team.targetSize)) - Math.min(...teams.map(team => team.targetSize)) <= 1);
                        for (let i = 0; i < count; i += 2) {
                            const opponents = teams.slice(i, i + 2);
                            assert.equal(hasOpposingMatchPair(opponents, [pair]), false);
                            const playing = opponents.flatMap(team => team.members);
                            if (referees) assert.ok(roster.some(s => s.isReferee && !playing.some(player => player.no === s.no)));
                        }
                    }
                }
            }
        }
    }
});

test('multiple couples can be allocated together even when existing team rosters cannot be reused', (t) => {
    t.mock.method(Math, 'random', () => 0.5);
    const pairings = [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]];
    const roster = Array.from({ length: 12 }, (_, index) => ({
        no: index + 1, attendance: true, score: 15 - index, isReferee: index < 3,
        gender: index % 2 ? '여' : '남'
    }));
    for (const count of [2, 4, 6, 8]) {
        for (const size of [6, 8, 10, 12]) {
            if (size < count) continue;
            const students = roster.slice(0, size);
            const { participants } = getTeamRefereePlan(students, count);
            const teams = buildBalancedTeams(participants, count, pairings);
            assert.ok(teams, `${count} teams, ${size} students`);
            assert.ok(Math.max(...teams.map(team => team.targetSize)) - Math.min(...teams.map(team => team.targetSize)) <= 1);
            assert.deepEqual(teams.flatMap(team => team.members.map(s => s.no)).sort((a, b) => a - b), participants.map(s => s.no));
            for (let i = 0; i < count; i += 2) {
                const opponents = teams.slice(i, i + 2);
                assert.equal(hasOpposingMatchPair(opponents, pairings), false);
                assert.ok(students.some(s => s.isReferee && !opponents.some(team => team.members.some(member => member.no === s.no))));
            }
        }
    }
    assert.equal(buildBalancedTeams(roster.slice(0, 6), 2, pairings), null);
});
