export function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
    })[character]);
}

export function normalizeClassName(name) {
    return name ? name.trim().replace(/\s+/g, '') : name;
}

export function normalizeGender(gender) {
    const normalized = String(gender ?? '').trim().replace(/학생$/, '');
    return normalized === '남' || normalized === '여' ? normalized : '-';
}

export function mergeStudent(existingStudent, { no, name, gender }) {
    const defaults = {
        no, name, gender: normalizeGender(gender), ballSense: '0', attendance: true,
        score: 0, recordMs: 0, memo: '', dismissalInfo: '', drawn: false,
        groupMemberDrawn: false, gagaDrawn: false, isReferee: false,
        captain_mixed2: false, captain_mixed3: false, captain_mixed4: false,
        captain_gender: false, group_mixed2: null, group_mixed3: null,
        group_mixed4: null, group_gender: null
    };

    return existingStudent
        ? { ...defaults, ...existingStudent, no, name, gender: normalizeGender(gender) }
        : defaults;
}

// Gender-specific options prioritize that group without removing other participants.
export function sortParticipants(students, mode = 'number') {
    const [targetGender, criterion] = mode.startsWith('boys-') ? ['남', mode.slice(5)]
        : mode.startsWith('girls-') ? ['여', mode.slice(6)] : [null, mode];
    return [...students].sort((a, b) => {
        if (targetGender && (a.gender === targetGender) !== (b.gender === targetGender)) {
            return a.gender === targetGender ? -1 : 1;
        }
        if (criterion === 'score') {
            const scoreDifference = (Number(b.score) || 0) - (Number(a.score) || 0);
            if (scoreDifference) return scoreDifference;
        }
        return (Number(a.no) || 0) - (Number(b.no) || 0);
    });
}

export function buildRankingPages(students, pageSize = 12) {
    const size = Math.max(1, Math.floor(Number(pageSize) || 12));
    const sorted = [...students]
        .filter(student => student.attendance)
        .sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0)
            || (Number(a.no) || 0) - (Number(b.no) || 0));
    let rank = 1;
    const ranked = sorted.map((student, index) => {
        if (index > 0 && (Number(student.score) || 0) < (Number(sorted[index - 1].score) || 0)) {
            rank = index + 1;
        }
        return { ...student, rank };
    });
    const pages = [];
    const podium = ranked.filter(student => student.rank <= 3 && Number(student.score) > 0);
    for (let index = podium.length; index < ranked.length; index += size) {
        pages.push(ranked.slice(index, index + size));
    }
    return { podium, pages };
}

export function getRankingGridLayout(viewportWidth, availableHeight, remainingCount) {
    const width = Number(viewportWidth) || 0;
    const columns = width >= 1600 ? 5 : width >= 1200 ? 4 : width >= 900 ? 3 : 2;
    const gap = width < 640 ? 6 : 10;
    const targetHeight = width < 640 ? 120 : width < 900 ? 108 : width >= 1600 ? 90 : 104;
    const maximumRows = Math.max(1, Math.ceil(Math.max(0, remainingCount) / columns));
    const fitRows = availableHeight > 0
        ? Math.max(1, Math.floor((availableHeight + gap) / (targetHeight + gap)))
        : 3;
    const rows = Math.min(maximumRows, width < 900 ? 3 : fitRows);
    const desiredHeight = rows * (width < 640 ? 120 : 145) + (rows - 1) * gap;
    const height = width < 900 || availableHeight <= 0
        ? rows * targetHeight + (rows - 1) * gap
        : Math.max(targetHeight, Math.min(availableHeight, desiredHeight));
    return { columns, rows, pageSize: columns * rows, height };
}

export function pickAvatarStudents(students, random = Math.random) {
    const eligible = students.filter(s => s.attendance && !s.avatarSelfChosen)
        .sort((a, b) => (b.score || 0) - (a.score || 0) || a.no - b.no);
    if (eligible.length <= 5) return eligible;
    const cutoff = Number(eligible[4].score || 0);
    const higher = eligible.filter(s => Number(s.score || 0) > cutoff);
    const tied = eligible.filter(s => Number(s.score || 0) === cutoff);
    while (higher.length < 5) {
        higher.push(tied.splice(Math.floor(random() * tied.length), 1)[0]);
    }
    return higher;
}

export function confirmStudentAvatar(roster, no, path) {
    const student = roster.find(s => s.no === no);
    if (!student?.attendance || student.avatarSelfChosen) throw new Error('현재 선택할 수 없는 학생입니다.');
    if (!avatarPaths(student.gender).includes(path) || roster.some(s => s !== student && s.customAvatar === path)) {
        throw new Error('다른 아바타를 선택해주세요.');
    }
    student.customAvatar = path;
    student.avatarSelfChosen = true;
}

export function avatarPaths(gender) {
    const prefix = gender === '남' ? 'boy' : gender === '여' ? 'girl' : null;
    return prefix ? Array.from({ length: 100 }, (_, index) =>
        `images/avatars/v2/${prefix}_${String(index + 1).padStart(2, '0')}.webp`) : [];
}

// Keep valid manual choices, then give every remaining student a distinct random avatar.
// Mutates the roster so the assignment survives subsequent renders and cloud syncs.
export function assignUniqueClassAvatars(students, random = Math.random) {
    let changed = false;
    for (const gender of ['남', '여']) {
        const roster = students.filter(student => student.gender === gender);
        const paths = avatarPaths(gender);
        const used = new Set();
        const pending = [];
        for (const student of roster) {
            if (paths.includes(student.customAvatar) && !used.has(student.customAvatar)) {
                used.add(student.customAvatar);
            } else {
                pending.push(student);
            }
        }
        const available = paths.filter(path => !used.has(path));
        for (let index = available.length - 1; index > 0; index--) {
            const swapIndex = Math.floor(random() * (index + 1));
            [available[index], available[swapIndex]] = [available[swapIndex], available[index]];
        }
        for (const student of pending) {
            const next = available.pop() || null;
            if (student.customAvatar !== next) {
                student.customAvatar = next;
                changed = true;
            }
        }
    }
    return changed;
}

export function getCountdownState(audioSeconds, gameSeconds) {
    const elapsed = Math.max(0, Number(audioSeconds) || 0);
    if (elapsed < 3) {
        const startStage = elapsed >= 2.3 ? 4 : elapsed >= 1.56 ? 3 : elapsed >= 0.78 ? 2 : 1;
        return { phase: 'intro', number: null, remaining: gameSeconds, startStage };
    }
    const remaining = Math.max(0, Math.ceil(gameSeconds - (elapsed - 3)));
    if (remaining === 0) return { phase: 'done', number: 0, remaining: 0 };
    return { phase: remaining <= 10 ? 'final' : 'running', number: remaining, remaining };
}

export function validateMissions(missions) {
    if (!Array.isArray(missions) || missions.length === 0) {
        return { valid: false, message: '룰렛 항목을 1개 이상 등록해주세요.' };
    }

    const normalized = missions.map((mission) => ({
        text: String(mission.text ?? '').trim(),
        desc: String(mission.desc ?? '').trim(),
        color: /^#[0-9a-f]{6}$/i.test(mission.color ?? '') ? mission.color : '#74b9ff',
        weight: Number.isFinite(Number(mission.weight)) ? Math.max(0, Number(mission.weight)) : 0
    }));

    if (normalized.some((mission) => !mission.text)) {
        return { valid: false, message: '모든 룰렛 항목에 미션명을 입력해주세요.' };
    }
    if (normalized.reduce((sum, mission) => sum + mission.weight, 0) <= 0) {
        return { valid: false, message: '룰렛 확률의 합은 1 이상이어야 합니다.' };
    }
    return { valid: true, missions: normalized };
}

export function limitSelectedReferees(picked, remaining, maximumReferees = 2) {
    const result = [...picked];
    const replacements = remaining.filter((student) => !student.isReferee);
    const refereeIndexes = result
        .map((student, index) => student.isReferee ? index : -1)
        .filter((index) => index >= 0);

    while (refereeIndexes.length > maximumReferees) {
        const refereeIndex = refereeIndexes.pop();
        if (replacements.length > 0) result[refereeIndex] = replacements.shift();
        else result.splice(refereeIndex, 1);
    }
    return result;
}

export function isValidMatchPair(students, pair) {
    return Array.isArray(pair) && pair.length === 2 && pair[0] !== pair[1] && pair.every((no, index) =>
        Number.isSafeInteger(no) && no > 0
        && students.some(student => Number(student.no) === no && student.gender === (index === 0 ? '남' : '여')));
}

export function pickIndividualPlayers(shuffled, count, refereeLimit, pair) {
    const pick = pool => limitSelectedReferees(pool.slice(0, count), pool.slice(count), refereeLimit);
    const picked = pick(shuffled);
    const paired = pair ? picked.filter(student => pair.includes(Number(student.no))) : [];
    if (paired.length !== 2) return picked;

    const keepFirst = pick(shuffled.filter(student => student !== paired[1]));
    const keepSecond = pick(shuffled.filter(student => student !== paired[0]));
    return keepFirst.length >= keepSecond.length ? keepFirst : keepSecond;
}

export function isWantedMission(mission) {
    const label = `${mission?.text || ''} ${mission?.desc || ''}`.normalize('NFKC');
    return /현상[\s\u200b-\u200d\ufeff·:!_-]*수배|\bwanted\b/i.test(label);
}

// A match may use every appointed referee except one who stays available to officiate.
// Previously drawn referees still count: they can referee a later match.
export function getIndividualRefereeLimit(students) {
    const activeReferees = students.filter(student => student.attendance && student.isReferee).length;
    return Math.max(0, activeReferees - 1);
}

export function getTeamRefereePlan(students, numTeams, rotation = {}) {
    const referees = students.filter(student => student.isReferee);
    // A two-team match has no other matchup to supply a referee.
    const first = getRefereeQueue(students, rotation)[0];
    const standbyReferees = referees.length && (numTeams === 2 || referees.length === 1)
        ? [referees.find(s => Number(s.no) === first)] : [];
    return {
        participants: standbyReferees.length ? students.filter(student => student !== standbyReferees[0]) : [...students],
        standbyReferees,
        warnAllRefereesPlaying: false
    };
}

export function getMatchReferees(students, players) {
    const playing = new Set(players.map(student => Number(student.no)));
    return students.filter(student => student.attendance && student.isReferee && !playing.has(Number(student.no)))
        .sort((a, b) => a.no - b.no);
}

// A student who cannot officiate retains their place. Only the assigned referee moves.
export function getRefereeQueue(students, rotation = {}) {
    const appointed = students.filter(s => s.isReferee).map(s => Number(s.no)).sort((a,b) => a-b);
    if (!Array.isArray(rotation.queue)) {
        const after = appointed.findIndex(no => rotation.lastNo == null || no > rotation.lastNo);
        return after < 1 ? appointed : [...appointed.slice(after), ...appointed.slice(0, after)];
    }
    const retained = rotation.queue.filter(no => appointed.includes(no));
    return [...retained, ...appointed.filter(no => !retained.includes(no))];
}

export function rotateMatchReferee(students, players, rotation = {}) {
    const queue = getRefereeQueue(students, rotation);
    const eligible = new Set(getMatchReferees(students, players).map(s => Number(s.no)));
    const refereeNo = queue.find(no => eligible.has(no)) ?? null;
    return {
        refereeNo,
        queue: refereeNo === null ? queue : [...queue.filter(no => no !== refereeNo), refereeNo],
        lastNo: refereeNo ?? rotation.lastNo ?? null
    };
}

export function toggleTeamKingSelection(members, memberNo) {
    const selected = members.find(member => Number(member.no) === Number(memberNo));
    if (!selected) return null;
    const isKing = !selected.isKing;
    members.forEach(member => { member.isKing = member === selected && isKing; });
    return isKing;
}

export function getRefereeEligibleTeams(teams) {
    const eligibleTeams = teams.filter((team) => team.members.length < team.targetSize);
    if (!eligibleTeams.length) return [];
    const refereeCounts = eligibleTeams.map((team) => {
        const matchupId = Math.floor((team.id - 1) / 2);
        const matchupReferees = teams
            .filter((candidate) => Math.floor((candidate.id - 1) / 2) === matchupId)
            .reduce((count, candidate) => count + candidate.members.filter((member) => member.isReferee).length, 0);
        return { team, matchupReferees, teamReferees: team.members.filter((member) => member.isReferee).length };
    });
    const fewestInMatchup = Math.min(...refereeCounts.map((entry) => entry.matchupReferees));
    const bestMatchups = refereeCounts.filter((entry) => entry.matchupReferees === fewestInMatchup);
    const fewestInTeam = Math.min(...bestMatchups.map((entry) => entry.teamReferees));
    return bestMatchups.filter((entry) => entry.teamReferees === fewestInTeam).map((entry) => entry.team);
}

export function readToggle(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value === 'true' || value === 'false' ? value === 'true' : fallback;
    } catch { return fallback; }
}

export function saveToggle(key, enabled) {
    try { localStorage.setItem(key, String(enabled)); } catch { /* Keep the in-memory preference. */ }
}

const teamMatchup = team => Math.floor((team.id - 1) / 2);
export function areMatchPairOpponents(teams, pair) {
    return !!pair && teams.length === 2 && teams.every(team =>
        pair.some(no => team.members.some(student => Number(student.no) === no)));
}

function exchangeTeamMembers(teams, points, canExchange) {
    let best;
    for (const [index, source] of teams.entries()) {
        for (const target of teams.slice(index + 1)) {
            for (const [i, first] of source.members.entries()) {
                for (const [j, second] of target.members.entries()) {
                    const bandGap = Math.abs(i - j);
                    if ((best && bandGap > best.bandGap) || !canExchange(source, target, first, second)) continue;
                    const difference = points(first) - points(second);
                    const totals = teams.map(team => team.score
                        + (team === target ? difference : team === source ? -difference : 0));
                    const spread = Math.max(...totals) - Math.min(...totals);
                    const pointGap = Math.abs(difference);
                    if (!best || bandGap < best.bandGap || spread < best.spread
                        || (spread === best.spread && pointGap < best.pointGap)) {
                        best = { source, target, i, j, bandGap, spread, pointGap };
                    }
                }
            }
        }
    }
    if (!best) return false;
    const { source, target, i, j } = best;
    [source.members[i], target.members[j]] = [target.members[j], source.members[i]];
    return true;
}

function adjustTeamMatchPair(teams, points, pair) {
    if (!pair) return true;
    const [first, second] = pair.map(no => teams.find(team => team.members.some(student => Number(student.no) === no)));
    if (!first || !second || first === second || teamMatchup(first) !== teamMatchup(second)) return true;
    if (teams.length === 2) {
        // Move one of the pair to the other's team without changing either team size.
        return exchangeTeamMembers(teams, points, (_source, _target, a, b) =>
            pair.includes(Number(a.no)) !== pair.includes(Number(b.no)));
    }

    // Keep the balanced rosters and change only which teams face one another.
    const refereeTeams = teams.filter(team => team.members.some(student => student.isReferee));
    for (const source of [first, second]) {
        for (const target of teams) {
            if (teamMatchup(source) === teamMatchup(target)) continue;
            const refereeMatchups = new Set(refereeTeams.map(team =>
                teamMatchup(team === source ? target : team === target ? source : team)));
            if (refereeTeams.length > 1 && refereeMatchups.size < 2) continue;
            [source.id, target.id] = [target.id, source.id];
            teams.sort((a, b) => a.id - b.id);
            return true;
        }
    }
    return false;
}

export function buildBalancedTeams(participants, numTeams, pair = null) {
    const points = student => Number(student.score) || 0;
    const ranked = participants.map(student => ({ student, tie: Math.random() }))
        .sort((a, b) => points(b.student) - points(a.student) || a.tie - b.tie);
    const teams = Array.from({ length: numTeams }, (_, i) => ({ id: i + 1, members: [], score: 0 }));
    for (let start = 0; start < ranked.length; start += numTeams) {
        const remaining = [...teams];
        for (const { student } of ranked.slice(start, start + numTeams)) {
            const genderCount = team => team.members.filter(member => member.gender === student.gender).length;
            const [choice] = remaining.map(team => ({ team, tie: Math.random() }))
                .sort((a, b) => a.team.score - b.team.score || genderCount(a.team) - genderCount(b.team) || a.tie - b.tie);
            choice.team.members.push(student);
            choice.team.score += points(student);
            remaining.splice(remaining.indexOf(choice.team), 1);
        }
    }

    // If every appointed referee plays in one matchup, exchange two players.
    // Prefer the same ranking band, then preserve the balance of team totals.
    const refereeTeams = teams.filter(team => team.members.some(student => student.isReferee));
    if (numTeams > 2 && participants.filter(student => student.isReferee).length >= 2
        && new Set(refereeTeams.map(teamMatchup)).size === 1) {
        exchangeTeamMembers(teams, points, (source, target, first, second) =>
            teamMatchup(source) !== teamMatchup(target) && (first.isReferee || second.isReferee));
    }
    if (!adjustTeamMatchPair(teams, points, pair)) return null;
    return teams.map(team => ({ ...team, score: 0, targetSize: team.members.length,
        members: team.members.map(student => ({ ...student, isKing: false })) }));
}
