// =============================================
// team-auth.js : 👥 팀 보드 관리자 로그인 (작성: Claude / AI: 생성)
//  - 관리자 비밀번호는 서버 컴퓨터에서만 처음 한 번 정할 수 있다
//  - 비밀번호는 그대로 저장하지 않고 scrypt 해시 + salt로 team-admin.json에 저장 (.gitignore)
//  - 로그인하면 HttpOnly 쿠키(teamSession)로 12시간 동안 관리자
//  - 비밀번호를 5번 틀리면 1분 동안 로그인 잠금 (기기별)
//  - 비밀번호를 잊으면 team-admin.json을 지우고 서버를 다시 켜면 다시 정할 수 있다
// server.js에서 const teamAuth = require('./team-auth')(app, isLocal); 으로 연결
// =============================================

const crypto = require('crypto');
const fs = require('fs');

const ADMIN_FILE = __dirname + '/team-admin.json';
const SESSION_HOURS = 12;
const MAX_FAILS = 5;
const LOCK_MS = 60 * 1000;

const sessions = {}; // 토큰 → 만료 시각(ms)
const fails = {};    // 기기(IP) → { count, until }

function readAdmin() {
  try {
    return JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8'));
  } catch (error) {
    return null;
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

// 길이가 같을 때만 비교 (시간 차이로 비밀번호를 알아내지 못하게)
function sameHash(a, b) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// 쿠키 문자열에서 teamSession 값 꺼내기
function sessionToken(request) {
  const cookie = request.headers.cookie || '';
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === 'teamSession') return part.slice(index + 1).trim();
  }
  return '';
}

function isAdmin(request) {
  const token = sessionToken(request);
  if (token === '' || !sessions[token]) return false;
  if (sessions[token] < Date.now()) {
    delete sessions[token];
    return false;
  }
  return true;
}

function hasPassword() {
  return readAdmin() !== null;
}

// 결과를 숨은 iframe으로 : parent.onAuthResult(성공?, 메시지)
function reply(response, ok, message) {
  response.type('html');
  response.send(`<script>parent.onAuthResult(${ok ? 'true' : 'false'}, ${JSON.stringify(message).split('</').join('<\\/')});</script>`);
}

function startSession(response) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions[token] = Date.now() + SESSION_HOURS * 3600 * 1000;
  response.setHeader('Set-Cookie', `teamSession=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_HOURS * 3600}`);
}

module.exports = function (app, isLocal) {
  // 처음 한 번 : 관리자 비밀번호 정하기 (서버 컴퓨터에서만)
  app.post('/team-setup', (request, response) => {
    if (!isLocal(request)) return reply(response, false, '관리자 비밀번호는 서버 컴퓨터에서만 정할 수 있어요.');
    if (hasPassword()) return reply(response, false, '이미 관리자 비밀번호가 있어요. 로그인하세요.');
    const password = String(request.body.password || '');
    if (password.length < 4 || password.length > 64) return reply(response, false, '비밀번호는 4~64글자로 정하세요.');
    const salt = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(ADMIN_FILE, JSON.stringify({ salt: salt, hash: hashPassword(password, salt) }), 'utf8');
    startSession(response);
    reply(response, true, '관리자 비밀번호를 정했어요. 지금 로그인된 상태예요.');
  });

  // 로그인
  app.post('/team-login', (request, response) => {
    const admin = readAdmin();
    if (admin === null) return reply(response, false, '아직 관리자 비밀번호가 없어요. 서버 컴퓨터에서 먼저 정하세요.');

    const who = request.socket.remoteAddress;
    const fail = fails[who];
    if (fail && fail.until > Date.now()) {
      const sec = ((fail.until - Date.now()) / 1000).toFixed(0);
      return reply(response, false, `비밀번호를 여러 번 틀려서 ${sec}초 동안 잠겼어요.`);
    }

    const password = String(request.body.password || '');
    if (sameHash(hashPassword(password, admin.salt), admin.hash)) {
      delete fails[who];
      startSession(response);
      return reply(response, true, '관리자로 로그인했어요.');
    }

    const count = (fail ? fail.count : 0) + 1;
    fails[who] = { count: count >= MAX_FAILS ? 0 : count, until: count >= MAX_FAILS ? Date.now() + LOCK_MS : 0 };
    reply(response, false, count >= MAX_FAILS ? '5번 틀려서 1분 동안 잠겼어요.' : `비밀번호가 틀렸어요. (${count}/${MAX_FAILS})`);
  });

  // 로그아웃
  app.post('/team-logout', (request, response) => {
    delete sessions[sessionToken(request)];
    response.setHeader('Set-Cookie', 'teamSession=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    reply(response, true, '로그아웃했어요.');
  });

  return { isAdmin: isAdmin, hasPassword: hasPassword };
};
