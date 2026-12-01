// ⓘ 만든 사람 : 기능마다 누가 무엇을 했는지 (직접 / AI 참고 / AI 생성)
// 작성: AI 생성 (Claude) — 아래 CREDITS 배열의 내용은 팀이 직접 고쳐서 쓴다

// 팀원과 역할 (한 일이 생기면 role 을 고친다)
const TEAM = [
  { name: '곽동근', role: '팀장 · 기획 · API 키 발급 · 실제 데이터 테스트 · 서버·저장 담당' },
  { name: '김시환', role: '담당 예정' },
  { name: '박해성', role: '담당 예정' }
];

// 기능별 기록 : kind 는 '직접' / 'AI 참고' / 'AI 생성' 중 하나
const CREDITS = [
  { feature: '주제 선정 (다용도 캘린더)', kind: '직접', who: '곽동근',
    human: '후보 비교 후 최종 결정', ai: '주제 후보 추천 (질문만)' },
  { feature: '달력 · 일정 · 과제 · 지출 입력', kind: 'AI 생성', who: '곽동근',
    human: '교재 범위 제한 조건 제시, 기능 방향 결정, 결과 검토', ai: '화면과 코드 작성' },
  { feature: '습관 트래커 · 지출 예산', kind: 'AI 생성', who: '곽동근',
    human: '기능 요청, 결과 검토', ai: '코드 작성' },
  { feature: '참신한 기능 5개 (거꾸로 계획 · 바쁨 지도 · 지출 페이스 · 습관 잔디 · 지금 할 일)', kind: 'AI 생성', who: '곽동근',
    human: '"다른 캘린더와 확실한 차이" 요구, 결과 검토', ai: '아이디어 제안과 구현' },
  { feature: '🚆 기차 · 🚌 버스 실시간 정보', kind: 'AI 생성', who: '곽동근',
    human: '공공데이터포털 API 활용신청 · 키 발급, 실제 데이터로 확인', ai: 'API 연동 서버 코드, 화면' },
  { feature: '🧭 버스 길찾기', kind: 'AI 생성', who: '곽동근',
    human: '"네이버지도처럼" 기획, 버스노선 API 추가 신청', ai: '노선 비교 방법, 화면' },
  { feature: '🚪 출발 알림', kind: 'AI 생성', who: '곽동근',
    human: '기능 요청, 실제 버스 도착 정보로 확인', ai: '출발 시각 계산, 화면' },
  { feature: '🗓️ 주간 시간표 확대/축소 (핀치 · Ctrl+휠)', kind: 'AI 생성', who: '곽동근',
    human: '"애플 캘린더처럼" 기획, 직접 사용해 보고 확인', ai: '시간표 화면, 겹치는 일정 배치, 확대 코드' },
  { feature: '자동 저장', kind: 'AI 생성', who: '곽동근',
    human: '기능 요청', ai: '숨은 form · iframe 저장 방식' },
  { feature: '👥 팀 진행 보드', kind: 'AI 생성', who: '곽동근',
    human: 'monday.com 화면을 참고해 기획', ai: '표 · 인원별 · 캘린더 보기' },
  { feature: '👤 로그인 · 팀 코드로 참가', kind: 'AI 생성', who: '곽동근',
    human: '"각자 로그인", "팀즈처럼 가입 후 코드" 기획, 직접 테스트', ai: '계정 · 세션 · 팀 기능, 테스트' },
  { feature: '로고', kind: 'AI 생성', who: '곽동근',
    human: '시안 2번 반려, 방향 제시', ai: '로고 제작' }
];

// 구분 → 배지 모양
function creditBadge(kind) {
  let cls = 'made-ai';
  if (kind === '직접') cls = 'made-self';
  else if (kind === 'AI 참고') cls = 'made-ref';
  return `<span class="made-badge ${cls}">${kind}</span>`;
}

// 구분별 개수 세기
function countCredits(kind) {
  return CREDITS.filter((c) => c.kind === kind).length;
}

function openCredits() {
  let html = '<h3>ⓘ 만든 사람</h3>';
  html += '<p class="sub">기능마다 사람이 한 일과 AI가 한 일을 나눠서 적었습니다. 자세한 기록은 docs/AI_USAGE.md</p>';

  html += '<div class="credit-sum">';
  html += creditBadge('직접') + ' ' + countCredits('직접') + '개 &nbsp; ';
  html += creditBadge('AI 참고') + ' ' + countCredits('AI 참고') + '개 &nbsp; ';
  html += creditBadge('AI 생성') + ' ' + countCredits('AI 생성') + '개';
  html += '</div>';

  html += '<h4>팀원</h4><ul class="credit-team">';
  TEAM.forEach((t) => {
    html += `<li><b>${t.name}</b> — ${t.role}</li>`;
  });
  html += '</ul>';

  html += '<h4>기능별</h4><table class="credit-table">';
  html += '<tr><th>기능</th><th>구분</th><th>사람이 한 일</th><th>AI가 한 일</th><th>담당</th></tr>';
  CREDITS.forEach((c) => {
    html += `<tr><td>${c.feature}</td><td>${creditBadge(c.kind)}</td><td>${c.human}</td><td>${c.ai}</td><td>${c.who}</td></tr>`;
  });
  html += '</table>';
  html += '<div class="modal-actions"><button class="primary" onclick="closeCredits()">닫기</button></div>';

  document.getElementById('creditsBox').innerHTML = html;
  document.getElementById('creditsModal').style.display = 'flex';
}

function closeCredits() {
  document.getElementById('creditsModal').style.display = 'none';
}
