import { escapeHTML } from './app-utils.js';

const labels = { uphold: '기존 판정 유지', overturn: '판정 변경', unsure: '못 봄' };
export function challengeTally(review) {
    let uphold = 0, overturn = 0, unsure = 0;
    for (const referee of review.referees) {
        const vote = review.votes[referee.no];
        if (vote === 'uphold') uphold++;
        if (vote === 'overturn') overturn++;
        if (vote === 'unsure') unsure++;
    }
    const complete = uphold + overturn + unsure === review.referees.length;
    const tied = complete && uphold === overturn;
    const teacherVote = tied && ['uphold', 'overturn'].includes(review.teacherVote) ? review.teacherVote : null;
    const decision = !complete ? null : tied ? teacherVote : uphold > overturn ? 'uphold' : 'overturn';
    return { uphold, overturn, unsure, complete, tied, decision };
}

export function mergeChallengeLesson(local, incoming) {
    const left = local || { startedAt: 0, used: [] };
    const right = incoming || { startedAt: 0, used: [] };
    if (left.startedAt !== right.startedAt) return left.startedAt > right.startedAt ? left : right;
    return { startedAt: left.startedAt, used: [...new Set([...left.used, ...right.used])] };
}

const button = (label, action, attrs = '') => '<button type="button" class="challenge-button" data-challenge-action="' + action + '" ' + attrs + '>' + label + '</button>';

export function challengePanel(review, students, lesson) {
    if (!review) return '';
    const heading = '<h2>가가볼 판정 챌린지</h2>';
    if (review.requester === null) {
        const used = new Set(lesson.used);
        const attending = students.filter(student => student.attendance);
        const options = attending.map(student => {
            const no = Number(student.no);
            const usedAlready = used.has(no);
            return `<option value="${no}" ${usedAlready ? 'disabled' : ''}>${escapeHTML(student.name)} (${no}번)${usedAlready ? ' · 사용 완료' : ''}</option>`;
        }).join('');
        const canSubmit = attending.some(student => !used.has(Number(student.no)));
        return heading + `<p>경기와 타이머가 멈췄습니다. 학생당 수업 1회 요청할 수 있습니다.</p>
            <label>요청 학생 <select name="challenge-requester"><option value="">학생 선택</option>${options}</select></label>
            ${!canSubmit ? '<p>요청 가능한 참석 학생이 없습니다.</p>' : ''}
            <div class="challenge-actions">${button('요청 접수', 'register', canSubmit ? '' : 'disabled data-unavailable="true"')}
            ${button('요청 취소', 'cancel')}
            ${used.size ? button('새 수업 시작', 'reset') : ''}</div>`;
    }
    const tally = challengeTally(review);
    const rows = review.referees.map(referee => `<fieldset class="challenge-vote">
        <legend>${escapeHTML(referee.name)} (${referee.no}번)</legend><div class="challenge-actions">
        ${Object.entries(labels).map(([vote, label]) => button(label, 'vote',
            `data-referee="${referee.no}" data-vote="${vote}" aria-pressed="${review.votes[referee.no] === vote}"`)).join('')}
        </div></fieldset>`).join('');
    const teacher = tally.tied ? `<fieldset class="challenge-vote challenge-teacher">
        <legend>${review.referees.length ? '동수 · 교사 결정표' : '학생 심판 없음 · 교사 판정'}</legend>
        <div class="challenge-actions">${['uphold', 'overturn'].map(vote => button(labels[vote], 'teacher',
            `data-vote="${vote}" aria-pressed="${review.teacherVote === vote}"`)).join('')}</div></fieldset>` : '';
    return heading + `<p>요청 학생 · <strong>${escapeHTML(review.requester.name)}</strong></p>
        ${rows ? '<p>심판단이 동시에 판단을 밝힌 뒤 교사가 기록합니다.</p>' : ''}
        ${rows}${teacher}
        <p role="status">학생 표 · 유지 ${tally.uphold} · 변경 ${tally.overturn} · 못 봄 ${tally.unsure}
        ${tally.tied && tally.decision ? '<br>교사 1표 · ' + labels[tally.decision] : ''}
        ${tally.decision ? '<strong class="challenge-result">최종 판정 · ' + labels[tally.decision] + '</strong>' : ''}</p>
        <div class="challenge-actions">${button('경기 재개', 'resume', tally.decision ? '' : 'disabled data-unavailable="true"')}</div>`;
}

export function bindChallengeControls(root, act) {
    root.addEventListener('click', event => {
        const target = event.target.closest('button[data-challenge-action]');
        if (!target || target.disabled) return;
        const requester = target.closest('.challenge-panel')?.querySelector('[name="challenge-requester"]');
        act(target.dataset.challengeAction, Number(requester?.value || target.dataset.referee), target.dataset.vote);
    });
}
