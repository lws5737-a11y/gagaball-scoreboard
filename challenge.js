import { escapeHTML } from './app-utils.js';

const labels = { out: '아웃', noOut: '노아웃', abstain: '기권', uphold: '원심 유지' };

export function challengeTally(review) {
    const votes = review.referees.map(referee => review.votes[referee.no]);
    if (review.referees.length % 2 === 0) votes.push(review.teacherVote);
    const out = votes.filter(vote => vote === 'out').length;
    const noOut = votes.filter(vote => vote === 'noOut').length;
    const abstain = votes.filter(vote => vote === 'abstain').length;
    let decision = null;
    if (out + noOut + abstain === votes.length) {
        decision = out === noOut ? 'uphold' : out > noOut ? 'out' : 'noOut';
    }
    return { out, noOut, abstain, decision };
}

export function nextChallengeVote(vote) {
    if (vote === 'out') return 'noOut';
    return vote === 'noOut' ? 'abstain' : 'out';
}

export function challengeParticipants(students, numbers) {
    const participating = new Set(numbers.map(Number));
    return students.filter(student => student.attendance && participating.has(Number(student.no)));
}

export function mergeChallengeLesson(local, incoming) {
    const left = local || { startedAt: 0, used: [] };
    const right = incoming || { startedAt: 0, used: [] };
    if (left.startedAt !== right.startedAt) return left.startedAt > right.startedAt ? left : right;
    return { startedAt: left.startedAt, used: [...new Set([...left.used, ...right.used])] };
}

const actionButton = (label, action, attrs = '') => '<button type="button" class="challenge-button" data-challenge-action="' + action + '" ' + attrs + '>' + label + '</button>';

function avatarButton(person, action, label, { disabled = false, vote = '' } = {}) {
    const avatar = person.customAvatar
        ? `<img src="${escapeHTML(person.customAvatar)}" alt="" loading="lazy">`
        : '<span class="challenge-avatar-fallback" aria-hidden="true">👤</span>';
    return `<button type="button" class="challenge-avatar" data-challenge-action="${action}"
        data-student="${person.no}" data-vote="${vote}" ${disabled ? 'disabled data-unavailable="true"' : ''}>
        ${avatar}<strong>${escapeHTML(person.name)}</strong><span>${label}</span></button>`;
}

export function challengePanel(review, students, lesson) {
    if (!review) return '';
    const heading = '<h2>VAR</h2><p lang="en">Voting Assistant Referee</p>';
    if (review.requester === null) {
        const players = challengeParticipants(students, review.participantNos || []);
        const used = new Set(lesson.used);
        const choices = players.map(student => {
            const usedAlready = used.has(Number(student.no));
            return avatarButton(student, 'register', usedAlready ? '사용 완료' : '요청 가능', { disabled: usedAlready });
        }).join('');
        return heading + `<p>VAR을 요청한 참가 학생의 아바타를 선택하세요. 전체 점수 초기화 전까지 학생마다 한 번만 요청할 수 있습니다.</p>
            ${players.length ? '<div class="challenge-avatar-grid">' + choices + '</div>'
                : '<p>현재 경기의 참가 명단이 없습니다. 선수 추첨 또는 팀전 시작 후 이용할 수 있습니다.</p>'}
            <div class="challenge-actions">${actionButton('요청 취소', 'cancel')}</div>`;
    }
    const tally = challengeTally(review);
    const cards = review.referees.map(referee => {
        const student = students.find(person => Number(person.no) === referee.no);
        const vote = review.votes[referee.no];
        return avatarButton({ ...referee, customAvatar: student?.customAvatar }, 'vote', labels[vote] || '미입력', { vote });
    });
    if (review.referees.length % 2 === 0) {
        cards.push(avatarButton({ no: '', name: '교사', customAvatar: 'images/pe-teacher.webp' }, 'teacher',
            labels[review.teacherVote] || '미입력', { vote: review.teacherVote || '' }));
    }
    const count = `아웃 ${tally.out}표 · 노아웃 ${tally.noOut}표 · 기권 ${tally.abstain}표`;
    const result = tally.decision ? `<div class="challenge-result" data-decision="${tally.decision}" role="status">
        <span>최종 판정</span><strong>${labels[tally.decision]}</strong><span>${count}</span></div>` : '';
    return heading + result + `<p>요청 학생 · <strong>${escapeHTML(review.requester.name)}</strong></p>
        <p>아바타를 누를 때마다 아웃 → 노아웃 → 기권 순으로 바뀝니다. 기권을 제외하고 동수면 원심을 유지합니다.</p>
        <div class="challenge-avatar-grid">${cards.join('')}</div>
        ${tally.decision ? '' : `<p role="status">${count}</p>`}
        <div class="challenge-actions">${actionButton('요청 취소', 'cancel')}${actionButton('경기 재개', 'resume', tally.decision ? '' : 'disabled data-unavailable="true"')}</div>`;
}

export function bindChallengeControls(root, act) {
    root.addEventListener('click', event => {
        const target = event.target.closest('button[data-challenge-action]');
        if (!target || target.disabled) return;
        act(target.dataset.challengeAction, Number(target.dataset.student));
    });
}

export function rosterChallengeLesson(students, lesson) {
    const startedAt = students.reduce((latest, student) => Math.max(latest, student.garResetAt || 0), 0);
    const used = students.filter(student => student.garUsed && student.garResetAt === startedAt)
        .map(student => Number(student.no));
    return mergeChallengeLesson({ startedAt, used }, lesson);
}
