/* 가족 동기화: 따님 폰 ⇄ 서버 ⇄ 보호자(아빠) 폰
   - 따님 폰: 기록을 서버에 올리고(save, photo), 아빠 도장(stamp)을 받아 와요
   - 보호자 폰: 기록을 읽고, 보호자 비밀번호로 도장을 찍어요
   - 가족 코드를 알아야만 읽고 쓸 수 있어요 (config.js가 비어 있으면 이 기능은 꺼져요) */
var Sync = { KEY: 'starlight-sync', st: null, remote: null, remoteTs: '', stamps: {}, lastOk: 0, err: '', dirty: false, timer: null, busy: false, page: 'home', loading: false, pending: null };

Sync.cfg = function () { return window.SYNC_CFG || {}; };
Sync.avail = function () { var c = Sync.cfg(); return !!(c.url && c.key); };
Sync.load = function () { try { Sync.st = JSON.parse(localStorage.getItem(Sync.KEY) || 'null'); } catch (e) { Sync.st = null; } };
Sync.store = function () { try { if (Sync.st) localStorage.setItem(Sync.KEY, JSON.stringify(Sync.st)); else localStorage.removeItem(Sync.KEY); } catch (e) {} };
Sync.isDad = function () { return !!(Sync.st && Sync.st.role === 'dad'); };
Sync.isKid = function () { return !!(Sync.st && Sync.st.role === 'kid'); };
Sync.on = function () { return Sync.avail() && !!Sync.st; };

Sync.rpc = function (fn, args) {
  var c = Sync.cfg();
  return fetch(c.url.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: c.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {})
  }).then(function (r) {
    return r.text().then(function (t) {
      if (!r.ok) throw new Error(t || String(r.status));
      return t ? JSON.parse(t) : null;
    });
  });
};

Sync.norm = function (c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); };
Sync.fmtCode = function (c) { return c.replace(/(.{4})(?=.)/g, '$1-'); };
Sync.newCode = function () {
  var al = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', out = '', a = new Uint8Array(12);
  (window.crypto || window.msCrypto).getRandomValues(a);
  for (var i = 0; i < 12; i++) out += al.charAt(a[i] % al.length);
  return out;
};
Sync.when = function (iso) {
  var d = new Date(iso); if (isNaN(d.getTime())) return '';
  return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
};
Sync.netMsg = function () { return '인터넷 연결을 확인해 주세요'; };

/* ---------- 따님 폰: 올리기 ---------- */
S.saveRaw = S.save;
S.save = function () { if (Sync.isDad()) return; S.saveRaw(); Sync.mark(); };

Sync.mark = function () {
  if (!Sync.isKid() || !Sync.avail()) return;
  Sync.dirty = true;
  if (!Sync.timer) Sync.timer = setTimeout(Sync.flush, 5000);
};
Sync.payload = function () {
  var p = JSON.parse(JSON.stringify(S.s));
  p.pin = ''; p.pendPhoto = []; p.sentAt = Date.now();
  return p;
};
Sync.flush = function () {
  Sync.timer = null;
  if (!Sync.isKid() || !Sync.avail()) return;
  if (Sync.busy) { Sync.timer = setTimeout(Sync.flush, 3000); return; }
  var pend = (S.s.pendPhoto || []).slice();
  if (!Sync.dirty && !pend.length) return;
  Sync.busy = true; Sync.dirty = false;
  var code = Sync.st.code, chain = Promise.resolve();
  pend.forEach(function (id) {
    chain = chain.then(function () {
      return new Promise(function (res) { Photo.get(id, res); }).then(function (d) {
        if (!d) return null;
        return Sync.rpc('sq_put', { p_code: code, p_k: 'photo:' + id, p_v: { d: d } });
      }).then(function () {
        S.s.pendPhoto = (S.s.pendPhoto || []).filter(function (x) { return x !== id; });
        S.saveRaw();
      });
    });
  });
  chain.then(function () {
    return Sync.rpc('sq_put', { p_code: code, p_k: 'save', p_v: Sync.payload() });
  }).then(function () {
    Sync.lastOk = Date.now(); Sync.err = '';
  }).catch(function (e) {
    Sync.dirty = true; Sync.err = String(e && e.message || e);
    if (!Sync.timer) Sync.timer = setTimeout(Sync.flush, 30000);
  }).then(function () { Sync.busy = false; });
};

/* ---------- 따님 폰: 아빠 도장 받아 오기 ---------- */
Sync.pullStamps = function () {
  if (!Sync.isKid() || !Sync.avail()) return;
  Sync.rpc('sq_list', { p_code: Sync.st.code, p_prefix: 'stamp:' }).then(function (list) {
    var got = 0;
    (list || []).forEach(function (x) {
      var id = String(x.k || '').slice(6), e = A.entry(id), v = x.v || {};
      if (e && e.status !== 'ok') {
        var c = Math.max(0, Math.min(100, +v.coins || 0));
        e.status = 'ok'; e.coins = c; e.msg = String(v.msg || '').slice(0, 60); e.seen = false;
        S.addCoins(c); got++;
      }
    });
    Sync.lastOk = Date.now(); Sync.err = '';
    if (got) {
      R.check(); S.save();
      if (!A.B) { if (document.querySelector('#app [data-act="map"]')) A.home(); else A.checkStamp(); }
    }
  }).catch(function (e) { Sync.err = String(e && e.message || e); });
};

/* ---------- 보호자 폰: 읽기와 도장 ---------- */
Sync.dadPull = function (cb) {
  if (!Sync.isDad() || !Sync.avail()) return;
  Sync.loading = true;
  Promise.all([
    Sync.rpc('sq_get', { p_code: Sync.st.code, p_k: 'save' }),
    Sync.rpc('sq_list', { p_code: Sync.st.code, p_prefix: 'stamp:' })
  ]).then(function (r) {
    Sync.remote = r[0] ? r[0].v : null; Sync.remoteTs = r[0] ? r[0].ts : '';
    Sync.stamps = {};
    (r[1] || []).forEach(function (x) { Sync.stamps[String(x.k).slice(6)] = x.v || {}; });
    Sync.lastOk = Date.now(); Sync.err = '';
  }).catch(function (e) { Sync.err = String(e && e.message || e); })
    .then(function () { Sync.loading = false; if (cb) cb(); });
};
Sync.news = function () {
  var r = Sync.remote; if (!r) return [];
  return (r.news || []).map(function (e) {
    var st = Sync.stamps[e.id], x = {};
    for (var k in e) x[k] = e[k];
    if (st) { x.status = 'ok'; x.coins = st.coins; x.msg = st.msg; }
    return x;
  });
};
Sync.calc = function (s) {
  var tr = 0, tw = 0, bySub = {}, topics = [];
  Object.keys(s.stats || {}).forEach(function (k) {
    var x = s.stats[k]; tr += x.r; tw += x.w;
    var b = bySub[x.sub] = bySub[x.sub] || { r: 0, w: 0 };
    b.r += x.r; b.w += x.w;
    if (x.r + x.w >= 3) topics.push({ t: x.topic, sub: x.sub, rate: x.r / (x.r + x.w), n: x.r + x.w });
  });
  topics.sort(function (a, b) { return a.rate - b.rate; });
  return { tr: tr, tw: tw, bySub: bySub, topics: topics };
};

A.dadTop = function (back, title) {
  return '<div class="top">' + (back ? '<button class="iconbtn" data-act="' + back + '" aria-label="뒤로">←</button>' : '') +
    '<div class="grow"><span class="chip">' + title + '</span></div>' +
    '<button class="iconbtn" data-act="dadrefresh" aria-label="새로고침">🔄</button></div>';
};
A.dadStatus = function () {
  if (Sync.loading && !Sync.remote) return '불러오는 중…';
  if (Sync.err && !Sync.remote) return Sync.netMsg();
  var t = Sync.remoteTs ? '따님 기록 ' + Sync.when(Sync.remoteTs) + ' 업데이트' : '아직 올라온 기록이 없어요';
  return t + (Sync.err ? ' · (새로고침 실패)' : '');
};
A.dadHome = function () {
  Sync.page = 'home';
  var r = Sync.remote, body = '';
  if (!r) {
    body = '<div class="card"><h3>따님 기록</h3><div class="hint">' + A.dadStatus() + '</div>' +
      '<div class="hint" style="margin-top:8px">따님 폰에서 가족 코드를 입력하고 문제를 풀면 여기에 나타나요.</div></div>';
  } else {
    var c = Sync.calc(r), total = c.tr + c.tw, today = S.today(), wk = S.weekKey();
    var day = (r.day && r.day.date === today) ? r.day : { math: 0, lang: 0, read: 0 };
    var wkd = (r.week && r.week.key === wk) ? r.week : { solved: 0, reads: 0 };
    var weak = c.topics.slice(0, 3).map(function (t) {
      return '<div class="li">' + V.esc(t.t) + ' <span class="hint">(' + A.subName(t.sub) + ')</span><div class="meta">정답률 ' + Math.round(t.rate * 100) + '% · ' + t.n + '문제</div></div>';
    }).join('') || '<div class="hint">문제를 더 풀면 약한 단원이 나와요. (단원별 3문제 이상)</div>';
    var bars = ['math', 'korean', 'english', 'know', 'reading'].map(function (k) {
      var b = c.bySub[k]; if (!b) return '';
      var p = Math.round(b.r / (b.r + b.w) * 100);
      return '<div class="li">' + A.subName(k) + ' ' + p + '%<div class="tbar"><div style="width:' + p + '%"></div></div><div class="meta">' + (b.r + b.w) + '문제</div></div>';
    }).join('') || '<div class="hint">아직 푼 문제가 없어요.</div>';
    var reads = (r.reads || []).slice(0, 5).map(function (x) {
      return '<div class="li">' + V.esc(x.title) + '<div class="meta">' + x.date + (x.pages ? ' · ' + x.pages + '쪽' : '') + (x.memo ? ' · ' + V.esc(x.memo) : '') + '</div></div>';
    }).join('') || '<div class="hint">아직 독서 기록이 없어요.</div>';
    var pages = (r.reads || []).reduce(function (a, x) { return a + (x.pages || 0); }, 0);
    var news = Sync.news(), wait = news.filter(function (e) { return e.status !== 'ok'; }).length;
    body =
      '<div class="card"><h3>' + V.esc(r.name || '따님') + ' 현황</h3><div class="hint">' + A.dadStatus() + '</div><div style="height:8px"></div>' +
      '<div class="li">오늘: 수학 ' + (day.math || 0) + ' · 국어/영어 ' + (day.lang || 0) + ' · 독서 ' + (day.read || 0) + '번</div>' +
      '<div class="li">이번 주: ' + (wkd.solved || 0) + '문제 (목표 50) · 독서 ' + (wkd.reads || 0) + '번 (목표 3)</div>' +
      '<div class="li">연속 출석 ' + (r.streak || 0) + '일 · 레벨 ' + (Math.floor((r.xp || 0) / 100) + 1) + ' · 🪙 ' + (r.coins || 0) + '</div></div>' +
      '<div class="card"><h3>📰 신문 요약</h3><div class="hint">' + (wait ? '확인을 기다리는 요약 <b>' + wait + '개</b>' : '기다리는 요약이 없어요') + '</div><div style="height:8px"></div><button class="btn ' + (wait ? 'mint' : 'alt') + '" data-act="dadnews">신문 요약 보기</button></div>' +
      '<div class="card"><h3>전체</h3><div class="li">푼 문제 ' + total + '개 · 정답률 ' + (total ? Math.round(c.tr / total * 100) : 0) + '%</div>' +
      '<div class="li">독서 ' + (r.reads || []).length + '권 · 읽은 쪽수 ' + pages + '쪽</div>' +
      '<div class="li">복습할 오답 ' + (r.wrong || []).length + '개</div></div>' +
      '<div class="card list"><h3>과목별 정답률</h3>' + bars + '</div>' +
      '<div class="card list"><h3>더 연습하면 좋은 단원</h3>' + weak + '</div>' +
      '<div class="card list"><h3>최근 독서 기록</h3>' + reads + '</div>';
  }
  V.render(
    A.dadTop('', '👨‍👧 보호자 폰') + body +
    '<div class="card"><h3>가족 코드</h3><div class="bigcode">' + Sync.fmtCode(Sync.st.code) + '</div>' +
    '<div class="hint">따님 폰에 이 코드를 입력하면 연결돼요.</div><div style="height:8px"></div>' +
    '<button class="btn alt" data-act="synccopy">코드 보내기</button><div style="height:10px"></div>' +
    '<button class="btn ghost" data-act="syncoff">이 폰 연결 끊기</button></div>'
  );
};
A.dadNews = function () {
  Sync.page = 'news';
  var l = Sync.news();
  var rows = l.slice(0, 40).map(function (e) {
    return '<button class="li newsrow" data-act="dadnview:' + e.id + '"><b>' + V.esc(e.title) + '</b> ' + A.badge(e) + '<div class="meta">' + e.date + (e.hasPhoto ? ' · 사진 있음' : '') + '</div></button>';
  }).join('') || '<div class="hint">아직 신문 요약이 없어요.</div>';
  V.render(A.dadTop('dadhome', '신문 요약') + '<div class="card list"><h3>따님의 요약</h3>' + rows + '</div>');
};
A.dadNView = function (id) {
  Sync.page = 'view:' + id;
  var e = null, l = Sync.news();
  for (var i = 0; i < l.length; i++) if (l[i].id === id) e = l[i];
  if (!e) return A.dadNews();
  var done = e.status === 'ok';
  var chips = [10, 20, 30, 50].map(function (c) { return '<button class="chipbtn ' + (A.coinSel === c ? 'on' : '') + '" data-act="dadcoin:' + c + ':' + id + '">🪙 ' + c + '</button>'; }).join('');
  V.render(
    A.dadTop('dadnews', '요약 확인') +
    '<div class="card"><h3>' + V.esc(e.title) + '</h3><div class="meta">' + e.date + '</div>' + A.badge(e) +
    '<div class="list">' + A.w6html(e) + '</div><div id="pimg" class="nimg"></div></div>' +
    (done ? '<div class="card"><div class="stamp">도장 완료 <b>+' + e.coins + '🪙</b>' + (e.msg ? '<div class="msg">“' + V.esc(e.msg) + '”</div>' : '') + '</div></div>' :
      '<div class="card"><h3>아빠 도장</h3><input id="pm" class="field" maxlength="60" placeholder="칭찬 한마디 (선택)"><div class="chips">' + chips + '</div><div style="height:10px"></div><button class="btn mint" data-act="dadstamp:' + id + '">도장 찍기</button></div>')
  );
  if (e.hasPhoto) Photo.get(id, function (d) {
    var box = document.getElementById('pimg'); if (!box) return;
    box.innerHTML = d ? '<img alt="손글씨 요약 사진" src="' + d + '">' : '<div class="hint">사진이 아직 올라오지 않았어요. 잠시 뒤 새로고침해 보세요.</div>';
  });
};
Sync.doStamp = function (id) {
  var btn = document.querySelector('[data-act="dadstamp:' + id + '"]');
  if (btn) { if (btn.disabled) return; btn.disabled = true; }
  var m = document.getElementById('pm'), msg = m ? m.value.trim() : '', coins = A.coinSel;
  Sync.rpc('sq_stamp', { p_code: Sync.st.code, p_dadkey: Sync.st.dk, p_id: id, p_v: { coins: coins, msg: msg, at: Date.now() } }).then(function () {
    Sync.stamps[id] = { coins: coins, msg: msg };
    V.toast('도장을 찍었어요! 따님 폰에 곧 도착해요'); V.beep('win');
    A.dadNView(id);
  }).catch(function () {
    if (btn) btn.disabled = false;
    V.toast(Sync.netMsg(), 2800);
  });
};

/* ---------- 연결하기 화면 ---------- */
A.syncMenu = function () {
  var off = !Sync.avail();
  V.render(
    '<div class="top"><button class="iconbtn" data-act="syncback" aria-label="뒤로">←</button><div class="grow"><span class="chip">가족 연결</span></div></div>' +
    (off ? '<div class="card"><h3>준비 중이에요</h3><div class="hint">서버 설정이 아직 들어 있지 않아요.</div></div>' :
      '<div class="card"><h3>👨 보호자(아빠) 폰이에요</h3><div class="hint">아이 기록을 보고 도장을 찍는 폰이에요. 처음이면 새 가족을 만들어요.</div><div style="height:10px"></div>' +
      '<button class="btn alt" data-act="dadsetup">보호자 폰으로 설정</button></div>' +
      '<div class="card"><h3>🧒 아이 폰이에요</h3><div class="hint">아빠 폰에서 받은 가족 코드를 입력해요.</div><div style="height:10px"></div>' +
      '<button class="btn" data-act="kidsetup">가족 코드 입력</button></div>')
  );
};
A.dadSetup = function () {
  V.render(
    '<div class="top"><button class="iconbtn" data-act="syncmenu" aria-label="뒤로">←</button><div class="grow"><span class="chip">보호자 폰 설정</span></div></div>' +
    '<div class="card"><h3>새 가족 만들기</h3><div class="hint">보호자 비밀번호는 도장을 찍을 때만 써요. 아이가 모르는 글자 6개 이상으로 정해 주세요.</div><div style="height:8px"></div>' +
    '<input id="dk1" class="field" type="password" placeholder="보호자 비밀번호 (6자 이상)" autocomplete="new-password">' +
    '<input id="dk2" class="field" type="password" placeholder="한 번 더 입력" autocomplete="new-password">' +
    '<button class="btn mint" data-act="dadcreate">가족 만들기</button></div>' +
    '<div class="card"><h3>이미 만든 가족에 이 폰 추가</h3><input id="jc" class="field" placeholder="가족 코드 (XXXX-XXXX-XXXX)" autocapitalize="characters">' +
    '<input id="jk" class="field" type="password" placeholder="보호자 비밀번호" autocomplete="current-password">' +
    '<button class="btn alt" data-act="dadjoin">이 폰 추가</button></div>'
  );
};
Sync.busyBtn = function (act, on) { var b = document.querySelector('[data-act="' + act + '"]'); if (b) b.disabled = on; };
A.dadCreate = function () {
  var k1 = document.getElementById('dk1').value, k2 = document.getElementById('dk2').value;
  if (k1.length < 6) { V.toast('비밀번호는 6자 이상이에요'); return; }
  if (k1 !== k2) { V.toast('비밀번호 두 개가 달라요'); return; }
  Sync.busyBtn('dadcreate', true);
  var tryMake = function (n) {
    var code = Sync.newCode();
    return Sync.rpc('sq_create', { p_code: code, p_dadkey: k1 }).then(function (ok) {
      if (ok) return code;
      if (n < 3) return tryMake(n + 1);
      throw new Error('code');
    });
  };
  tryMake(0).then(function (code) {
    Sync.st = { code: code, role: 'dad', dk: k1 }; Sync.store();
    V.render(
      '<div class="intro"><div style="font-size:64px">🎉</div><h1>가족이 만들어졌어요</h1>' +
      '<div class="card"><h3>가족 코드</h3><div class="bigcode">' + Sync.fmtCode(code) + '</div>' +
      '<div class="hint">따님 폰의 처음 화면에서 [가족 연결하기] → [아이 폰이에요] → 이 코드를 입력해요.</div><div style="height:10px"></div>' +
      '<button class="btn alt" data-act="synccopy">코드 카톡으로 보내기</button><div style="height:10px"></div>' +
      '<button class="btn" data-act="dadhome">보호자 화면으로</button></div></div>'
    );
  }).catch(function () { Sync.busyBtn('dadcreate', false); V.toast(Sync.netMsg(), 2800); });
};
A.dadJoin = function () {
  var code = Sync.norm(document.getElementById('jc').value), key = document.getElementById('jk').value;
  if (code.length !== 12) { V.toast('가족 코드는 12글자예요'); return; }
  if (!key) { V.toast('보호자 비밀번호를 입력해 주세요'); return; }
  Sync.busyBtn('dadjoin', true);
  Sync.rpc('sq_dad_ok', { p_code: code, p_dadkey: key }).then(function (ok) {
    if (!ok) { Sync.busyBtn('dadjoin', false); V.toast('코드나 비밀번호가 맞지 않아요', 2800); return; }
    Sync.st = { code: code, role: 'dad', dk: key }; Sync.store();
    Sync.dadPull(function () { A.dadHome(); });
    A.dadHome();
  }).catch(function () { Sync.busyBtn('dadjoin', false); V.toast(Sync.netMsg(), 2800); });
};
A.kidSetup = function () {
  V.render(
    '<div class="top"><button class="iconbtn" data-act="syncmenu" aria-label="뒤로">←</button><div class="grow"><span class="chip">가족 코드 입력</span></div></div>' +
    '<div class="card"><h3>아빠에게 받은 가족 코드</h3><input id="kc" class="field" placeholder="XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off">' +
    '<button class="btn" data-act="kidconnect">연결하기</button></div>'
  );
};
A.kidConnect = function () {
  var code = Sync.norm(document.getElementById('kc').value);
  if (code.length !== 12) { V.toast('가족 코드는 12글자예요'); return; }
  Sync.busyBtn('kidconnect', true);
  Sync.rpc('sq_exists', { p_code: code }).then(function (ok) {
    if (!ok) { Sync.busyBtn('kidconnect', false); V.toast('없는 코드예요. 다시 확인해 봐요', 2800); return; }
    return Sync.rpc('sq_get', { p_code: code, p_k: 'save' }).then(function (r) {
      Sync.st = { code: code, role: 'kid' }; Sync.store();
      S.s.pendPhoto = (S.s.news || []).filter(function (e) { return e.hasPhoto; }).map(function (e) { return e.id; });
      var rv = r && r.v, mine = S.s.totals.solved || 0;
      if (rv && rv.totals && (rv.totals.solved || 0) > mine) {
        Sync.pending = rv;
        V.modal('<div style="font-size:48px">☁️</div><h3>저장된 기록이 있어요</h3><div class="hint">푼 문제 ' + rv.totals.solved + '개 · 🪙 ' + (rv.coins || 0) + ' · Lv.' + (Math.floor((rv.xp || 0) / 100) + 1) + '</div><div style="height:12px"></div>' +
          '<button class="btn" data-act="syncrestore">기록 불러오기</button><div style="height:10px"></div>' +
          '<button class="btn ghost" data-act="synckeep">이 폰 기록으로 계속하기</button>');
      } else A.syncKeep();
    });
  }).catch(function () { Sync.busyBtn('kidconnect', false); V.toast(Sync.netMsg(), 2800); });
};
A.syncRestore = function () {
  var r = Sync.pending; if (!r) return A.syncKeep();
  var st = S.fresh(); for (var k in r) st[k] = r[k];
  st.pin = (S.s && S.s.pin) || '1234'; st.seenIntro = true; st.pendPhoto = [];
  S.s = st; S.saveRaw();
  location.reload();
};
A.syncKeep = function () {
  Sync.dirty = true; Sync.flush(); Sync.pullStamps();
  V.toast('가족 연결 완료! 🎉', 2600);
  if (S.s.seenIntro) A.home(); else A.intro();
};
Sync.shareCode = function () {
  var text = '별빛 공부 퀘스트 가족 코드: ' + Sync.fmtCode(Sync.st.code) + '\n앱 주소: ' + location.origin + location.pathname.replace(/[^\/]*$/, '');
  var copy = function () { try { navigator.clipboard.writeText(text).then(function () { V.toast('코드를 복사했어요. 카톡에 붙여 넣어요'); }, function () { V.toast('복사하지 못했어요. 코드를 직접 적어 주세요'); }); } catch (e) { V.toast('복사하지 못했어요. 코드를 직접 적어 주세요'); } };
  try { if (navigator.share) { navigator.share({ text: text }).catch(function (er) { if (er && er.name !== 'AbortError') copy(); }); return; } } catch (e) {}
  copy();
};
A.syncOff = function () {
  var el = document.querySelector('[data-act="syncoff"]');
  if (el && !el.getAttribute('data-sure')) { el.setAttribute('data-sure', '1'); el.textContent = '정말 끊을까요? 한 번 더 누르면 끊어져요'; return; }
  Sync.st = null; Sync.store(); location.reload();
};

/* ---------- 기존 화면에 연결 ---------- */
(function () {
  var oi = A.intro;
  A.intro = function () {
    if (Sync.isDad()) return A.dadHome();
    oi();
    var box = document.querySelector('.intro');
    if (box && Sync.avail()) { var b = document.createElement('button'); b.className = 'linkbtn'; b.setAttribute('data-act', 'syncmenu'); b.textContent = '👨‍👩‍👧 가족 연결하기 (보호자 폰·가족 코드)'; box.appendChild(b); }
  };
  var oh = A.home;
  A.home = function () { if (Sync.isDad()) return A.dadHome(); oh(); };

  var opv = A.parentView;
  A.parentView = function () {
    opv();
    if (!Sync.avail()) return;
    var cards = document.querySelectorAll('#app .card');
    if (Sync.isKid()) {
      for (var i = 0; i < cards.length; i++) { var h = cards[i].querySelector('h3'); if (h && h.textContent === '신문 요약') cards[i].parentNode.removeChild(cards[i]); }
    }
    cards = document.querySelectorAll('#app .card');
    var last = cards[cards.length - 1]; if (!last) return;
    var c = document.createElement('div'); c.className = 'card';
    c.innerHTML = Sync.isKid()
      ? '<h3>가족 연결</h3><div class="hint">연결됨 ✓ ' + (Sync.lastOk ? '· 마지막 동기화 ' + Sync.when(Sync.lastOk) : '') + (Sync.err ? '<br>지금은 서버에 올리지 못했어요 (인터넷이 되면 자동으로 다시 올려요)' : '') + '</div><div style="height:8px"></div><button class="btn alt" data-act="syncnow">지금 동기화</button><div style="height:10px"></div><button class="btn ghost" data-act="syncoff">연결 끊기</button>'
      : '<h3>가족 연결</h3><div class="hint">아빠 폰과 연결하면 기록이 아빠 폰에서 보여요.</div><div style="height:8px"></div><button class="btn alt" data-act="kidsetup">가족 코드 입력</button>';
    last.parentNode.insertBefore(c, last);
  };

  var ons = A.newsSave;
  A.newsSave = function () {
    var first = (S.s.news || [])[0], fid = first && first.id, p = A.draft.photo;
    ons();
    var l = S.s.news || [];
    if (l[0] && l[0].id !== fid && p && Sync.isKid()) { S.s.pendPhoto = (S.s.pendPhoto || []); S.s.pendPhoto.push(l[0].id); S.save(); }
  };
  var onv = A.newsView;
  A.newsView = function (id) {
    onv(id);
    if (Sync.isKid()) {
      var b = document.querySelector('[data-act="newssend:' + id + '"]'); if (b) b.textContent = '📤 카톡으로도 보내기';
      var e = A.entry(id);
      if (e && e.status !== 'ok') { var bd = document.querySelector('.badge'); if (bd) bd.insertAdjacentHTML('afterend', '<div class="hint" style="margin-top:6px">아빠 폰에 자동으로 전달돼요</div>'); }
    }
  };
  var og = Photo.get;
  Photo.get = function (id, cb) {
    og(id, function (d) {
      if (d || !Sync.on()) return cb(d);
      Sync.rpc('sq_get', { p_code: Sync.st.code, p_k: 'photo:' + id }).then(function (r) {
        var x = r && r.v && r.v.d; if (x) Photo.put(id, x);
        cb(x || null);
      }).catch(function () { cb(null); });
    });
  };

  Object.assign(A.acts, {
    syncmenu: function () { A.syncMenu(); },
    syncback: function () { if (S.s.seenIntro) A.home(); else A.intro(); },
    dadsetup: function () { A.dadSetup(); }, dadcreate: function () { A.dadCreate(); }, dadjoin: function () { A.dadJoin(); },
    kidsetup: function () { A.kidSetup(); }, kidconnect: function () { A.kidConnect(); },
    syncrestore: function () { A.syncRestore(); }, synckeep: function () { A.syncKeep(); },
    synccopy: function () { Sync.shareCode(); }, syncoff: function () { A.syncOff(); },
    syncnow: function () { Sync.dirty = true; Sync.flush(); Sync.pullStamps(); V.toast('동기화하고 있어요…'); },
    dadhome: function () { A.dadHome(); }, dadnews: function () { A.dadNews(); }, dadnview: function (id) { A.dadNView(id); },
    dadcoin: function (a) { var p = a.split(':'); A.coinSel = +p[0]; A.dadNView(p[1]); },
    dadstamp: function (id) { Sync.doStamp(id); },
    dadrefresh: function () {
      V.toast('불러오는 중…', 1200);
      Sync.dadPull(function () {
        if (Sync.page === 'home') A.dadHome(); else if (Sync.page === 'news') A.dadNews();
        else if (Sync.page.indexOf('view:') === 0) A.dadNView(Sync.page.slice(5));
        if (Sync.err) V.toast(Sync.netMsg(), 2200);
      });
    }
  });
})();

/* ---------- 시작 ---------- */
Sync.start = function () {
  if (!Sync.on()) return;
  var tick = function () {
    if (document.hidden) return;
    if (Sync.isKid()) { Sync.pullStamps(); if (Sync.dirty) Sync.flush(); }
    else if (Sync.isDad()) Sync.dadPull(function () { if (Sync.page === 'home') A.dadHome(); else if (Sync.page === 'news') A.dadNews(); });
  };
  if (Sync.isKid()) { Sync.pullStamps(); Sync.dirty = true; Sync.mark(); }
  else if (Sync.isDad()) Sync.dadPull(function () { if (Sync.page === 'home') A.dadHome(); });
  setInterval(tick, 60000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (Sync.isKid() && Sync.dirty) Sync.flush(); }
    else tick();
  });
};

(function () {
  var ob = A.boot;
  A.boot = function () { Sync.load(); ob(); Sync.start(); };
})();
A.boot();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
}
