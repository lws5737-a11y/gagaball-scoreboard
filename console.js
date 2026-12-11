import { onSnapshot, runTransaction } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';
import { escapeHTML as h, getCountdownState, getMatchReferees } from './app-utils.js';
import { timerPosition, roomConnectionStatus, pruneTVRooms } from './state-sync.js';
import { bindChallengeControls, challengePanel, mergeChallengeLesson } from './challenge.js';

export function mountConsole(api) {
    const root = document.getElementById('console-root');
    let mode = localStorage.getItem('gaga-screen-mode') || (innerWidth < 700 ? 'phone' : 'classic');
    let page = 'players', selected = new Set(), roomCode = '', role = '', unsubscribe = null, room = null;
    let sending = false, queuedState = null, publishTimer, lastApplied = -1, message = '', focusedMatch = -1;
    let pendingRestore = null, restoringConnection = false;
    let connectionVersion = 0, creatingRoom = false;
    let verifiedCreation = false, renderedPage = '', resuming = false;
    let client = sessionStorage.getItem('gaga-device');
    let mirrorControls = false;
    if (!client) { client = crypto.randomUUID(); sessionStorage.setItem('gaga-device', client); }
    const button = (label, action, args = [], extra = '') => `<button type="button" data-action="${action}" data-args="${h(JSON.stringify(args))}" ${extra}>${label}</button>`;
    root.innerHTML = `<div class="console-tools"><button id="console-toggle" type="button" aria-expanded="false">진행 도구</button><span id="console-link-state" role="status"></span></div>
      <section id="console-settings" hidden aria-label="화면과 연결 설정">
        <h2>가가볼 진행 도구</h2><div id="console-code-panel" hidden><span>스마트폰에 입력할 TV 연결 코드</span><strong id="console-code-display"></strong></div><p id="console-settings-status" role="status"></p>
        <label>화면 <select id="console-mode"><option value="classic">기존 화면</option><option value="phone">스마트폰 단독</option><option value="mirror">TV 미러링</option><option value="remote">스마트폰 리모컨</option><option value="tv">TV 표시</option></select></label>
        <div id="console-connection"><p>같은 교사 계정으로 로그인한 기기를 연결합니다.</p>
          ${button('TV 연결 코드 만들기', 'host')}<label>연결 코드 <input id="console-code" maxlength="4" autocomplete="off" autocapitalize="characters" placeholder="4자리 코드"></label>
          ${button('리모컨 연결', 'join')}${button('연결 해제', 'disconnect')}${button('미사용 TV 연결 정리', 'cleanupRooms')}</div>
        <label>TV 글자 <select id="console-text"><option value="normal">기본</option><option value="large">크게</option></select></label>
        <label>순위 배치 <select id="console-columns"><option value="auto">자동</option><option value="5">TV 5열 고정</option></select></label>
        <label>순위 전환 <select id="console-interval"><option value="6000">6초</option><option value="10000">10초</option><option value="0">수동</option></select></label>
        <button type="button" id="phone-bgm"></button>${button('소리 켜고 시작', 'unlock')}${button('전체 화면', 'fullscreen')}
        <div class="console-backups">${button('학급 백업 내려받기', 'backup')}${button('직전 안전 백업', 'safety')}${button('미저장 임시본 내려받기', 'draft')}${button('서버 기록 다시 불러오기', 'reloadCloud')}
        <label class="console-file">백업 복원<input id="console-import" type="file" accept="application/json,.json"></label></div>
        </section>
      <section id="mirror-board" hidden aria-label="미러링 경기 화면"></section>
      <button id="mirror-toggle" type="button" hidden aria-controls="teacher-console" aria-expanded="false">조작</button>
      <main id="teacher-console" hidden>
        <header><p class="console-eyebrow">DONGSAN · TEACHER</p><h1>가가볼 콜로세움</h1>
          <div class="console-topline"><label>학급 <select id="console-class"><option value="">학급 선택</option></select></label><span id="console-save" role="status"></span></div>
        </header>
        <p id="console-notice" role="status"></p>
        <div class="console-quick">${button('되돌리기', 'undo')}${button('저장 재시도', 'retry')}${button('소리 켜기', 'unlock')}</div>
        <section id="console-page"></section>
        <nav aria-label="진행 메뉴">${['players', 'teams', 'game', 'records'].map((key, i) => button(['선수', '팀', '경기', '기록'][i], 'page', [key])).join('')}</nav>
      </main>`;
    const $ = id => document.getElementById(id);
    function settings(show = true) { $('console-settings').hidden = !show; $('console-toggle').setAttribute('aria-expanded', String(show)); }
    function setMode(next) {
        mode = next; localStorage.setItem('gaga-screen-mode', mode);
        mirrorControls = false;
        document.documentElement.dataset.mirror = String(mode === 'mirror');
        if (mode === 'mirror') settings(false);
        document.documentElement.dataset.console = ['phone', 'remote','mirror'].includes(mode) ? 'compact' : mode;
        window.gagaPhoneBgmOff = mode === 'phone' && localStorage.getItem('gaga-phone-bgm') !== 'on';
        window.gagaCompact = ['phone', 'remote','mirror'].includes(mode);
        api.setOutput(mode === 'remote'); $('console-mode').value = mode; render();
    }
    const rememberConnection = () => sessionStorage.setItem('gaga-connection', JSON.stringify({ uid: api.get().userId, roomCode, role }));
    function controlError() {
        if (mode !== 'remote') return '';
        if (!navigator.onLine || restoringConnection || !room || role !== 'controller' || room.controller !== client || room.expiresAt <= Date.now() || !roomConnectionStatus(room, role).connected)
            return 'TV 연결을 확인해주세요. 연결이 복원된 뒤 조작할 수 있습니다.';
        return '';
    }
    window.gagaCanControl = () => {
        const error = controlError() || (api.get().busy ? '미션 결과가 나올 때까지 기다려주세요.' : '');
        if (error) { message = error; render(); return false; }
        return true;
    };
    const mirrorBoard = $('mirror-board');
    let scrollDirection = 1;
    let resumeScrollAt = 0;
    function pauseMirrorScroll() {
        resumeScrollAt = performance.now() + 2000;
    }
    mirrorBoard.addEventListener('touchmove', pauseMirrorScroll, { passive:true });
    mirrorBoard.addEventListener('wheel', pauseMirrorScroll, { passive:true });
    function scrollMirrorRoster() {
        if (document.hidden || root.hidden || mirrorBoard.hidden || !mirrorBoard.classList.contains('mirror-roster')) return;
        const limit = mirrorBoard.scrollHeight - mirrorBoard.clientHeight;
        if (limit <= 1 || performance.now() < resumeScrollAt) return;
        const next = mirrorBoard.scrollTop + scrollDirection * Math.max(2, mirrorBoard.clientHeight / 85);
        mirrorBoard.scrollTop = Math.min(limit, Math.max(0, next));
        if (next >= limit || next <= 0) {
            scrollDirection = next >= limit ? -1 : 1;
            pauseMirrorScroll();
        }
    }
    function render() {
        const state = api.get();
        const mirror = mode === 'mirror';
        const controlsOpen = mirror && (mirrorControls || !state.currentClass || !!state.match.timer?.challenge);
        $('mirror-board').hidden = !mirror || controlsOpen;
        $('mirror-toggle').hidden = !mirror || !state.currentClass || !!state.match.timer?.challenge;
        $('mirror-toggle').textContent = controlsOpen ? '조작 닫기' : '조작';
        $('mirror-toggle').setAttribute('aria-expanded', String(controlsOpen));
        root.querySelector('.console-tools').hidden = mirror && !controlsOpen;
        if (mirror && !controlsOpen) {
            const match = state.match;
            const teams = match.view === 'team' ? match.teams : [];
            const visibleTeams = match.teamIndex >= 0 ? teams.slice(match.teamIndex*2,match.teamIndex*2+2) : teams;
            const players = match.drawOpen ? match.players.map(no=>state.students.find(s=>s.no===no)).filter(Boolean) : state.students.filter(s=>s.attendance);
            const roster = !match.timer && !teams.length && !match.drawOpen;
            $('mirror-board').classList.toggle('mirror-roster', roster);
            mirrorBoard.dataset.result = match.timer || roster ? '' : teams.length ? 'teams' : 'draw';
            const card = student => `<article class="mirror-card" data-gender="${h(student.gender)}">
                ${roster ? '<small>참석</small>' : ''}<img src="${h(api.displayAvatar(student))}" alt="" decoding="async">
                <strong>${h(student.name)}</strong><b>${h(student.score ?? 0)}</b>
            </article>`;
            const title = match.champions ? '왕중왕전' : teams.length ? '팀전' : match.drawOpen ? '개인전 참가 선수' : '참가 학생';
            const board = (roster ? '<div class="mirror-brand">🏟️ 동산초 가가볼 콜로세움</div>' : '') + '<header><h2>'+h(state.currentClass)+' · '+title+'</h2></header>' + (match.timer
                ? '<strong id="mirror-clock"></strong>'
                : teams.length ? '<div class="mirror-teams">'+visibleTeams.map(team=>'<section><h3>'+team.id+'팀 · '+team.score+'점</h3><div class="mirror-grid">'+team.members.map(member=>card(state.students.find(s=>s.no===member.no)||member)).join('')+'</div></section>').join('')+'</div>'
                : '<div class="mirror-grid">'+players.map(card).join('')+'</div>');
            if (board !== $('mirror-board').dataset.markup) {
                $('mirror-board').innerHTML = board;
                $('mirror-board').dataset.markup = board;
                mirrorBoard.scrollTop = 0;
                scrollDirection = 1;
                pauseMirrorScroll();
            }
        }
        focusedMatch = state.match.teamIndex ?? -1;
        $('phone-bgm').hidden = mode !== 'phone';
        $('phone-bgm').textContent = window.gagaPhoneBgmOff ? '배경음악 켜기' : '배경음악 끄기';
        root.hidden = !state.userId;
        root.querySelectorAll('[data-action="unlock"]').forEach(button => { button.hidden = mode === 'remote'; });
        $('teacher-console').hidden = !window.gagaCompact || !state.userId || (mirror && !controlsOpen);
        $('console-save').textContent = window.gagaSyncStatus || '불러오는 중';
        $('console-notice').textContent = message || state.syncError || (mode === 'remote' && !roomCode ? '진행 도구에서 TV 연결 코드를 입력해주세요.' : '');
        $('console-settings-status').textContent = message || state.syncError || '';
        const { connected, acknowledged } = roomConnectionStatus(room, role);
        $('console-link-state').textContent = roomCode ? `${roomCode} · ${connected ? '연결됨' : '상대 기기 연결 대기'}${acknowledged ? ' · TV 적용 완료' : ''}` : '';
        $('console-code-panel').hidden = role !== 'tv' || !roomCode;
        $('console-code-display').textContent = role === 'tv' ? roomCode : '';
        root.querySelectorAll('[data-action="host"],[data-action="join"],[data-action="disconnect"],#console-mode').forEach(el => el.disabled = creatingRoom);
        const classOptions = '<option value="">학급 선택</option>' + state.classes.map(name => `<option value="${h(name)}">${h(name)}</option>`).join('');
        if ($('console-class').innerHTML !== classOptions) $('console-class').innerHTML = classOptions;
        $('console-class').value = state.currentClass;
        if (!window.gagaCompact) return;
        const students = state.students;
        selected = new Set([...selected].filter(no => students.some(s => s.no === no && s.attendance)));
        const score = s => `<div class="console-score">${button('−', 'changeGagaScore', [s.no, -1], `aria-label="${h(s.name)} 1점 빼기"`)}<b>${s.score || 0}</b>${button('+', 'changeGagaScore', [s.no, 1], `aria-label="${h(s.name)} 1점 더하기"`)}</div>`;
        const phone = mode === 'phone';
        const group = s => !s.attendance ? 2 : s.gagaDrawn ? 1 : 0;
        const roster = phone ? [...students].sort((a,b) => group(a) - group(b)) : students;
        const waiting = students.filter(s => s.attendance && !s.gagaDrawn);
        const remaining = phone ? `<span>출전 대기 · 남 ${waiting.filter(s => s.gender === '남').length}명 / 여 ${waiting.filter(s => s.gender === '여').length}명</span>` : '';
        const rosterRow = s => `<article class="console-student ${phone && s.gagaDrawn ? 'draw-complete' : ''}"><strong>${h(s.name)}</strong><small>${s.isReferee ? '심판 · ' : ''}${s.gagaDrawn ? '출전 완료' : '대기'}</small>${score(s)}${button(s.attendance ? '참석' : '불참', 'toggleAttendance', [s.no], `class="attendance ${phone ? 'phone-attendance' : ''} ${s.attendance ? '' : 'absent'}"`)}</article>`;
        let html = '';
        if (!state.currentClass) html = '<div class="console-empty">위에서 학급을 선택해주세요.<br>명단 관리는 기존 화면의 학급 설정에서 할 수 있습니다.</div>';
        else if (state.match.timer?.challenge) html = `<section class="challenge-panel console-challenge">
            <p class="challenge-clock">타이머 정지 · <strong id="console-timer-number">—</strong></p>
            ${challengePanel(state.match.timer.challenge, students, state.match.challengeLesson)}
        </section>`;
        else if (page === 'players') html = `<div class="console-section-heading"><h2>참가 선수</h2><span>${students.filter(s => s.attendance).length}명 참석</span></div>
          <div class="console-draw"><label>추첨 인원 <select id="console-count">${Array.from({length:10},(_,i)=>`<option ${i===7?'selected':''}>${i+1}</option>`).join('')}</select></label>${remaining}<div>${button('전체 추첨','draw',['all'])}${button('남학생','draw',['남'])}${button('여학생','draw',['여'])}</div></div>
          <div class="console-selection">${button('심판 임명','picker',['referee'])}${button('왕중왕전','picker',['champions'])}${button('커플 대진 조정','matchPair',[],'aria-haspopup="dialog" aria-controls="match-pair-dialog"')}</div>
          ${roster.map(rosterRow).join('')}${button('추첨 기록 초기화','resetGagaDraw')}`;
        else if (page === 'teams') html = `<h2>팀 편성</h2><div class="console-draw"><label>팀 수 <select id="console-team-count">${[2,4,6,8].map(n=>`<option>${n}</option>`).join('')}</select></label>${button('밸런스 편성','teams')}${button('팀전 시작','focus',[0],state.match.teams.length < 2 ? 'disabled' : '')}${button('팀 초기화','resetGagaTeams')}</div>
          ${state.match.teams.map(team => `<article class="console-team"><h3>${team.id}팀 <span>${team.score}점</span></h3><div class="console-team-members">${team.members.map(s=>`<span>${h(s.name)}</span>`).join(' · ')}</div>
          <div class="console-row">${button('− 1점','addGagaTeamScore',[team.id,-1])}${button('+ 1점','addGagaTeamScore',[team.id,1])}${team.id%2 ? button('이 경기 보기','focus',[Math.floor((team.id-1)/2)]) : ''}</div></article>`).join('')}`;
        else if (page === 'game' && state.match.view === 'team' && focusedMatch < 0) {
          html = `<h2>팀전 준비</h2><p>팀 편성을 확인하고 경기를 시작해주세요.</p>${button('팀전 시작','focus',[0],state.match.teams.length < 2 ? 'disabled' : '')}`;
        }
        else if (page === 'game') {
          const players = state.match.players.map(no=>students.find(s=>s.no===no)).filter(Boolean);
          const teamGame = state.match.view === 'team';
          const playingTeams = state.match.teams.slice(Math.max(0,focusedMatch)*2, Math.max(0,focusedMatch)*2+2);
          const rotation = state.match.refereeRotation || {};
          const assigned = teamGame ? rotation.teams?.[focusedMatch] : rotation.individual;
          const eligible = getMatchReferees(students, teamGame ? playingTeams.flatMap(t => t.members) : players);
          const referee = eligible.find(s => Number(s.no) === assigned);
          const refereeLabel = '<p>⚖️ 경기 심판 · ' + (referee ? h(referee.name) : '체육쌤') + '</p>';
          const mission = state.match.view === 'team' ? state.match.teamMissions[`team-roulette-${focusedMatch * 2}`] || state.match.teamMissions.global : state.match.individualMission;
          html = `<h2>${state.match.champions?'왕중왕전':teamGame?playingTeams.map(t=>`${t.id}팀`).join(' vs '):'개인전 진행'}</h2>${refereeLabel}<div class="console-timer"><span id="console-timer-state">준비</span><strong id="console-timer-number">—</strong><div>${button('60초','openGagaTimer',[60])}${button('100초','openGagaTimer',[100])}</div><div>${button('정지 / 계속','toggleGagaTimerPause')}${button('재시작','restartGagaTimer')}${button('종료','closeGagaTimer')}</div>${state.match.timer ? button('⚖️ 판정 챌린지','challenge',['open']) : ''}</div>
          <label class="console-volume">${mode === 'remote' ? 'TV 음량' : '음량'} <input id="console-volume" type="range" min="0" max="100" value="${Math.round(state.match.volume*100)}"></label>
          ${button(`${mode === 'remote' ? 'TV ' : ''}${state.match.muted ? '음소거 해제' : '음소거'}`, 'toggleGlobalMute', [], `aria-pressed="${!!state.match.muted}"`)}
          ${mission ? '' : button('미션 추첨','mission',[],state.busy?'disabled':'')}${state.busy?'<p>미션 추첨 중…</p>':''}${mission?`<aside class="console-mission"><b>${h(mission.text)}</b><p>${h(mission.desc)}</p></aside>`:''}
          ${teamGame ? playingTeams.map(t=>`<article class="console-team"><h3>${t.id}팀 <span>${t.score}점</span></h3><div class="console-team-members">${t.members.map(s=>button(`${s.isKing?'👑 ':''}${h(s.name)} · ${s.score||0}`, 'toggleTeamKing',[t.id,s.no],`aria-label="${h(s.name)} 왕 선택" aria-pressed="${!!s.isKing}"`)).join('')}</div><div class="console-row">${button('− 1점','addGagaTeamScore',[t.id,-1])}${button('+ 1점','addGagaTeamScore',[t.id,1])}</div></article>`).join('') : players.map(s=>`<article class="console-student"><strong>${h(s.name)}${state.match.wanted.includes(s.no)?' · WANTED ★':''}</strong>${score(s)}</article>`).join('')}
          <div class="console-row">${!teamGame?button('선수 결과 보기','showDraw'):''}${button(teamGame?'다음 경기':'다음 추첨','next')}${button('명예의 전당','switchGagaTab',['rank'])}</div>`;
        } else html = `<h2>점수 기록</h2><p>현재 누적 개인 점수입니다.</p>${[...students].sort((a,b)=>b.score-a.score||a.no-b.no).map(s=>`<article class="console-student"><strong>${h(s.name)}</strong>${score(s)}</article>`).join('')}${button('TV에 순위 표시','switchGagaTab',['rank'])}${button('백업 내려받기','backup')}`;
        const values = Object.fromEntries(['console-count','console-team-count'].map(id=>[id,$(id)?.value]));
        // Heartbeats must not replace the slider/select currently under a finger.
        const editing = $('console-page').contains(document.activeElement) && ['INPUT','SELECT'].includes(document.activeElement.tagName);
        if (html !== renderedPage && !editing) { $('console-page').innerHTML = html; renderedPage = html; }
        for (const [id,value] of Object.entries(values)) if ($(id) && value) $(id).value=value;
        root.querySelectorAll('nav button').forEach(btn => btn.setAttribute('aria-current', JSON.parse(btn.dataset.args)[0] === page ? 'page' : 'false'));
        root.querySelector('[data-action="undo"]').disabled = !state.undo || !!state.match.timer?.challenge;
        $('console-class').disabled = !!controlError() || state.busy || !!state.match.timer?.challenge;
        if (controlError() || state.busy) $('console-page').querySelectorAll('button,input,select').forEach(el=>el.disabled=true);
        else $('console-page').querySelectorAll('button,input,select').forEach(el => {
            el.disabled = el.matches('[data-challenge-action]') && el.dataset.unavailable === 'true';
        });
        // Keep controls whose prerequisites are not met disabled after reconnecting.
        $('console-page').querySelectorAll('[data-action="focus"]').forEach(el => el.disabled ||= state.match.teams.length < 2);
        tick();
    }
    function tick() {
        const number = $('console-timer-number');
        const mirrorClock = mode === 'mirror' && !$('mirror-board').hidden && $('mirror-clock');
        if (!number && !mirrorClock) return;
        const { match, busy } = api.get();
        const timer = match.timer;
        const state = timer ? getCountdownState(timerPosition(timer),timer.duration) : null;
        const display = state ? state.phase==='intro'?'준비':state.number : '—';
        if (number) number.textContent = display;
        if (mirrorClock) mirrorClock.textContent = display;
        if ($('console-timer-state')) $('console-timer-state').textContent = !timer?'시간 선택':state.phase==='done'?'경기 종료':timer.running?'경기 중':'일시정지';
        const challenge = $('console-page').querySelector('[data-action="challenge"]');
        if (challenge) challenge.disabled = state?.phase === 'done' || !!controlError() || busy;
    }
    function download(value, name) {
        if (!value) { message='저장된 백업이 없습니다.'; render(); return; }
        const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
        const a=document.createElement('a'); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    async function editRoom(fn) {
        if (!navigator.onLine) throw new Error('인터넷 연결을 확인해주세요.');
        const code=roomCode, uid=api.get().userId;
        return runTransaction(api.db,async tx=>{
            const ref=api.schoolRef(), snap=await tx.get(ref), existing=snap.data()?.gagaRooms?.[code];
            const next=fn(existing,uid);
            let rooms = pruneTVRooms(snap.data()?.gagaRooms, { keepCode: code });
            if (!rooms[code] && Object.keys(rooms).length >= 10) {
                rooms = pruneTVRooms(rooms, { keepCode: code, owner: uid, clearWaiting: true });
            }
            if (!rooms[code] && Object.keys(rooms).length >= 10) throw new Error('TV 연결 10개가 사용 중입니다. 다른 TV 창에서 연결을 해제한 뒤 다시 시도해주세요.');
            rooms[code] = next;
            tx.update(ref, { gagaRooms: rooms });
            return next;
        });
    }
    function readConnectionDocument() {
        // A one-shot watch (including getDocFromServer) may return the existing
        // listener's pre-commit document. Transaction reads bypass that watch.
        return runTransaction(api.db, tx => tx.get(api.schoolRef()));
    }
    async function cleanupRooms() {
        if (!navigator.onLine) throw new Error('인터넷 연결을 확인해주세요.');
        const uid = api.get().userId, keepCode = roomCode;
        const count = await runTransaction(api.db, async tx => {
            const ref = api.schoolRef(), snapshot = await tx.get(ref);
            const before = snapshot.data()?.gagaRooms || {};
            const after = pruneTVRooms(before, { keepCode, owner: uid, clearWaiting: true });
            const removed = Object.keys(before).length - Object.keys(after).length;
            if (removed) tx.update(ref, { gagaRooms: after });
            return removed;
        });
        message = count ? `미사용 TV 연결 ${count}개를 정리했습니다. 연결 코드를 만들거나 다시 연결해주세요.` : '정리할 연결이 없습니다. 다른 TV 창에서 연결을 해제해주세요.';
    }
    function listen() {
        unsubscribe?.(); lastApplied=-1;
        const version = ++connectionVersion, code = roomCode;
        let eventVersion = 0;
        const active = () => version === connectionVersion && code === roomCode;
        const valid = value => value && value.owner === api.get().userId && value.expiresAt >= Date.now()
            && (role !== 'controller' || value.controller === client);
        function receive(value) {
            room=value;
            if(!room || room.owner!==api.get().userId || room.expiresAt<Date.now()) {
                const reason = !room ? 'ROOM_MISSING: 서버에서 코드가 사라졌습니다.'
                    : room.owner!==api.get().userId ? 'OWNER_MISMATCH: 생성 계정과 현재 계정이 다릅니다.'
                    : room.expiresAt===0 ? 'ROOM_CLOSED: 연결 해제 요청으로 종료됐습니다.'
                    : `ROOM_EXPIRED: ${Math.ceil((Date.now()-room.expiresAt)/60000)}분 전에 만료됐습니다. 기기의 날짜와 시간도 확인해주세요.`;
                const stage = verifiedCreation ? '서버 저장 확인 후 연결 정보가 변경됐습니다.' : '연결 확인 실패.';
                disconnect(false); message=`${stage} ${reason}`; render(); return;
            }
            if(role==='controller' && room.controller!==client) { disconnect(false); message='다른 기기로 제어권이 변경되었습니다.'; render(); return; }
            // Pairing is shared control: the authenticated TV remains interactive.
            window.gagaReadOnly = false;
            applyReceivedState();
            render();
        }
        unsubscribe=onSnapshot(api.schoolRef(),{includeMetadataChanges:true},snapshot=>{
            if(!active()) return;
            if(snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) return;
            const event = ++eventVersion, value = snapshot.data()?.gagaRooms?.[code];
            if(valid(value)) { receive(value); return; }
            // A transaction acknowledgement can precede an existing watch stream.
            // Even fromCache:false may describe the document before creation/join.
            // Re-read the server before treating a watch event as a disconnection.
            readConnectionDocument().then(latest=>{
                if(!active() || event !== eventVersion) return;
                receive(latest.data()?.gagaRooms?.[code]);
            }).catch(error=>{
                if(!active() || event !== eventVersion) return;
                message=`연결 확인 대기 · 인터넷 연결을 확인해주세요: ${error.message}`;render();
            });
        },error=>{if(version !== connectionVersion) return;message=`연결 실패: ${error.message}`;render();});
    }
    function applyReceivedState() {
        if(window.gagaReceivingMatch || sending || queuedState) return;
        const incoming = room?.seq > lastApplied;
        // Do not replay our own update (it can restart an animation or timer).
        if(incoming && room.writer === client && !restoringConnection && !pendingRestore) { lastApplied=room.seq; return; }
        const state = incoming ? room.state : pendingRestore;
        if (!state || !api.get().classes.includes(state.className)) return;
        const returning = restoringConnection || !!pendingRestore;
        pendingRestore = null;
        const sequence = room?.seq;
        lastApplied = sequence;
        window.gagaReceivingMatch = true;
        window.gagaFreshRemoteState = role === 'tv' && !returning;
        try { api.restoreMatch(state); focusTV(room?.focus ?? -1); }
        finally { window.gagaReceivingMatch = false; window.gagaFreshRemoteState = false; }
        restoringConnection = false;
        if (returning) page = state.timer || state.drawOpen || (state.view === 'team' && state.teamIndex >= 0) ? 'game' : state.view === 'team' ? 'teams' : 'players';
        if (role === 'tv') editRoom(current=>({...current,tvAlive:Date.now(),tvSeenSeq:sequence})).catch(error=>{message=error.message;render();});
    }
    async function host() {
        if(creatingRoom)return;
        creatingRoom=true;message='TV 연결 코드를 만들고 있습니다…';render();
        verifiedCreation=false;
        try {
            if(roomCode) await disconnect();
            const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            roomCode=Array.from(crypto.getRandomValues(new Uint8Array(4)),n=>alphabet[n%alphabet.length]).join('');
            const now=Date.now();
            room=await editRoom((existing,uid)=>{if(existing&&existing.expiresAt>now)throw new Error('코드 생성 충돌입니다. 다시 눌러주세요.');return {owner:uid,tv:client,tvAlive:now,controller:'',controllerAlive:0,expiresAt:now+4*3600000,seq:0,tvSeenSeq:0,state:null};});
            const check = await readConnectionDocument();
            const stored = check.data()?.gagaRooms?.[roomCode];
            if(!stored) throw new Error('CREATE_MISSING: 서버에 연결 코드가 없습니다. 다시 생성해주세요.');
            if(stored.owner!==api.get().userId) throw new Error('CREATE_OWNER: 저장된 연결의 계정이 현재 계정과 다릅니다.');
            if(stored.tv!==client) throw new Error('CREATE_DEVICE: 저장된 연결의 TV 기기가 현재 기기와 다릅니다.');
            if(!Number.isFinite(stored.expiresAt)||stored.expiresAt<=Date.now()) throw new Error('CREATE_EXPIRY: 생성 직후 연결이 만료됐습니다. 기기의 날짜와 시간을 확인해주세요.');
            room=stored;verifiedCreation=true;
            message='위의 4자리 코드를 스마트폰에서 입력해주세요.';
            role='tv';rememberConnection();setMode('tv');listen();queuePublish();api.unlock();
        } catch(error) {roomCode='';throw error;}
        finally {creatingRoom=false;render();}
    }
    async function join() {
        const code=$('console-code').value.trim().toUpperCase();
        if(!/^[A-Z2-9]{4}$/.test(code)) throw new Error('TV의 4자리 연결 코드를 입력해주세요.');
        if(roomCode) await disconnect(); roomCode=code;
        try {
            room=await editRoom((existing,uid)=>{
                if(!existing || existing.owner!==uid || existing.expiresAt<Date.now())throw new Error('같은 교사 계정인지, TV 연결 코드가 유효한지 확인해주세요.');
                if(existing.controller && existing.controller!==client && Date.now()-existing.controllerAlive<30000)throw new Error('다른 스마트폰이 제어 중입니다. 먼저 연결을 해제해주세요.');
                return {...existing,controller:client,controllerAlive:Date.now()};
            });
            role='controller';restoringConnection=true;rememberConnection();setMode('remote');
            if(room.state?.className){pendingRestore=room.state;restoringConnection=true;applyReceivedState();}
            else restoringConnection=false;
            listen(); settings(false); queuePublish();
        } catch(error){roomCode='';throw error;}
    }
    async function disconnect(update=true) {
        ++connectionVersion;
        api.releaseRemote?.();
        unsubscribe?.();unsubscribe=null;
        if(update&&roomCode) await editRoom(existing=>{
            if(!existing)return {};
            return role==='tv'?{...existing,expiresAt:0}:{...existing,controller:'',controllerAlive:0};
        });
        unsubscribe?.();unsubscribe=null;roomCode='';room=null;role='';queuedState=null;pendingRestore=null;restoringConnection=false;clearTimeout(publishTimer);window.gagaReadOnly=false;sessionStorage.removeItem('gaga-connection');render();
    }
    function queuePublish() {
        if(!['tv','controller'].includes(role)||restoringConnection||window.gagaReceivingMatch)return;
        const state=api.get().match;
        if(!state.className)return;
        queuedState=state; clearTimeout(publishTimer);publishTimer=setTimeout(publish,120);
    }
    async function publish() {
        if(sending||!queuedState||!['tv','controller'].includes(role))return;
        sending=true; const state=queuedState, code=roomCode, publishingRole=role, focus=focusedMatch;queuedState=null;
        let failed=false;
        try {const committed=await editRoom(current=>{
            if(!current||current.owner!==api.get().userId||current.expiresAt<Date.now()
                || (publishingRole==='tv' ? current.tv!==client : current.controller!==client))throw new Error('제어 연결이 해제되었습니다.');
            const next = current.state?.className === state.className
                ? { ...state, challengeLesson: mergeChallengeLesson(state.challengeLesson, current.state.challengeLesson) }
                : state;
            return {...current,state:next,focus,seq:current.seq+1,writer:client,[publishingRole==='tv'?'tvAlive':'controllerAlive']:Date.now()};
        });if(roomCode===code)lastApplied=Math.max(lastApplied,committed.seq);message='';}catch(error){failed=true;if(roomCode===code)queuedState=queuedState||state;message=`화면 전송 대기 · 재시도 중: ${error.message}`;render();}
        finally{sending=false;if(queuedState&&roomCode===code){clearTimeout(publishTimer);publishTimer=setTimeout(publish,failed?3000:120);}else if(roomCode===code)applyReceivedState();}
    }
    function focusTV(index) {
        focusedMatch=index;
    }
    async function resumeConnection() {
        if(resuming || !navigator.onLine)return;
        let saved;
        try { saved = JSON.parse(sessionStorage.getItem('gaga-connection') || 'null'); } catch { sessionStorage.removeItem('gaga-connection'); return; }
        if (!saved || saved.uid !== api.get().userId || !['tv','controller'].includes(saved.role)) return;
        resuming=true;roomCode=saved.roomCode; role=saved.role; restoringConnection=true;
        try {
            room=await editRoom(current=>{
                if(!current||current.owner!==saved.uid||current.expiresAt<Date.now()||current[role==='tv'?'tv':'controller']!==client)throw new Error('이전 연결이 만료되었습니다. 다시 연결해주세요.');
                return {...current,[role==='tv'?'tvAlive':'controllerAlive']:Date.now()};
            });
            // The device that started a roulette lost its completion timeout on reload.
            // Close that interrupted animation so both devices can draw again.
            const interrupted = room.writer === client && room.state?.roulette?.open;
            if (interrupted) room = {...room,state:{...room.state,roulette:{...room.state.roulette,open:false,spinning:false}}};
            setMode(role==='tv'?'tv':'remote');
            if(room.state?.className){pendingRestore=room.state;applyReceivedState();}
            else restoringConnection=false;
            listen();message='이전 TV 연결을 복원했습니다.';render();
            if(interrupted) { message='연결을 복원했습니다. 새로고침으로 중단된 룰렛은 다시 돌려주세요.';queuePublish();render(); }
            else if(role==='controller'&&!room.state?.className)queuePublish();
        }catch(error){
            if(!navigator.onLine || ['unavailable','deadline-exceeded'].includes(error.code)) {
                message='연결 복원 대기 · 인터넷이 연결되면 다시 시도합니다.';render();
            } else {await disconnect(false);message=error.message;render();}
        } finally {resuming=false;}
    }
    async function action(name,args) {
        message='';
        if(['page','backup','safety','draft','retry','reloadCloud','unlock','host','join','disconnect','cleanupRooms','fullscreen','clear'].includes(name)) {
            if(name==='page')page=args[0];
            if(name==='clear')selected.clear();
            if(name==='backup')download(api.backup(),'gagaball-backup.json');
            if(name==='safety')download(api.safetyBackup(),'gagaball-safety-backup.json');
            if(name==='draft')download(api.draft(),'gagaball-unsaved-draft.json');
            if(name==='retry')api.retry();
            if(name==='reloadCloud')await api.reloadCloud();
            if(name==='unlock' && mode!=='remote')api.unlock();
            if(name==='host')await host();if(name==='join')await join();if(name==='disconnect')await disconnect();
            if(name==='cleanupRooms')await cleanupRooms();
            if(name==='fullscreen')await document.documentElement.requestFullscreen();
            render();return;
        }
        if(controlError())throw new Error(controlError());
        if(api.get().busy)throw new Error('미션 결과가 나올 때까지 기다려주세요.');
        if(name==='matchPair')return window.openMatchPairSettings();
        if(name==='undo')api.undo();
        else if(name==='picker')window.openPlayerPicker(args[0]);
        else if(name==='draw'){if(api.act('draw',args[0],$('console-count').value)!==false){page='game';mirrorControls=false;}}
        else if(name==='teams'){focusTV(-1);if(api.act('teams',$('console-team-count').value)!==false)mirrorControls=false;}
        else if(name==='referee'||name==='champions'){api.act(name,[...selected]);if(name==='champions')page='game';}
        else if(name==='mission') {const team=api.get().match.view==='team';api.act('openRouletteModal',team?'team':'individual',team&&focusedMatch>=0?`team-roulette-${focusedMatch*2}`:null);}
        else if(name==='next'&&api.get().match.view!=='team'){api.act('closeGagaTimer');api.act('closeGagaDrawModal');api.act('switchGagaTab','score');page='players';}
        else if(name==='focus'||name==='next') {const count=Math.ceil(api.get().match.teams.length/2);if(!count)throw new Error('팀을 먼저 편성해주세요.');if(api.act('startTeamMatch',name==='focus'?args[0]:(focusedMatch+1)%count)!==false)page='game';}
        else if(name==='showDraw'){const state=api.get().match;api.restoreMatch({...state,drawOpen:true});}
        else {
            const result = api.act(name,...args);
            if (result !== false && ['changeGagaScore','addGagaTeamScore','openGagaTimer'].includes(name)) mirrorControls=false;
        }
        queuePublish();render();
    }
    bindChallengeControls(root, (...args) => {
        action('challenge', args).catch(error => { message = error.message; render(); });
    });
    root.addEventListener('click',event=>{const target=event.target.closest('[data-action]');if(!target)return;action(target.dataset.action,JSON.parse(target.dataset.args||'[]')).catch(error=>{message=error.message;render();});});
    window.addEventListener('gaga-player-picked', event => { if(event.detail === 'champions')page='game'; queuePublish();render(); });
    root.addEventListener('change',async event=>{
        const el=event.target;
        if(el.dataset.select){const no=Number(el.dataset.select);el.checked?selected.add(no):selected.delete(no);render();}
        if(el.id==='console-class'){selected.clear();await action('selectClass',[el.value]).catch(error=>{message=error.message;render();});}
        if(el.id==='console-mode'){if(roomCode)await disconnect().catch(()=>disconnect(false));setMode(el.value);}
        if(el.id==='console-text'){document.documentElement.dataset.tvText=el.value;localStorage.setItem('gaga-tv-text',el.value);}
        if(el.id==='console-columns'){window.gagaRankingColumns=el.value;window.renderGagaRanking();}
        if(el.id==='console-interval'){window.gagaRankInterval=Number(el.value);window.syncRankingAutoplay();}
        if(el.id==='console-import'&&el.files[0]){try{api.importBackup(JSON.parse(await el.files[0].text()));}catch(error){message=error.message;}el.value='';render();}
    });
    root.addEventListener('input',event=>{if(event.target.id==='console-volume' && window.gagaCanControl()){api.act('setGlobalVolume',event.target.value);queuePublish();}});
    root.addEventListener('focusout',()=>setTimeout(render,0));
    document.addEventListener('click', event => {
        const panel = $('console-settings');
        if (!panel.hidden && !panel.contains(event.target) && !$('console-toggle').contains(event.target)) settings(false);
    }, true);
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !$('console-settings').hidden) {
            settings(false);
            $('console-toggle').focus();
        }
    });
    $('mirror-toggle').onclick=()=>{
        mirrorControls=!mirrorControls;
        settings(false);
        render();
        window.scrollTo(0,0);
    };
    $('console-toggle').onclick=()=>settings($('console-settings').hidden);
    window.addEventListener('gaga-state',()=>{applyReceivedState();render();focusTV(focusedMatch);if(role==='controller'&&!room?.state?.className)queuePublish();});window.addEventListener('gaga-sync',()=>{$('console-save').textContent=window.gagaSyncStatus;});
    window.addEventListener('gaga-match',()=>{if(document.activeElement?.id!=='console-volume')render();queuePublish();});
    window.addEventListener('gaga-auth',()=>{if(!api.get().userId)disconnect(false);else resumeConnection();render();});
    window.addEventListener('offline',()=>{message='인터넷 연결 끊김 · 기기 임시 저장 중';render();});
    window.addEventListener('online',()=>{message='';if(!roomCode || restoringConnection)resumeConnection();else heartbeat();if(queuedState)publish();render();});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(!roomCode || restoringConnection)resumeConnection();else heartbeat();}});
    setInterval(tick,250);
    setInterval(scrollMirrorRoster, 80);
    function heartbeat(){if(!navigator.onLine)return;if(restoringConnection){resumeConnection();return;}if(!roomCode||!role)return;editRoom(current=>{
        if(!current||current.expiresAt<Date.now())throw new Error('연결이 만료되었습니다.');
        if(role==='controller'&&current.controller!==client)throw new Error('제어권이 변경되었습니다.');
        return {...current,[role==='tv'?'tvAlive':'controllerAlive']:Date.now()};
    }).catch(error=>{message=error.message;render();});render();}
    setInterval(heartbeat,10000);
    document.documentElement.dataset.tvText=localStorage.getItem('gaga-tv-text')||'normal';
    $('phone-bgm').onclick = () => {
        window.gagaPhoneBgmOff = !window.gagaPhoneBgmOff;
        localStorage.setItem('gaga-phone-bgm', window.gagaPhoneBgmOff ? 'off' : 'on');
        api.unlock();
        render();
    };
    setMode(mode);
}
