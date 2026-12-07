/* 화면 공통 도구 */
var V = {};

V.app = function () { return document.getElementById('app'); };
V.render = function (html, keepScroll) {
  V.app().innerHTML = html;
  if (!keepScroll) window.scrollTo(0, 0);
};
V.esc = function (s) {
  return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
};

V.stars = function () {
  var el = document.getElementById('stars'), h = '';
  for (var i = 0; i < 36; i++) h += '<i style="left:' + Math.random() * 100 + '%;top:' + Math.random() * 100 + '%;animation-delay:' + (Math.random() * 3).toFixed(1) + 's"></i>';
  el.innerHTML = h;
};

V.beep = function (kind) { Snd.sfx(kind); };
V.say = function (w) {
  try {
    if (!window.speechSynthesis) return;
    var u = new SpeechSynthesisUtterance(w);
    u.lang = 'en-US'; u.rate = 0.85;
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
  } catch (e) {}
};

V.toast = function (msg, ms) {
  var t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, ms || 2000);
};

/* 눌렀을 때 떠오르는 작은 글자 */
V.float = function (el, text, cls) {
  if (!el) return;
  var r = el.getBoundingClientRect(), f = document.createElement('div');
  f.className = 'float ' + (cls || ''); f.textContent = text;
  f.style.left = (r.left + r.width / 2) + 'px'; f.style.top = (r.top + window.scrollY + 10) + 'px';
  document.body.appendChild(f);
  setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 1100);
};

/* 안내 창 */
V.modal = function (html, onClose) {
  var m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = '<div class="card pop">' + html + '</div>';
  m.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-close]');
    if (b || ev.target === m) { document.body.removeChild(m); if (onClose) onClose(); }
  });
  document.body.appendChild(m);
  return m;
};

/* 캐릭터 */
V.avatar = function (cls) { return Art.avatar(S.s.eq, cls); };
V.bgCss = function () { var b = S.item(S.s.eq.bg); return b && b.css ? b.css : '#3b2d86'; };

/* 위쪽 줄: 뒤로 가기, 제목, 출석, 코인 */
V.top = function (back, title) {
  return '<div class="top">' +
    (back ? '<button class="iconbtn" data-act="' + back + '" aria-label="뒤로">←</button>' : '') +
    '<div class="grow"><span class="chip">' + (title || ('Lv.' + S.level())) + '</span></div>' +
    '<span class="chip">🔥 ' + S.s.streak + '일</span>' +
    '<span class="chip gold">🪙 ' + S.s.coins + '</span></div>';
};

V.starsRow = function (n, max) {
  var h = '';
  for (var i = 0; i < (max || 3); i++) h += '<span class="' + (i < n ? 'on' : 'off') + '">★</span>';
  return '<span class="strow">' + h + '</span>';
};

/* 비밀번호 입력창 (경고창 대신 화면 안에서 처리) */
V.pin = function (title, done) {
  var val = '';
  var m = document.createElement('div');
  m.className = 'modal';
  function draw() {
    var dots = '';
    for (var i = 0; i < 4; i++) dots += '<span class="' + (i < val.length ? 'on' : '') + '"></span>';
    var keys = '';
    [1, 2, 3, 4, 5, 6, 7, 8, 9, '취소', 0, '←'].forEach(function (k) { keys += '<button data-k="' + k + '">' + k + '</button>'; });
    m.innerHTML = '<div class="card"><h3>' + title + '</h3><div class="pin">' + dots + '</div><div class="keys">' + keys + '</div></div>';
  }
  m.addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var k = b.getAttribute('data-k');
    if (k === '취소') { document.body.removeChild(m); return; }
    if (k === '←') val = val.slice(0, -1); else if (val.length < 4) val += k;
    draw();
    if (val.length === 4) { var v = val; document.body.removeChild(m); done(v); }
  });
  draw();
  document.body.appendChild(m);
};
