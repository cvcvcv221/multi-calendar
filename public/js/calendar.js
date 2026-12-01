// =============================================
// calendar.js : 달력 (A 담당)
//  - 월간 보기 / 주간 보기, 달·주 이동, 날짜 선택, 공휴일
// =============================================

const MAX_BADGES = 3; // 월간 보기 한 칸에 보여줄 최대 항목 수

function renderCalendar() {
  if (viewMode === 'month') {
    renderMonth();
  } else {
    renderWeek();
  }
  document.getElementById('monthViewBtn').className = viewMode === 'month' ? 'seg on' : 'seg';
  document.getElementById('weekViewBtn').className = viewMode === 'week' ? 'seg on' : 'seg';
  renderHeatLegend(); // smart.js
}

// ---------- 월간 보기 ----------

function renderMonth() {
  document.getElementById('monthTitle').textContent = viewYear + '년 ' + (viewMonth + 1) + '월';

  const firstDay = new Date(viewYear, viewMonth, 1).getDay(); // 1일의 요일 (0 = 일요일)
  const today = todayStr();
  let output = '';

  // 요일 머리글
  for (let i = 0; i < 7; i++) {
    output += `<div class="weekday ${dayColorClass(i)}">${WEEK_NAMES[i]}</div>`;
  }

  // 6주 = 42칸
  for (let i = 0; i < 42; i++) {
    // 일(day)에 0이나 음수를 넣으면 Date 객체가 알아서 지난달 날짜로,
    // 말일보다 큰 수를 넣으면 다음 달 날짜로 계산해 준다
    const date = new Date(viewYear, viewMonth, i - firstDay + 1);
    output += makeMonthCell(date, today);
  }

  const grid = document.getElementById('calendarGrid');
  grid.className = 'calendar-grid month';
  grid.innerHTML = output;
}

function dayColorClass(weekDay) {
  if (weekDay === 0) return 'sun';
  if (weekDay === 6) return 'sat';
  return '';
}

function makeMonthCell(date, today) {
  const dateStr = toDateStr(date);
  const holiday = getHoliday(dateStr);

  let className = 'day-cell';
  if (date.getMonth() !== viewMonth) className += ' other';
  if (dateStr === today) className += ' today';
  if (dateStr === selectedDate) className += ' selected';
  className += heatClass(dateStr); // 바쁨 지도 (smart.js)

  let numClass = 'day-num ' + dayColorClass(date.getDay());
  if (holiday !== '') numClass += ' holiday';

  let html = `<div class="${className}" onclick="selectDate('${dateStr}')">`;
  html += `<div class="day-head"><span class="${numClass}">${date.getDate()}</span>`;
  if (holiday !== '') html += `<span class="holiday-name">${holiday}</span>`;
  html += '</div>';

  // 일정 + 과제 뱃지
  const list = visibleOn(dateStr, 'schedule').concat(visibleOn(dateStr, 'task'));
  for (let i = 0; i < list.length && i < MAX_BADGES; i++) {
    html += makeBadge(list[i], dateStr);
  }
  if (list.length > MAX_BADGES) {
    html += `<div class="more">+${list.length - MAX_BADGES}개 더</div>`;
  }

  html += '<div class="chips">' + makeChips(dateStr, today) + '</div>';
  html += '</div>';
  return html;
}

// 일정·과제 하나를 작은 뱃지로
function makeBadge(ev, dateStr) {
  let className = 'badge';
  let style = '';
  let text = '';

  if (ev.type === 'schedule') {
    style = `background: ${COLORS[ev.color].code};`;
    className += spanClass(ev, dateStr);
    text = (ev.time !== '' ? ev.time + ' ' : '') + escapeText(ev.title);
  } else {
    // 과제는 테두리만 있는 뱃지 + D-day
    className += ' task-badge';
    if (ev.done) className += ' done';
    if (ev.isUrgent()) className += ' urgent';
    text = '📝 ' + escapeText(ev.title);
  }

  return `<div class="${className}" style="${style}" title="${escapeText(ev.title)}">${text}</div>`;
}

// 여러 날 일정이면 이어지는 막대처럼 보이게
function spanClass(ev, dateStr) {
  if (ev.repeat !== 'none' || ev.date === ev.endDate) return '';
  if (dateStr === ev.date) return ' span-start';
  if (dateStr === ev.endDate) return ' span-end';
  return ' span-mid';
}

// 칸 아래쪽 작은 표시 : 습관 달성, 지출 합계
function makeChips(dateStr, today) {
  let html = '';

  if (modeOn.habit && dateStr <= today) {
    const total = habitsOn(dateStr).length;
    const done = habitDoneCount(dateStr);
    // 하나라도 했거나 오늘이면 표시
    if (total > 0 && (done > 0 || dateStr === today)) {
      const full = done === total ? ' full' : '';
      html += `<span class="chip habit-chip${full}">✅ ${done}/${total}</span>`;
    }
  }

  if (modeOn.expense) {
    const spent = expenseTotalOn(dateStr);
    if (spent > 0) {
      html += `<span class="chip money-chip">💰 ${formatMoney(spent)}</span>`;
    }
  }
  return html;
}

// ---------- 주간 보기 : 시간표 + 확대/축소 ----------
// 애플 캘린더처럼 0시~23시 시간 눈금 위에 일정을 블록으로 그린다
// 트랙패드 핀치 / Ctrl + 휠 / － ＋ 버튼으로 1시간 높이(hourHeight)를 바꾼다
// 작성: AI 생성 (Claude)

const HOUR_MIN = 24;     // 1시간 최소 높이(px)
const HOUR_MAX = 140;    // 1시간 최대 높이(px)
const HOUR_DEFAULT = 48;
let weekScrollTop = -1;  // -1 = 아직 안 그림 → 지금 시각 근처로 스크롤

function getHourHeight() {
  if (!data.hourHeight) data.hourHeight = HOUR_DEFAULT;
  return data.hourHeight;
}

// 'HH:MM' → 0시부터 몇 분
function timeToMinutes(time) {
  return parseInt(time.substring(0, 2), 10) * 60 + parseInt(time.substring(3, 5), 10);
}

// 시간이 겹치는 일정은 옆으로 나란히 놓는다 (lane = 몇 번째 줄, lanes = 그 묶음의 줄 수)
function layoutTimed(list) {
  const boxes = list.map((ev) => {
    const start = timeToMinutes(ev.time);
    return { ev: ev, start: start, end: start + 60, lane: 0, lanes: 1 };
  });
  let group = [];
  let groupEnd = -1;
  let laneEnds = [];

  function closeGroup() {
    group.forEach((box) => { box.lanes = laneEnds.length; });
    group = [];
    laneEnds = [];
  }

  boxes.forEach((box) => {
    if (box.start >= groupEnd) {
      closeGroup();
      groupEnd = -1;
    }
    // 비어 있는 첫 줄 찾기
    let lane = 0;
    while (lane < laneEnds.length && laneEnds[lane] > box.start) {
      lane++;
    }
    if (lane === laneEnds.length) laneEnds.push(box.end);
    else laneEnds[lane] = box.end;
    box.lane = lane;
    group.push(box);
    if (box.end > groupEnd) groupEnd = box.end;
  });
  closeGroup();
  return boxes;
}

function renderWeek() {
  // 선택한 날짜가 들어 있는 주의 일요일
  const start = addDays(selectedDate, -toDate(selectedDate).getDay());
  const end = addDays(start, 6);
  const startDate = toDate(start);
  const endDate = toDate(end);

  document.getElementById('monthTitle').textContent =
    (startDate.getMonth() + 1) + '.' + startDate.getDate() + ' ~ ' + (endDate.getMonth() + 1) + '.' + endDate.getDate();

  const today = todayStr();
  const H = getHourHeight();
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  let head = '<div class="tw-row tw-head"><div class="tw-gutter"></div>';
  let allDay = '<div class="tw-row tw-allday"><div class="tw-gutter">종일</div>';
  let cols = '';

  for (let i = 0; i < 7; i++) {
    const dateStr = addDays(start, i);
    const date = toDate(dateStr);
    const holiday = getHoliday(dateStr);

    let mark = '';
    if (dateStr === today) mark += ' today';
    if (dateStr === selectedDate) mark += ' selected';

    // 요일 머리글
    head += `<div class="tw-dayhead${mark} ${dayColorClass(i)}${holiday !== '' ? ' holiday' : ''}" onclick="selectDate('${dateStr}')">`;
    head += `<span>${WEEK_NAMES[i]}</span><strong>${date.getDate()}</strong>`;
    if (holiday !== '') head += `<em>${holiday}</em>`;
    head += '</div>';

    // 종일 칸 : 시간 없는 일정 · 여러 날 일정 · 과제 · 칩
    const schedules = visibleOn(dateStr, 'schedule');
    const timed = schedules.filter((ev) => ev.time !== '' && ev.getLength() === 0);
    allDay += `<div class="tw-allcell${mark}${heatClass(dateStr)}" onclick="selectDate('${dateStr}')">`;
    for (const ev of schedules) {
      if (ev.time === '' || ev.getLength() > 0) {
        allDay += `<div class="week-item" style="border-left-color: ${COLORS[ev.color].code};">${escapeText(ev.title)}</div>`;
      }
    }
    for (const ev of visibleOn(dateStr, 'task')) {
      allDay += `<div class="week-item task${ev.done ? ' done' : ''}">📝 ${escapeText(ev.title)}</div>`;
    }
    allDay += '<div class="chips">' + makeChips(dateStr, today) + '</div>';
    allDay += '</div>';

    // 시간 칸
    cols += `<div class="tw-col${mark}" onclick="selectDate('${dateStr}')">`;
    for (const box of layoutTimed(timed)) {
      const top = box.start * H / 60;
      let height = H - 2;
      if (height < 18) height = 18;
      const width = 100 / box.lanes;
      const ev = box.ev;
      const small = H < 36 ? ' small' : '';
      cols += `<div class="tw-event${small}" title="${ev.time} ${escapeText(ev.title)}" style="top: ${top}px; height: ${height}px; left: calc(${width * box.lane}% + 2px); width: calc(${width}% - 4px); background: ${COLORS[ev.color].code};">`;
      cols += `<b>${ev.time}</b> ${escapeText(ev.title)}`;
      if (H >= 80 && ev.memo) cols += `<div class="tw-memo">${escapeText(ev.memo)}</div>`;
      cols += '</div>';
    }
    if (dateStr === today) {
      cols += `<div class="tw-now" style="top: ${nowMinutes * H / 60}px;"></div>`;
    }
    cols += '</div>';
  }
  head += '</div>';
  allDay += '</div>';

  // 시간 눈금 글자
  let hours = '';
  for (let h = 0; h < 24; h++) {
    hours += `<div class="tw-hour" style="height: ${H}px;">${h === 0 ? '' : h + '시'}</div>`;
  }

  const zoomBar = `<div class="tw-zoom">
      <span class="sub">🔍 핀치 · Ctrl+휠로 확대</span>
      <button class="small" onclick="zoomWeek(-12)" title="축소">－</button>
      <span class="tw-zoom-val">${parseInt(H * 100 / HOUR_DEFAULT, 10)}%</span>
      <button class="small" onclick="zoomWeek(12)" title="확대">＋</button>
      <button class="small ghost" onclick="setHourHeight(${HOUR_DEFAULT})">기본</button>
    </div>`;

  const grid = document.getElementById('calendarGrid');

  // 다시 그리기 전에 스크롤 위치 기억
  const oldScroll = document.getElementById('twScroll');
  if (oldScroll) weekScrollTop = oldScroll.scrollTop;

  grid.className = 'calendar-grid week timeview';
  grid.innerHTML = zoomBar + head + allDay +
    `<div id="twScroll" class="tw-scroll"><div class="tw-row tw-body" style="height: ${H * 24}px; background-size: 100% ${H}px;">` +
    `<div class="tw-gutter tw-hours">${hours}</div>${cols}</div></div>`;

  const scroll = document.getElementById('twScroll');
  if (weekScrollTop < 0) {
    // 처음 열 때 : 지금 시각 1시간 전쯤 (밤이면 8시)
    let startHour = now.getHours() - 1;
    if (startHour < 0 || startHour > 20) startHour = 8;
    weekScrollTop = startHour * H;
  }
  scroll.scrollTop = weekScrollTop;

  // 트랙패드 핀치는 브라우저에서 'Ctrl을 누른 휠'로 들어온다
  scroll.onwheel = function (event) {
    if (!event.ctrlKey) return; // 그냥 휠은 위아래 스크롤
    event.preventDefault();
    if (event.deltaY < 0) zoomWeek(4);
    else zoomWeek(-4);
  };
}

// 1시간 높이를 step 만큼 바꾼다 (화면 가운데 시각은 그대로 유지)
function zoomWeek(step) {
  setHourHeight(getHourHeight() + step);
}

function setHourHeight(newH) {
  if (newH < HOUR_MIN) newH = HOUR_MIN;
  if (newH > HOUR_MAX) newH = HOUR_MAX;
  const oldH = getHourHeight();
  if (newH === oldH) return;

  const scroll = document.getElementById('twScroll');
  let centerMinutes = 0;
  if (scroll) {
    centerMinutes = (scroll.scrollTop + scroll.clientHeight / 2) * 60 / oldH;
  }
  data.hourHeight = newH;
  renderWeek();

  const newScroll = document.getElementById('twScroll');
  if (newScroll) {
    let top = centerMinutes * newH / 60 - newScroll.clientHeight / 2;
    if (top < 0) top = 0;
    newScroll.scrollTop = top;
    weekScrollTop = top;
  }
  markChanged(); // 확대 정도도 저장
}

// ---------- 이동 ----------

// 날짜 클릭
function selectDate(dateStr) {
  selectedDate = dateStr;
  // 월간 보기에서 다른 달 날짜를 누르면 그 달로 이동
  const date = toDate(dateStr);
  viewYear = date.getFullYear();
  viewMonth = date.getMonth();
  render();
}

// 검색 결과 등에서 날짜로 바로 이동
function goToDate(dateStr) {
  selectDate(dateStr);
}

// n = -1 이전, 1 다음
function moveView(n) {
  if (viewMode === 'week') {
    selectDate(addDays(selectedDate, 7 * n));
    return;
  }
  viewMonth += n;
  if (viewMonth < 0) {
    viewMonth = 11;
    viewYear--;
  } else if (viewMonth > 11) {
    viewMonth = 0;
    viewYear++;
  }
  // 선택 날짜도 그 달 1일로
  selectedDate = viewYear + '-' + pad(viewMonth + 1) + '-01';
  render();
}

function goToday() {
  selectDate(todayStr());
}

function setViewMode(mode) {
  viewMode = mode;
  render();
}

// 버튼 이벤트 연결 (고전 이벤트 모델)
function initCalendar() {
  document.getElementById('prevBtn').onclick = function () { moveView(-1); };
  document.getElementById('nextBtn').onclick = function () { moveView(1); };
  document.getElementById('todayBtn').onclick = function () { goToday(); };
  document.getElementById('monthViewBtn').onclick = function () { setViewMode('month'); };
  document.getElementById('weekViewBtn').onclick = function () { setViewMode('week'); };
}
