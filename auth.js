// =============================================
// auth.js : 👤 계정 · 👥 팀 (작성: Claude / AI: 생성)
//  - 로그인해야 캘린더·팀 보드를 볼 수 있다 (로그인 화면 login.html만 예외)
//  - 회원가입은 누구나 (코드 없이), 가입하면 내 캘린더로
//  - 팀은 마이크로소프트 팀즈처럼 : 로그인한 뒤 "팀 코드로 참가" 또는 "새 팀 만들기"
//    팀마다 보드가 따로 있고(team_팀id.json), 여러 팀에 들어갈 수 있다
//  - 계정·팀은 users.json : 비밀번호는 scrypt 해시 + salt (원래 글자는 저장하지 않음)
//  - 로그인하면 HttpOnly 쿠키(session)로 7일 유지 (sessions.json → 서버를 다시 켜도 유지)
//  - 비밀번호를 5번 틀리면 1분 잠금(기기별), 팀 코드를 5번 틀리면 1분 잠금(사람별)
// server.js에서 const auth = require('./auth')(app); 으로 연결 (static보다 먼저)
// =============================================

const crypto = require('crypto');
const fs = require('fs');

const USERS_FILE = __dirname + '/users.json';
const SESSIONS_FILE = __dirname + '/sessions.json';
const SESSION_DAYS = 7;
const MAX_FAILS = 5;
const LOCK_MS = 60 * 1000;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0 O 1 I 는 뺐다

// 로그인 없이 열 수 있는 주소
const PUBLIC_PATHS = ['/login.html', '/login-info.js', '/css/login.css', '/js/login.js', '/img/', '/login', '/signup'];

const loginFails = {}; // 기기(IP) → { count, until }
const codeFails = {};  // 사람(id) → { count, until }

// ---------- 파일 ----------

function readJson(file, empty) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return empty;
  }
}

function readStore() {
  const store = readJson(USERS_FILE, { users: [], teams: [] });
  if (!store.teams) store.teams = [];
  migrateLegacyTeam(store);
  return store;
}

function writeStore(store) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function readSessions() {
  return readJson(SESSIONS_FILE, {});
}

function writeSessions(sessions) {
  fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions), 'utf8');
}

function teamFileOf(teamId) {
  return __dirname + '/team_' + teamId + '.json';
}

// 예전 방식(팀 보드 하나 team.json)을 쓰던 경우 : 계정이 생기면 "우리 팀"으로 옮긴다 (한 번만)
function migrateLegacyTeam(store) {
  if (store.migrated || store.users.length === 0) return;
  store.migrated = true;
  delete store.inviteCode; // 예전 "가입 코드"는 이제 안 씀
  if (fs.existsSync(__dirname + '/team.json')) {
    const team = makeTeam(store, '우리 팀', store.users[0].id);
    for (const user of store.users) {
      if (team.members.indexOf(user.id) < 0) team.members.push(user.id);
    }
    fs.copyFileSync(__dirname + '/team.json', teamFileOf(team.id));
  }
  writeStore(store);
}

// ---------- 비밀번호 · 세션 ----------

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

function sameHash(a, b) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function sessionToken(request) {
  const cookie = request.headers.cookie || '';
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === 'session') return part.slice(index + 1).trim();
  }
  return '';
}

function findUser(store, id) {
  for (const user of store.users) {
    if (user.id === id) return user;
  }
  return null;
}

// 로그인한 사람 { id, name } (없으면 null)
function currentUser(request) {
  const token = sessionToken(request);
  if (token === '') return null;
  const sessions = readSessions();
  const session = sessions[token];
  if (!session) return null;
  if (session.expires < Date.now()) {
    delete sessions[token];
    writeSessions(sessions);
    return null;
  }
  const user = findUser(readStore(), session.userId);
  return user === null ? null : { id: user.id, name: user.name };
}

function startSession(response, userId) {
  const token = crypto.randomBytes(24).toString('hex');
  const sessions = readSessions();
  for (const key in sessions) {
    if (sessions[key].expires < Date.now()) delete sessions[key];
  }
  sessions[token] = { userId: userId, expires: Date.now() + SESSION_DAYS * 86400000 };
  writeSessions(sessions);
  response.setHeader('Set-Cookie', `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`);
}

function goWithMessage(response, page, message) {
  response.redirect(page + (page.indexOf('?') >= 0 ? '&' : '?') + 'msg=' + encodeURIComponent(message));
}

// ---------- 팀 ----------

function newTeamCode(store) {
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i++) code += CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)];
  } while (store.teams.some((team) => team.code === code));
  return code;
}

function makeTeam(store, name, ownerId) {
  const team = { id: crypto.randomBytes(4).toString('hex'), name: name, code: newTeamCode(store), ownerId: ownerId, members: [ownerId], created: new Date().toISOString() };
  store.teams.push(team);
  return team;
}

function teamsOf(store, userId) {
  return store.teams.filter((team) => team.members.indexOf(userId) >= 0);
}

// 지금 보고 있는 팀 (고른 팀이 없거나 나간 팀이면 첫 번째 팀, 팀이 없으면 null)
function currentTeam(request) {
  const user = currentUser(request);
  if (user === null) return null;
  const store = readStore();
  const mine = teamsOf(store, user.id);
  if (mine.length === 0) return null;
  const saved = findUser(store, user.id).currentTeam;
  for (const team of mine) {
    if (team.id === saved) return team;
  }
  return mine[0];
}

function isMember(userId, teamId) {
  for (const team of readStore().teams) {
    if (team.id === teamId) return team.members.indexOf(userId) >= 0;
  }
  return false;
}

// 화면에 보낼 팀 정보 (코드는 팀원에게만 보인다 : 팀원만 이 정보를 받음)
function teamInfo(team, userId) {
  if (team === null) return null;
  const store = readStore();
  return {
    id: team.id,
    name: team.name,
    code: team.code,
    isOwner: team.ownerId === userId,
    // 팀 보드의 사람은 이 계정 목록과 자동으로 연결된다 (가입할 때 쓴 이름)
    members: team.members.map((id) => {
      const user = findUser(store, id);
      return { id: id, name: user === null ? id : user.name };
    })
  };
}

function setCurrentTeam(store, userId, teamId) {
  const user = findUser(store, userId);
  if (user !== null) user.currentTeam = teamId;
}

// ---------- 입력 검사 ----------

function checkSignup(body, store) {
  const id = String(body.id || '').trim();
  const name = String(body.name || '').trim();
  const password = String(body.password || '');
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(id)) throw new Error('아이디는 영문·숫자·_ 3~20글자로 만들어 주세요.');
  if (name.length < 1 || name.length > 10) throw new Error('이름은 1~10글자로 입력하세요.');
  if (password.length < 4 || password.length > 64) throw new Error('비밀번호는 4~64글자로 정하세요.');
  if (password !== String(body.confirm || '')) throw new Error('두 비밀번호가 달라요.');
  for (const user of store.users) {
    if (user.id.toLowerCase() === id.toLowerCase()) throw new Error('이미 있는 아이디예요.');
  }
  return { id: id, name: name, password: password };
}

function locked(table, key) {
  const fail = table[key];
  return fail && fail.until > Date.now() ? ((fail.until - Date.now()) / 1000).toFixed(0) : '';
}

// 틀린 횟수 세기 : 5번째면 잠그고 메시지 돌려주기
function countFail(table, key, label) {
  const fail = table[key];
  const count = (fail ? fail.count : 0) + 1;
  table[key] = { count: count >= MAX_FAILS ? 0 : count, until: count >= MAX_FAILS ? Date.now() + LOCK_MS : 0 };
  return count >= MAX_FAILS ? '5번 틀려서 1분 동안 잠겼어요.' : `${label} (${count}/${MAX_FAILS})`;
}

// ---------- 연결 ----------

module.exports = function (app) {
  // 로그인 검사 : 로그인 안 했으면 로그인 화면으로
  app.use((request, response, next) => {
    for (const path of PUBLIC_PATHS) {
      if (request.path.indexOf(path) === 0) return next();
    }
    if (currentUser(request) !== null) return next();
    if (request.path === '/' || request.path.slice(-5) === '.html') return response.redirect('/login.html');
    if (request.path === '/saved-data.js' || request.path === '/team-data.js') {
      response.type('application/javascript');
      return response.send("location.href = '/login.html';");
    }
    if (request.method === 'POST' || request.path === '/team-sync') {
      return response.send('<script>(parent || window).location.href = "/login.html";</script>');
    }
    response.status(401).send('로그인이 필요해요. <a href="/login.html">로그인</a>');
  });

  // 👤 회원가입 (코드 없이 누구나)
  app.post('/signup', (request, response) => {
    const store = readStore();
    let input = null;
    try {
      input = checkSignup(request.body, store);
    } catch (error) {
      return goWithMessage(response, '/login.html?mode=signup', error.message);
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const first = store.users.length === 0;
    store.users.push({ id: input.id, name: input.name, salt: salt, hash: hashPassword(input.password, salt), currentTeam: '', created: new Date().toISOString() });
    writeStore(store);
    readStore(); // 첫 계정이면 예전 team.json을 "우리 팀"으로 옮긴다

    // 첫 계정은 지금까지 쓰던 캘린더(data.json)를 이어받는다
    if (first) {
      try {
        fs.copyFileSync(__dirname + '/data.json', __dirname + '/data_' + input.id + '.json');
      } catch (error) {
        // data.json이 없으면 빈 캘린더로 시작
      }
    }
    startSession(response, input.id);
    response.redirect('/?welcome=1');
  });

  // 👤 로그인
  app.post('/login', (request, response) => {
    const who = request.socket.remoteAddress;
    const wait = locked(loginFails, who);
    if (wait !== '') return goWithMessage(response, '/login.html?mode=login', `비밀번호를 여러 번 틀려서 ${wait}초 동안 잠겼어요.`);
    const id = String(request.body.id || '').trim().toLowerCase();
    const password = String(request.body.password || '');
    for (const user of readStore().users) {
      if (user.id.toLowerCase() === id && sameHash(hashPassword(password, user.salt), user.hash)) {
        delete loginFails[who];
        startSession(response, user.id);
        return response.redirect('/');
      }
    }
    goWithMessage(response, '/login.html?mode=login', countFail(loginFails, who, '아이디 또는 비밀번호가 틀렸어요.'));
  });

  // 👤 로그아웃
  app.post('/logout', (request, response) => {
    const sessions = readSessions();
    delete sessions[sessionToken(request)];
    writeSessions(sessions);
    response.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    goWithMessage(response, '/login.html?mode=login', '로그아웃했어요.');
  });

  // 로그인 화면이 "첫 가입인지" 알 수 있게
  app.get('/login-info.js', (request, response) => {
    response.type('application/javascript');
    response.send('const loginInfo = ' + JSON.stringify({ firstUser: readStore().users.length === 0 }) + ';');
  });

  // 👥 팀 코드로 참가
  app.post('/team/join', (request, response) => {
    const user = currentUser(request);
    const wait = locked(codeFails, user.id);
    if (wait !== '') return goWithMessage(response, '/team.html', `팀 코드를 여러 번 틀려서 ${wait}초 동안 잠겼어요.`);
    const code = String(request.body.code || '').trim().toUpperCase();
    const store = readStore();
    for (const team of store.teams) {
      if (team.code === code) {
        delete codeFails[user.id];
        if (team.members.indexOf(user.id) < 0) team.members.push(user.id);
        setCurrentTeam(store, user.id, team.id);
        writeStore(store);
        return goWithMessage(response, '/team.html', `🎉 "${team.name}" 팀에 참가했어요!`);
      }
    }
    goWithMessage(response, '/team.html', countFail(codeFails, user.id, '팀 코드가 맞지 않아요. 팀원에게 다시 확인하세요.'));
  });

  // 👥 새 팀 만들기
  app.post('/team/create', (request, response) => {
    const user = currentUser(request);
    const name = String(request.body.name || '').trim();
    if (name.length < 1 || name.length > 20) return goWithMessage(response, '/team.html', '팀 이름은 1~20글자로 정하세요.');
    const store = readStore();
    if (teamsOf(store, user.id).length >= 10) return goWithMessage(response, '/team.html', '팀은 10개까지만 들어갈 수 있어요.');
    const team = makeTeam(store, name, user.id);
    setCurrentTeam(store, user.id, team.id);
    writeStore(store);
    goWithMessage(response, '/team.html', `🎉 "${name}" 팀을 만들었어요! 팀 코드 ${team.code}를 팀원에게 알려 주세요.`);
  });

  // 👥 다른 팀 보기
  app.post('/team/switch', (request, response) => {
    const user = currentUser(request);
    const teamId = String(request.body.teamId || '');
    if (!isMember(user.id, teamId)) return goWithMessage(response, '/team.html', '들어가 있지 않은 팀이에요.');
    const store = readStore();
    setCurrentTeam(store, user.id, teamId);
    writeStore(store);
    response.redirect('/team.html');
  });

  // 👥 팀 나가기 (방장이 나가면 다음 사람이 방장, 아무도 없으면 팀 삭제)
  app.post('/team/leave', (request, response) => {
    const user = currentUser(request);
    const teamId = String(request.body.teamId || '');
    const store = readStore();
    for (const team of store.teams) {
      if (team.id !== teamId || team.members.indexOf(user.id) < 0) continue;
      team.members = team.members.filter((id) => id !== user.id);
      if (team.ownerId === user.id && team.members.length > 0) team.ownerId = team.members[0];
      if (team.members.length === 0) store.teams = store.teams.filter((t) => t.id !== teamId);
      writeStore(store);
      return goWithMessage(response, '/team.html', `"${team.name}" 팀에서 나왔어요.`);
    }
    goWithMessage(response, '/team.html', '팀을 찾지 못했어요.');
  });

  return {
    currentUser: currentUser,
    currentTeam: currentTeam,
    isMember: isMember,
    teamFileOf: teamFileOf,
    teamInfo: function (request) {
      const user = currentUser(request);
      return teamInfo(currentTeam(request), user.id);
    },
    myTeams: function (request) {
      const user = currentUser(request);
      return teamsOf(readStore(), user.id).map((team) => ({ id: team.id, name: team.name }));
    }
  };
};
