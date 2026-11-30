// =============================================
// auth.js : 👤 개인 계정 로그인 (작성: Claude / AI: 생성)
//  - 로그인해야 캘린더·팀 보드를 볼 수 있다 (로그인 화면 login.html만 예외)
//  - 계정은 users.json에 저장 : 비밀번호는 scrypt 해시 + salt (원래 글자는 저장하지 않음)
//  - 첫 계정(방장)은 그냥 가입, 그다음부터는 "팀 가입 코드"가 있어야 가입 가능
//  - 로그인하면 HttpOnly 쿠키(session)로 7일 동안 유지 (sessions.json에 저장 → 서버를 다시 켜도 유지)
//  - 비밀번호를 5번 틀리면 그 기기에서 1분 동안 잠금
// server.js에서 const auth = require('./auth')(app); 으로 연결 (static보다 먼저)
// =============================================

const crypto = require('crypto');
const fs = require('fs');

const USERS_FILE = __dirname + '/users.json';
const SESSIONS_FILE = __dirname + '/sessions.json';
const SESSION_DAYS = 7;
const MAX_FAILS = 5;
const LOCK_MS = 60 * 1000;

// 로그인 없이 열 수 있는 주소
const PUBLIC_PATHS = ['/login.html', '/login-info.js', '/css/login.css', '/js/login.js', '/img/', '/login', '/signup'];

const fails = {}; // 기기(IP) → { count, until }

// ---------- 파일 ----------

function readJson(file, empty) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return empty;
  }
}

function readUsers() {
  return readJson(USERS_FILE, { inviteCode: '', users: [] });
}

function writeUsers(store) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function readSessions() {
  return readJson(SESSIONS_FILE, {});
}

function writeSessions(sessions) {
  fs.writeFileSync(SESSIONS_FILE, JSON.stringify(sessions), 'utf8');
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

function newInviteCode() {
  return String(crypto.randomInt(100000, 1000000)); // 6자리 숫자
}

function sessionToken(request) {
  const cookie = request.headers.cookie || '';
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === 'session') return part.slice(index + 1).trim();
  }
  return '';
}

// 로그인한 사람 { id, name, owner } (없으면 null)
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
  for (const user of readUsers().users) {
    if (user.id === session.userId) return { id: user.id, name: user.name, owner: user.owner === true };
  }
  return null;
}

function startSession(response, userId) {
  const token = crypto.randomBytes(24).toString('hex');
  const sessions = readSessions();
  // 만료된 세션 정리
  for (const key in sessions) {
    if (sessions[key].expires < Date.now()) delete sessions[key];
  }
  sessions[token] = { userId: userId, expires: Date.now() + SESSION_DAYS * 86400000 };
  writeSessions(sessions);
  response.setHeader('Set-Cookie', `session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`);
}

// 로그인 화면으로 돌려보내며 메시지 전달 (?mode=signup&msg=...)
function backToLogin(response, mode, message) {
  response.redirect('/login.html?mode=' + mode + '&msg=' + encodeURIComponent(message));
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
  if (store.users.length > 0 && String(body.code || '').trim() !== store.inviteCode) {
    throw new Error('팀 가입 코드가 맞지 않아요. 팀원에게 물어보세요.');
  }
  return { id: id, name: name, password: password };
}

// ---------- 연결 ----------

module.exports = function (app) {
  // 로그인 검사 : 로그인 안 했으면 로그인 화면으로
  app.use((request, response, next) => {
    for (const path of PUBLIC_PATHS) {
      if (request.path.indexOf(path) === 0) return next();
    }
    if (currentUser(request) !== null) return next();
    // 웹페이지는 로그인 화면으로, 데이터 요청은 401
    if (request.path === '/' || request.path.slice(-5) === '.html') return response.redirect('/login.html');
    if (request.path === '/saved-data.js' || request.path === '/team-data.js') {
      response.type('application/javascript');
      return response.send("location.href = '/login.html';");
    }
    if (request.path === '/save-team' || request.path === '/save') {
      return response.send('<script>parent.location.href = "/login.html";</script>');
    }
    response.status(401).send('로그인이 필요해요. <a href="/login.html">로그인</a>');
  });

  // 회원가입
  app.post('/signup', (request, response) => {
    const store = readUsers();
    let input = null;
    try {
      input = checkSignup(request.body, store);
    } catch (error) {
      return backToLogin(response, 'signup', error.message);
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const first = store.users.length === 0;
    store.users.push({ id: input.id, name: input.name, salt: salt, hash: hashPassword(input.password, salt), owner: first, created: new Date().toISOString() });
    if (first || store.inviteCode === '') store.inviteCode = newInviteCode();
    writeUsers(store);

    // 첫 계정은 지금까지 쓰던 캘린더(data.json)를 그대로 이어받는다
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

  // 로그인
  app.post('/login', (request, response) => {
    const who = request.socket.remoteAddress;
    const fail = fails[who];
    if (fail && fail.until > Date.now()) {
      return backToLogin(response, 'login', `비밀번호를 여러 번 틀려서 ${((fail.until - Date.now()) / 1000).toFixed(0)}초 동안 잠겼어요.`);
    }
    const id = String(request.body.id || '').trim().toLowerCase();
    const password = String(request.body.password || '');
    for (const user of readUsers().users) {
      if (user.id.toLowerCase() === id && sameHash(hashPassword(password, user.salt), user.hash)) {
        delete fails[who];
        startSession(response, user.id);
        return response.redirect('/');
      }
    }
    const count = (fail ? fail.count : 0) + 1;
    fails[who] = { count: count >= MAX_FAILS ? 0 : count, until: count >= MAX_FAILS ? Date.now() + LOCK_MS : 0 };
    backToLogin(response, 'login', count >= MAX_FAILS ? '5번 틀려서 1분 동안 잠겼어요.' : `아이디 또는 비밀번호가 틀렸어요. (${count}/${MAX_FAILS})`);
  });

  // 로그아웃
  app.post('/logout', (request, response) => {
    const sessions = readSessions();
    delete sessions[sessionToken(request)];
    writeSessions(sessions);
    response.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    response.redirect('/login.html?mode=login&msg=' + encodeURIComponent('로그아웃했어요.'));
  });

  // 로그인 화면이 "첫 가입인지(가입 코드가 필요 없는지)" 알 수 있게
  app.get('/login-info.js', (request, response) => {
    response.type('application/javascript');
    response.send('const loginInfo = ' + JSON.stringify({ firstUser: readUsers().users.length === 0 }) + ';');
  });

  return {
    currentUser: currentUser,
    inviteCode: function () {
      return readUsers().inviteCode;
    },
    memberNames: function () {
      return readUsers().users.map((user) => user.name);
    }
  };
};
