// =============================================
// login.js : 👤 로그인 / 회원가입 화면 (작성: Claude / AI: 생성)
// ※ 교재 범위 문법만 사용
// =============================================

// 주소의 ?mode=signup&msg=... 읽기
function readQuery() {
  const result = {};
  const text = location.search.substring(1);
  if (text === '') return result;
  for (const part of text.split('&')) {
    const index = part.indexOf('=');
    if (index > 0) result[part.substring(0, index)] = decodeURIComponent(part.substring(index + 1).split('+').join(' '));
  }
  return result;
}

function showMode(mode) {
  document.getElementById('loginForm').style.display = mode === 'login' ? 'flex' : 'none';
  document.getElementById('signupForm').style.display = mode === 'signup' ? 'flex' : 'none';
  document.getElementById('tabLogin').className = mode === 'login' ? 'tab on' : 'tab';
  document.getElementById('tabSignup').className = mode === 'signup' ? 'tab on' : 'tab';
  document.getElementById(mode === 'login' ? 'loginId' : 'signupName').focus();
}

function showMessage(text, good) {
  const box = document.getElementById('message');
  box.textContent = text;
  box.className = good ? 'message good' : 'message';
  box.style.display = 'block';
}

// form을 보내기 직전 검사 (false면 보내지 않음, 교재 8장 throw)
function checkLogin() {
  if (document.getElementById('loginId').value.trim() === '' || document.getElementById('loginPassword').value === '') {
    showMessage('아이디와 비밀번호를 입력하세요.');
    return false;
  }
  return true;
}

function validateSignup() {
  const name = document.getElementById('signupName').value.trim();
  const id = document.getElementById('signupId').value.trim();
  const password = document.getElementById('signupPassword').value;
  const confirm = document.getElementById('signupConfirm').value;
  if (name === '') throw new Error('이름을 입력하세요.');
  if (id.length < 3) throw new Error('아이디는 3글자 이상이에요.');
  if (password.length < 4) throw new Error('비밀번호는 4글자 이상으로 정하세요.');
  if (password !== confirm) throw new Error('두 비밀번호가 달라요.');
  const first = typeof loginInfo !== 'undefined' && loginInfo.firstUser;
  if (!first && document.getElementById('signupCode').value.trim().length !== 6) {
    throw new Error('팀 가입 코드 6자리를 입력하세요.');
  }
}

function checkSignup() {
  try {
    validateSignup();
  } catch (error) {
    showMessage(error.message);
    return false;
  }
  return true;
}

window.onload = function () {
  const query = readQuery();
  const first = typeof loginInfo !== 'undefined' && loginInfo.firstUser;

  // 첫 계정이면 가입 코드가 필요 없다
  if (first) {
    document.getElementById('firstNote').style.display = 'block';
    document.getElementById('codeRow').style.display = 'none';
  }

  showMode(query.mode === 'signup' || (first && query.mode !== 'login') ? 'signup' : 'login');
  if (query.msg) showMessage(query.msg, query.msg.indexOf('로그아웃') >= 0);
};
