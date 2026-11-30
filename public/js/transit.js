// =============================================
// transit.js : 🚆 기차 시간표 · 🚌 버스 실시간 도착 (작성: Claude / AI: 생성)
//  - 서버(transit-api.js)가 공공데이터포털 TAGO API를 대신 불러 준다
//  - fetch를 쓰지 않고, 숨은 iframe의 주소(src)를 바꿔서 서버에 요청한다
//    → 서버가 돌려준 <script>가 parent.onApiResult(이름, 오류, 결과)를 부른다
//  - npm start로 실행했을 때만 동작 (GitHub Pages에서는 안내만 표시)
// =============================================

const transit = {
  tab: 'train',
  error: '',
  loading: false,
  // 기차
  trainCities: [],
  stations: {},     // stations[시도코드] = [{ nodeid, nodename }]
  depCity: '',
  depStation: '',
  arrCity: '',
  arrStation: '',
  trains: [],
  searched: false,
  // 버스
  busCities: [],
  busCity: '',
  stopName: '',
  stops: [],
  arrivals: [],
  arrivalsTime: ''
};

// ---------- 서버 요청 줄 세우기 (iframe이 하나라서 한 번에 하나씩) ----------

const apiQueue = [];
let apiCurrent = null;
let apiTimer = null;

function callApi(path, tag) {
  const mark = path.indexOf('?') >= 0 ? '&' : '?';
  apiQueue.push({ url: path + mark + 'tag=' + tag + '&t=' + Date.now(), tag: tag });
  if (apiCurrent === null) nextApi();
}

function nextApi() {
  if (apiQueue.length === 0) {
    apiCurrent = null;
    transit.loading = false;
    return;
  }
  apiCurrent = apiQueue.shift();
  transit.loading = true;
  document.getElementById('apiFrame').src = apiCurrent.url;
  // 10초 안에 답이 없으면 실패로 처리
  apiTimer = setTimeout(function () {
    onApiResult(apiCurrent.tag, '서버가 응답하지 않아요. npm start로 실행 중인지 확인하세요.', []);
  }, 10000);
}

// 서버가 돌려준 <script>가 부르는 함수
function onApiResult(tag, error, items) {
  clearTimeout(apiTimer);
  if (tag.indexOf('leave') === 0) {
    // 출발 알림용 도착 정보 : 오류는 카드가 아니라 요약에서 "정보 없음"으로
    const fav = busFavorites()[Number(tag.substring(5))];
    if (fav && error === null) leaveArrivals[fav.node] = { items: items, at: Date.now() };
    nextApi();
    renderSummary();
    if (finder.destName !== '') renderTransit(); // 길찾기 결과의 "몇 분 뒤"
    return;
  }
  if (tag.indexOf('r') === 0) {
    handleRouteResult(tag, error, items); // 🧭 길찾기
    nextApi();
    renderTransit();
    return;
  }
  transit.error = error === null ? '' : error;
  if (error === null) handleResult(tag, items);
  nextApi();
  renderTransit();
  if (tag === 'busArrivals') renderSummary();
}

// 이름에 글자가 들어간 항목 찾기 (없으면 첫 번째)
function findByName(list, nameKey, codeKey, words) {
  for (const word of words) {
    for (const item of list) {
      if (String(item[nameKey]).indexOf(word) >= 0) return String(item[codeKey]);
    }
  }
  return list.length > 0 ? String(list[0][codeKey]) : '';
}

function handleResult(tag, items) {
  if (tag === 'trainCities') {
    transit.trainCities = items;
    const saved = data.trainRoute || {};
    transit.depCity = saved.depCity || findByName(items, 'cityname', 'citycode', ['경상남']);
    transit.arrCity = saved.arrCity || findByName(items, 'cityname', 'citycode', ['서울']);
    loadStations('dep');
    loadStations('arr');
  } else if (tag === 'stationsDep' || tag === 'stationsArr') {
    const side = tag === 'stationsDep' ? 'dep' : 'arr';
    transit.stations[transit[side + 'City']] = items;
    pickDefaultStation(side);
  } else if (tag === 'trains') {
    items.sort((a, b) => (String(a.depplandtime) < String(b.depplandtime) ? -1 : 1));
    transit.trains = items;
    transit.searched = true;
  } else if (tag === 'busCities') {
    transit.busCities = items;
    transit.busCity = data.busStop ? data.busStop.city : findByName(items, 'cityname', 'citycode', ['창원']);
  } else if (tag === 'busStops') {
    transit.stops = items;
    if (items.length === 0) transit.error = `"${transit.stopName}" 정류장을 찾지 못했어요.`;
  } else if (tag === 'busArrivals') {
    items.sort((a, b) => Number(a.arrtime) - Number(b.arrtime));
    transit.arrivals = items;
    leaveArrivals[data.busStop.node] = { items: items, at: Date.now() }; // 출발 알림도 같이 사용
    const now = new Date();
    transit.arrivalsTime = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
  }
}

// ---------- 🚆 기차 ----------

function loadStations(side) {
  const city = transit[side + 'City'];
  if (city === '') return;
  if (transit.stations[city]) {
    pickDefaultStation(side);
    return;
  }
  callApi('/api/train/stations?city=' + city, side === 'dep' ? 'stationsDep' : 'stationsArr');
}

function pickDefaultStation(side) {
  const list = transit.stations[transit[side + 'City']] || [];
  const saved = data.trainRoute || {};
  const savedId = side === 'dep' ? saved.dep : saved.arr;
  for (const station of list) {
    if (station.nodeid === savedId) {
      transit[side + 'Station'] = savedId;
      return;
    }
  }
  const words = side === 'dep' ? ['창원중앙', '창원', '마산'] : ['서울', '용산'];
  transit[side + 'Station'] = findByName(list, 'nodename', 'nodeid', words);
}

function changeTrainCity(side, value) {
  transit[side + 'City'] = value;
  transit[side + 'Station'] = '';
  loadStations(side);
  renderTransit();
}

function changeStation(side, value) {
  transit[side + 'Station'] = value;
}

function searchTrains() {
  if (transit.depStation === '' || transit.arrStation === '') {
    alert('출발역과 도착역을 골라 주세요.');
    return;
  }
  if (transit.depStation === transit.arrStation) {
    alert('출발역과 도착역이 같아요.');
    return;
  }
  // 다음에 열 때를 위해 기억 (저장 버튼을 누르면 data.json에 남는다)
  data.trainRoute = { depCity: transit.depCity, dep: transit.depStation, arrCity: transit.arrCity, arr: transit.arrStation };
  markChanged();
  const date = selectedDate.split('-').join('');
  callApi(`/api/train/search?dep=${transit.depStation}&arr=${transit.arrStation}&date=${date}`, 'trains');
  renderTransit();
}

// 카드 안에서 날짜 바꾸기 : 달력 선택 날짜도 같이 바뀌고, 이미 조회했으면 바로 다시 조회
function changeTrainDate(dateStr) {
  if (dateStr === '') return;
  if (dateStr < todayStr()) {
    alert('지난 날짜의 시간표는 볼 수 없어요.');
    renderTransit();
    return;
  }
  selectDate(dateStr); // calendar.js : 달력 이동 + render()
  if (transit.searched) searchTrains();
}

function moveTrainDate(days) {
  changeTrainDate(addDays(selectedDate, days));
}

// 20261128061000 → '06:10'
function trainTime(value) {
  const text = String(value);
  return text.substring(8, 10) + ':' + text.substring(10, 12);
}

function addTrainSchedule(index) {
  const train = transit.trains[index];
  const item = new CalendarItem('schedule');
  item.title = `🚆 ${train.traingradename} ${train.depplacename}→${train.arrplacename}`;
  item.date = selectedDate;
  item.endDate = selectedDate;
  item.time = trainTime(train.depplandtime);
  item.color = 'blue';
  item.memo = `열차 ${train.trainno} · 도착 ${trainTime(train.arrplandtime)}`;
  if (train.adultcharge) item.memo += ` · ${formatMoney(Number(train.adultcharge))}원`;
  addEvent(item);
  markChanged();
  showToast(`🚆 ${item.time} ${train.traingradename} 일정을 추가했어요.`);
  render();
}

// ---------- 🚌 버스 ----------

function changeBusCity(value) {
  transit.busCity = value;
  transit.stops = [];
}

function searchStops() {
  transit.stopName = document.getElementById('stopName').value.trim();
  if (transit.stopName === '') {
    alert('정류장 이름을 입력하세요.');
    return;
  }
  callApi(`/api/bus/stops?city=${transit.busCity}&name=${transit.stopName}`, 'busStops');
  renderTransit();
}

function chooseStop(index) {
  const stop = transit.stops[index];
  data.busStop = { city: transit.busCity, node: stop.nodeid, name: stop.nodenm };
  addFavorite(data.busStop); // ⭐ 즐겨찾기에 추가 (걸어가는 시간 입력)
  markChanged();
  transit.stops = [];
  loadArrivals();
}

function loadArrivals() {
  if (!data.busStop) return;
  callApi(`/api/bus/arrivals?city=${data.busStop.city}&node=${data.busStop.node}`, 'busArrivals');
  renderTransit();
}

// 초 → '7분' / '곧 도착'
function arrivalText(seconds) {
  const sec = Number(seconds);
  if (sec < 60) return '곧 도착';
  return ((sec - sec % 60) / 60) + '분';
}

// ---------- 화면 ----------

function setTransitTab(tab) {
  transit.tab = tab;
  if (tab === 'bus' && transit.busCities.length === 0) {
    callApi('/api/bus/cities', 'busCities');
    if (data.busStop) loadArrivals();
  }
  renderTransit();
}

function makeSelect(list, codeKey, nameKey, value, onchange) {
  let html = `<select onchange="${onchange}">`;
  if (list.length === 0) html += '<option value="">불러오는 중…</option>';
  for (const item of list) {
    const code = String(item[codeKey]);
    html += `<option value="${escapeText(code)}" ${code === value ? 'selected' : ''}>${escapeText(String(item[nameKey]))}</option>`;
  }
  return html + '</select>';
}

function renderTransit() {
  let html = '<div class="card-head"><h3>🚆 교통 정보 <span class="sub">공공데이터포털 TAGO · 실시간</span></h3>';
  html += '<div class="segmented">';
  html += `<button class="seg${transit.tab === 'train' ? ' on' : ''}" onclick="setTransitTab('train')">🚆 기차</button>`;
  html += `<button class="seg${transit.tab === 'bus' ? ' on' : ''}" onclick="setTransitTab('bus')">🚌 버스</button>`;
  html += '</div></div>';

  if (!serverMode) {
    html += '<p class="empty">🔌 기차 시간표와 버스 도착 정보는 <b>npm start</b>로 실행했을 때만 볼 수 있어요. (API 키를 서버가 갖고 있어서)</p>';
    document.getElementById('transitCard').innerHTML = html;
    return;
  }

  if (transit.error !== '') html += `<p class="tr-error">⚠️ ${escapeText(transit.error)}</p>`;
  if (transit.loading) html += '<p class="sub">⏳ 불러오는 중…</p>';

  html += transit.tab === 'train' ? makeTrainHtml() : makeBusHtml();
  document.getElementById('transitCard').innerHTML = html;
}

function makeTrainHtml() {
  const depList = transit.stations[transit.depCity] || [];
  const arrList = transit.stations[transit.arrCity] || [];
  let html = '<div class="tr-form">';
  html += '<span class="tr-label">출발</span>' + makeSelect(transit.trainCities, 'citycode', 'cityname', transit.depCity, "changeTrainCity('dep', this.value)");
  html += makeSelect(depList, 'nodeid', 'nodename', transit.depStation, "changeStation('dep', this.value)");
  html += '<span class="tr-arrow">→</span>';
  html += '<span class="tr-label">도착</span>' + makeSelect(transit.trainCities, 'citycode', 'cityname', transit.arrCity, "changeTrainCity('arr', this.value)");
  html += makeSelect(arrList, 'nodeid', 'nodename', transit.arrStation, "changeStation('arr', this.value)");
  html += '</div><div class="tr-form">';
  html += `<button class="small" onclick="moveTrainDate(-1)" title="전날">◀</button>`;
  html += `<input type="date" value="${selectedDate}" onchange="changeTrainDate(this.value)">`;
  html += `<button class="small" onclick="moveTrainDate(1)" title="다음 날">▶</button>`;
  html += `<button class="small primary" onclick="searchTrains()">🔍 ${formatDateKor(selectedDate)} 시간표</button>`;
  html += '</div><p class="sub">날짜를 바꾸면 달력도 같이 그 날로 가요. 열차의 + 일정을 누르면 그날 일정으로 들어가요.</p>';

  if (transit.searched) {
    if (transit.trains.length === 0) {
      html += '<p class="empty">이 날짜에 다니는 열차가 없어요.</p>';
    } else {
      html += '<ul class="tr-list">';
      transit.trains.forEach((train, index) => {
        html += `<li><span class="tr-grade">${escapeText(String(train.traingradename))}</span>`;
        html += `<b>${trainTime(train.depplandtime)}</b> ${escapeText(String(train.depplacename))} → <b>${trainTime(train.arrplandtime)}</b> ${escapeText(String(train.arrplacename))}`;
        if (train.adultcharge) html += ` <span class="sub">${formatMoney(Number(train.adultcharge))}원</span>`;
        html += `<button class="small" onclick="addTrainSchedule(${index})">+ 일정</button></li>`;
      });
      html += '</ul>';
    }
  }
  return html;
}

function makeBusHtml() {
  let html = '<div class="tr-form">';
  html += makeSelect(transit.busCities, 'citycode', 'cityname', transit.busCity, 'changeBusCity(this.value)');
  html += `<input id="stopName" type="text" placeholder="정류장 이름 (예: 창원대)" value="${escapeText(transit.stopName)}" onkeyup="transit.stopName = this.value; if (event.key === 'Enter') searchStops()">`;
  html += '<button class="small" onclick="searchStops()">🔍 찾기</button></div>';

  const favs = busFavorites();
  if (favs.length > 0) {
    html += '<div class="tr-favs">';
    favs.forEach((fav, index) => {
      const on = data.busStop && data.busStop.node === fav.node ? ' on' : '';
      html += `<span class="tr-fav${on}"><button class="small" onclick="viewFavorite(${index})">⭐ ${escapeText(fav.name)} <span class="sub">걸어서 ${fav.walk}분</span></button>`;
      html += `<button class="icon-btn" onclick="removeFavorite(${index})" title="즐겨찾기 삭제">✕</button></span>`;
    });
    html += '</div>';
  }

  if (transit.stops.length > 0) {
    html += '<p class="sub">정류장을 고르세요 (방향마다 따로 있어요)</p><div class="tr-stops">';
    transit.stops.forEach((stop, index) => {
      html += `<button class="small" onclick="chooseStop(${index})">${escapeText(String(stop.nodenm))} <span class="sub">${escapeText(String(stop.nodeno || ''))}</span></button>`;
    });
    html += '</div>';
  }

  if (data.busStop) {
    html += `<div class="tr-stop-head"><b>📍 ${escapeText(data.busStop.name)}</b>`;
    html += `<span class="sub">${transit.arrivalsTime === '' ? '' : transit.arrivalsTime + ' 기준'}</span>`;
    html += '<button class="small" onclick="loadArrivals()">🔄 새로고침</button></div>';
    if (transit.arrivals.length === 0) {
      html += '<p class="empty">지금 오는 버스 정보가 없어요.</p>';
    } else {
      html += '<ul class="tr-list">';
      for (const bus of transit.arrivals) {
        html += `<li><span class="tr-bus">${escapeText(String(bus.routeno))}</span>`;
        html += `<b>${arrivalText(bus.arrtime)}</b> <span class="sub">${bus.arrprevstationcnt}정류장 전 · ${escapeText(String(bus.vehicletp || ''))}</span></li>`;
      }
      html += '</ul>';
    }
  }
  return html + makeFinderHtml(); // 🧭 길찾기
}

function initTransit() {
  if (serverMode) callApi('/api/train/cities', 'trainCities');
  startLeaveTimer(); // 🚪 출발 알림
  renderTransit();
}

// =============================================
// 🚪 출발 알림 (작성: Claude / AI: 생성)
//  - 일정에 "탈 버스 번호 · 정류장 · 타는 시간"을 넣어 두면
//    실시간 도착 정보로 "몇 분 뒤에 나가야 하는지, 제시간에 도착하는지"를 오늘 요약에 보여 준다
//  - 즐겨찾는 정류장(⭐)마다 "걸어서 몇 분"을 기억한다
// =============================================

const leaveArrivals = {}; // 정류장 id → { items: 도착정보, at: 불러온 시각(ms) }
let leaveTimer = null;

// ---------- 즐겨찾는 정류장 ----------

function busFavorites() {
  if (!data.busStops) data.busStops = [];
  return data.busStops;
}

function favoriteIndex(node) {
  const list = busFavorites();
  for (let i = 0; i < list.length; i++) {
    if (list[i].node === node) return i;
  }
  return -1;
}

// 걸어가는 시간 입력값 검사
function checkWalk(input) {
  const walk = Number(input);
  if (!(walk >= 0 && walk <= 60)) throw new Error('0부터 60 사이의 분으로 입력하세요.');
  return walk;
}

function addFavorite(stop) {
  if (favoriteIndex(stop.node) >= 0) return;
  const input = prompt(`⭐ "${stop.name}" 정류장까지 걸어서 몇 분 걸려요? (0~60)`, '5');
  let walk = 5;
  if (input !== null) {
    try {
      walk = checkWalk(input);
    } catch (error) {
      alert(error.message + ' 일단 5분으로 할게요.');
    }
  }
  busFavorites().push({ city: stop.city, node: stop.node, name: stop.name, walk: walk });
  markChanged();
}

function viewFavorite(index) {
  const fav = busFavorites()[index];
  data.busStop = { city: fav.city, node: fav.node, name: fav.name };
  loadArrivals();
}

function removeFavorite(index) {
  busFavorites().splice(index, 1);
  markChanged();
  render();
}

// 일정 입력창의 정류장 선택칸 채우기 (schedule.js fillForm에서 사용)
function fillBusStopOptions(selected) {
  const list = busFavorites();
  let html = '';
  if (list.length === 0) {
    html = '<option value="">🚌 버스 탭에서 정류장을 먼저 찾아 주세요</option>';
  } else {
    html = '<option value="">선택</option>';
    for (const fav of list) {
      html += `<option value="${escapeText(fav.node)}" ${fav.node === selected ? 'selected' : ''}>⭐ ${escapeText(fav.name)}</option>`;
    }
  }
  document.getElementById('fBusStop').innerHTML = html;
}

// 일정 저장할 때 버스 입력 검사 (schedule.js validateItem에서 사용)
function validateBus(ev) {
  ev.busRoute = ev.busRoute.trim();
  if (ev.type !== 'schedule' || ev.busRoute === '') {
    ev.busRoute = '';
    ev.busStop = '';
    ev.busRide = 0;
    return;
  }
  if (ev.time === '') throw new Error('버스로 갈 일정은 시간을 넣어야 출발 알림을 줄 수 있어요.');
  if (ev.busStop === '') throw new Error('버스를 탈 정류장을 고르세요.');
  if (!(ev.busRide >= 1 && ev.busRide <= 180)) throw new Error('버스 타는 시간을 1~180분으로 입력하세요.');
}

// ---------- 시간 계산 ----------

// '09:30' → 570
function clockToMin(time) {
  const parts = time.split(':');
  return Number(parts[0]) * 60 + Number(parts[1]);
}

// 570 → '09:30' (하루를 넘어가도 24시간 안으로)
function minToClock(min) {
  let m = Number(min.toFixed(0)) % 1440;
  if (m < 0) m += 1440;
  return pad((m - m % 60) / 60) + ':' + pad(m % 60);
}

function nowMinutes() {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
}

// 오늘, 앞으로 3시간 안에 시작하는 "버스 타고 갈" 일정
function upcomingBusTrips() {
  const now = nowMinutes();
  const trips = itemsOn(todayStr()).filter((ev) => {
    if (ev.type !== 'schedule' || !ev.busRoute || ev.time === '') return false;
    const diff = clockToMin(ev.time) - now;
    return diff > -10 && diff <= 180;
  });
  trips.sort((a, b) => (a.time < b.time ? -1 : 1));
  return trips;
}

// 필요한 정류장의 도착 정보 다시 불러오기
function refreshLeave() {
  if (!serverMode) return;
  const nodes = {};
  for (const ev of upcomingBusTrips()) nodes[ev.busStop] = true;
  if (busFavorites().length > 0) nodes[busFavorites()[0].node] = true; // 첫 번째 즐겨찾기는 항상
  for (const node in nodes) {
    const index = favoriteIndex(node);
    if (index < 0) continue;
    const fav = busFavorites()[index];
    callApi(`/api/bus/arrivals?city=${fav.city}&node=${fav.node}`, 'leave' + index);
  }
  renderSummary();
}

// 불러온 뒤 시간이 흐른 만큼 빼서 "지금부터 몇 분 뒤"
function waitMinutes(bus, at) {
  return Number(bus.arrtime) / 60 - (Date.now() - at) / 60000;
}

// 일정 하나의 출발 알림
function makeTripHtml(ev) {
  const fav = busFavorites()[favoriteIndex(ev.busStop)];
  if (!fav) return '';
  const info = leaveArrivals[ev.busStop];
  let html = `<div class="leave-trip"><div class="leave-title"><b>${ev.time} ${escapeText(ev.title)}</b>`;
  html += `<span class="sub">🚌 ${escapeText(ev.busRoute)}번 · ${escapeText(fav.name)} · 걸어서 ${fav.walk}분 + 버스 ${ev.busRide}분</span></div>`;

  if (!info) return html + '<p class="sub">⏳ 도착 정보 불러오는 중…</p></div>';

  const buses = info.items.filter((bus) => String(bus.routeno) === ev.busRoute);
  buses.sort((a, b) => Number(a.arrtime) - Number(b.arrtime));
  if (buses.length === 0) {
    return html + `<p class="leave-msg none">🚫 지금 ${escapeText(ev.busRoute)}번 도착 정보가 없어요 (멀리 있거나 운행 전·후). 다른 방법도 생각해 두세요.</p></div>`;
  }

  // 걸어가서 탈 수 있는 첫 버스
  let target = null;
  for (const bus of buses) {
    if (waitMinutes(bus, info.at) >= fav.walk) {
      target = bus;
      break;
    }
  }
  if (target === null) {
    const first = waitMinutes(buses[0], info.at);
    return html + `<p class="leave-msg late">🏃 지금 오는 ${escapeText(ev.busRoute)}번은 ${first < 1 ? '곧' : first.toFixed(0) + '분 뒤'} 도착이라 걸어가면 못 타요. 다음 차를 기다려야 해요.</p></div>`;
  }

  const now = nowMinutes();
  const wait = waitMinutes(target, info.at);
  const leaveIn = wait - fav.walk;
  const arrive = now + wait + ev.busRide;
  const slack = clockToMin(ev.time) - arrive;

  let level = 'ok';
  let slackText = `여유 ${slack.toFixed(0)}분`;
  if (slack < 0) {
    level = 'late';
    slackText = `${(-slack).toFixed(0)}분 늦어요`;
  } else if (slack < 5) {
    level = 'tight';
    slackText = '빠듯해요';
  }

  const head = leaveIn < 1 ? '🚪 지금 나가세요!' : `🚪 ${leaveIn.toFixed(0)}분 뒤 (${minToClock(now + leaveIn)}) 출발`;
  html += `<p class="leave-msg ${level}"><b>${head}</b> <span class="leave-tag ${level}">${slackText}</span></p>`;
  html += `<p class="sub">${escapeText(ev.busRoute)}번 ${wait < 1 ? '곧' : wait.toFixed(0) + '분 뒤'} 정류장 도착 (${target.arrprevstationcnt}정류장 전) → 약 ${minToClock(arrive)} 도착 · 일정 ${ev.time}</p>`;
  return html + '</div>';
}

// 오늘 요약 맨 위에 들어가는 교통 상자 (report.js에서 사용)
function makeLeaveHtml() {
  if (!serverMode) return '';
  const trips = upcomingBusTrips();
  const favs = busFavorites();
  if (trips.length === 0 && favs.length === 0) return '';

  let html = '<div class="leave-box">';
  if (trips.length > 0) {
    html += '<div class="leave-head">🚪 출발 알림 <button class="small" onclick="refreshLeave()">🔄</button></div>';
    for (let i = 0; i < trips.length && i < 2; i++) {
      html += makeTripHtml(trips[i]);
    }
  } else {
    // 버스 일정이 없으면 첫 번째 즐겨찾기 정류장만 간단히
    const fav = favs[0];
    const info = leaveArrivals[fav.node];
    html += `<div class="leave-head">🚌 ⭐ ${escapeText(fav.name)} <button class="small" onclick="refreshLeave()">🔄</button></div>`;
    if (!info) {
      html += '<p class="sub">⏳ 불러오는 중…</p>';
    } else if (info.items.length === 0) {
      html += '<p class="sub">지금 오는 버스가 없어요.</p>';
    } else {
      const list = [].concat(info.items);
      list.sort((a, b) => Number(a.arrtime) - Number(b.arrtime));
      html += '<p class="leave-quick">';
      for (let i = 0; i < list.length && i < 4; i++) {
        const wait = waitMinutes(list[i], info.at);
        html += `<span><b>${escapeText(String(list[i].routeno))}</b> ${wait < 1 ? '곧' : wait.toFixed(0) + '분'}</span>`;
      }
      html += '</p>';
    }
  }
  return html + '</div>';
}

function startLeaveTimer() {
  if (!serverMode) return;
  // 예전에 고른 정류장 하나(data.busStop)를 즐겨찾기로 옮기기
  if (data.busStop && busFavorites().length === 0) {
    busFavorites().push({ city: data.busStop.city, node: data.busStop.node, name: data.busStop.name, walk: 5 });
  }
  refreshLeave();
  // 1분마다 : 버스 일정이 곧 있을 때만 새로 불러오고, 아니면 화면만 다시 계산
  leaveTimer = setInterval(function () {
    if (upcomingBusTrips().length > 0) {
      refreshLeave();
    } else {
      renderSummary();
    }
  }, 60000);
}

// =============================================
// 🧭 버스 길찾기 (작성: Claude / AI: 생성)
//  - 출발 정류장(⭐즐겨찾기) → 도착 정류장 이름으로 "한 번에 가는 버스"를 찾는다
//  1) 두 정류장을 지나는 노선 목록을 겹쳐서 후보를 만들고
//  2) 노선의 정류장 순서로 방향(출발 → 도착 순서인지)과 정류장 수를 확인
//  3) 실시간 도착 정보와 첫차·막차·배차간격을 붙여서 빨리 도착하는 순으로 보여 준다
//  ※ 환승 경로는 아직 없음 (직행만)
// =============================================

const MIN_PER_STOP = 2; // 정류장 하나 이동에 약 2분으로 계산 (API에 이동 시간이 없어서)

const finder = {
  origin: '',       // 출발 정류장 id (즐겨찾기 중에서)
  destInput: '',
  destResults: [],  // 도착 정류장 검색 결과
  destName: '',
  destNodes: [],    // 같은 이름의 정류장들 (방향마다 하나씩)
  fromRoutes: null,
  toRoutes: {},
  pending: 0,
  candidates: [],
  searching: false,
  message: ''
};

// 길찾기 결과 처리 : 태그가 r로 시작하는 것들
function handleRouteResult(tag, error, items) {
  if (tag === 'rDest') {
    finder.destResults = error === null ? items : [];
    finder.message = error !== null ? error : (items.length === 0 ? `"${finder.destInput}" 정류장을 찾지 못했어요.` : '');
    return;
  }
  if (tag === 'rFrom' || tag.indexOf('rTo') === 0) {
    if (tag === 'rFrom') {
      finder.fromRoutes = error === null ? items : [];
    } else {
      finder.toRoutes[finder.destNodes[Number(tag.substring(3))]] = error === null ? items : [];
    }
    if (error !== null) finder.message = error;
    finder.pending--;
    if (finder.pending === 0) makeCandidates();
    return;
  }
  // 태그는 영문·숫자만 : rStops3, rInfo3
  const isStops = tag.indexOf('rStops') === 0;
  const cand = finder.candidates[Number(tag.substring(isStops ? 6 : 5))];
  if (!cand) return;
  if (isStops) {
    if (error !== null) {
      cand.stopsError = true;
    } else {
      checkDirection(cand, items);
    }
  } else if (tag.indexOf('rInfo') === 0 && error === null && items.length > 0) {
    cand.info = items[0];
  }
}

// 1) 두 정류장을 지나는 노선 겹치기
function makeCandidates() {
  finder.candidates = [];
  const toIds = {};
  for (const node in finder.toRoutes) {
    for (const route of finder.toRoutes[node]) toIds[route.routeid] = true;
  }
  for (const route of finder.fromRoutes || []) {
    if (toIds[route.routeid]) {
      finder.candidates.push({
        routeid: route.routeid, routeno: String(route.routeno), routetp: route.routetp || '',
        endnodenm: route.endnodenm || '', stopCount: -1, direction: 'unknown', stopsError: false, info: null,
        index: finder.candidates.length
      });
    }
  }
  finder.searching = false;
  const city = favoriteOf(finder.origin).city;
  finder.candidates.forEach((cand, index) => {
    callApi(`/api/bus/route-stops?city=${city}&route=${cand.routeid}`, 'rStops' + index);
    callApi(`/api/bus/route-info?city=${city}&route=${cand.routeid}`, 'rInfo' + index);
  });
}

// 2) 노선의 정류장 순서로 방향과 정류장 수 확인
function checkDirection(cand, stops) {
  let best = -1;
  for (const a of stops) {
    if (a.nodeid !== finder.origin) continue;
    for (const b of stops) {
      if (!inList(finder.destNodes, b.nodeid)) continue;
      const diff = Number(b.nodeord) - Number(a.nodeord);
      if (diff > 0 && (best < 0 || diff < best)) best = diff;
    }
  }
  if (best > 0) {
    cand.stopCount = best;
    cand.direction = 'ok';
  } else {
    cand.direction = 'reverse'; // 도착 정류장이 출발보다 앞에 있음 → 반대 방향
  }
}

// 배열에 값이 있는지
function inList(list, value) {
  for (const item of list) {
    if (item === value) return true;
  }
  return false;
}

function favoriteOf(node) {
  const index = favoriteIndex(node);
  return index >= 0 ? busFavorites()[index] : { city: transit.busCity, node: node, name: node, walk: 5 };
}

// ---------- 사용자 동작 ----------

function searchDest() {
  finder.destInput = document.getElementById('destName').value.trim();
  if (finder.destInput === '') {
    alert('도착 정류장 이름을 입력하세요.');
    return;
  }
  if (finder.origin === '') {
    alert('출발 정류장을 먼저 ⭐즐겨찾기에 추가해 주세요. (위에서 정류장 찾기)');
    return;
  }
  finder.destResults = [];
  finder.candidates = [];
  finder.message = '';
  callApi(`/api/bus/stops?city=${favoriteOf(finder.origin).city}&name=${finder.destInput}`, 'rDest');
  renderTransit();
}

function changeOrigin(node) {
  finder.origin = node;
}

// 도착 정류장 고르기 : 같은 이름의 정류장(길 건너편 포함)을 모두 도착 후보로
function chooseDest(name) {
  finder.destName = name;
  finder.destNodes = [];
  for (const stop of finder.destResults) {
    if (stop.nodenm === name) finder.destNodes.push(stop.nodeid);
  }
  finder.destResults = [];
  finder.candidates = [];
  finder.fromRoutes = null;
  finder.toRoutes = {};
  finder.searching = true;
  finder.message = '';
  finder.pending = 1 + finder.destNodes.length;

  const fav = favoriteOf(finder.origin);
  callApi(`/api/bus/stop-routes?city=${fav.city}&node=${fav.node}`, 'rFrom');
  finder.destNodes.forEach((node, index) => {
    callApi(`/api/bus/stop-routes?city=${fav.city}&node=${node}`, 'rTo' + index);
  });
  // 실시간 도착 정보 (출발 알림과 같이 씀)
  callApi(`/api/bus/arrivals?city=${fav.city}&node=${fav.node}`, 'leave' + favoriteIndex(fav.node));
  renderTransit();
}

// 결과의 버스로 출발 알림 일정 만들기
function planWithBus(index) {
  const cand = finder.candidates[index];
  openAddModal('schedule');
  document.getElementById('fTitle').value = `${finder.destName} 가기`;
  document.getElementById('fBusRoute').value = cand.routeno;
  fillBusStopOptions(finder.origin);
  if (cand.stopCount > 0) document.getElementById('fBusRide').value = cand.stopCount * MIN_PER_STOP;
  showToast('🚪 시간만 넣고 저장하면 출발 알림이 떠요.');
}

// ---------- 화면 ----------

// '530' 또는 '0530' → '05:30'
function hhmm(value) {
  let text = String(value || '');
  if (text === '') return '';
  while (text.length < 4) text = '0' + text;
  return text.substring(0, 2) + ':' + text.substring(2, 4);
}

// 오늘 요일에 맞는 배차간격
function intervalOf(info) {
  const day = new Date().getDay();
  if (day === 6 && info.intervalsattime) return info.intervalsattime;
  if (day === 0 && info.intervalsuntime) return info.intervalsuntime;
  return info.intervaltime;
}

// 출발 정류장에 이 버스가 몇 분 뒤 오는지 (-1 : 정보 없음)
function candidateWait(cand) {
  const info = leaveArrivals[finder.origin];
  if (!info) return -1;
  let best = -1;
  for (const bus of info.items) {
    const same = bus.routeid ? bus.routeid === cand.routeid : String(bus.routeno) === cand.routeno;
    if (!same) continue;
    const wait = waitMinutes(bus, info.at);
    if (best < 0 || wait < best) best = wait;
  }
  return best;
}

function makeFinderHtml() {
  const favs = busFavorites();
  if (finder.origin === '' && favs.length > 0) finder.origin = favs[0].node;

  let html = '<div class="rf-box"><h4>🧭 버스 길찾기 <span class="sub">한 번에 가는 버스</span></h4>';
  if (favs.length === 0) {
    return html + '<p class="sub">위에서 출발 정류장을 찾아 ⭐즐겨찾기에 먼저 추가하세요.</p></div>';
  }

  html += '<div class="tr-form"><span class="tr-label">출발</span><select onchange="changeOrigin(this.value)">';
  for (const fav of favs) {
    html += `<option value="${escapeText(fav.node)}" ${fav.node === finder.origin ? 'selected' : ''}>⭐ ${escapeText(fav.name)}</option>`;
  }
  html += '</select><span class="tr-arrow">→</span><span class="tr-label">도착</span>';
  html += `<input id="destName" type="text" placeholder="도착 정류장 (예: 창원역)" value="${escapeText(finder.destInput)}" onkeyup="finder.destInput = this.value; if (event.key === 'Enter') searchDest()">`;
  html += '<button class="small primary" onclick="searchDest()">🔍 길찾기</button></div>';

  if (finder.message !== '') html += `<p class="tr-error">⚠️ ${escapeText(finder.message)}</p>`;

  // 도착 정류장 고르기 (이름별로 하나씩)
  if (finder.destResults.length > 0) {
    const names = [];
    for (const stop of finder.destResults) {
      if (!inList(names, stop.nodenm)) names.push(stop.nodenm);
    }
    html += '<p class="sub">도착 정류장을 고르세요 (길 건너편까지 함께 찾아요)</p><div class="tr-stops">';
    for (const name of names) {
      html += `<button class="small" onclick="chooseDest('${escapeText(name).split("'").join('')}')">📍 ${escapeText(name)}</button>`;
    }
    html += '</div>';
  }

  if (finder.searching) html += '<p class="sub">⏳ 노선 찾는 중…</p>';

  if (finder.destName !== '' && !finder.searching) {
    html += makeRouteResults();
  }
  return html + '</div>';
}

function makeRouteResults() {
  const origin = favoriteOf(finder.origin);
  let html = `<p class="rf-title">⭐ ${escapeText(origin.name)} → 📍 ${escapeText(finder.destName)}</p>`;

  const list = finder.candidates.filter((cand) => cand.direction !== 'reverse');
  if (list.length === 0) {
    return html + '<p class="empty">한 번에 가는 버스가 없어요. 환승 경로는 아직 지원하지 않아요 (네이버지도 등에서 확인).</p>';
  }

  // 정렬 : 방향 확인된 것 → (기다림 + 이동) 짧은 순
  // 지금 오는 차 정보가 없으면 배차간격만큼 기다린다고 본다
  const score = function (cand) {
    const wait = candidateWait(cand);
    const ride = cand.stopCount > 0 ? cand.stopCount * MIN_PER_STOP : 60;
    const interval = cand.info && intervalOf(cand.info) ? Number(intervalOf(cand.info)) : 60;
    return (wait < 0 ? interval : wait) + ride + (cand.direction === 'ok' ? 0 : 100);
  };
  list.sort((a, b) => score(a) - score(b));

  html += '<ul class="rf-list">';
  for (const cand of list) {
    const index = cand.index;
    const wait = candidateWait(cand);
    html += '<li>';
    html += `<div class="rf-head"><span class="tr-bus">${escapeText(cand.routeno)}</span>`;
    html += `<span class="sub">${escapeText(cand.routetp)}${cand.endnodenm ? ' · ' + escapeText(cand.endnodenm) + ' 방면' : ''}</span>`;
    if (cand.stopCount > 0) {
      const ride = cand.stopCount * MIN_PER_STOP;
      html += wait < 0 ? `<b class="rf-time">약 ${ride}분 <span class="sub">+ 기다림</span></b>` : `<b class="rf-time">약 ${ride + Number(wait.toFixed(0))}분</b>`;
    }
    html += '</div><div class="rf-detail">';
    html += wait < 0 ? '<span>🕐 지금 오는 차 정보 없음</span>' : `<span>🕐 <b>${wait < 1 ? '곧 도착' : wait.toFixed(0) + '분 뒤'}</b></span>`;
    if (cand.stopCount > 0) {
      html += `<span>🚏 ${cand.stopCount}정류장 · 타고 약 ${cand.stopCount * MIN_PER_STOP}분</span>`;
    } else if (cand.stopsError) {
      html += '<span class="sub">🚏 정류장 수는 버스노선정보 API 신청 후 보여요</span>';
    } else {
      html += '<span class="sub">🚏 확인 중…</span>';
    }
    if (cand.info) {
      html += `<span class="sub">첫차 ${hhmm(cand.info.startvehicletime)} · 막차 ${hhmm(cand.info.endvehicletime)}${intervalOf(cand.info) ? ' · 배차 ' + intervalOf(cand.info) + '분' : ''}</span>`;
    }
    html += '</div>';
    html += `<button class="small" onclick="planWithBus(${index})">🚪 이 버스로 일정 만들기</button>`;
    html += '</li>';
  }
  html += '</ul><p class="sub">이동 시간은 정류장 하나에 약 2분으로 계산한 값이에요.</p>';
  return html;
}
