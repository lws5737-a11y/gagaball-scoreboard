const matchup = team => Math.floor(team / 2);

export function hasOpposingMatchPair(teams, pairs) {
    if (teams.length !== 2) return false;
    const [left, right] = teams.map(team => new Set(team.members.map(student => Number(student.no))));
    return pairs.some(([boy, girl]) => (left.has(boy) && right.has(girl)) || (left.has(girl) && right.has(boy)));
}

function pairCapacity(seats) {
    const gameSizes = seats.flatMap((size, i) => i % 2 === 0 ? [size + (seats[i + 1] || 0)] : []);
    const total = gameSizes.reduce((sum, size) => sum + size, 0);
    const largest = Math.max(...gameSizes);
    const index = gameSizes.indexOf(largest) * 2;
    // Any two games can share a pair. Pairs left entirely in the largest game need two seats on the same team.
    return Math.min(Math.floor(total / 2), total - largest + Math.floor(seats[index] / 2) + Math.floor((seats[index + 1] || 0) / 2));
}

function afterSeating(seats, positions) {
    const remaining = [...seats];
    positions.forEach(team => remaining[team]--);
    return remaining;
}

function findRefereeSeats(groups, seats, options) {
    const referees = groups.filter(group => group.some(student => student.isReferee));
    const pairWithTwoReferees = referees.find(group => group.length === 2 && group.every(student => student.isReferee));
    // Groups of the same size are interchangeable for feasibility. Two representatives suffice to place two referees.
    const samples = [1, 2].flatMap(size => referees.filter(group => group.length === size).slice(0, 2));
    const anchors = samples.flatMap((first, index) => samples.slice(index + 1).map(second => [first, second]));
    if (pairWithTwoReferees) anchors.unshift([pairWithTwoReferees]);
    const pairCount = groups.filter(group => group.length === 2).length;
    for (const [first, second] of anchors) {
        for (const firstSeats of options(first, seats)) {
            const remaining = afterSeating(seats, firstSeats);
            for (const secondSeats of second ? options(second, remaining) : [[]]) {
                const assignments = second ? [[first, firstSeats], [second, secondSeats]] : [[first, firstSeats]];
                const games = new Set(assignments.flatMap(([group, positions]) =>
                    positions.filter((_, i) => group[i].isReferee).map(matchup)));
                if (games.size < 2) continue;
                const pairsLeft = pairCount - assignments.filter(([group]) => group.length === 2).length;
                if (pairCapacity(afterSeating(remaining, secondSeats)) >= pairsLeft) return assignments;
            }
        }
    }
    return null;
}

function keepTeamRosters(teams, pairs, requireReferees) {
    if (teams.length < 4 || teams.length % 2) return false;
    function order(remaining, refereeGames, mismatchesLeft) {
        if (!remaining.length) return !requireReferees || refereeGames >= 2 ? [] : null;
        const [first, ...others] = remaining;
        for (const second of others) {
            const mismatch = Number(first.members.length !== second.members.length);
            if (mismatch > mismatchesLeft || hasOpposingMatchPair([first, second], pairs)) continue;
            const hasReferee = [first, second].some(team => team.members.some(student => student.isReferee));
            const next = order(others.filter(team => team !== second), refereeGames + Number(hasReferee), mismatchesLeft - mismatch);
            if (next) return [first, second, ...next];
        }
        return null;
    }
    const reordered = order(teams, 0, teams.reduce((sum, team) => sum + team.members.length, 0) % 2);
    if (!reordered) return false;
    reordered.forEach((team, index) => { team.id = index + 1; });
    teams.splice(0, teams.length, ...reordered);
    return true;
}

export function arrangeTeamMatchPairs(teams, pairs) {
    if (!teams.some((_, i) => i % 2 === 0 && hasOpposingMatchPair(teams.slice(i, i + 2), pairs))) return true;
    const requireReferees = teams.length > 2 && teams.flatMap(team => team.members).filter(student => student.isReferee).length >= 2;
    if (keepTeamRosters(teams, pairs, requireReferees)) return true;

    const roster = new Map();
    const originalTeam = new Map();
    teams.forEach((team, i) => team.members.forEach(student => {
        roster.set(Number(student.no), student);
        originalTeam.set(student, i);
    }));
    const activePairs = pairs.filter(pair => pair.every(no => roster.has(no)));
    const pairedNos = new Set(activePairs.flat());
    const groups = [...activePairs.map(pair => pair.map(no => roster.get(no))),
        ...[...roster].filter(([no]) => !pairedNos.has(no)).map(([, student]) => [student])];
    let seats = teams.map(team => team.members.length);
    if (pairCapacity(seats) < activePairs.length) return false;

    const options = (group, capacity) => {
        const available = capacity.flatMap((size, i) => size > 0 ? [i] : []);
        const choices = group.length === 1 ? available.map(team => [team])
            : available.flatMap(team => available.filter(other =>
                team === other ? capacity[team] >= 2 : matchup(team) !== matchup(other)).map(other => [team, other]));
        const changes = positions => positions.filter((team, i) => team !== originalTeam.get(group[i])).length;
        return choices.sort((a, b) => changes(a) - changes(b));
    };
    const placed = teams.map(() => []);
    const assigned = new Set();
    const place = (group, positions) => {
        seats = afterSeating(seats, positions);
        positions.forEach((team, i) => placed[team].push(group[i]));
        assigned.add(group);
    };
    if (requireReferees) {
        const anchors = findRefereeSeats(groups, seats, options);
        if (!anchors) return false;
        anchors.forEach(([group, positions]) => place(group, positions));
    }
    const remainingPairs = groups.filter(group => group.length === 2 && !assigned.has(group));
    for (const [index, pair] of remainingPairs.entries()) {
        const pairsLeft = remainingPairs.length - index - 1;
        const positions = options(pair, seats).find(positions => pairCapacity(afterSeating(seats, positions)) >= pairsLeft);
        if (!positions) return false;
        place(pair, positions);
    }
    const individuals = groups.filter(group => group.length === 1 && !assigned.has(group));
    for (const group of individuals) {
        const team = originalTeam.get(group[0]);
        if (seats[team] > 0) place(group, [team]);
    }
    for (const group of individuals) {
        if (assigned.has(group)) continue;
        const points = team => placed[team].reduce((sum, student) => sum + (Number(student.score) || 0), 0);
        const available = seats.flatMap((count, team) => count > 0 ? [team] : []);
        available.sort((a, b) => points(a) - points(b));
        place(group, [available[0]]);
    }
    teams.forEach((team, i) => { team.members = placed[i].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0)); });
    return true;
}
