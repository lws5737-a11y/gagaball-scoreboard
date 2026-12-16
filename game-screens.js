import { escapeHTML as h, readToggle, saveToggle, sortParticipants } from './app-utils.js';

export function nextTeamScroll(top, min, max, direction, elapsed) {
    const next = Math.max(min, Math.min(max, top + direction * Math.min(elapsed, 100) * (direction > 0 ? 0.11 : 0.16)));
    return { top: next, direction: next >= max ? -1 : next <= min ? 1 : direction, edge: next >= max || next <= min };
}

function mountComicViewer() {
    const opener = document.getElementById('open-gagaball-comic');
    const dialog = document.getElementById('gagaball-comic-dialog');
    const heading = document.getElementById('gagaball-comic-title');
    const list = document.getElementById('gagaball-comic-list');
    const image = document.getElementById('gagaball-comic-image');
    const back = document.getElementById('gagaball-comic-back');
    const episodes = list.querySelectorAll('[data-comic-src]');
    const expand = document.getElementById('comic-expand');
    let selectedEpisode;
    let ownsFullscreen = false;

    function setExpanded(active) {
        dialog.classList.toggle('expanded', active);
        expand.textContent = active ? '전체화면 종료' : '전체화면';
        expand.setAttribute('aria-pressed', String(active));
    }
    async function collapse() {
        setExpanded(false);
        if (ownsFullscreen && document.fullscreenElement === document.documentElement) {
            ownsFullscreen = false;
            await document.exitFullscreen().catch(() => {});
        }
    }
    expand.addEventListener('click', async () => {
        if (dialog.classList.contains('expanded')) return collapse();
        setExpanded(true);
        // A modal dialog cannot itself be a Fullscreen API target.
        if (!document.fullscreenElement && document.fullscreenEnabled) {
            try {
                await document.documentElement.requestFullscreen();
                ownsFullscreen = true;
                if (!dialog.open || !dialog.classList.contains('expanded')) await collapse();
            } catch {
                // Keep the viewport-sized layout when native fullscreen is unavailable.
            }
        }
    });
    document.addEventListener('fullscreenchange', () => {
        if (ownsFullscreen && !document.fullscreenElement) {
            ownsFullscreen = false;
            setExpanded(false);
        }
    });
    dialog.addEventListener('close', collapse);

    function showList() {
        heading.textContent = opener.textContent;
        image.hidden = true;
        back.hidden = true;
        list.hidden = false;
        dialog.scrollTop = 0;
    }

    opener.addEventListener('click', () => {
        showList();
        dialog.showModal();
        episodes[0]?.focus();
    });
    back.addEventListener('click', () => {
        showList();
        selectedEpisode?.focus();
    });
    for (const episode of episodes) episode.addEventListener('click', () => {
        selectedEpisode = episode;
        heading.textContent = episode.querySelector('span').textContent + ' · ' + episode.querySelector('strong').textContent;
        image.alt = episode.dataset.comicAlt;
        image.src = episode.dataset.comicSrc;
        list.hidden = true;
        back.hidden = false;
        image.hidden = false;
        dialog.scrollTop = 0;
        back.focus();
    });
}

function mountMatchPairSettings(api) {
    const dialog = document.getElementById('match-pair-dialog');
    const overview = document.getElementById('match-pair-overview');
    const list = document.getElementById('match-pair-list');
    const status = document.getElementById('match-pair-status');
    const add = document.getElementById('match-pair-add');
    const form = document.getElementById('match-pair-form');
    const boy = document.getElementById('match-pair-boy');
    const girl = document.getElementById('match-pair-girl');
    const save = document.getElementById('match-pair-save');
    const title = document.getElementById('match-pair-edit-title');
    const error = document.getElementById('match-pair-error');
    let className, editingId, original;

    function populate(select, students, gender, selectedNo) {
        select.replaceChildren(new Option('학생 선택', ''));
        for (const student of students.filter(student => student.gender === gender)) {
            select.add(new Option(`${student.no}번 ${student.name}`, student.no));
        }
        select.value = selectedNo ?? '';
    }

    function renderOverview({ focus = false } = {}) {
        const { students } = api.get();
        const pairs = Object.entries(api.getMatchPairs()).sort((a, b) => a[1][0] - b[1][0]);
        const byNo = new Map(students.map(student => [Number(student.no), student]));
        const used = new Set(pairs.flatMap(([, pair]) => pair));
        list.innerHTML = pairs.map(([id, pair]) => {
            const names = pair.map(no => h(byNo.get(no).name)).join(' · ');
            return `<li><strong>${names}</strong><div class="match-pair-row-actions">
                <button type="button" class="game-action secondary-action" data-pair-id="${h(id)}" data-pair-action="edit" aria-label="${names} 수정">수정</button>
                <button type="button" class="game-action secondary-action" data-pair-id="${h(id)}" data-pair-action="remove" aria-label="${names} 해제">해제</button>
            </div></li>`;
        }).join('');
        add.disabled = !['남', '여'].every(gender => students.some(student => student.gender === gender && !used.has(Number(student.no))));
        status.textContent = add.disabled ? '추가로 지정할 수 있는 남학생 또는 여학생이 없습니다.'
            : pairs.length ? '' : '지정한 커플이 없습니다.';
        form.hidden = true;
        overview.hidden = false;
        if (focus) (add.disabled ? list.querySelector('button') : add)?.focus();
    }
    function edit(id = null) {
        editingId = id;
        const pairs = api.getMatchPairs();
        original = id ? pairs[id] : null;
        if (id && !original) return renderOverview({ focus: true });
        const used = new Set(Object.entries(pairs).filter(([key]) => key !== id).flatMap(([, pair]) => pair));
        const students = api.get().students.filter(s => !used.has(Number(s.no))).sort((a, b) => a.no - b.no);
        populate(boy, students, '남', original?.[0]);
        populate(girl, students, '여', original?.[1]);
        title.textContent = id ? '커플 수정' : '커플 추가';
        error.hidden = true;
        save.disabled = !boy.value || !girl.value;
        overview.hidden = true;
        form.hidden = false;
        boy.focus();
    }
    window.openMatchPairSettings = () => {
        if (window.gagaCanControl?.() === false) return;
        const state = api.get();
        if (!state.className || dialog.open) return;
        className = state.className;
        error.hidden = true;
        renderOverview();
        dialog.showModal();
    };
    form.addEventListener('change', () => { save.disabled = !boy.value || !girl.value; });
    const update = (id, previous, pair) => {
        const message = api.saveMatchPair(className, id, previous, pair);
        error.textContent = message;
        error.hidden = !message;
        if (!message) renderOverview({ focus: true });
    };
    form.addEventListener('submit', event => {
        event.preventDefault();
        update(editingId, original, [Number(boy.value), Number(girl.value)]);
    });
    add.addEventListener('click', () => edit());
    list.addEventListener('click', event => {
        const button = event.target.closest('[data-pair-action]');
        if (!button) return;
        const id = button.dataset.pairId;
        if (button.dataset.pairAction === 'edit') edit(id);
        else {
            const previous = api.getMatchPairs()[id];
            if (previous) update(id, previous, null);
            else renderOverview({ focus: true });
        }
    });
    document.getElementById('match-pair-cancel').addEventListener('click', () => {
        error.hidden = true;
        renderOverview({ focus: true });
    });
    document.getElementById('match-pair-close').addEventListener('click', () => dialog.close());
    window.addEventListener('gaga-state', () => {
        if (!dialog.open) return;
        if (api.get().className !== className) dialog.close();
        else if (form.hidden) renderOverview();
    });
    window.addEventListener('gaga-auth', () => { if (dialog.open) dialog.close(); });
}

export function mountGameScreens(api) {
    mountComicViewer();
    mountMatchPairSettings(api);
    const modal = document.createElement('div');
    modal.id = 'player-picker';
    modal.className = 'gaga-modal-overlay';
    modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'player-picker-title');
    modal.innerHTML = `<section class="player-picker-panel">
        <header><h2 id="player-picker-title"></h2><button class="game-action secondary-action" data-picker="close" aria-label="선수 선택 닫기">✕</button></header>
        <p id="player-picker-help"></p>
        <div class="picker-filters"><label>성별 <select id="picker-gender"><option value="all">전체</option><option value="남">남학생</option><option value="여">여학생</option></select></label>
        <label>정렬 <select id="picker-sort"><option value="score">점수 높은 순</option><option value="number">번호순</option><option value="boys-score">남학생 → 여학생 · 점수순</option><option value="girls-score">여학생 → 남학생 · 점수순</option></select></label></div>
        <div id="picker-list" class="picker-list"></div>
        <footer><strong id="picker-count" aria-live="polite"></strong><button class="game-action secondary-action" data-picker="clear">선택 초기화</button><button id="picker-confirm" class="game-action champions-action" data-picker="confirm"></button></footer>
    </section>`;
    document.body.append(modal);
    let purpose = 'champions', selection = new Set(), className = '', returnFocus;
    const close = () => { modal.style.display = 'none'; returnFocus?.focus(); };
    const render = () => {
        const state = api.get();
        if (state.className !== className) { close(); return; }
        const students = state.students.filter(s => s.attendance);
        selection = new Set([...selection].filter(no => students.some(s => s.no === no)));
        const gender = document.getElementById('picker-gender').value;
        const sorted = sortParticipants(students, document.getElementById('picker-sort').value).filter(s => gender === 'all' || s.gender === gender);
        document.getElementById('picker-list').innerHTML = sorted.map(s => `<button class="picker-student" data-student="${s.no}" aria-pressed="${selection.has(s.no)}">
            <img src="${h(api.avatar(s))}" alt=""><span><b>${h(s.name)}</b><small>${h(s.gender)} · ${s.no}번${s.isReferee ? ' · 심판' : ''}</small></span><strong>${s.score || 0}</strong><i aria-hidden="true">${selection.has(s.no) ? '✓' : '+'}</i></button>`).join('') || '<p>해당하는 참가 학생이 없습니다.</p>';
        document.getElementById('picker-count').textContent = `${selection.size}명 선택`;
        const confirm = document.getElementById('picker-confirm');
        confirm.textContent = purpose === 'champions' ? '👑 왕중왕전 입장' : '심판 명단 저장';
        confirm.disabled = purpose === 'champions' && (selection.size < 2 || selection.size > 10);
    };
    window.openPlayerPicker = mode => {
        if (window.gagaCanControl && !window.gagaCanControl()) return;
        const state = api.get(); if (!state.className) return;
        purpose = mode; className = state.className; returnFocus = document.activeElement;
        selection = new Set(mode === 'referee' ? state.students.filter(s => s.attendance && s.isReferee).map(s => s.no) : []);
        document.getElementById('picker-gender').value = 'all';
        document.getElementById('picker-sort').value = 'score';
        document.getElementById('player-picker-title').textContent = mode === 'referee' ? '⚖️ 심판 임명' : '👑 왕중왕전 선수 선택';
        document.getElementById('player-picker-help').textContent = mode === 'referee' ? '심판을 선택하세요. 선택을 해제하면 심판 임명도 해제됩니다.' : '출전할 학생을 2~10명 선택하세요. 성별과 점수순으로 찾아볼 수 있습니다.';
        modal.style.display = 'flex'; render(); modal.querySelector('select').focus();
    };
    modal.addEventListener('change', render);
    modal.addEventListener('click', event => {
        if (event.target === modal || event.target.closest('[data-picker="close"]')) return close();
        const student = event.target.closest('[data-student]');
        if (student) { const no = Number(student.dataset.student); selection.has(no) ? selection.delete(no) : selection.add(no); render(); }
        if (event.target.closest('[data-picker="clear"]')) { selection.clear(); render(); }
        if (event.target.closest('[data-picker="confirm"]') && !document.getElementById('picker-confirm').disabled) {
            if (window.gagaCanControl && !window.gagaCanControl()) return close();
            if (api.get().className !== className) return close();
            const numbers = [...selection]; close(); api.choose(purpose, numbers);
            window.dispatchEvent(new CustomEvent('gaga-player-picked', { detail: purpose }));
        }
    });
    modal.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.stopPropagation(); close(); }
        if (event.key === 'Tab') {
            const elements = [...modal.querySelectorAll('button:not(:disabled), select')];
            const first = elements[0], last = elements.at(-1);
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    });

    let enabled = readToggle('gaga-team-scroll', !matchMedia('(prefers-reduced-motion: reduce)').matches);
    let scoreEnabled = readToggle('gaga-score-scroll', false);
    const scoreToggle = document.getElementById('score-scroll-toggle');
    function labelScoreScroll() {
        scoreToggle.textContent = scoreEnabled ? '자동 스크롤 켜짐' : '자동 스크롤 꺼짐';
        scoreToggle.setAttribute('aria-pressed', String(scoreEnabled));
    }
    labelScoreScroll();
    scoreToggle.addEventListener('click', () => {
        scoreEnabled = !scoreEnabled;
        saveToggle('gaga-score-scroll', scoreEnabled);
        labelScoreScroll();
        idleUntil = performance.now() + 3000;
        scrollTarget = null;
        direction = 1;
    });
    let idleUntil = performance.now() + 3000, previous = 0, direction = 1, scrollTarget = null;
    const toggle = document.getElementById('team-scroll-toggle');
    const label = () => { toggle.textContent = enabled ? '자동 스크롤 켜짐' : '자동 스크롤 꺼짐'; toggle.setAttribute('aria-pressed', String(enabled)); };
    window.toggleTeamAutoScroll = () => { enabled = !enabled; saveToggle('gaga-team-scroll', enabled); idleUntil = performance.now() + 3000; scrollTarget = null; label(); };
    label();
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'focusin']) document.addEventListener(type, () => { idleUntil = performance.now() + 3000; scrollTarget = null; }, { passive: true });
    function tick(now) {
        const elapsed = previous ? now - previous : 0; previous = now;
        const scoreView = document.getElementById('gaga-view-score');
        const onScore = scoreEnabled && scoreView.getClientRects().length > 0;
        const view = onScore ? scoreView : document.getElementById('gaga-view-team');
        const active = !document.hidden && now >= idleUntil && (onScore ? !!api.get().className : enabled && api.canScroll())
            && document.documentElement.dataset.console !== 'compact' && view.getClientRects().length;
        if (active && ![...document.querySelectorAll('.gaga-modal-overlay, #timerScreen, #event-loading-overlay, #console-settings, #manage-modal')].some(node => node.getClientRects().length)) {
            const scroller = document.scrollingElement;
            const grid = onScore ? view : document.getElementById('gaga-team-matchups');
            const rect = grid.getBoundingClientRect();
            const header = document.getElementById('main-header').getBoundingClientRect().height;
            const min = Math.max(0, view.getBoundingClientRect().top + scroller.scrollTop - header - 12);
            const max = Math.min(scroller.scrollHeight - innerHeight, rect.bottom + scroller.scrollTop - innerHeight + 100);
            if (max > min + 20) {
                // Keep subpixel progress: scrollTop can round every frame to an integer.
                if (scrollTarget === null || Math.abs(scroller.scrollTop - scrollTarget) > 2) scrollTarget = scroller.scrollTop;
                const next = nextTeamScroll(scrollTarget, min, max, direction, elapsed);
                scrollTarget = next.top; scroller.scrollTop = next.top; direction = next.direction;
            }
        } else scrollTarget = null;
        requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
}
