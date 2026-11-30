// =============================================
// server.js : 저장용 서버 (Node.js + express, 교재 9~10장)
//  - public 폴더의 웹페이지를 제공 (static 미들웨어)
//  - 저장 버튼을 누르면 data 파일에 저장 (body-parser + fs 모듈)
//  - 저장된 데이터를 saved-data.js 로 웹페이지에 전달
// 실행 : npm install → npm start → http://127.0.0.1:52273
// =============================================

// 모듈을 추출합니다.
const express = require('express');
const fs = require('fs');
const os = require('os');

// 서버를 생성합니다.
const app = express();

// 미들웨어를 설정합니다.
app.use(express.urlencoded({ extended: false }));

// 👤 개인 계정 로그인 (auth.js) : 로그인해야 아래 웹페이지·데이터를 볼 수 있다 (작성: Claude / AI: 생성)
//    → 그래서 static보다 먼저 연결한다
const auth = require('./auth')(app);

app.use(express.static(__dirname + '/public'));

// <script> 안에 넣어도 깨지지 않는 JSON (작성: Claude / AI: 생성)
function safeJson(value) {
  return JSON.stringify(value).split('</').join('<\\/');
}

// ---------- 📅 개인 캘린더 : 사람마다 data_아이디.json ----------

function dataFileOf(user) {
  return __dirname + '/data_' + user.id + '.json';
}

// 파일 읽기 (없거나 깨졌으면 null)
function readData(user) {
  try {
    const text = fs.readFileSync(dataFileOf(user), 'utf8');
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

// 저장된 데이터를 자바스크립트 파일 형태로 제공합니다.
// 웹페이지의 <script src="saved-data.js">가 savedData, currentUser 변수를 만듭니다.
app.get('/saved-data.js', (request, response) => {
  const user = auth.currentUser(request);
  response.type('application/javascript');
  response.send('const savedData = ' + safeJson(readData(user)) + ';\n' +
    'const currentUser = ' + safeJson(user) + ';');
});

// 저장 : form으로 보낸 data 값을 그 사람의 파일에 씁니다.
// auto=1 이면 자동 저장 : 화면 이동 없이 숨은 iframe에 결과만 알려 준다 (작성: Claude / AI: 생성)
app.post('/save', (request, response) => {
  const user = auth.currentUser(request);
  const auto = request.body.auto === '1';
  try {
    const data = JSON.parse(request.body.data);
    fs.writeFileSync(dataFileOf(user), JSON.stringify(data), 'utf8');
    if (auto) {
      response.send('<script>parent.onAutoSaved(true, "");</script>');
    } else {
      response.redirect('/?saved=1');
    }
  } catch (error) {
    if (auto) {
      response.send('<script>parent.onAutoSaved(false, "데이터 형식 오류");</script>');
    } else {
      response.status(400).send('저장하지 못했습니다. 데이터 형식을 확인하세요. <a href="/">돌아가기</a>');
    }
  }
});

// ---------- 👥 팀 진행 보드 (team.html) : 팀마다 team_팀id.json (작성: Claude / AI: 생성) ----------
//  - 그 팀에 참가한 사람만 보고 고칠 수 있다 (팀 참가·만들기는 auth.js)
//  - 여러 명이 같이 쓰므로 version 번호로 덮어쓰기를 막는다
//    (내가 불러온 뒤 다른 사람이 먼저 저장했으면 저장하지 않고 최신 보드를 돌려준다)

function readTeamBoard(teamId) {
  try {
    return JSON.parse(fs.readFileSync(auth.teamFileOf(teamId), 'utf8'));
  } catch (error) {
    return null; // 아직 저장한 적 없음 → 예시 보드
  }
}

// 같은 와이파이에서 접속할 주소 (예: http://192.168.0.12:52273)
function shareUrls() {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const name in nets) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) urls.push('http://' + net.address + ':52273');
    }
  }
  return urls;
}

app.get('/team-data.js', (request, response) => {
  const team = auth.teamInfo(request);
  response.type('application/javascript');
  response.send('const savedTeam = ' + safeJson(team === null ? null : readTeamBoard(team.id)) + ';\n' +
    'const serverInfo = ' + safeJson({
      user: auth.currentUser(request),
      team: team,
      teams: auth.myTeams(request),
      urls: shareUrls()
    }) + ';');
});

// 최신 보드 가져오기 (10초마다 숨은 iframe으로)
app.get('/team-sync', (request, response) => {
  const user = auth.currentUser(request);
  const teamId = String(request.query.team || '');
  if (!auth.isMember(user.id, teamId)) return response.send('<script>parent.location.href = "/team.html";</script>');
  response.send('<script>parent.onTeamSynced(' + safeJson(readTeamBoard(teamId)) + ');</script>');
});

app.post('/save-team', (request, response) => {
  const user = auth.currentUser(request);
  const teamId = String(request.body.teamId || '');
  if (!auth.isMember(user.id, teamId)) {
    // 그 팀 사람이 아니면 저장하지 않는다
    return response.send('<script>parent.onTeamDenied();</script>');
  }
  try {
    const team = JSON.parse(request.body.data);
    const current = readTeamBoard(teamId);
    const currentVersion = current === null ? 0 : (current.version || 0);
    if ((team.version || 0) !== currentVersion) {
      // 다른 사람이 먼저 저장함 → 저장하지 않고 최신 보드를 보내 준다
      response.send('<script>parent.onTeamConflict(' + safeJson(current) + ');</script>');
      return;
    }
    team.version = currentVersion + 1;
    fs.writeFileSync(auth.teamFileOf(teamId), JSON.stringify(team), 'utf8');
    response.send('<script>parent.onTeamSaved(true, "", ' + team.version + ');</script>');
  } catch (error) {
    response.send('<script>parent.onTeamSaved(false, "데이터 형식 오류", 0);</script>');
  }
});

// 🚆🚌 기차·버스 정보 (transit-api.js, .env의 API 키 사용)
require('./transit-api')(app);

// 서버를 실행합니다.
app.listen(52273, () => {
  console.log('Server running at http://127.0.0.1:52273');
  for (const url of shareUrls()) console.log('같은 와이파이의 팀원 접속 주소 : ' + url);
});
