// =============================================
// server.js : 저장용 서버 (Node.js + express, 교재 9~10장)
//  - public 폴더의 웹페이지를 제공 (static 미들웨어)
//  - 저장 버튼을 누르면 data.json 파일에 저장 (body-parser + fs 모듈)
//  - 저장된 데이터를 saved-data.js 로 웹페이지에 전달
// 실행 : npm install → npm start → http://127.0.0.1:52273
// =============================================

// 모듈을 추출합니다.
const express = require('express');
const fs = require('fs');

// 서버를 생성합니다.
const app = express();
const dataFile = __dirname + '/data.json';

// 👥 같은 와이파이의 다른 기기는 팀 보드만 볼 수 있게 (작성: Claude / AI: 생성)
//    → 개인 캘린더(index.html, data.json)와 교통 API는 이 컴퓨터에서만
function isLocal(request) {
  const ip = request.socket.remoteAddress;
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

const TEAM_PATHS = ['/team.html', '/team-data.js', '/team-sync', '/save-team', '/team-login', '/team-logout', '/team-setup', '/css/team.css', '/js/team.js', '/img/'];

app.use((request, response, next) => {
  if (isLocal(request)) return next();
  for (const path of TEAM_PATHS) {
    if (request.path.indexOf(path) === 0) return next();
  }
  if (request.path === '/' || request.path === '/index.html') return response.redirect('/team.html');
  response.status(403).send('👥 다른 기기에서는 팀 보드만 볼 수 있어요. <a href="/team.html">팀 보드로 가기</a>');
});

// 미들웨어를 설정합니다.
app.use(express.static(__dirname + '/public'));
app.use(express.urlencoded({ extended: false }));

// data.json 파일 읽기 (없거나 깨졌으면 null)
function readData() {
  try {
    const text = fs.readFileSync(dataFile, 'utf8');
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

// 저장된 데이터를 자바스크립트 파일 형태로 제공합니다.
// 웹페이지의 <script src="saved-data.js">가 savedData 변수를 만듭니다.
app.get('/saved-data.js', (request, response) => {
  const data = readData();
  response.type('application/javascript');
  response.send('const savedData = ' + JSON.stringify(data) + ';');
});

// 저장 : form으로 보낸 data 값을 파일에 씁니다.
// auto=1 이면 자동 저장 : 화면 이동 없이 숨은 iframe에 결과만 알려 준다 (작성: Claude / AI: 생성)
app.post('/save', (request, response) => {
  const auto = request.body.auto === '1';
  try {
    const data = JSON.parse(request.body.data);
    fs.writeFileSync(dataFile, JSON.stringify(data), 'utf8');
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

// 👥 팀 진행 보드 (team.html) : team.json에 저장 (작성: Claude / AI: 생성)
//  - 여러 명이 같이 쓰므로 version 번호로 덮어쓰기를 막는다
//    (내가 불러온 뒤 다른 사람이 먼저 저장했으면 저장하지 않고 최신 보드를 돌려준다)
const os = require('os');
const teamFile = __dirname + '/team.json';

// 🔒 관리자 로그인 (team-auth.js) : 저장은 관리자만
const teamAuth = require('./team-auth')(app, isLocal);

function readTeam() {
  try {
    return JSON.parse(fs.readFileSync(teamFile, 'utf8'));
  } catch (error) {
    return null; // 아직 저장한 적 없음 → 예시 보드
  }
}

// <script> 안에 넣어도 깨지지 않는 JSON
function safeJson(value) {
  return JSON.stringify(value).split('</').join('<\\/');
}

// 같은 와이파이에서 접속할 주소 (예: http://192.168.0.12:52273/team.html)
function shareUrls() {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const name in nets) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) urls.push('http://' + net.address + ':52273/team.html');
    }
  }
  return urls;
}

app.get('/team-data.js', (request, response) => {
  response.type('application/javascript');
  response.send('const savedTeam = ' + safeJson(readTeam()) + ';\n' +
    'const serverInfo = ' + safeJson({ local: isLocal(request), urls: shareUrls(), admin: teamAuth.isAdmin(request), adminSet: teamAuth.hasPassword() }) + ';');
});

// 최신 보드 가져오기 (10초마다 숨은 iframe으로)
app.get('/team-sync', (request, response) => {
  response.send('<script>parent.onTeamSynced(' + safeJson(readTeam()) + ');</script>');
});

app.post('/save-team', (request, response) => {
  if (!teamAuth.isAdmin(request)) {
    // 관리자가 아니면 저장하지 않는다 (화면에서 버튼을 숨겨도 서버에서 한 번 더 막기)
    response.send('<script>parent.onTeamDenied();</script>');
    return;
  }
  try {
    const team = JSON.parse(request.body.data);
    const current = readTeam();
    const currentVersion = current === null ? 0 : (current.version || 0);
    if ((team.version || 0) !== currentVersion) {
      // 다른 사람이 먼저 저장함 → 저장하지 않고 최신 보드를 보내 준다
      response.send('<script>parent.onTeamConflict(' + safeJson(current) + ');</script>');
      return;
    }
    team.version = currentVersion + 1;
    fs.writeFileSync(teamFile, JSON.stringify(team), 'utf8');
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
});
