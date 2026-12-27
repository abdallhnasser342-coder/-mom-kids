/* MOM-KIDS app */
(function(){
'use strict';
var D = window.MK_DATA || {};
var CFG = window.MK_CONFIG || {};
var $ = function(s){ return document.querySelector(s); };
var esc = function(s){ return String(s==null?'':s).replace(/[&<>"']/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]; }); };
var asset = function(f){ return (D.assetBase||'') + encodeURIComponent(f); };

/* ---------- local storage ---------- */
var LS = {
  get: function(k,d){ try{ var v=localStorage.getItem('mk_'+k); return v===null?d:JSON.parse(v); }catch(e){ return d; } },
  set: function(k,v){ try{ localStorage.setItem('mk_'+k, JSON.stringify(v)); }catch(e){} },
  del: function(k){ try{ localStorage.removeItem('mk_'+k); }catch(e){} }
};

/* ---------- supabase (REST + Auth, no SDK) ---------- */
var SB = {
  url: (CFG.supabaseUrl||'').replace(/\/$/,''),
  key: CFG.supabaseAnonKey||'',
  ready: false,
  session: LS.get('session', null),
  init: function(){ this.ready = !!(this.url && this.key); },
  save: function(s){ this.session = s; if(s) LS.set('session', s); else LS.del('session'); },
  req: function(path, opts){
    opts = opts || {};
    var h = { 'apikey': this.key, 'Content-Type': 'application/json' };
    h['Authorization'] = 'Bearer ' + ((opts.token) || (this.session && this.session.access_token) || this.key);
    if (opts.prefer) h['Prefer'] = opts.prefer;
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctl ? setTimeout(function(){ ctl.abort(); }, 15000) : null;
    var init = { method: opts.method||'GET', headers: h, body: opts.body? JSON.stringify(opts.body): undefined };
    if (ctl) init.signal = ctl.signal;
    return fetch(this.url + path, init)
      .then(function(r){ if (timer) clearTimeout(timer); return r.text().then(function(t){
        var j = null; try { j = t? JSON.parse(t): null; } catch(e){ j = t; }
        if (!r.ok) { var msg = (j && (j.message || j.msg || j.error_description || j.error)) || ('HTTP '+r.status); throw new Error(msg); }
        return j;
      }); })
      .catch(function(e){
        if (timer) clearTimeout(timer);
        throw new Error(e && e.name === 'AbortError' ? 'الاتصال بطيء، جرّب تاني' : (e && e.message) || 'network');
      });
  },
  signUp: function(email, pass, name){
    var self = this;
    return this.req('/auth/v1/signup', { method:'POST', body:{ email:email, password:pass, data:{ name:name } } })
      .then(function(res){ if (res && res.access_token) self.save(res); return res; });
  },
  signIn: function(email, pass){
    var self = this;
    return this.req('/auth/v1/token?grant_type=password', { method:'POST', body:{ email:email, password:pass } })
      .then(function(res){ self.save(res); return res; });
  },
  signOut: function(){ var self=this; var t=this.session&&this.session.access_token;
    return this.req('/auth/v1/logout', { method:'POST', token:t }).catch(function(){}).then(function(){ self.save(null); }); },
  refresh: function(){
    var self = this;
    if (!this.session || !this.session.refresh_token) return Promise.resolve(null);
    var exp = (this.session.expires_at||0)*1000;
    if (exp && exp - Date.now() > 60000) return Promise.resolve(this.session);
    return this.req('/auth/v1/token?grant_type=refresh_token', { method:'POST', body:{ refresh_token:this.session.refresh_token } })
      .then(function(res){ self.save(res); return res; })
      .catch(function(){ self.save(null); return null; });
  },
  rpc: function(fn, args){ return this.req('/rest/v1/rpc/'+fn, { method:'POST', body: args||{} }); },
  table: function(path){ return this.req('/rest/v1/'+path); }
};

/* ---------- state ---------- */
var S = {
  screen: 'home',
  age: LS.get('age',''),
  guestPoints: LS.get('points',0),
  favs: LS.get('favs',[]),
  profile: null,
  ents: {},
  points: LS.get('points',0),
  user: null,
  gateOK: false,
  pinLocal: LS.get('pin', null)
};

/* ---------- navigation ---------- */
var SCREENS = ['home','search','letters','letter','animals','stories','story','games','coloring','quran','athkar','ethics','literature','mother','mystory','favorites','store','checkout','account','auth','parent','admin','about','faq','privacy','credits'];
var TAB_SCREENS = { letters:1, stories:1, games:1, quran:1 };
var RENDER = {};

function go(name, arg){
  if (SCREENS.indexOf(name) < 0) name = 'home';
  S.screen = name;
  SCREENS.forEach(function(id){
    var el = document.getElementById(id);
    if (el) el.classList.toggle('active', id === name);
  });
  window.scrollTo(0,0);
  try { if (RENDER[name]) RENDER[name](arg); } catch(e){ console.error(e); }
  if (S.user && ENT_SCREENS.indexOf(name) >= 0) {
    refreshEnts(function(){ try { if (RENDER[name]) RENDER[name](arg); } catch(e){} });
  }
  renderBar();
  var t = document.title; document.title = t.split('|')[0] + '| MOM-KIDS';
}

function renderBar(){
  var items = [['home','🏠','الرئيسية'],['letters','🔤','الحروف'],['stories','📚','القصص'],['games','🧠','ألعاب'],['quran','📖','القرآن'],['account','👤','حسابي']];
  var bar = $('#bottombar');
  if (!bar) return;
  bar.innerHTML = items.map(function(it){
    var on = (S.screen === it[0]) || (S.screen==='letter' && it[0]==='letters') || (S.screen==='story' && it[0]==='stories');
    return '<button class="'+(on?'on':'')+'" onclick="MK.go(\''+it[0]+'\')"><span>'+it[1]+'</span>'+it[2]+'</button>';
  }).join('');
}

/* ---------- modal + toast ---------- */
function modal(html){ var b=$('#modalBox'); if(!b) return; b.innerHTML=html; $('#modalBg').classList.add('show'); }
function closeModal(){ $('#modalBg').classList.remove('show'); }
function toast(msg){ modal('<p style="text-align:center;margin:6px 0 2px">'+esc(msg)+'</p><button class="btn primary wide" onclick="MK.closeModal()">تمام</button>'); }

/* ---------- points ---------- */
function award(key, pts){
  pts = pts || 10;
  var done = LS.get('awarded', {});
  if (done[key]) return;
  done[key] = 1; LS.set('awarded', done);
  S.points = (S.points||0) + pts; LS.set('points', S.points);
  paintPoints();
  if (SB.ready && S.user) SB.rpc('mk_add_points', { p_key: key, p_points: pts }).then(function(total){ if (typeof total === 'number'){ S.points = total; paintPoints(); } }).catch(function(){});
}
function paintPoints(){ var el=$('#homePoints'); if (el) el.textContent = (S.points||0) + ' نقطة'; }

/* ---------- ads (parent-facing screens only) ---------- */
var ADS = { mother:'#adMother', about:'#adAbout', faq:'#adFaq' };
var adLoaded = false;
function adSlot(where){
  var host = document.querySelector(ADS[where]||'');
  if (!host) return;
  if (!CFG.adsenseClient) { host.innerHTML = ''; return; }
  host.innerHTML = '<div class="ad"><span class="adlabel">إعلان</span>'+
    '<ins class="adsbygoogle" style="display:block" data-ad-client="'+esc(CFG.adsenseClient)+'" data-ad-slot="'+esc(CFG.adsenseSlot||'0000000000')+'" data-ad-format="auto" data-full-width-responsive="true" data-tag-for-age-treatment="1"></ins></div>';
  if (!adLoaded) {
    adLoaded = true;
    var s = document.createElement('script');
    s.async = true; s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(CFG.adsenseClient);
    s.crossOrigin = 'anonymous'; document.head.appendChild(s);
  }
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch(e){}
}

/* ---------- entitlements ---------- */
function has(key){
  if (!key) return true;
  if (S.ents['everything']) return true;
  if (S.ents[key]) return true;
  if (key.indexOf('story:') === 0 && S.ents['stories_all']) return true;
  return false;
}
function isFreeStory(id){ return (D.freeStories||[]).indexOf(id) >= 0; }
var ENT_SCREENS = ['stories','letters','games','coloring','mystory','account','store'];
var lastEnts = 0;
function refreshEnts(cb){
  if (!SB.ready || !S.user) { if (cb) cb(); return; }
  if (Date.now() - lastEnts < 20000) { if (cb) cb(); return; }
  lastEnts = Date.now();
  loadAccount().then(function(){ if (cb) cb(); });
}

/* ---------- account data ---------- */
function loadAccount(){
  if (!SB.ready || !SB.session) { S.user=null; S.profile=null; S.ents={}; return Promise.resolve(); }
  return SB.refresh().then(function(){
    if (!SB.session) { S.user=null; return; }
    if (!SB.session.user) {
      /* a recovery-link session arrives without the user object: fetch it once */
      return SB.req('/auth/v1/user').then(function(u){ SB.session.user = u; SB.save(SB.session); return loadAccount(); });
    }
    S.user = SB.session.user;
    return Promise.all([
      SB.table('mk_profiles?id=eq.'+S.user.id+'&select=id,email,name,is_admin,points'),
      SB.table('mk_entitlements?user_id=eq.'+S.user.id+'&select=key')
    ]).then(function(res){
      S.profile = (res[0] && res[0][0]) || null;
      S.ents = {};
      (res[1]||[]).forEach(function(r){ S.ents[r.key] = 1; });
      if (S.profile && typeof S.profile.points === 'number') { S.points = S.profile.points; LS.set('points', S.points); }
    });
  }).catch(function(e){ console.warn('account', e.message); });
}

window.MK = {
  go: go, closeModal: closeModal, toast: toast, modal: modal,
  setAge: function(v){
    S.age = v; LS.set('age', v);
    var h = $('#ageHint');
    if (h) { if (v === '') { h.style.display='none'; } else { h.style.display='block'; h.innerHTML = ageHint(v); } }
  },
  parentGate: function(dest){ gate(dest); }
};

/* ================= HOME ================= */
function ageHint(v){
  var m = { '0':'من الولادة لسنة: أصوات، تتبع بالعين، قصص قصيرة جدًا بصورة كبيرة.',
            '1':'سنة لسنتين: كلمات أولى، أصوات حيوانات، تلوين بالإصبع.',
            '2':'2 لـ4 سنين: الحروف، قصص 5-6 صفحات، ألعاب الذاكرة.',
            '4':'4 لـ6 سنين: تتبع الحروف، الأرقام والألوان، قصص بعبرة.',
            '6':'6 لـ8 سنين: قراءة مستقلة، أذكار، ألعاب تفكير.' };
  return esc(m[v]||'');
}
RENDER.home = function(){
  var sel = $('#ageSel'); if (sel) sel.value = S.age || '';
  var h = $('#ageHint'); if (h) { if (S.age==='') h.style.display='none'; else { h.style.display='block'; h.innerHTML = ageHint(S.age); } }
  var cats = [['letters','🔤','الحروف'],['stories','📚','القصص'],['animals','🐾','أصوات الحيوانات'],['games','🧠','ألعاب الذكاء'],
              ['coloring','🎨','التلوين'],['quran','📖','القرآن'],['athkar','🌙','أذكار'],['mystory','✨','قصة باسم طفلي'],
              ['ethics','💚','الأخلاق'],['literature','✍️','الأدب'],['mother','🤱','ركن الأم'],['favorites','❤️','المفضلة']];
  var box = $('#homeCats');
  if (box) box.innerHTML = cats.map(function(c){ return '<button class="cat" onclick="MK.go(\''+c[0]+'\')"><span>'+c[1]+'</span><b>'+c[2]+'</b></button>'; }).join('');
  var free = $('#homeFree');
  if (free) {
    var cards = (D.freeStories||[]).map(function(id){ var st = storyById(id); if (!st) return '';
      return '<div class="card"><img class="thumb" loading="lazy" src="'+esc(coverOf(st))+'" alt=""><h3>'+esc(st.title)+'</h3><div class="foot"><span class="tag">مجانية</span><button class="btn sm primary" onclick="MK.openStory(\''+esc(st.id)+'\')">اقرأ</button></div></div>';
    }).join('');
    cards += '<div class="card"><div class="icon">🐾</div><h3>أصوات الحيوانات</h3><div class="foot"><span class="tag">مجانية</span><button class="btn sm primary" onclick="MK.go(\'animals\')">اسمع</button></div></div>';
    free.innerHTML = cards;
  }
  paintPoints();
};

/* ================= LETTERS ================= */
RENDER.letters = function(){
  var grid = $('#letterGrid'); if (!grid) return;
  grid.innerHTML = (D.letters||[]).map(function(L,i){
    return '<button class="lbtn" onclick="MK.openLetter('+i+')">'+esc(L.l)+(L.snd?'<span class="dot">🔊</span>':'')+'</button>';
  }).join('');
};
var curLetter = 0;
RENDER.letter = function(i){
  if (typeof i === 'number') curLetter = i;
  var L = (D.letters||[])[curLetter]; if (!L) { go('letters'); return; }
  var box = $('#letterBox'); if (!box) return;
  var freeTrace = curLetter < 3;
  var canTrace = freeTrace || has('learning');
  box.innerHTML =
    '<button class="btn sm" onclick="MK.go(\'letters\')">← كل الحروف</button>'+
    '<div class="lettercard" style="margin-top:10px">'+
      '<div class="big">'+esc(L.l)+'</div>'+
      '<div class="nm">'+esc(L.name)+'</div>'+
      '<div class="an">'+esc(L.emoji)+'</div>'+
      '<div class="wd">'+esc(L.word)+'</div>'+
      (L.snd ? '<button class="btn primary wide" style="margin-top:12px" onclick="MK.playSound(\''+esc(L.snd)+'\')">🔊 اسمع صوت '+esc(L.word)+'</button>'
             : '<p class="small" style="margin-top:12px">الحرف ده لسه من غير تسجيل موثّق، فمفيش زرار صوت. الصورة والكلمة موجودين.</p>')+
    '</div>'+
    '<div class="panel">'+
      '<h3>اكتب الحرف بإيدك</h3>'+
      (canTrace ? '<div class="canvasbox"><canvas id="trace" width="600" height="600"></canvas></div>'+
                  '<div class="row" style="margin-top:8px"><button class="btn" onclick="MK.clearTrace()">🧽 مسح</button><button class="btn green" onclick="MK.doneTrace()">✅ خلصت</button></div>'
                : '<p class="small">الكتابة والتتبع جوه باقة التعلم المبكر (100 جنيه) — أول 3 حروف تجربة مجانية.</p><button class="btn gold wide" onclick="MK.go(\'store\')">شوف الباقات</button>')+
    '</div>'+
    '<div class="row" style="margin-top:10px"><button class="btn" onclick="MK.stepLetter(-1)">→ السابق</button><button class="btn" onclick="MK.stepLetter(1)">التالي ←</button></div>';
  if (canTrace) setTimeout(initTrace, 30);
};

/* tracing canvas */
var traceCtx = null, tracing = false, traceInk = 0;
function initTrace(){
  var c = document.getElementById('trace'); if (!c) return;
  var L = (D.letters||[])[curLetter];
  traceCtx = c.getContext('2d');
  traceCtx.clearRect(0,0,c.width,c.height); traceInk = 0;
  traceCtx.save();
  traceCtx.fillStyle = '#f3ecf8'; traceCtx.font = 'bold 420px Tahoma,Arial'; traceCtx.textAlign='center'; traceCtx.textBaseline='middle';
  traceCtx.fillText(L.l, c.width/2, c.height/2);
  traceCtx.restore();
  var pos = function(e){ var r = c.getBoundingClientRect(); var t = e.touches ? e.touches[0] : e;
    return { x:(t.clientX-r.left)*c.width/r.width, y:(t.clientY-r.top)*c.height/r.height }; };
  var down = function(e){ e.preventDefault(); tracing = true; var p = pos(e); traceCtx.beginPath(); traceCtx.moveTo(p.x,p.y); };
  var move = function(e){ if (!tracing) return; e.preventDefault(); var p = pos(e);
    traceCtx.lineWidth = 16; traceCtx.lineCap='round'; traceCtx.lineJoin='round'; traceCtx.strokeStyle = '#8B7BD8';
    traceCtx.lineTo(p.x,p.y); traceCtx.stroke(); traceInk++; };
  var up = function(){ tracing = false; };
  c.addEventListener('mousedown',down); c.addEventListener('mousemove',move); window.addEventListener('mouseup',up);
  c.addEventListener('touchstart',down,{passive:false}); c.addEventListener('touchmove',move,{passive:false}); c.addEventListener('touchend',up);
}

/* ================= ANIMALS ================= */
RENDER.animals = function(){
  var g = $('#animalGrid'); if (!g) return;
  g.innerHTML = (D.animals||[]).map(function(a){
    return '<div class="card animalcard"><div class="em">'+esc(a.emoji)+'</div><h3>'+esc(a.name)+'</h3><p>'+esc(a.sound||'')+'</p>'+
      (a.audio ? '<button class="btn primary wide" onclick="MK.playSound(\''+esc(a.audio)+'\')">🔊 اسمع</button>' : '<span class="small">بدون تسجيل</span>')+
      '</div>';
  }).join('');
};

/* ================= STORIES ================= */
function storyById(id){ return (D.stories||[]).filter(function(s){ return s.id === id; })[0] || null; }
function coverOf(st){ var c = (D.covers||{})[st.id]; return c ? asset(c) : ''; }
function artOf(st, page){
  var pa = (D.pageArt||{})[st.id];
  if (pa && pa[page]) return asset(pa[page]);
  return coverOf(st);
}
RENDER.stories = function(){
  var g = $('#storyGrid'); if (!g) return;
  g.innerHTML = (D.stories||[]).map(function(st){
    var free = isFreeStory(st.id), open = free || has('story:'+st.id);
    return '<div class="card"><div class="storycover"><img class="thumb" loading="lazy" src="'+esc(coverOf(st))+'" alt="">'+
      (open ? '' : '<span class="lockbadge">🔒 50 ج</span>')+'</div>'+
      '<h3>'+esc(st.title)+'</h3>'+
      '<div class="foot"><span class="small">'+st.pages.length+' صفحات</span>'+
      '<button class="btn sm '+(open?'primary':'gold')+'" onclick="MK.openStory(\''+esc(st.id)+'\')">'+(open?'اقرأ':'افتح')+'</button></div></div>';
  }).join('');
};
var reader = { id:null, page:0 };
RENDER.story = function(arg){
  if (arg && arg.id) { reader.id = arg.id; reader.page = 0; }
  var st = storyById(reader.id);
  if (!st) { go('stories'); return; }
  var free = isFreeStory(st.id), open = free || has('story:'+st.id);
  var box = $('#storyBox'); if (!box) return;
  if (!open) {
    box.innerHTML = '<button class="btn sm" onclick="MK.go(\'stories\')">← كل القصص</button>'+
      '<div class="panel" style="text-align:center">'+
      '<img class="thumb" style="max-width:260px;margin:auto" src="'+esc(coverOf(st))+'" alt="">'+
      '<h2>'+esc(st.title)+'</h2><p class="muted">القصة دي جوه مكتبة القصص.</p>'+
      '<p><b>قصة واحدة: 50 جنيه</b> — أو <b>كل القصص: 200 جنيه</b></p>'+
      '<button class="btn primary wide" onclick="MK.buy(\'story:'+esc(st.id)+'\')">اشتري القصة (50 ج)</button>'+
      '<button class="btn gold wide" style="margin-top:8px" onclick="MK.buy(\'stories_all\')">كل القصص (200 ج)</button>'+
      '</div>';
    return;
  }
  var p = st.pages[reader.page] || st.pages[0];
  box.innerHTML =
    '<button class="btn sm" onclick="MK.go(\'stories\')">← كل القصص</button>'+
    '<div class="reader panel">'+
      '<h2 style="text-align:center">'+esc(st.title)+'</h2>'+
      '<img class="art" src="'+esc(artOf(st, reader.page))+'" alt="">'+
      '<div class="txt">'+esc(p.t)+'</div>'+
      '<div class="dots">'+st.pages.map(function(_,i){ return '<i class="'+(i===reader.page?'on':'')+'"></i>'; }).join('')+'</div>'+
      '<div class="row"><button class="btn" onclick="MK.page(-1)">→ السابق</button>'+
      '<button class="btn primary" onclick="MK.page(1)">التالي ←</button></div>'+
      '<div class="row" style="margin-top:8px"><button class="btn sm" onclick="MK.toggleFav(\''+esc(st.id)+'\')">'+(S.favs.indexOf(st.id)>=0?'❤️ في المفضلة':'🤍 ضيف للمفضلة')+'</button>'+
      '<span class="small">صفحة '+(reader.page+1)+' من '+st.pages.length+'</span></div>'+
    '</div>';
  if (reader.page === st.pages.length-1) award('s:'+st.id, 10);
};

/* ================= GAMES ================= */
var QUIZ = [
  ['إذا كان معك تفاحتين وأخذت واحدة كمان، يبقى معك كام؟', ['٢','٣','٤'], 1],
  ['إيه الشكل اللي ملوش ضلاع؟', ['دائرة','مربع','مثلث'], 0],
  ['لون الموز الناضج إيه؟', ['أحمر','أصفر','أزرق'], 1],
  ['كام ضلع في المثلث؟', ['٢','٣','٤'], 1],
  ['مين بيرضع صغيره؟', ['القطة','العصفورة','السمكة'], 0],
  ['فصل الشتا بنلبس إيه؟', ['جاكيت','فانلة','شبشب'], 0],
  ['النهار فيه إيه؟', ['شمس','قمر','نجوم'], 0],
  ['مين بيطير؟', ['العصفور','الفيل','القطة'], 0]
];
var qState = { i:0, score:0 };
RENDER.games = function(){
  var g = $('#gameGrid'); if (!g) return;
  g.innerHTML =
    '<div class="card"><div class="icon">🃏</div><h3>لعبة الذاكرة</h3><p>اعثر على الأزواج المتشابهة.</p><button class="btn primary" onclick="MK.memory()">ابدأ</button></div>'+
    '<div class="card"><div class="icon">🔍</div><h3>اختبار التفكير</h3><p>أسئلة بسيطة بصور وكلمات.</p><button class="btn '+(has('games')?'primary':'gold')+'" onclick="MK.quiz()">ابدأ</button></div>'+
    '<div class="card"><div class="icon">🔢</div><h3>أكمل النمط</h3><p>اختار الرقم اللي يكمل السلسلة.</p><button class="btn '+(has('games')?'primary':'gold')+'" onclick="MK.pattern()">ابدأ</button></div>';
};
function memGame(){
  var icons = ['🐱','🐶','🦊','🐼','🐸','🦁','🐰','🐵'];
  var deck = icons.concat(icons).sort(function(){ return Math.random()-0.5; });
  var first = null, matched = 0, lock = false;
  var box = $('#gameBox');
  box.innerHTML = '<h3>لعبة الذاكرة</h3><div class="memory" id="mem">'+deck.map(function(v,i){ return '<button data-i="'+i+'" data-v="'+v+'" onclick="MK.flip(this)"></button>'; }).join('')+'</div><p class="small" id="memStatus">دوس على كرتين متشابهين.</p>';
  window.MK.flip = function(btn){
    if (lock || btn.classList.contains('open') || btn.dataset.done) return;
    btn.textContent = btn.dataset.v; btn.classList.add('open');
    if (!first) { first = btn; return; }
    if (first === btn) return;
    if (first.dataset.v === btn.dataset.v) {
      first.dataset.done = 1; btn.dataset.done = 1; first = null; matched++;
      if (matched === icons.length) { award('g:memory', 10); $('#memStatus').textContent = 'خلصتها كلها! أحسنت 🎉'; }
    } else {
      lock = true; var a = first; first = null;
      setTimeout(function(){ a.textContent=''; a.classList.remove('open'); btn.textContent=''; btn.classList.remove('open'); lock = false; }, 650);
    }
  };
}
function quizGame(){
  if (!has('games')) { paywall('games','باقة ألعاب الذكاء','كل الألعاب بأسئلتها'); return; }
  qState = { i:0, score:0 };
  drawQuiz();
}
function drawQuiz(){
  var box = $('#gameBox');
  if (qState.i >= QUIZ.length) {
    award('g:quiz', 15);
    box.innerHTML = '<h3>خلصت الاختبار</h3><p>نتيجتك: <b>'+qState.score+'</b> من '+QUIZ.length+'</p><button class="btn primary" onclick="MK.quiz()">جرّب تاني</button>';
    return;
  }
  var q = QUIZ[qState.i];
  box.innerHTML = '<h3>سؤال '+(qState.i+1)+' من '+QUIZ.length+'</h3><p style="font-size:16px">'+esc(q[0])+'</p>'+
    q[1].map(function(o,i){ return '<button class="btn wide" style="margin:6px 0" onclick="MK.answer('+i+')">'+esc(o)+'</button>'; }).join('');
}
function answerQuiz(i){
  var q = QUIZ[qState.i];
  if (i === q[2]) { qState.score++; toast('إجابة صحيحة 🎉'); } else { toast('الإجابة الصح: ' + q[1][q[2]]); }
  qState.i++; drawQuiz();
}
function patternGame(){
  if (!has('games')) { paywall('games','باقة ألعاب الذكاء','كل الألعاب بأسئلتها'); return; }
  var box = $('#gameBox');
  box.innerHTML = '<h3>أكمل النمط</h3><p style="font-size:20px">٢ ، ٤ ، ٦ ، ؟</p>'+
    ['٦','٨','١٠'].map(function(v){ return '<button class="btn wide" style="margin:6px 0" onclick="MK.patternAnswer(this,\''+v+'\')">'+v+'</button>'; }).join('');
}
function patternAnswer(btn, v){
  var box = $('#gameBox');
  if (v === '٨') { award('g:pattern', 10); box.innerHTML = '<h3>أكمل النمط</h3><p class="notice ok">إجابة صحيحة! ٢ ٤ ٦ ٨ — بتزيد ٢ كل مرة 🎉</p><button class="btn primary" onclick="MK.pattern()">جرّب نمط تاني</button>'; }
  else { btn.classList.add('danger'); }
}

/* ================= COLORING ================= */
var colorCtx = null, drawing = false, curColor = '#f5afbf', curTemplate = 'circle';
var TEMPLATES = [['circle','دائرة'],['star','نجمة'],['house','بيت'],['fish','سمكة'],['flower','وردة']];
RENDER.coloring = function(){
  var t = $('#colorTemplates');
  if (t) t.innerHTML = TEMPLATES.map(function(x,i){
    var gated = i > 1 && !has('colouring');
    return '<button class="btn sm '+(curTemplate===x[0]?'primary':'')+'" onclick="MK.template(\''+x[0]+'\')">'+x[1]+(gated?' 🔒':'')+'</button>';
  }).join('');
  var sw = $('#swatches');
  if (sw && !sw.dataset.done) {
    sw.dataset.done = '1';
    sw.innerHTML = ['#f5afbf','#a995d5','#9bc9ae','#f1d58c','#ff9f45','#6fc3f0','#393344','#ffffff'].map(function(c){
      return '<button class="swatch" style="background:'+c+'" onclick="MK.setColor(\''+c+'\')"></button>';
    }).join('');
  }
  initCanvas();
};
function initCanvas(){
  var c = document.getElementById('canvas'); if (!c) return;
  colorCtx = c.getContext('2d');
  colorCtx.fillStyle = '#ffffff'; colorCtx.fillRect(0,0,c.width,c.height);
  drawTemplate(curTemplate);
  if (c.dataset.bound) return;
  c.dataset.bound = '1';
  var pos = function(e){ var r = c.getBoundingClientRect(); var t = e.touches ? e.touches[0] : e;
    return { x:(t.clientX-r.left)*c.width/r.width, y:(t.clientY-r.top)*c.height/r.height }; };
  var down = function(e){ e.preventDefault(); drawing = true; var p = pos(e); colorCtx.beginPath(); colorCtx.moveTo(p.x,p.y); };
  var move = function(e){ if (!drawing) return; e.preventDefault(); var p = pos(e);
    colorCtx.strokeStyle = curColor; colorCtx.lineWidth = 22; colorCtx.lineCap='round'; colorCtx.lineJoin='round';
    colorCtx.lineTo(p.x,p.y); colorCtx.stroke(); };
  var up = function(){ drawing = false; };
  c.addEventListener('mousedown',down); c.addEventListener('mousemove',move); window.addEventListener('mouseup',up);
  c.addEventListener('touchstart',down,{passive:false}); c.addEventListener('touchmove',move,{passive:false}); c.addEventListener('touchend',up);
}
function drawTemplate(kind){
  if (!colorCtx) return;
  var c = document.getElementById('canvas'); var W = c.width, H = c.height;
  colorCtx.save();
  colorCtx.strokeStyle = '#c9bfd4'; colorCtx.lineWidth = 8; colorCtx.lineJoin='round'; colorCtx.lineCap='round';
  var cx = W/2, cy = H/2;
  if (kind === 'circle') { colorCtx.beginPath(); colorCtx.arc(cx,cy,W*0.3,0,7); colorCtx.stroke(); }
  else if (kind === 'star') {
    colorCtx.beginPath();
    for (var i=0;i<10;i++){ var r = i%2? W*0.16 : W*0.34; var a = -Math.PI/2 + i*Math.PI/5;
      var x = cx + r*Math.cos(a), y = cy + r*Math.sin(a); if (i===0) colorCtx.moveTo(x,y); else colorCtx.lineTo(x,y); }
    colorCtx.closePath(); colorCtx.stroke();
  }
  else if (kind === 'house') {
    colorCtx.strokeRect(cx-W*0.22, cy-W*0.05, W*0.44, W*0.34);
    colorCtx.beginPath(); colorCtx.moveTo(cx-W*0.28, cy-W*0.05); colorCtx.lineTo(cx, cy-W*0.32); colorCtx.lineTo(cx+W*0.28, cy-W*0.05); colorCtx.stroke();
    colorCtx.strokeRect(cx-W*0.06, cy+W*0.09, W*0.12, W*0.2);
  }
  else if (kind === 'fish') {
    colorCtx.beginPath(); colorCtx.ellipse(cx, cy, W*0.26, W*0.16, 0, 0, 7); colorCtx.stroke();
    colorCtx.beginPath(); colorCtx.moveTo(cx+W*0.24, cy); colorCtx.lineTo(cx+W*0.38, cy-W*0.12); colorCtx.lineTo(cx+W*0.38, cy+W*0.12); colorCtx.closePath(); colorCtx.stroke();
    colorCtx.beginPath(); colorCtx.arc(cx-W*0.14, cy-W*0.03, 7, 0, 7); colorCtx.stroke();
  }
  else if (kind === 'flower') {
    for (var k=0;k<6;k++){ var ang = k*Math.PI/3; colorCtx.beginPath(); colorCtx.ellipse(cx+Math.cos(ang)*W*0.16, cy+Math.sin(ang)*W*0.16, W*0.1, W*0.07, ang, 0, 7); colorCtx.stroke(); }
    colorCtx.beginPath(); colorCtx.arc(cx, cy, W*0.07, 0, 7); colorCtx.stroke();
  }
  colorCtx.restore();
}

/* ================= QURAN ================= */
RENDER.quran = function(){
  var list = $('#surahList'); if (!list) return;
  list.innerHTML = (D.surahs||[]).map(function(n,i){
    return '<button class="surahbtn" data-n="'+esc(n)+'" data-i="'+(i+1)+'" onclick="MK.loadSurah('+(i+1)+')">'+(i+1)+'. '+esc(n)+'</button>';
  }).join('');
};
function filterSurahs(){
  var q = ($('#quranSearch') && $('#quranSearch').value || '').trim();
  var btns = document.querySelectorAll('.surahbtn');
  for (var i=0;i<btns.length;i++){
    var b = btns[i];
    b.style.display = (!q || b.dataset.n.indexOf(q) >= 0 || b.dataset.i === q) ? '' : 'none';
  }
}
function cleanName(n){
  return String(n||'').replace(/^سُورَةُ\s*/,'').replace(/^سورة\s*/,'').trim();
}
function loadSurah(num){
  var box = $('#quranBox'); if (!box) return;
  box.style.display = 'block';
  box.innerHTML = '<p class="muted">بيتحمّل…</p>';
  fetch('https://api.alquran.cloud/v1/surah/'+num+'/quran-uthmani')
    .then(function(r){ return r.json(); })
    .then(function(j){
      var s = j && j.data; if (!s) throw new Error('bad');
      var name = cleanName(s.name);
      box.innerHTML = '<h2 style="margin-top:0">سورة '+esc(name)+'</h2>'+
        '<p class="small">'+s.numberOfAyahs+' آية — '+(s.revelationType==='Meccan'?'مكية':'مدنية')+'</p>'+
        '<div class="qtext">'+s.ayahs.map(function(a){
          return esc(a.text)+' <span class="ayah">﴿'+a.numberInSurah+'﴾</span>';
        }).join(' ')+'</div>'+
        '<div class="row" style="margin-top:10px"><button class="btn" onclick="MK.loadSurah('+Math.max(1,num-1)+')">→ السورة السابقة</button>'+
        '<button class="btn" onclick="MK.loadSurah('+Math.min(114,num+1)+')">السورة التالية ←</button></div>'+
        '<p class="small">النص من مصدر رقمي (quran-uthmani). راجع المصحف المعتمد والمعلّم المتقن في التلاوة والحفظ.</p>';
      award('q:'+num, 5);
    })
    .catch(function(){
      box.innerHTML = '<h3>السورة مش متاحة دلوقتي</h3><p class="small">محتاجة إنترنت. جرّب تاني لما الاتصال يرجع.</p>'+
        '<button class="btn" onclick="MK.loadSurah('+num+')">إعادة المحاولة</button>';
    });
}

/* ================= ATHKAR / HADITH ================= */
var ATHKAR = [
  ['🌅','أذكار الصباح','أَصْبَحْنَا وَأَصْبَحَ المُلْكُ لِلَّهِ، والحَمْدُ لِلَّهِ، لا إلهَ إلا الله وحده لا شريك له.','تتقال مرة واحدة بعد الفجر.'],
  ['🌙','أذكار المساء','أَمْسَيْنَا وَأَمْسَى المُلْكُ لِلَّهِ، والحَمْدُ لِلَّهِ. اللهم بك أمسينا وبك أصبحنا.','تتقال بعد العصر أو المغرب.'],
  ['🛏️','دعاء النوم','بِاسْمِكَ اللهم أَمُوتُ وَأَحْيَا.','يتقال قبل النوم، والطفل يسمعه من أمه.'],
  ['🍽️','دعاء الأكل','بِسْمِ الله. اللهم بارِكْ لنا فيما رَزَقْتَنا.','قبل الأكل، والحمد بعده.'],
  ['🚪','دعاء الخروج','بِسْمِ الله، توكَّلْتُ على الله، ولا حَوْلَ ولا قُوَّةَ إلا بالله.','عند الخروج من البيت.'],
  ['🤲','دعاء الوضوء','أَشْهَدُ أن لا إله إلا الله، وأَشْهَدُ أن مُحَمَّدًا عبدُه ورسولُه.','بعد الوضوء.'],
  ['💗','حديث: الرحمة','قال رسول الله ﷺ: «الرَّاحِمُونَ يَرْحَمُهُمُ الرَّحْمَنُ، ارْحَمُوا مَنْ في الأَرْضِ يَرْحَمْكُمْ مَنْ في السَّمَاءِ».','مناسب للأطفال من 5 سنين.'],
  ['🤝','حديث: الكلمة الطيبة','قال رسول الله ﷺ: «الكَلِمَةُ الطَّيِّبَةُ صَدَقَةٌ».','ابتسامتك وكلمتك الحلوة صدقة.']
];
RENDER.athkar = function(){
  var box = $('#athkarList'); if (!box) return;
  box.innerHTML = ATHKAR.map(function(a){
    return '<div class="panel"><h3>'+a[0]+' '+esc(a[1])+'</h3><p class="qtext" style="font-size:22px">'+esc(a[2])+'</p><p class="small">'+esc(a[3])+'</p></div>';
  }).join('');
};

/* ================= ETHICS ================= */
var ETHICS = [
  ['🤝','الصدق','قول الحقيقة دائمًا، حتى لو كانت صعبة. الطفل اللي بيقول الحق بيكسب ثقة أهله.'],
  ['🤲','الأمانة','نرجّع اللي استعرناه، ونحافظ على حاجات غيرنا زي ما بنحب نحافظ على حاجاتنا.'],
  ['💗','الرحمة','نلين على الصغير والكبير، وعلى الحيوان كمان.'],
  ['🙏','الشكر','نقول «شكرًا» لكل واحد بيعمل لنا حاجة، ونحمد ربنا على النعم.'],
  ['🧹','النظافة','نغسل إيدينا، نرتّب أوضتنا، ونحافظ على المكان اللي بنلعب فيه.'],
  ['⏰','الانتظام','ننام بدري، نصحى بدري، ونعمل الواجب في وقته.'],
  ['🤐','أدب الكلام','منقولش كلام يجرح حد، وبنستأذن قبل ما نتكلم في وسط الناس.'],
  ['💪','الصبر','نستنى دورنا، ونحاول تاني لو ما نجحناش من أول مرة.']
];
RENDER.ethics = function(){
  var g = $('#ethicsGrid'); if (!g) return;
  g.innerHTML = ETHICS.map(function(e){ return '<div class="card"><div class="icon">'+e[0]+'</div><h3>'+esc(e[1])+'</h3><p>'+esc(e[2])+'</p></div>'; }).join('');
};

/* ================= LITERATURE ================= */
var LIT = [
  ['📖','الشجاعة','قوة القلب وقت الخوف. الطفل الشجاع بيجرّب، وبيطلب مساعدة لو احتاج.'],
  ['🌿','الكرم','إنك تدي من غير ما تستنى مقابل، ولو حاجة صغيرة.'],
  ['🕊️','الوفاء','إنك تفضل جنب صاحبك وقت الحاجة، مش وقت الفرح بس.'],
  ['🧠','التفكير','قبل ما تعمل حاجة، اسأل نفسك: ده صح ولا غلط؟'],
  ['🎈','الفرح','الفرح مش في الحاجات الغالية بس، في الصحة والأهل والبيت.'],
  ['🌙','الحلم','إنك تحدد حاجة نفسك فيها، وتشتغل عليها شوية كل يوم.'],
  ['🍃','الحياء','إنك تستحي تعمل حاجة وحشة حتى لو محدش شايفك.'],
  ['⛅','الرضا','إنك تقبل اللي عندك، وتحاول تحسّن من غير ما تزعل من غيرك.']
];
RENDER.literature = function(){
  var g = $('#litGrid'); if (!g) return;
  g.innerHTML = LIT.map(function(e){ return '<div class="card"><div class="icon">'+e[0]+'</div><h3>'+esc(e[1])+'</h3><p>'+esc(e[2])+'</p></div>'; }).join('');
};

/* ================= MOTHER ================= */
var MOTHER = [
  ['👶','من الولادة لسنة','كلمي طفلك بصوت هادي، غنّيله، ابتسميله، وضميه كتير. الدماغ في السنة الأولى بتكبر بسرعة مذهلة.'],
  ['🍼','الرضاعة والتغذية','الرضاعة الطبيعية لحد 6 شهور، وبعدها أكل مهروس تدريجي مع استمرار الرضاعة.'],
  ['😴','النوم','الروتين قبل النوم (حمّام - رضعة - حكاية - نور خفيف) أحسن من أي طريقة تانية.'],
  ['🦷','الأسنان','نضّفي اللثة بقطنة ناعمة من أول شهر، والفرشاة من أول سنة بمعجون للأطفال.'],
  ['🗣️','الكلام','اتكلمي معاه عن اللي بتعمليه: «بنغسل الإيد بالميّة». الكلام المستمر بيبني اللغة.'],
  ['🎨','اللعب','اللعب مش تضييع وقت، هو الطريقة اللي الطفل بيتعلم بيها. العبوا بالرمل والميّة والألوان.'],
  ['😤','الزعل والنوبات','وقت الزعل الطفل مش بيسمع. اهدّي الأول، وبعدها اتكلمي وقوليله إيه الصح.'],
  ['📱','الشاشات','أقل من ساعة في اليوم بعد سنتين، ومعاكم مش لوحده، وأحسن حاجة قبل النوم إنكم تقرأوا قصة.'],
  ['🍎','أكل صحي','طبق الطفل: نص خضار وفاكهة، ربع بروتين، ربع نشويات. والميّة أهم من العصير.'],
  ['🏃','الحركة','ساعة حركة في اليوم على الأقل. الجري في الشارع أو النطة في البيت بيفرّق كتير.']
];
RENDER.mother = function(){
  var box = $('#motherList'); if (!box) return;
  box.innerHTML = MOTHER.map(function(m){ return '<div class="panel"><h3>'+m[0]+' '+esc(m[1])+'</h3><p>'+esc(m[2])+'</p></div>'; }).join('');
  adSlot('mother');
};

/* ================= MY STORY (paid) ================= */
var WORLDS = {
  sea:   { name:'البحر', emoji:'🌊', pages:[
    'كان في طفل اسمه {name}، قاعد على الشط بيبص على الموج.',
    '{name} شاف سمكة صغيرة لامعة قرّبت من رجليه وقالت له: تعالى نلعب!',
    '{name} دخل الميّة لحد ركبه، والسمكة كانت بتلفّ حواليه وتضحكه.',
    'فجأة جه موج كبير، والسمكة خافت واختفيت ورا الصخر.',
    '{name} استنى شوية بهدوء، لحد ما السمكة طلّت تاني وقالت له: شكرًا إنك استنيتني.',
    '{name} رجع البيت مبسوط، وحكى لأمه حكاية السمكة قبل ما ينام.' ]},
  forest:{ name:'الغابة', emoji:'🌳', pages:[
    'كان في طفل اسمه {name}، ماشي في غابة خضرا وفي إيده سلة صغيرة.',
    'لقى عصفور صغير واقع من عشّه، وكان خايف جدًا.',
    '{name} قعد جنبه بهدوء، وحط له شوية ميّة في غطا.',
    'العصفور شرب، وبعد شوية قدر يفتح جناحه.',
    '{name} رفعه لفوق، والعصفور طار ولفّ حواليه وقال له: شكرًا يا {name}.',
    '{name} رجع البيت مبسوط، وعرف إن الرحمة بترجّع الفرح.' ]},
  city:  { name:'المدينة', emoji:'🏙️', pages:[
    'كان في طفل اسمه {name}، راكب الأسانسير مع أمه ونازل يلعب تحت.',
    'شاف عجوز واقف على ناصية الشارع مش عارف يعدّي.',
    '{name} قال لأمه: تعالى نساعده يعدّي.',
    'مسكوا إيد العجوز وعدّوا الشارع مع بعض، والعربيات وقفت لهم.',
    'العجوز قال: ربنا يخليك يا {name}، انت ولد محترم.',
    '{name} حسّ إنه كبير، ورجع يلعب وهو مبسوط.' ]}
};
var myRequests = [];
RENDER.mystory = function(){
  var box = $('#myStoryBox'); if (!box) return;
  var html = '<div class="notice">قصة باسم طفلك (200 جنيه): بتكتب اسم الطفل وعمره والعالم اللي يحبه، والقصة بتتكتب لطفلك وبتوصلك هنا على حسابك.</div>';
  if (!has('personal_story')) {
    html += '<div class="panel"><h3>قصة باسم طفلك</h3><p>قصة مكتوبة لطفلك: هو بطلها باسمه، والعالم اللي بيحبه.</p><button class="btn primary wide" onclick="MK.buy(\'personal_story\')">اشتري (200 ج)</button></div>';
    box.innerHTML = html; return;
  }
  html += '<div class="panel"><h3>اطلب القصة</h3>'+
    '<label>اسم الطفل</label><input id="psName" class="field" maxlength="20" placeholder="مثال: ياسين">'+
    '<label>عمر الطفل</label><input id="psAge" class="field" maxlength="12" placeholder="مثال: 4 سنين">'+
    '<label>عالم القصة</label><select id="psWorld" class="field">'+
      Object.keys(WORLDS).map(function(k){ return '<option value="'+k+'">'+WORLDS[k].emoji+' '+WORLDS[k].name+'</option>'; }).join('')+
      '<option value="free">حاجة تانية (اكتبها في الملاحظات)</option></select>'+
    '<label>حاجات تحبها في القصة (اختياري)</label><textarea id="psNotes" class="field" maxlength="400" placeholder="مثال: بيحب القطط، عايزين قصة عن المشاركة"></textarea>'+
    '<button class="btn primary wide" onclick="MK.requestStory()">ابعت الطلب</button></div>';
  html += '<h2>طلباتي</h2><div id="myReqBox" class="panel"><p class="muted">بيتحمّل…</p></div>';
  box.innerHTML = html;
  loadStoryRequests();
};
function loadStoryRequests(){
  var el = document.getElementById('myReqBox'); if (!el) return;
  if (!SB.ready || !S.user) { el.innerHTML = '<p class="muted">محتاج تسجل دخول.</p>'; return; }
  SB.table('mk_story_requests?user_id=eq.'+S.user.id+'&select=id,child_name,child_age,world,status,story,created_at&order=created_at.desc&limit=20')
    .then(function(rows){
      myRequests = rows || [];
      if (!myRequests.length) { el.innerHTML = '<p class="muted">مفيش طلبات بعد.</p>'; return; }
      el.innerHTML = myRequests.map(function(r,i){
        var st = r.status === 'delivered' ? 'جاهزة ✅' : (r.status === 'writing' ? 'بتتكتب' : (r.status === 'canceled' ? 'ملغية' : 'واصلة، مستنية الكتابة'));
        return '<div class="orderrow"><span><b>'+esc(r.child_name)+'</b><br><span class="small">'+esc(st)+'</span></span>'+
          (r.status === 'delivered' ? '<button class="btn sm primary" onclick="MK.readRequest('+i+')">اقرأ</button>' : '')+'</div>';
      }).join('');
    })
    .catch(function(e){ el.innerHTML = '<p class="muted">'+esc(e.message)+'</p>'; });
}
function requestStory(){
  var name = ($('#psName') && $('#psName').value || '').trim();
  var age = ($('#psAge') && $('#psAge').value || '').trim();
  var world = ($('#psWorld') && $('#psWorld').value) || 'sea';
  var notes = ($('#psNotes') && $('#psNotes').value || '').trim();
  if (name.length < 2) { toast('اكتب اسم الطفل'); return; }
  if (!SB.ready || !S.user) { toast('محتاج تسجل دخول الأول'); return; }
  var btn = document.querySelector('#myStoryBox .btn.primary');
  if (btn) { btn.disabled = true; btn.textContent = 'بيبعت…'; }
  SB.req('/rest/v1/mk_story_requests', { method:'POST', prefer:'return=minimal',
      body: { user_id: S.user.id, child_name: name, child_age: age, world: world, notes: notes } })
    .then(function(){ toast('الطلب وصل. بنكتب القصة وهتلاقيها هنا على حسابك.'); RENDER.mystory(); })
    .catch(function(e){ toast('ما وصلش: ' + e.message); if (btn) { btn.disabled = false; btn.textContent = 'ابعت الطلب'; } });
}
function readRequest(i){
  var r = myRequests[i]; if (!r || !r.story) return;
  var box = $('#myStoryBox'); if (!box) return;
  var pages = (r.story.pages || []).map(function(t){ return '<div class="panel"><p style="font-size:17px">'+esc(t)+'</p></div>'; }).join('');
  box.innerHTML = '<button class="btn sm" onclick="MK.go(\'mystory\')">← رجوع</button><h2>'+esc(r.child_name)+'</h2>'+pages;
}


/* ================= FAVORITES + SEARCH ================= */
function toggleFav(id){
  var i = S.favs.indexOf(id);
  if (i >= 0) S.favs.splice(i,1); else S.favs.push(id);
  LS.set('favs', S.favs);
  if (S.screen === 'story') RENDER.story(); else renderFavorites();
}
RENDER.favorites = function(){
  var g = $('#favGrid'); if (!g) return;
  var favs = S.favs.map(storyById).filter(Boolean);
  g.innerHTML = favs.length ? favs.map(function(st){
    return '<div class="card"><img class="thumb" loading="lazy" src="'+esc(coverOf(st))+'" alt=""><h3>'+esc(st.title)+'</h3><div class="foot"><button class="btn sm primary" onclick="MK.openStory(\''+esc(st.id)+'\')">اقرأ</button><button class="btn sm" onclick="MK.toggleFav(\''+esc(st.id)+'\')">✕</button></div></div>';
  }).join('') : '<div class="panel">مفيش حاجة في المفضلة. افتح قصة ودوس 🤍.</div>';
};
function renderFavorites(){ if (S.screen==='favorites') RENDER.favorites(); }
function renderSearch(){
  var q = ($('#searchInput') && $('#searchInput').value || '').trim();
  var g = $('#searchResults'); if (!g) return;
  if (!q) { g.innerHTML = '<p class="muted">اكتب كلمة للبحث.</p>'; return; }
  var res = (D.stories||[]).filter(function(s){ return s.title.indexOf(q) >= 0 || s.id.indexOf(q) >= 0; });
  var lres = (D.letters||[]).filter(function(L){ return L.l === q || L.word.indexOf(q) >= 0 || L.name.indexOf(q) >= 0; });
  var html = res.map(function(st){
    return '<div class="card"><img class="thumb" loading="lazy" src="'+esc(coverOf(st))+'" alt=""><h3>'+esc(st.title)+'</h3><div class="foot"><button class="btn sm primary" onclick="MK.openStory(\''+esc(st.id)+'\')">اقرأ</button></div></div>';
  }).join('');
  html += lres.map(function(L){
    var i = D.letters.indexOf(L);
    return '<div class="card"><div class="icon">'+esc(L.l)+'</div><h3>'+esc(L.name)+' — '+esc(L.word)+'</h3><div class="foot"><button class="btn sm primary" onclick="MK.openLetter('+i+')">افتح</button></div></div>';
  }).join('');
  g.innerHTML = html || '<p class="muted">مفيش نتيجة. جرّب كلمة تانية.</p>';
}

/* ================= SOUND ================= */
var currentAudio = null;
function playSound(file){
  if (!file) return;
  try {
    if (currentAudio) { currentAudio.pause(); currentAudio = null; }
    currentAudio = new Audio(asset(file));
    var p = currentAudio.play();
    if (p && p.catch) p.catch(function(){ toast('التسجيل مش متاح دلوقتي — جرّب مع اتصال بالإنترنت.'); });
  } catch(e){ toast('التسجيل مش متاح دلوقتي.'); }
}

/* ================= PAYWALL ================= */
function paywall(key, title, desc){
  modal('<h2>'+esc(title)+'</h2><p class="muted">'+esc(desc||'')+'</p>'+
    '<p>ده جوه الباقات المدفوعة. السعر '+priceOf(key)+' جنيه.</p>'+
    '<button class="btn primary wide" onclick="MK.closeModal();MK.buy(\''+esc(key)+'\')">شوف الطلب</button>'+
    '<button class="btn wide" style="margin-top:8px" onclick="MK.closeModal()">بعدين</button>');
}
function priceOf(key){
  if (key && key.indexOf('story:') === 0) return 50;
  var p = (D.products||[]).filter(function(x){ return x.key === key; })[0];
  return p ? p.price : 0;
}
function labelOf(key){
  if (key && key.indexOf('story:') === 0) {
    var st = storyById(key.slice(6));
    return st ? 'قصة: ' + st.title : 'قصة';
  }
  var p = (D.products||[]).filter(function(x){ return x.key === key; })[0];
  return p ? p.title : key;
}

/* ================= STORE ================= */
RENDER.store = function(){
  var g = $('#storeGrid'); if (!g) return;
  var items = (D.products||[]).slice();
  g.innerHTML = items.map(function(p){
    var owned = has(p.key);
    return '<div class="card"><div class="icon">'+(p.kind==='bundle'?'🎁':'📦')+'</div>'+
      '<h3>'+esc(p.title)+'</h3><p>'+esc(p.desc||'')+'</p>'+
      '<div class="foot"><span class="price">'+p.price+' جنيه</span>'+
      (owned ? '<span class="tag">مفتوحة في حسابك</span>' : '<button class="btn sm primary" onclick="MK.buy(\''+esc(p.key)+'\')">اطلب</button>')+
      '</div></div>';
  }).join('');
};

/* ================= CHECKOUT ================= */
var lastOrder = null;
RENDER.checkout = function(key){
  if (key) S.cart = [key];
  var cart = S.cart || [];
  var box = $('#checkoutBox'); if (!box) return;
  if (!cart.length) { box.innerHTML = '<p>مفيش حاجة في الطلب.</p><button class="btn" onclick="MK.go(\'store\')">الباقات</button>'; return; }
  var total = cart.reduce(function(a,k){ return a + priceOf(k); }, 0);
  var lines = cart.map(function(k){ return '<div class="orderrow"><span>'+esc(labelOf(k))+'</span><b>'+priceOf(k)+' ج</b></div>'; }).join('');

  if (!SB.ready) {
    box.innerHTML = '<button class="btn sm" onclick="MK.go(\'store\')">← رجوع</button><div class="panel"><h2>الدفع مش متاح دلوقتي</h2><p class="muted">قاعدة البيانات مش متصلة في النسخة دي.</p></div>';
    return;
  }
  if (!S.user) {
    box.innerHTML = '<button class="btn sm" onclick="MK.go(\'store\')">← رجوع</button>'+
      '<div class="panel"><h2>محتاج حساب الأول</h2><p class="muted">الحساب بيثبت إن الباقة تفضل معاك على أي موبايل، ومكانه تشوف طلباتك.</p>'+lines+
      '<div class="orderrow"><b>الإجمالي</b><b>'+total+' ج</b></div>'+
      '<button class="btn primary wide" style="margin-top:10px" onclick="MK.go(\'auth\')">تسجيل الدخول / حساب جديد</button></div>';
    return;
  }
  if (lastOrder && lastOrder.status === 'pending') {
    box.innerHTML = '<button class="btn sm" onclick="MK.go(\'store\')">← رجوع</button>'+
      '<div class="panel"><h2>طلبك اتسجل ✅</h2>'+
      '<p>المرجع: <b style="font-size:20px;letter-spacing:1px">'+esc(lastOrder.ref)+'</b></p>'+
      '<div class="notice">حوّل <b>'+lastOrder.total+' جنيه</b> أورنج كاش على <b>'+esc(CFG.payNumber||'')+'</b>، واكتب المرجع <b>'+esc(lastOrder.ref)+'</b> في ملاحظة التحويل. أول ما نوصل التحويل بنفتح الباقة على حسابك.</div>'+
      '<button class="btn green wide" onclick="MK.markTransfer()">أنا حوّلت المبلغ</button>'+
      '<button class="btn wide" style="margin-top:8px" onclick="MK.go(\'account\')">طلباتي</button></div>';
    return;
  }
  box.innerHTML = '<button class="btn sm" onclick="MK.go(\'store\')">← رجوع</button>'+
    '<div class="panel"><h2>تأكيد الطلب</h2>'+lines+
    '<div class="orderrow"><b>الإجمالي</b><b>'+total+' ج</b></div>'+
    '<div class="notice">الدفع بتحويل <b>أورنج كاش</b> على <b>'+esc(CFG.payNumber||'')+'</b>. بعد ما تسجل الطلب هيديك مرجع تكتبه في ملاحظة التحويل.</div>'+
    '<button class="btn primary wide" onclick="MK.createOrder()">سجّل الطلب واعرض المرجع</button></div>';
};
function createOrder(){
  var cart = S.cart || [];
  if (!cart.length) return;
  var btn = document.querySelector('#checkoutBox .btn.primary');
  if (btn) { btn.disabled = true; btn.textContent = 'بيتسجل…'; }
  SB.req('/rest/v1/mk_orders', { method:'POST', prefer:'return=representation',
      body: cart.map(function(k){ return { user_id: S.user.id, items:[{ key:k }] }; }) })
    .then(function(res){
      var row = (res && res[0]) || null;
      if (!row) throw new Error('no row');
      lastOrder = row;
      RENDER.checkout();
    })
    .catch(function(e){
      toast('الطلب ما اتسجلش: ' + e.message);
      if (btn) { btn.disabled = false; btn.textContent = 'سجّل الطلب واعرض المرجع'; }
    });
}
function markTransfer(){
  if (!lastOrder) return;
  SB.rpc('mk_mark_transfer', { p_order: lastOrder.id })
    .then(function(){ toast('تمام، سجلنا إنك حوّلت. أول ما نوصل التحويل بنفتح الباقة.'); })
    .catch(function(e){ toast('ما قدرناش نسجل: ' + e.message); });
}

/* ================= ACCOUNT ================= */
RENDER.account = function(){
  var box = $('#accountBox'); if (!box) return;
  if (!SB.ready) {
    box.innerHTML = '<h1>حسابي</h1><div class="panel"><p class="muted">الحساب وقاعدة البيانات مش متاحين في النسخة دي.</p></div>';
    return;
  }
  if (!S.user) {
    box.innerHTML = '<h1>حسابي</h1><div class="panel"><p>سجّل دخولك عشان الباقات اللي بتشتريها تفضل معاك، وتشوف طلباتك ونقاط طفلك.</p>'+
      '<button class="btn primary wide" onclick="MK.go(\'auth\')">تسجيل الدخول / حساب جديد</button></div>';
    return;
  }
  var ent = Object.keys(S.ents||{});
  var entTxt = ent.length ? ent.map(function(k){ return '<span class="chip">'+esc(labelOf(k))+'</span>'; }).join(' ') : '<span class="muted">مفيش باقات مفتوحة بعد</span>';
  box.innerHTML = '<h1>حسابي</h1>'+
    '<div class="panel"><h3>'+esc((S.profile && S.profile.name) || 'ولي الأمر')+'</h3>'+
    '<p class="small">'+esc((S.profile && S.profile.email) || '')+'</p>'+
    '<p>النقاط: <b>'+(S.points||0)+'</b></p>'+
    '<p>الباقات: '+entTxt+'</p>'+
    '<div class="row" style="margin-top:8px"><button class="btn gold" onclick="MK.go(\'store\')">الباقات</button>'+
    '<button class="btn" onclick="MK.logout()">خروج</button></div></div>'+
    '<h2>طلباتي</h2><div class="panel" id="ordersBox"><p class="muted">بيتحمّل…</p></div>'+
    (S.profile && S.profile.is_admin ? '<div class="panel"><h3>إدارة</h3><p class="small">انت مسجل كمدير، وعندك كل الطلبات.</p><button class="btn dark wide" onclick="MK.parentGate(\'admin\')">لوحة الطلبات</button></div>' : '')+
    '<div class="panel"><h3>قفل ولي الأمر</h3><p class="small">بيمنع الطفل من فتح لوحة المتابعة والإدارة.</p><button class="btn wide" onclick="MK.parentGate(\'parent\')">افتح لوحة ولي الأمر</button></div>';
  loadOrders();
};
function loadOrders(){
  var box = document.getElementById('ordersBox'); if (!box) return;
  SB.table('mk_orders?user_id=eq.'+S.user.id+'&select=ref,total,status,created_at,items&order=created_at.desc&limit=20')
    .then(function(rows){
      if (!rows || !rows.length) { box.innerHTML = '<p class="muted">مفيش طلبات بعد.</p>'; return; }
      box.innerHTML = rows.map(function(o){
        var items = (o.items||[]).map(function(i){ return labelOf(i.key); }).join(' + ');
        return '<div class="orderrow"><span><b>'+esc(o.ref)+'</b><br><span class="small">'+esc(items)+'</span></span>'+
          '<span style="text-align:left"><b>'+o.total+' ج</b><br><span class="status '+esc(o.status)+'">'+statusTxt(o.status)+'</span></span></div>';
      }).join('');
    })
    .catch(function(e){ box.innerHTML = '<p class="muted">ما قدرناش نجيب الطلبات: '+esc(e.message)+'</p>'; });
}
function statusTxt(s){ return s==='confirmed'?'مؤكد':(s==='rejected'?'مرفوض':'منتظر التحويل'); }

/* ================= AUTH ================= */
var authMode = 'signin';
RENDER.auth = function(){
  var box = $('#authBox'); if (!box) return;
  if (!SB.ready) { box.innerHTML = '<h1>الحساب</h1><div class="panel">قاعدة البيانات مش متصلة.</div>'; return; }
  if (S.user && authMode !== 'reset') { go('account'); return; }
  var head = authMode==='signup' ? 'حساب جديد' : (authMode==='forgot' ? 'نسيت كلمة السر' : (authMode==='reset' ? 'كلمة سر جديدة' : 'تسجيل الدخول'));
  var body = '';
  if (authMode==='signup') {
    body = '<label>الاسم</label><input id="auName" class="field" placeholder="اسمك">'+
      '<label>البريد الإلكتروني</label><input id="auEmail" class="field" type="email" inputmode="email" placeholder="name@mail.com">'+
      '<label>كلمة السر</label><input id="auPass" class="field" type="password" placeholder="6 حروف على الأقل">'+
      '<button class="btn primary wide" onclick="MK.doAuth()">إنشاء الحساب</button>'+
      '<p class="small" style="margin-top:10px">عندك حساب؟ <a href="#" onclick="MK.setAuth(\'signin\');return false">سجّل دخول</a></p>';
  } else if (authMode==='signin') {
    body = '<label>البريد الإلكتروني</label><input id="auEmail" class="field" type="email" inputmode="email" placeholder="name@mail.com">'+
      '<label>كلمة السر</label><input id="auPass" class="field" type="password" placeholder="كلمة السر">'+
      '<button class="btn primary wide" onclick="MK.doAuth()">دخول</button>'+
      '<p class="small" style="margin-top:10px">معندكش حساب؟ <a href="#" onclick="MK.setAuth(\'signup\');return false">اعمل حساب</a></p>'+
      '<p class="small"><a href="#" onclick="MK.setAuth(\'forgot\');return false">نسيت كلمة السر؟</a></p>';
  } else if (authMode==='forgot') {
    body = '<p class="small">اكتب بريدك وهنبعتلك لينك تغيّر منه كلمة السر.</p>'+
      '<label>البريد الإلكتروني</label><input id="auEmail" class="field" type="email" inputmode="email" placeholder="name@mail.com">'+
      '<button class="btn primary wide" onclick="MK.doForgot()">ابعت لينك الاسترجاع</button>'+
      '<p class="small" style="margin-top:10px"><a href="#" onclick="MK.setAuth(\'signin\');return false">رجوع للدخول</a></p>';
  } else {
    body = '<p class="small">اختار كلمة سر جديدة لحسابك.</p>'+
      '<label>كلمة السر الجديدة</label><input id="auPass" class="field" type="password" placeholder="6 حروف على الأقل">'+
      '<label>تأكيد كلمة السر</label><input id="auPass2" class="field" type="password" placeholder="نفس كلمة السر">'+
      '<button class="btn primary wide" onclick="MK.doReset()">احفظ كلمة السر</button>';
  }
  box.innerHTML = '<button class="btn sm" onclick="MK.go(\'account\')">← رجوع</button><h1>'+head+'</h1>'+
    '<div class="panel">'+body+
    '<p class="small">بياناتك محفوظة في قاعدة البيانات ومحمية: كل حساب بيشوف بياناته بس.</p></div>';
};
function doAuth(){
  var email = ($('#auEmail') && $('#auEmail').value || '').trim();
  var pass = ($('#auPass') && $('#auPass').value || '');
  var name = ($('#auName') && $('#auName').value || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('اكتب بريد إلكتروني صحيح'); return; }
  if (pass.length < 6) { toast('كلمة السر 6 حروف على الأقل'); return; }
  var btn = document.querySelector('#authBox .btn.primary');
  if (btn) { btn.disabled = true; btn.textContent = 'لحظة…'; }
  var p = authMode === 'signin' ? SB.signIn(email, pass) : SB.signUp(email, pass, name || email.split('@')[0]);
  p.then(function(){
    if (!SB.session) throw new Error('الحساب اتعمل. سجّل دخول.');
    go('account');
    return loadAccount().then(function(){ if (S.screen === 'account') RENDER.account(); });
  }).catch(function(e){
    toast('ما نجحش: ' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = authMode==='signin'?'دخول':'إنشاء الحساب'; }
  });
}
function doForgot(){
  var email = ($('#auEmail') && $('#auEmail').value || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('اكتب بريد إلكتروني صحيح'); return; }
  var btn = document.querySelector('#authBox .btn.primary');
  if (btn) { btn.disabled = true; btn.textContent = 'بيبعت…'; }
  SB.req('/auth/v1/recover', { method:'POST', body:{ email: email } })
    .then(function(){
      authMode = 'signin'; RENDER.auth();
      toast('بعتنالك لينك على '+email+' — افتحه من الإيميل وغيّر كلمة السر.');
    })
    .catch(function(e){
      if (btn) { btn.disabled = false; btn.textContent = 'ابعت لينك الاسترجاع'; }
      toast('ما اتبعتش: ' + e.message);
    });
}
function doReset(){
  var p1 = (document.getElementById('auPass')||{}).value || '';
  var p2 = (document.getElementById('auPass2')||{}).value || '';
  if (p1.length < 6) { toast('كلمة السر 6 حروف على الأقل'); return; }
  if (p1 !== p2) { toast('كلمتين السر مش زي بعض'); return; }
  SB.req('/auth/v1/user', { method:'PUT', body:{ password: p1 } })
    .then(function(){ authMode = 'signin'; return loadAccount(); })
    .then(function(){ try { history.replaceState(null,'',location.pathname); } catch(e){} go('account'); toast('كلمة السر اتغيرت، انت داخل دلوقتي.'); })
    .catch(function(e){ toast('ما اتغيرتش: ' + e.message); });
}
function logout(){ SB.signOut().then(function(){ S.user=null; S.profile=null; S.ents={}; go('account'); }); }

/* ================= PARENT GATE ================= */
function gate(dest){
  if (S.gateOK) { go(dest); return; }
  if (SB.ready && S.user) {
    SB.rpc('mk_has_pin').then(function(hasPin){
      if (hasPin) modalPin(dest); else modalSetPin(dest);
    }).catch(function(){ modalPin(dest); });
  } else {
    if (S.pinLocal) modalPin(dest); else modalSetPin(dest);
  }
}
function modalPin(dest){
  modal('<h2>🔐 قفل ولي الأمر</h2><p class="small">اكتب رمز ولي الأمر اللي انت ظبطه.</p>'+
    '<input id="pinInput" class="field" type="password" inputmode="numeric" maxlength="8" placeholder="الرمز">'+
    '<button class="btn primary wide" onclick="MK.checkPin(\''+dest+'\')">فتح</button>');
  setTimeout(function(){ var el=document.getElementById('pinInput'); if(el) el.focus(); }, 60);
}
function modalSetPin(dest){
  modal('<h2>🔐 ظبط رمز ولي الأمر</h2><p class="small">اختار رمز من 4 أرقام على الأقل. الرمز ده بيفتح لوحة المتابعة والإدارة، ومش بيظهر في أي مكان.</p>'+
    '<input id="pinNew" class="field" type="password" inputmode="numeric" maxlength="8" placeholder="الرمز الجديد">'+
    '<input id="pinNew2" class="field" type="password" inputmode="numeric" maxlength="8" placeholder="تأكيد الرمز">'+
    '<button class="btn primary wide" onclick="MK.savePin(\''+dest+'\')">حفظ الرمز</button>');
}
function savePin(dest){
  var a = (document.getElementById('pinNew')||{}).value || '';
  var b = (document.getElementById('pinNew2')||{}).value || '';
  if (a.length < 4) { toast('الرمز 4 أرقام على الأقل'); return; }
  if (a !== b) { toast('الرمزين مش زي بعض'); return; }
  if (SB.ready && S.user) {
    SB.rpc('mk_set_pin', { p_pin: a }).then(function(){ S.gateOK = true; closeModal(); go(dest); })
      .catch(function(e){ toast('ما اتحفظش: ' + e.message); });
  } else {
    sha(a).then(function(h){ S.pinLocal = h; LS.set('pin', h); S.gateOK = true; closeModal(); go(dest); });
  }
}
function checkPin(dest){
  var v = (document.getElementById('pinInput')||{}).value || '';
  if (SB.ready && S.user) {
    SB.rpc('mk_check_pin', { p_pin: v }).then(function(ok){
      if (ok) { S.gateOK = true; closeModal(); go(dest); } else toast('الرمز غلط');
    }).catch(function(e){ toast('ما قدرناش نتحقق: ' + e.message); });
  } else {
    sha(v).then(function(h){ if (h === S.pinLocal) { S.gateOK = true; closeModal(); go(dest); } else toast('الرمز غلط'); });
  }
}
function sha(s){
  if (window.crypto && crypto.subtle && crypto.subtle.digest) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode('mk:'+s)).then(function(buf){
      return Array.prototype.map.call(new Uint8Array(buf), function(b){ return ('0'+b.toString(16)).slice(-2); }).join('');
    });
  }
  var h = 0; for (var i=0;i<s.length;i++){ h = (h*31 + s.charCodeAt(i)) | 0; }
  return Promise.resolve('x' + h);
}

/* ================= PARENT DASHBOARD ================= */
RENDER.parent = function(){
  var box = $('#parentBox'); if (!box) return;
  var kid = LS.get('kid','');
  box.innerHTML = '<button class="btn sm" onclick="MK.go(\'home\')">← الرئيسية</button>'+
    '<h1>👤 لوحة ولي الأمر</h1>'+
    '<div class="panel"><h3>بيانات الطفل</h3>'+
    '<label>اسم الطفل</label><input id="kidName" class="field" value="'+esc(kid)+'" placeholder="اسم طفلك">'+
    '<label>عمر الطفل</label><select id="kidAge" class="field">'+
      ['','0','1','2','4','6'].map(function(v){ return '<option value="'+v+'" '+(S.age===v?'selected':'')+'>'+(v===''?'غير محدد':ageHint(v).split(':')[0])+'</option>'; }).join('')+
    '</select>'+
    '<button class="btn primary wide" onclick="MK.saveKid()">حفظ</button></div>'+
    '<div class="panel"><h3>التقدم</h3><p>النقاط: <b>'+(S.points||0)+'</b></p>'+
    '<p class="small">النقاط بتتجمع مع كل قصة أو لعبة أو سورة.</p>'+
    (S.user ? '<p class="small">محفوظة على الحساب: '+esc((S.profile&&S.profile.email)||'')+'</p>' : '<p class="small">محفوظة على الجهاز. اعمل حساب عشان تفضل معاك.</p>')+
    '</div>'+
    '<div class="panel"><h3>الطلبات</h3><div id="parentOrders"><p class="muted">'+(S.user?'بيتحمّل…':'محتاج حساب عشان تشوف الطلبات.')+'</p></div></div>'+
    (S.user && S.profile && S.profile.is_admin ? '<div class="panel"><button class="btn dark wide" onclick="MK.go(\'admin\')">لوحة إدارة الطلبات (كل الطلبات)</button></div>' : '');
  if (S.user) {
    SB.table('mk_orders?user_id=eq.'+S.user.id+'&select=ref,total,status,created_at&order=created_at.desc&limit=10')
      .then(function(rows){
        var el = document.getElementById('parentOrders'); if (!el) return;
        el.innerHTML = (rows&&rows.length) ? rows.map(function(o){
          return '<div class="orderrow"><span><b>'+esc(o.ref)+'</b></span><span>'+o.total+' ج <span class="status '+esc(o.status)+'">'+statusTxt(o.status)+'</span></span></div>';
        }).join('') : '<p class="muted">مفيش طلبات.</p>';
      }).catch(function(){});
  }
};
function saveKid(){
  var n = (document.getElementById('kidName')||{}).value || '';
  var a = (document.getElementById('kidAge')||{}).value || '';
  LS.set('kid', n.trim()); S.age = a; LS.set('age', a);
  toast('اتحفظ');
}

/* ================= ADMIN ================= */
RENDER.admin = function(){
  var box = $('#adminBox'); if (!box) return;
  if (!(S.user && S.profile && S.profile.is_admin)) {
    box.innerHTML = '<button class="btn sm" onclick="MK.go(\'account\')">← حسابي</button><div class="panel"><h2>الإدارة</h2><p class="muted">الصفحة دي لحساب الإدارة فقط.</p></div>';
    return;
  }
  box.innerHTML = '<button class="btn sm" onclick="MK.go(\'account\')">← حسابي</button><h1>🛠️ إدارة الطلبات</h1>'+
    '<div class="notice">كل طلب جاي من الموقع بيتسجل هنا. راجع التحويل على أورنج كاش، وبعدها دوس «تأكيد» عشان الباقة تتفتح على حساب صاحب الطلب.</div>'+
    '<div class="panel" id="adminOrders"><p class="muted">بيتحمّل…</p></div>'+
    '<h2>طلبات القصص المخصصة</h2>'+
    '<div class="panel" id="adminStories"><p class="muted">بيتحمّل…</p></div>';
  SB.table('mk_orders?select=id,ref,email,total,status,created_at,items,note&order=created_at.desc&limit=50')
    .then(function(rows){
      var el = document.getElementById('adminOrders'); if (!el) return;
      if (!rows || !rows.length) { el.innerHTML = '<p class="muted">مفيش طلبات.</p>'; return; }
      el.innerHTML = rows.map(function(o){
        var items = (o.items||[]).map(function(i){ return labelOf(i.key); }).join(' + ');
        var when = new Date(o.created_at).toLocaleString('ar-EG');
        return '<div class="orderrow" style="align-items:flex-start;flex-direction:column;gap:4px">'+
          '<div style="display:flex;justify-content:space-between;width:100%"><b>'+esc(o.ref)+'</b><span class="status '+esc(o.status)+'">'+statusTxt(o.status)+'</span></div>'+
          '<div class="small">'+esc(items)+' — <b>'+o.total+' ج</b></div>'+
          '<div class="small">'+esc(o.email||'')+' · '+esc(when)+'</div>'+
          (o.note ? '<div class="small">ملاحظة: '+esc(o.note)+'</div>' : '')+
          (o.status==='pending' ? '<div class="row tight" style="margin-top:6px"><button class="btn sm green" onclick="MK.adminAct(\''+o.id+'\',true)">✅ تأكيد وفتح الباقة</button><button class="btn sm danger" onclick="MK.adminAct(\''+o.id+'\',false)">✕ رفض</button></div>' : '')+
          '</div>';
      }).join('');
    })
    .catch(function(e){ var el=document.getElementById('adminOrders'); if (el) el.innerHTML = '<p class="muted">'+esc(e.message)+'</p>'; });
  loadAdminStories();
};
function loadAdminStories(){
  var el = document.getElementById('adminStories'); if (!el) return;
  SB.table('mk_story_requests?select=id,email,child_name,child_age,world,notes,status,story,created_at&order=created_at.desc&limit=50')
    .then(function(rows){
      if (!rows || !rows.length) { el.innerHTML = '<p class="muted">مفيش طلبات قصص.</p>'; return; }
      el.innerHTML = rows.map(function(r){
        var when = new Date(r.created_at).toLocaleString('ar-EG');
        var pages = r.story && r.story.pages ? r.story.pages.join('\n\n') : '';
        var st = r.status === 'delivered' ? 'اتسلمت' : (r.status === 'writing' ? 'بتتكتب' : 'جديدة');
        return '<div style="border-bottom:1px solid var(--line);padding:10px 0">'+
          '<div class="row tight" style="justify-content:space-between"><b>'+esc(r.child_name)+'</b><span class="status '+esc(r.status)+'">'+esc(st)+'</span></div>'+
          '<div class="small">'+esc(r.child_age||'')+' · '+esc(r.world||'')+' · '+esc(r.email||'')+' · '+esc(when)+'</div>'+
          (r.notes ? '<div class="small">ملاحظات: '+esc(r.notes)+'</div>' : '')+
          '<textarea class="field" id="storyPages-'+r.id+'" placeholder="اكتب صفحات القصة هنا، كل صفحة وبينها سطر فاضي">'+esc(pages)+'</textarea>'+
          '<div class="row tight"><button class="btn sm green" onclick="MK.deliverStory(\''+r.id+'\')">✅ سلّم القصة</button>'+
          '<button class="btn sm" onclick="MK.storyMark(\''+r.id+'\',\'writing\')">قيد الكتابة</button></div>'+
          '</div>';
      }).join('');
    })
    .catch(function(e){ el.innerHTML = '<p class="muted">'+esc(e.message)+'</p>'; });
}
function deliverStory(id){
  var ta = document.getElementById('storyPages-'+id);
  var raw = (ta && ta.value || '').trim();
  if (raw.length < 30) { toast('اكتب صفحات القصة الأول'); return; }
  var pages = raw.split(/\n\s*\n/).map(function(x){ return x.trim(); }).filter(function(x){ return x.length; });
  SB.rpc('mk_story_deliver', { p_request: id, p_pages: pages })
    .then(function(){ toast('القصة اتسلمت ووصلت لحساب صاحبها'); loadAdminStories(); })
    .catch(function(e){ toast('ما اتسلمتش: ' + e.message); });
}
function storyMark(id, st){
  SB.rpc('mk_story_status', { p_request: id, p_status: st })
    .then(function(){ loadAdminStories(); })
    .catch(function(e){ toast(e.message); });
}
function adminAct(id, ok){
  SB.rpc('mk_confirm_order', { p_order: id, p_ok: ok })
    .then(function(){ toast(ok?'اتأكد واتفتحت الباقة':'اترفض'); lastEnts = 0; loadAccount().then(function(){ RENDER.admin(); }); })
    .catch(function(e){ toast('ما نفذش: ' + e.message); });
}

/* ================= STATIC ================= */
RENDER.faq = function(){
  var el = $('#faqList'); if (!el) return;
  var q = [
    ['إيه اللي مجاني؟','القرآن الكريم، الأذكار والأحاديث، أصوات الحيوانات، 3 قصص كاملة، وكل صفحات الحروف.'],
    ['إزاي أشتري؟','اختار الباقة، سجّل حساب، وهتطلعلك مرجع طلب. حوّل المبلغ أورنج كاش واكتب المرجع، وأول ما نوصل التحويل الباقة بتتفتح على حسابك.'],
    ['الباقة بتفضل معايا؟','أيوه، مربوطة بالحساب مش بالجهاز. سجّل دخول من أي موبايل وهتلاقيها.'],
    ['الأسعار كام؟','قصة واحدة 50، التلوين 50، الألعاب 50، التعلم المبكر 100، كل القصص 200، قصة باسم طفلك 200، وكل حاجة 500 جنيه.'],
    ['فيه إعلانات على شاشات الأطفال؟','لأ. الإعلانات (لما تتفعّل) بتظهر في صفحات الأم والأسئلة الشائعة والخصوصية فقط، وبتكون غير مخصصة لأن الموقع موجّه للأطفال.'],
    ['الأصوات دي حقيقية؟','أيوه، تسجيلات حيوانات حقيقية بتراخيص مكتوبة في صفحة المصادر. مفيش أصوات مصطنعة ولا قراءة آلية.']
  ];
  el.innerHTML = q.map(function(x){ return '<div class="chapter"><h3>'+esc(x[0])+'</h3><p>'+esc(x[1])+'</p></div>'; }).join('');
  adSlot('faq');
};
RENDER.about = function(){ adSlot('about'); };
RENDER.credits = function(){
  var el = $('#creditList'); if (!el) return;
  var c = window.ANIMAL_CREDITS || [];
  el.innerHTML = c.map(function(x){
    return '<div class="chapter"><b>'+esc(x.animal||x.key)+'</b><br><span class="small">'+esc(x.license||'')+'</span><br>'+
      '<a href="'+esc(x.source||'#')+'" target="_blank" rel="noopener">'+esc(x.title||x.source||'')+'</a></div>';
  }).join('') || '<p class="muted">مفيش بيانات.</p>';
};
RENDER.search = function(){ renderSearch(); };

/* ================= EXPORTS ================= */
MK.openStory = function(id){ reader.id = id; reader.page = 0; go('story'); };
MK.page = function(d){
  var st = storyById(reader.id); if (!st) return;
  reader.page = Math.min(st.pages.length-1, Math.max(0, reader.page + d));
  RENDER.story();
};
MK.openLetter = function(i){ curLetter = i; go('letter'); };
MK.stepLetter = function(d){ curLetter = Math.min((D.letters||[]).length-1, Math.max(0, curLetter + d)); go('letter'); };
MK.playSound = playSound;
MK.clearTrace = function(){ var c=document.getElementById('trace'); if (c && traceCtx){ traceCtx.clearRect(0,0,c.width,c.height); traceInk=0; initTrace(); } };
MK.doneTrace = function(){ if (traceInk > 20) { award('t:'+curLetter, 10); toast('أحسنت! اتكتبت ✍️'); } else { toast('اكتب الحرف الأول بإيدك.'); } };
MK.memory = memGame;
MK.quiz = quizGame;
MK.answer = answerQuiz;
MK.pattern = patternGame;
MK.patternAnswer = patternAnswer;
MK.template = function(kind){
  var i = TEMPLATES.map(function(t){ return t[0]; }).indexOf(kind);
  if (i > 1 && !has('colouring')) { paywall('colouring','باقة التلوين','كل صفحات التلوين'); return; }
  curTemplate = kind; initCanvas(); RENDER.coloring();
};
MK.setColor = function(c){
  curColor = c;
  var sws = document.querySelectorAll('.swatch');
  for (var i=0;i<sws.length;i++) sws[i].classList.remove('on');
};
MK.clearCanvas = function(){ if (colorCtx) initCanvas(); };
MK.saveCanvas = function(){
  var c = document.getElementById('canvas'); if (!c) return;
  try {
    var a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = 'mom-kids.png'; a.click();
    award('c:'+curTemplate, 10);
  } catch(e){ toast('الحفظ مش متاح.'); }
};
MK.loadSurah = loadSurah;
MK.filterSurahs = filterSurahs;
MK.buy = function(key){ if (!key) return; S.cart = [key]; lastOrder = null; go('checkout'); };
MK.createOrder = createOrder;
MK.markTransfer = markTransfer;
MK.renderSearch = renderSearch;
MK.toggleFav = toggleFav;
MK.requestStory = requestStory;
MK.readRequest = readRequest;
MK.deliverStory = deliverStory;
MK.storyMark = storyMark;
MK.doForgot = doForgot;
MK.doReset = doReset;
MK.setAuth = function(m){ authMode = m; RENDER.auth(); };
MK.doAuth = doAuth;
MK.toggleAuth = function(){ authMode = authMode === 'signin' ? 'signup' : 'signin'; RENDER.auth(); };
MK.logout = logout;
MK.checkPin = checkPin;
MK.savePin = savePin;
MK.saveKid = saveKid;
MK.adminAct = adminAct;
MK.loadOrders = loadOrders;

/* ================= INIT ================= */
SB.init();
if (CFG.payNumber) {} else { CFG.payNumber = ''; }
/* password-recovery link: #access_token=...&type=recovery */
(function(){
  var h = location.hash || '';
  if (h.indexOf('access_token=') >= 0 && h.indexOf('type=recovery') >= 0) {
    var q = {};
    h.replace(/^#/, '').split('&').forEach(function(kv){ var p = kv.split('='); q[p[0]] = decodeURIComponent(p[1]||''); });
    if (q.access_token) {
      SB.save({ access_token: q.access_token, refresh_token: q.refresh_token || '', expires_at: Math.floor(Date.now()/1000) + 3600 });
      authMode = 'reset';
    }
  }
})();
loadAccount().then(function(){
  if (authMode === 'reset') { go('auth'); return; }
  var h = (location.hash||'').replace('#','');
  go(SCREENS.indexOf(h) >= 0 ? h : 'home');
});
window.addEventListener('hashchange', function(){
  var h = (location.hash||'').replace('#','');
  if (SCREENS.indexOf(h) >= 0) go(h);
});
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  window.addEventListener('load', function(){ navigator.serviceWorker.register('sw.js').catch(function(){}); });
}
})();
