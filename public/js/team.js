// =============================================
// team.js : 👥 팀 진행 보드 (작성: Claude / AI: 생성)
//  - 작업마다 담당자 · 우선순위 · 시작일 · 마감일 · 종류 · 상태 · 진행도 · 링크
//  - 📋 표 : 그룹별 표 + 그룹 요약줄 (분포 막대, 기간, 평균 진행도)
//  - 👥 인원별 : 팀원마다 맡은 작업, 평균 진행도, 늦은 작업
//  - 📅 캘린더 : 작업 기간을 달력에 담당자 색으로
//  - 서버로 실행하면 바뀐 뒤 1초 뒤 team.json에 자동 저장 (숨은 form → 숨은 iframe)
//  - 같은 와이파이의 팀원도 접속 가능 : 10초마다 최신 보드를 불러오고, 덮어쓰기는 버전 번호로 막는다
//  - 👥 팀즈처럼 : 로그인한 뒤 팀 코드로 참가하거나 새 팀을 만들고, 그 팀 사람만 보고 고칠 수 있다
// ※ 교재 범위 문법만 사용 (Math, addEventListener, fetch, localStorage 사용 안 함)
// =============================================

// ---------- 고정 값 ----------

const PRIORITIES = {
  high: { name: '높음', color: '#e2445c' },
  normal: { name: '보통', color: '#fdab3d' },
  low: { name: '낮음', color: '#9cd326' }
};

const TYPES = {
  plan: { name: '기획', color: '#784bd1' },
  design: { name: '디자인', color: '#ff7eb3' },
  dev: { name: '개발', color: '#0086c0' },
  doc: { name: '문서', color: '#579bfc' },
  present: { name: '발표', color: '#037f4c' }
};

const STATUSES = {
  todo: { name: '할 일', color: '#a5a8b5' },
  doing: { name: '진행 중', color: '#fdab3d' },
  review: { name: '검토 요청', color: '#e5b800' },
  done: { name: '완료', color: '#00c875' },
  stuck: { name: '막힘', color: '#e2445c' }
};

const MEMBER_COLORS = ['#579bfc', '#ff7575', '#00c875', '#a25ddc', '#fdab3d', '#037f4c', '#e2445c', '#225091'];
const GROUP_COLORS = ['#00c875', '#579bfc', '#a25ddc', '#fdab3d', '#ff7575', '#037f4c'];
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

// ---------- 날짜 함수 ----------

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

function toDateStr(date) {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function toDate(dateStr) {
  const p = dateStr.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function todayStr() {
  return toDateStr(new Date());
}

function addDays(dateStr, n) {
  const date = toDate(dateStr);
  date.setDate(date.getDate() + n);
  return toDateStr(date);
}

// 두 날짜 사이 일수 (b - a)
function dayDiff(a, b) {
  return Number(((toDate(b) - toDate(a)) / 86400000).toFixed(0));
}

// '2026-11-30' → '11/30'
function shortDate(dateStr) {
  if (!dateStr) return '';
  const d = toDate(dateStr);
  return (d.getMonth() + 1) + '/' + d.getDate();
}

function escapeText(text) {
  return String(text).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;').split('"').join('&quot;');
}

// ---------- 데이터 ----------

class Task {
  constructor(id, groupId) {
    this.id = id;
    this.groupId = groupId;
    this.title = '새 작업';
    this.owner = 0;          // 팀원 id (0 : 담당자 없음)
    this.priority = 'normal';
    this.start = todayStr();
    this.end = addDays(todayStr(), 3);
    this.type = 'plan';
    this.status = 'todo';
    this.progress = 0;       // 0 ~ 100
    this.link = '';
  }
}

let board = null;
let view = 'table';
let searchText = '';
let ownerFilter = 'all';
let calYear = 0;
let calMonth = 0;
let serverMode = false;
let changeCount = 0;
let saveTimer = null;
let savingCount = 0;
let saving = false;      // 저장 요청을 보낸 뒤 답을 기다리는 중
let theme = 'light';     // 테마는 사람마다 따로 (보드에 저장하지 않음)
let syncTimer = null;
let forceSync = false;   // 저장이 거절됐을 때 : 버전이 같아도 서버 내용으로 되돌리기
let canEdit = true;      // 관리자로 로그인했는지 (파일로 열면 저장이 안 되니 그냥 true)

function makeSampleBoard() {
  const t = todayStr();
  const b = {
    title: '팀 진행 보드',
    members: [
      { id: 1, name: '곽동근', color: MEMBER_COLORS[0] },
      { id: 2, name: '팀원 B', color: MEMBER_COLORS[1] },
      { id: 3, name: '팀원 C', color: MEMBER_COLORS[2] }
    ],
    groups: [
      { id: 1, name: '1단계 · 기획', color: GROUP_COLORS[0], collapsed: false },
      { id: 2, name: '2단계 · 개발', color: GROUP_COLORS[1], collapsed: false },
      { id: 3, name: '3단계 · 발표 준비', color: GROUP_COLORS[2], collapsed: false }
    ],
    tasks: [],
    nextId: 1,
    version: 0
  };
  const add = function (groupId, title, owner, priority, s, e, type, status, progress) {
    const task = new Task(b.nextId, groupId);
    b.nextId++;
    task.title = title;
    task.owner = owner;
    task.priority = priority;
    task.start = addDays(t, s);
    task.end = addDays(t, e);
    task.type = type;
    task.status = status;
    task.progress = progress;
    b.tasks.push(task);
  };
  add(1, '주제 정하기 (다용도 캘린더)', 1, 'high', -14, -12, 'plan', 'done', 100);
  add(1, '화면 설계 · 기능 목록', 2, 'normal', -12, -9, 'design', 'done', 100);
  add(1, '역할 나누기 · GitHub 규칙', 3, 'low', -10, -9, 'doc', 'done', 100);
  add(2, '달력 · 일정 기능', 1, 'high', -8, 2, 'dev', 'doing', 70);
  add(2, '습관 · 지출 기능', 3, 'high', -8, 3, 'dev', 'doing', 50);
  add(2, '실시간 공유 (socket.io)', 2, 'high', -3, 5, 'dev', 'stuck', 20);
  add(2, '교통 정보 연결', 1, 'normal', -2, 1, 'dev', 'review', 90);
  add(3, '발표 자료 만들기', 2, 'normal', 4, 9, 'present', 'todo', 0);
  add(3, 'AI 사용 내역 정리', 3, 'normal', 5, 8, 'doc', 'todo', 0);
  add(3, '시연 리허설', 1, 'low', 9, 10, 'present', 'todo', 0);
  return b;
}

// 저장된 보드(그냥 객체) → Task 인스턴스로
function restoreBoard(saved) {
  board = saved;
  if (!board.version) board.version = 0;
  board.tasks = saved.tasks.map((obj) => {
    const task = new Task(obj.id, obj.groupId);
    for (const key in obj) task[key] = obj[key];
    return task;
  });
}

// 수정해도 되는지 : 아니면 안내만 하고 false
function checkEdit() {
  if (canEdit) return true;
  showToast('🔒 관리자만 수정할 수 있어요. 오른쪽 위에서 로그인하세요.');
  render();
  return false;
}

function findTask(id) {
  for (const task of board.tasks) {
    if (task.id === id) return task;
  }
  return null;
}

function findMember(id) {
  for (const m of board.members) {
    if (m.id === id) return m;
  }
  return null;
}

// ---------- 👥 팀원 = 팀에 참가한 계정 (작성: Claude / AI: 생성) ----------
// 팀원 이름을 손으로 정하지 않고, 팀에 들어온 사람의 가입 이름으로 자동 연결한다

function findAccount(accounts, id) {
  for (const acc of accounts) {
    if (acc.id === id) return acc;
  }
  return null;
}

function linkedTo(accountId) {
  for (const m of board.members) {
    if (m.accountId === accountId) return true;
  }
  return false;
}

function nextMemberId() {
  let max = 0;
  for (const m of board.members) {
    if (m.id > max) max = m.id;
  }
  return max + 1;
}

// 보드의 사람 목록을 팀 계정과 맞춘다 → 바뀐 게 있으면 true
function linkMembers() {
  if (!serverMode || serverInfo.team === null) return false;
  const accounts = serverInfo.team.members; // [{ id, name }]
  let changed = false;

  // 1) 이미 연결된 사람 : 이름을 계정 이름으로, 팀에서 나간 사람은 표시만
  for (const m of board.members) {
    if (!m.accountId) continue;
    const acc = findAccount(accounts, m.accountId);
    m.left = acc === null;
    if (acc !== null && m.name !== acc.name) {
      m.name = acc.name;
      changed = true;
    }
  }
  // 2) 예전에 손으로 넣은 이름 : 같은 이름의 계정이 들어오면 연결 (맡은 작업도 그대로)
  for (const m of board.members) {
    if (m.accountId) continue;
    for (const acc of accounts) {
      if (acc.name === m.name && !linkedTo(acc.id)) {
        m.accountId = acc.id;
        m.left = false;
        changed = true;
        break;
      }
    }
  }
  // 3) 보드에 아직 없는 계정은 새로 추가
  for (const acc of accounts) {
    if (!linkedTo(acc.id)) {
      board.members.push({ id: nextMemberId(), accountId: acc.id, name: acc.name, color: MEMBER_COLORS[board.members.length % MEMBER_COLORS.length] });
      changed = true;
    }
  }
  return changed;
}

// 화면에 보일 이름 : 가입 안 한 예전 이름은 (미가입), 팀에서 나간 사람은 (나감)
function memberLabel(m) {
  if (!serverMode) return m.name;
  if (!m.accountId) return m.name + ' (미가입)';
  if (m.left) return m.name + ' (나감)';
  return m.name;
}

// 로그인한 내 보드 id (없으면 0)
function myMemberId() {
  if (!serverMode || !serverInfo.user) return 0;
  for (const m of board.members) {
    if (m.accountId === serverInfo.user.id) return m.id;
  }
  return 0;
}

function findGroup(id) {
  for (const g of board.groups) {
    if (g.id === id) return g;
  }
  return null;
}

// 화면에 보일 작업 (검색 · 담당자 필터)
function visibleTasks(list) {
  return list.filter((task) => {
    if (searchText !== '' && task.title.indexOf(searchText) < 0) return false;
    if (ownerFilter !== 'all' && String(task.owner) !== ownerFilter) return false;
    return true;
  });
}

function average(list) {
  if (list.length === 0) return 0;
  let sum = 0;
  for (const task of list) sum += task.progress;
  return Number((sum / list.length).toFixed(0));
}

// 마감까지 남은 날 표시
function dueInfo(task) {
  if (task.status === 'done') return { text: '✓ 완료', cls: 'done' };
  const d = dayDiff(todayStr(), task.end);
  if (d < 0) return { text: `${-d}일 지남`, cls: 'late' };
  if (d === 0) return { text: '오늘 마감', cls: 'soon' };
  if (d <= 2) return { text: `D-${d}`, cls: 'soon' };
  return { text: `D-${d}`, cls: '' };
}

// ---------- 저장 ----------

function markChanged() {
  changeCount++;
  if (serverMode) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveBoard, 1000);
  }
  renderSaveState();
}

function saveBoard() {
  if (saving) {
    // 앞의 저장이 끝나면 다시 시도
    saveTimer = setTimeout(saveBoard, 500);
    return;
  }
  document.getElementById('teamSaveData').value = JSON.stringify(board);
  document.getElementById('teamSaveTeam').value = serverInfo.team.id;
  savingCount = changeCount;
  saving = true;
  document.getElementById('teamSaveForm').submit();
}

// 서버가 돌려준 <script>가 부르는 함수들
function onTeamSaved(ok, message, version) {
  saving = false;
  if (ok) {
    board.version = version;
    changeCount -= savingCount;
    if (changeCount < 0) changeCount = 0;
  } else {
    showToast('⚠️ 저장 실패 : ' + message);
  }
  renderSaveState();
}

// 다른 팀원이 먼저 저장했음 → 내 마지막 변경은 버리고 최신 보드로
function onTeamConflict(latest) {
  saving = false;
  clearTimeout(saveTimer);
  if (latest !== null) restoreBoard(latest);
  changeCount = 0;
  if (linkMembers()) markChanged();
  render();
  showToast('⚠️ 다른 팀원이 먼저 바꿔서 최신 내용으로 불러왔어요. 방금 바꾼 것만 다시 해 주세요.');
}

// 10초마다 최신 보드 확인 (내가 고치는 중이면 건너뜀)
function syncBoard() {
  if (changeCount > 0 || saving) return;
  const focused = document.activeElement;
  if (focused && (focused.tagName === 'INPUT' || focused.tagName === 'SELECT')) return;
  document.getElementById('teamSyncFrame').src = '/team-sync?team=' + serverInfo.team.id + '&t=' + Date.now();
}

function onTeamSynced(latest) {
  if (forceSync) {
    forceSync = false;
    board = null;
    if (latest !== null) restoreBoard(latest);
    else board = makeSampleBoard();
    render();
    return;
  }
  if (latest === null || changeCount > 0 || saving) return;
  if (latest.version === board.version) return;
  restoreBoard(latest);
  if (linkMembers()) markChanged();
  render();
  showToast('🔄 팀원이 바꾼 내용을 불러왔어요.');
}

function renderSaveState() {
  const box = document.getElementById('saveState');
  if (!serverMode) {
    box.textContent = '📂 파일로 열어서 저장 안 됨';
  } else {
    box.textContent = changeCount > 0 ? '⏳ 저장 중…' : '💾 저장됨 · 🔄 자동 동기화';
  }
}

let toastTimer = null;
function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = 'toast show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    toast.className = 'toast';
  }, 2500);
}

// ---------- 수정 ----------

function updateTask(id, key, value) {
  if (!checkEdit()) return;
  const task = findTask(id);
  if (key === 'progress') {
    task.progress = Number(value);
    if (task.progress === 100) task.status = 'done';
    else if (task.status === 'done') task.status = 'doing';
    else if (task.progress > 0 && task.status === 'todo') task.status = 'doing';
  } else if (key === 'status') {
    task.status = value;
    if (value === 'done') task.progress = 100;
    if (value === 'todo') task.progress = 0;
  } else if (key === 'owner' || key === 'groupId') {
    task[key] = Number(value);
  } else if (key === 'start' || key === 'end') {
    if (value === '') return render();
    const start = key === 'start' ? value : task.start;
    const end = key === 'end' ? value : task.end;
    if (end < start) {
      alert('마감일은 시작일과 같거나 뒤여야 해요.');
      return render();
    }
    task[key] = value;
  } else if (key === 'title') {
    if (value.trim() === '') {
      alert('작업 이름을 입력하세요.');
      return render();
    }
    task.title = value.trim();
  } else {
    task[key] = value;
  }
  markChanged();
  render();
}

// 진행도 막대를 끄는 동안 숫자만 바꿔 보여 주기
function previewProgress(id, value) {
  document.getElementById('prog' + id).textContent = value + '%';
}

function addTask(groupId) {
  if (!checkEdit()) return;
  if (board.groups.length === 0) {
    board.groups.push({ id: 1, name: '새 그룹', color: GROUP_COLORS[0], collapsed: false });
  }
  const group = groupId === 0 ? board.groups[0] : findGroup(groupId);
  const task = new Task(board.nextId, group.id);
  board.nextId++;
  if (ownerFilter !== 'all') task.owner = Number(ownerFilter);
  else task.owner = myMemberId(); // 새 작업은 기본으로 내 작업
  board.tasks.push(task);
  group.collapsed = false;
  markChanged();
  if (view !== 'table') setView('table');
  render();
  showToast('➕ 새 작업을 추가했어요. 이름을 눌러 바꾸세요.');
}

function deleteTask(id) {
  if (!checkEdit()) return;
  const task = findTask(id);
  board.tasks = board.tasks.filter((t) => t.id !== id);
  markChanged();
  render();
  showToast(`🗑️ "${task.title}" 삭제`);
}

// ---------- 그룹 ----------

function nextGroupId() {
  let max = 0;
  for (const g of board.groups) {
    if (g.id > max) max = g.id;
  }
  return max + 1;
}

function addGroup() {
  if (!checkEdit()) return;
  const name = prompt('새 그룹 이름 (예: 4단계 · 마무리)', '');
  if (name === null || name.trim() === '') return;
  board.groups.push({ id: nextGroupId(), name: name.trim(), color: GROUP_COLORS[board.groups.length % GROUP_COLORS.length], collapsed: false });
  markChanged();
  render();
}

function renameGroup(id) {
  if (!checkEdit()) return;
  const group = findGroup(id);
  const name = prompt('그룹 이름', group.name);
  if (name === null || name.trim() === '') return;
  group.name = name.trim();
  markChanged();
  render();
}

function toggleGroup(id) {
  const group = findGroup(id);
  group.collapsed = !group.collapsed;
  if (canEdit) markChanged(); // 보기 전용이면 내 화면에서만 접기
  render();
}

function deleteGroup(id) {
  if (!checkEdit()) return;
  const group = findGroup(id);
  const count = board.tasks.filter((t) => t.groupId === id).length;
  if (count > 0) {
    const answer = prompt(`"${group.name}"의 작업 ${count}개도 함께 지워져요.\n지우려면 "삭제"라고 입력하세요.`, '');
    if (answer !== '삭제') return;
  }
  board.groups = board.groups.filter((g) => g.id !== id);
  board.tasks = board.tasks.filter((t) => t.groupId !== id);
  markChanged();
  render();
}

// ---------- 팀원 · 보드 ----------

function renameBoard() {
  if (!checkEdit()) return;
  const name = prompt('보드 이름', board.title);
  if (name === null || name.trim() === '') return;
  board.title = name.trim();
  markChanged();
  render();
}

function resetBoard() {
  if (!checkEdit()) return;
  const answer = prompt('모든 작업과 그룹을 지워요. (팀원은 남아요)\n비우려면 "비우기"라고 입력하세요.', '');
  if (answer !== '비우기') return;
  board.tasks = [];
  board.groups = [{ id: 1, name: '새 그룹', color: GROUP_COLORS[0], collapsed: false }];
  markChanged();
  render();
  showToast('🧹 보드를 비웠어요. + 새 작업으로 시작하세요.');
}

function toggleTheme() {
  theme = theme === 'dark' ? 'light' : 'dark';
  render();
}

// 팀원 초대 안내 : 접속 주소 + 팀 코드 + 팀원 목록
function renderShareInfo() {
  const box = document.getElementById('shareInfo');
  if (typeof serverInfo === 'undefined' || serverInfo.team === null) {
    box.innerHTML = '';
    return;
  }
  const team = serverInfo.team;
  let html = `👥 <b>${escapeText(team.name)}</b> 팀 코드 <b class="share-url team-code">${escapeText(team.code)}</b> `;
  html += '<span class="sub">← 팀원이 로그인한 뒤 👥 팀 보드에서 이 코드로 참가해요';
  if (serverInfo.urls.length > 0) {
    html += ' · 같은 와이파이 접속 주소 ' + serverInfo.urls.map((url) => `<b class="share-url">${escapeText(url)}</b>`).join(' 또는 ');
  }
  html += `</span><br><span class="sub">팀원 ${team.members.length}명 : ${team.members.map((acc) => escapeText(acc.name)).join(', ')} · 팀에 들어오면 가입한 이름으로 자동으로 보드에 추가돼요</span>`;
  box.innerHTML = html;
}

function setView(name) {
  view = name;
  render();
}

function setSearch(text) {
  searchText = text.trim();
  render();
}

function setOwnerFilter(value) {
  ownerFilter = value;
  render();
}

function moveMonth(n) {
  calMonth += n;
  if (calMonth < 0) {
    calMonth = 11;
    calYear--;
  } else if (calMonth > 11) {
    calMonth = 0;
    calYear++;
  }
  render();
}

// ---------- 화면 조각 ----------

function avatar(ownerId, size) {
  const m = findMember(ownerId);
  if (m === null) return `<span class="avatar empty ${size || ''}" title="담당자 없음">?</span>`;
  return `<span class="avatar ${size || ''}${m.accountId || !serverMode ? '' : ' legacy'}" style="background: ${m.color};" title="${escapeText(memberLabel(m))}">${escapeText(m.name.charAt(0))}</span>`;
}

// 색이 칠해진 선택칸 (우선순위 · 종류 · 상태)
function pillSelect(task, key, table) {
  const current = table[task[key]];
  let html = `<td class="pill-cell" style="background: ${current.color};"><select onchange="updateTask(${task.id}, '${key}', this.value)">`;
  for (const code in table) {
    html += `<option value="${code}" ${code === task[key] ? 'selected' : ''}>${table[code].name}</option>`;
  }
  return html + '</select></td>';
}

// 분포 막대 : 항목마다 몇 개인지 색 막대로
function distBar(list, key, table) {
  if (list.length === 0) return '<div class="dist empty"></div>';
  let html = '<div class="dist">';
  for (const code in table) {
    const count = list.filter((t) => t[key] === code).length;
    if (count === 0) continue;
    const width = (count / list.length * 100).toFixed(1);
    html += `<span style="width: ${width}%; background: ${table[code].color};" title="${table[code].name} ${count}개"></span>`;
  }
  return html + '</div>';
}

function progressBar(value, id) {
  const color = value === 100 ? '#00c875' : (value >= 50 ? '#579bfc' : '#fdab3d');
  return `<div class="prog"><div class="prog-track"><div class="prog-fill" style="width: ${value}%; background: ${color};"></div></div><span ${id ? `id="prog${id}"` : ''}>${value}%</span></div>`;
}

// ---------- 팀 전체 요약 ----------

function renderSummary() {
  const tasks = board.tasks;
  const done = tasks.filter((t) => t.status === 'done').length;
  const late = tasks.filter((t) => t.status !== 'done' && t.end < todayStr()).length;
  const stuck = tasks.filter((t) => t.status === 'stuck').length;

  let html = `<div class="sum-main"><div class="sum-label">팀 전체 진행도</div><div class="sum-big">${average(tasks)}%</div>${progressBar(average(tasks))}`;
  html += `<div class="sub">작업 ${tasks.length}개 · 완료 ${done} · ${late > 0 ? `<b class="late">늦음 ${late}</b> · ` : ''}${stuck > 0 ? `<b class="late">막힘 ${stuck}</b>` : '막힘 0'}</div></div>`;

  html += '<div class="sum-people">';
  for (const m of board.members) {
    const mine = tasks.filter((t) => t.owner === m.id);
    if (m.left && mine.length === 0) continue; // 나간 사람은 맡은 작업이 있을 때만
    html += `<div class="sum-person" onclick="setOwnerFilter('${m.id}')" title="${escapeText(m.name)}의 작업만 보기">${avatar(m.id)}`;
    html += `<div class="sum-person-body"><b>${escapeText(memberLabel(m))}${m.id === myMemberId() ? ' 🙋' : ''}</b><span class="sub">${mine.filter((t) => t.status === 'done').length}/${mine.length}개 완료</span>${progressBar(average(mine))}</div></div>`;
  }
  html += '</div>';
  document.getElementById('teamSummary').innerHTML = html;
}

// ---------- 📋 표 ----------

function renderTable() {
  let html = '';
  if (board.groups.length === 0) {
    return '<p class="empty">그룹이 없어요. + 새 그룹 또는 + 새 작업을 눌러 시작하세요.</p>';
  }
  for (const group of board.groups) {
    const all = board.tasks.filter((t) => t.groupId === group.id);
    const list = visibleTasks(all);
    html += `<section class="group" style="--gc: ${group.color};">`;
    html += `<div class="group-head"><button class="icon" onclick="toggleGroup(${group.id})">${group.collapsed ? '▸' : '▾'}</button>`;
    html += `<h2 onclick="renameGroup(${group.id})" title="눌러서 이름 바꾸기">${escapeText(group.name)}</h2><span class="sub">${all.length}개 · 평균 ${average(all)}%</span>`;
    html += `<button class="icon del edit-only" onclick="deleteGroup(${group.id})" title="그룹 삭제">✕</button></div>`;
    if (group.collapsed) {
      html += '</section>';
      continue;
    }

    html += '<div class="table-wrap"><table class="tb-table"><thead><tr>';
    html += '<th class="c-title">작업</th><th>우선순위</th><th>담당자</th><th>시작일</th><th>마감일</th><th>종류</th><th>상태</th><th class="c-prog">진행도</th><th>남은 기간</th><th>링크</th><th></th>';
    html += '</tr></thead><tbody>';

    for (const task of list) {
      const due = dueInfo(task);
      html += `<tr class="${task.status === 'done' ? 'is-done' : ''}">`;
      html += `<td class="c-title"><input type="text" value="${escapeText(task.title)}" maxlength="40" onchange="updateTask(${task.id}, 'title', this.value)"></td>`;
      html += pillSelect(task, 'priority', PRIORITIES);
      html += `<td class="c-owner">${avatar(task.owner)}<select onchange="updateTask(${task.id}, 'owner', this.value)"><option value="0">담당자 없음</option>`;
      for (const m of board.members) {
        if (m.left && m.id !== task.owner) continue;
        html += `<option value="${m.id}" ${m.id === task.owner ? 'selected' : ''}>${escapeText(memberLabel(m))}</option>`;
      }
      html += '</select></td>';
      html += `<td><input type="date" value="${task.start}" onchange="updateTask(${task.id}, 'start', this.value)"></td>`;
      html += `<td><input type="date" value="${task.end}" onchange="updateTask(${task.id}, 'end', this.value)"></td>`;
      html += pillSelect(task, 'type', TYPES);
      html += pillSelect(task, 'status', STATUSES);
      html += `<td class="c-prog">${progressBar(task.progress, task.id)}<input type="range" min="0" max="100" step="10" value="${task.progress}" oninput="previewProgress(${task.id}, this.value)" onchange="updateTask(${task.id}, 'progress', this.value)"></td>`;
      html += `<td class="due ${due.cls}">${due.text}</td>`;
      html += '<td class="c-link">';
      if (task.link.indexOf('http') === 0) html += `<a href="${escapeText(task.link)}" target="_blank" title="${escapeText(task.link)}">🔗</a>`;
      html += `<input type="text" value="${escapeText(task.link)}" placeholder="https://" onchange="updateTask(${task.id}, 'link', this.value)"></td>`;
      html += `<td><button class="icon del edit-only" onclick="deleteTask(${task.id})" title="작업 삭제">✕</button></td></tr>`;
    }
    if (list.length === 0 && all.length > 0) {
      html += '<tr><td colspan="11" class="empty">검색·필터에 맞는 작업이 없어요.</td></tr>';
    }
    html += `<tr class="add-row edit-only"><td colspan="11"><button class="link-btn" onclick="addTask(${group.id})">+ 작업 추가</button></td></tr>`;

    // 그룹 요약줄
    if (all.length > 0) {
      let first = all[0].start;
      let last = all[0].end;
      for (const t of all) {
        if (t.start < first) first = t.start;
        if (t.end > last) last = t.end;
      }
      html += '<tr class="sum-row"><td></td>';
      html += `<td>${distBar(all, 'priority', PRIORITIES)}</td><td></td>`;
      html += `<td colspan="2"><span class="range-pill">${shortDate(first)} ~ ${shortDate(last)}</span></td>`;
      html += `<td>${distBar(all, 'type', TYPES)}</td><td>${distBar(all, 'status', STATUSES)}</td>`;
      html += `<td class="c-prog">${progressBar(average(all))}</td><td colspan="3"></td></tr>`;
    }
    html += '</tbody></table></div></section>';
  }
  return html;
}

// ---------- 👥 인원별 ----------

function renderPeople() {
  let html = '<div class="people-grid">';
  const owners = board.members.map((m) => m.id);
  owners.push(0);

  for (const id of owners) {
    const mine = board.tasks.filter((t) => t.owner === id);
    if (id === 0 && mine.length === 0) continue;
    const m = findMember(id);
    const name = m === null ? '담당자 없음' : memberLabel(m) + (m.id === myMemberId() ? ' 🙋' : '');
    const late = mine.filter((t) => t.status !== 'done' && t.end < todayStr()).length;

    html += `<div class="person-card" style="--mc: ${m === null ? '#a5a8b5' : m.color};">`;
    html += `<div class="person-head">${avatar(id, 'big')}<div><h3>${escapeText(name)}</h3>`;
    html += `<span class="sub">작업 ${mine.length}개 · 완료 ${mine.filter((t) => t.status === 'done').length}${late > 0 ? ` · <b class="late">늦음 ${late}</b>` : ''}</span></div>`;
    html += `<div class="person-pct">${average(mine)}%</div></div>`;
    html += progressBar(average(mine));
    html += `<div class="person-dist">${distBar(mine, 'status', STATUSES)}</div>`;

    // 상태별 개수
    html += '<div class="chips">';
    for (const code in STATUSES) {
      const count = mine.filter((t) => t.status === code).length;
      if (count > 0) html += `<span class="chip" style="background: ${STATUSES[code].color};">${STATUSES[code].name} ${count}</span>`;
    }
    html += '</div>';

    // 맡은 작업 (마감 빠른 순)
    const sorted = [].concat(mine);
    sorted.sort((a, b) => (a.end < b.end ? -1 : 1));
    html += '<ul class="person-tasks">';
    for (const task of sorted) {
      const due = dueInfo(task);
      html += `<li class="${task.status === 'done' ? 'is-done' : ''}"><span class="dot" style="background: ${STATUSES[task.status].color};"></span>`;
      html += `<span class="pt-title">${escapeText(task.title)}</span><span class="pt-prog">${task.progress}%</span><span class="due ${due.cls}">${due.text}</span></li>`;
    }
    if (sorted.length === 0) html += '<li class="sub">맡은 작업이 없어요.</li>';
    html += '</ul></div>';
  }
  return html + '</div>';
}

// ---------- 📅 캘린더 ----------

function renderCalendar() {
  const first = new Date(calYear, calMonth, 1);
  const lastDay = new Date(calYear, calMonth + 1, 0).getDate();
  const startPad = first.getDay();
  const tasks = visibleTasks(board.tasks);

  let html = '<div class="cal-head">';
  html += '<button class="ghost" onclick="moveMonth(-1)">◀</button>';
  html += `<h2>${calYear}년 ${calMonth + 1}월</h2>`;
  html += '<button class="ghost" onclick="moveMonth(1)">▶</button>';
  html += '<div class="legend">';
  for (const m of board.members) {
    html += `<span><i style="background: ${m.color};"></i>${escapeText(memberLabel(m))}</span>`;
  }
  html += '</div></div><div class="cal-grid">';
  for (const w of WEEK) html += `<div class="cal-week">${w}</div>`;
  for (let i = 0; i < startPad; i++) html += '<div class="cal-day blank"></div>';

  for (let d = 1; d <= lastDay; d++) {
    const dateStr = calYear + '-' + pad(calMonth + 1) + '-' + pad(d);
    const today = dateStr === todayStr() ? ' today' : '';
    html += `<div class="cal-day${today}"><span class="num">${d}</span>`;
    for (const task of tasks) {
      if (task.start > dateStr || task.end < dateStr) continue;
      const m = findMember(task.owner);
      const color = m === null ? '#a5a8b5' : m.color;
      // 시작일, 그 달 1일, 매주 일요일에는 이름을 다시 보여 준다
      const isStart = task.start === dateStr || d === 1 || toDate(dateStr).getDay() === 0;
      const isEnd = task.end === dateStr;
      const cls = (task.status === 'done' ? ' faded' : '') + (isEnd ? ' end' : '');
      html += `<div class="cal-task${cls}" style="background: ${color};" title="${escapeText(task.title)} · ${STATUSES[task.status].name} ${task.progress}% · ${shortDate(task.start)}~${shortDate(task.end)}">`;
      html += isStart ? `${escapeText(task.title)}${isEnd ? ' 🏁' : ''}` : (isEnd ? '🏁' : '&nbsp;');
      html += '</div>';
    }
    html += '</div>';
  }
  return html + '</div><p class="sub">막대 색 = 담당자 · 🏁 = 마감일 · 흐린 막대 = 완료</p>';
}

// ---------- 전체 그리기 ----------

function render() {
  document.body.className = (theme === 'dark' ? 'dark' : '') + (canEdit ? '' : ' readonly');
  document.getElementById('boardTitle').textContent = board.title;
  document.title = board.title + ' · 다용도 캘린더';

  for (const name of ['table', 'people', 'calendar']) {
    const id = 'tab' + name.charAt(0).toUpperCase() + name.substring(1);
    document.getElementById(id).className = view === name ? 'tab on' : 'tab';
  }

  // 담당자 필터
  let options = `<option value="all">👥 모든 담당자</option>`;
  const me = myMemberId();
  if (me !== 0) options += `<option value="${me}" ${String(me) === ownerFilter ? 'selected' : ''}>🙋 내 작업만</option>`;
  for (const m of board.members) {
    if (m.id === me) continue;
    options += `<option value="${m.id}" ${String(m.id) === ownerFilter ? 'selected' : ''}>${escapeText(memberLabel(m))}만</option>`;
  }
  options += `<option value="0" ${ownerFilter === '0' ? 'selected' : ''}>담당자 없음만</option>`;
  document.getElementById('ownerFilter').innerHTML = options;

  renderSummary();
  let html = '';
  if (view === 'table') html = renderTable();
  else if (view === 'people') html = renderPeople();
  else html = renderCalendar();
  document.getElementById('boardView').innerHTML = html;

  // 보기 전용이면 표의 입력칸을 모두 잠근다
  if (!canEdit) {
    const fields = document.getElementById('boardView').querySelectorAll('input, select');
    for (const field of fields) field.disabled = true;
  }
  renderSaveState();
  renderAuth();
}

// ---------- 👤 로그인한 사람 · 👥 팀 (팀즈처럼) ----------

function renderAuth() {
  const box = document.getElementById('authBox');
  if (!serverMode || !serverInfo.user) {
    box.innerHTML = '';
    return;
  }
  let html = '';
  if (serverInfo.team !== null) {
    // 팀 바꾸기
    html += '<select class="team-select" onchange="switchTeam(this.value)" title="팀 바꾸기">';
    for (const team of serverInfo.teams) {
      html += `<option value="${escapeText(team.id)}" ${team.id === serverInfo.team.id ? 'selected' : ''}>👥 ${escapeText(team.name)}</option>`;
    }
    html += '</select>';
    html += '<button class="ghost" onclick="toggleJoinPanel()" title="다른 팀 참가 / 새 팀 만들기">+ 팀</button>';
    html += '<button class="ghost" onclick="leaveTeam()" title="이 팀에서 나가기">나가기</button>';
  }
  html += `<span class="admin-badge">👤 ${escapeText(serverInfo.user.name)}</span>`;
  html += '<button class="ghost" onclick="logout()">로그아웃</button>';
  box.innerHTML = html;
}

// 팀 참가 / 만들기 화면 (form을 서버로 보내면 팀 보드로 돌아온다)
function makeJoinHtml() {
  let html = '<div class="join-wrap">';
  html += '<div class="join-card"><div class="join-icon">🔑</div><h2>팀 코드로 참가</h2>';
  html += '<p class="sub">팀원에게 받은 6자리 팀 코드를 입력하세요.</p>';
  html += '<form action="/team/join" method="post" onsubmit="return checkCode()"><input type="text" name="code" id="joinCode" maxlength="6" placeholder="예: K7M2QX" autocomplete="off"><button type="submit" class="primary">참가하기</button></form></div>';
  html += '<div class="join-card"><div class="join-icon">➕</div><h2>새 팀 만들기</h2>';
  html += '<p class="sub">만들면 팀 코드가 생겨요. 팀원에게 알려 주세요.</p>';
  html += '<form action="/team/create" method="post" onsubmit="return checkTeamName()"><input type="text" name="name" id="newTeamName" maxlength="20" placeholder="팀 이름 (예: ICT 기말 3조)"><button type="submit" class="primary">만들기</button></form></div>';
  return html + '</div>';
}

function checkCode() {
  if (document.getElementById('joinCode').value.trim().length !== 6) {
    alert('팀 코드 6자리를 입력하세요.');
    return false;
  }
  return true;
}

function checkTeamName() {
  if (document.getElementById('newTeamName').value.trim() === '') {
    alert('팀 이름을 입력하세요.');
    return false;
  }
  return true;
}

function toggleJoinPanel() {
  const panel = document.getElementById('joinPanel');
  if (panel.style.display === 'none') {
    panel.innerHTML = makeJoinHtml() + '<button class="ghost close-join" onclick="toggleJoinPanel()">닫기</button>';
    panel.style.display = 'block';
  } else {
    panel.style.display = 'none';
  }
}

function switchTeam(teamId) {
  document.getElementById('switchTeamId').value = teamId;
  document.getElementById('switchForm').submit();
}

function leaveTeam() {
  const team = serverInfo.team;
  const answer = prompt(`"${team.name}" 팀에서 나갈까요? 팀 보드는 남은 팀원에게 그대로 남아요.\n나가려면 "나가기"라고 입력하세요.`, '');
  if (answer !== '나가기') return;
  document.getElementById('leaveTeamId').value = team.id;
  document.getElementById('leaveForm').submit();
}

function logout() {
  document.getElementById('logoutForm').submit();
}

// 그 팀 사람이 아닌데 저장하려고 함 (팀에서 나간 경우 등) → 서버 내용으로 되돌리기
function onTeamDenied() {
  saving = false;
  clearTimeout(saveTimer);
  changeCount = 0;
  showToast('🔒 이 팀에서 나갔거나 권한이 없어서 저장하지 못했어요.');
  setTimeout(function () {
    location.href = '/team.html';
  }, 1200);
}

// 아직 팀이 없을 때 : 보드 대신 참가 / 만들기 화면만
function renderNoTeam() {
  for (const id of ['boardTabs', 'boardToolbar', 'teamSummary', 'shareInfo']) {
    document.getElementById(id).style.display = 'none';
  }
  document.getElementById('boardTitle').textContent = '팀 보드';
  document.getElementById('boardView').innerHTML =
    `<div class="no-team"><h2>👋 ${escapeText(serverInfo.user.name)}님, 아직 들어간 팀이 없어요</h2>` +
    '<p class="sub">팀원에게 팀 코드를 받아 참가하거나, 새 팀을 만들어 코드를 나눠 주세요.</p></div>' + makeJoinHtml();
  renderAuth();
}

// 주소의 ?msg=... (팀 참가·만들기 결과)
function queryMessage() {
  const text = location.search.substring(1);
  for (const part of text.split('&')) {
    if (part.indexOf('msg=') === 0) return decodeURIComponent(part.substring(4).split('+').join(' '));
  }
  return '';
}

// ---------- 시작 ----------

window.onload = function () {
  if (typeof savedTeam !== 'undefined') {
    serverMode = true;
    const message = queryMessage();
    if (message !== '') showToast(message);
    if (serverInfo.team === null) {
      renderNoTeam(); // 팀이 없으면 참가 / 만들기부터
      return;
    }
    if (savedTeam !== null) restoreBoard(savedTeam);
  }
  if (board === null) {
    board = makeSampleBoard();
    if (serverMode) {
      // 새로 만든 팀 : 예시 대신 팀 이름 · 팀원으로 빈 보드
      board.title = serverInfo.team.name;
      board.tasks = [];
      board.groups = [{ id: 1, name: '할 일', color: GROUP_COLORS[0], collapsed: false }];
      board.members = []; // 아래 linkMembers()가 팀 계정으로 채운다
    }
  }
  if (linkMembers()) markChanged(); // 새로 들어온 팀원을 보드에 추가하고 저장
  const now = new Date();
  calYear = now.getFullYear();
  calMonth = now.getMonth();
  render();
  renderShareInfo();
  if (!serverMode) {
    showToast('📂 파일로 열어서 저장은 안 돼요. npm start로 실행하세요.');
  } else {
    syncTimer = setInterval(syncBoard, 10000);
  }
};
