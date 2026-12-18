'use strict';

const $ = selector => document.querySelector(selector);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const prefix = 'taoli-hongbao-2026-autumn:';
const icon = name => '<svg aria-hidden="true" class="icon"><use href="#v-' + name + '"/></svg>';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const memory = new Map();

function store(key, value) {
  memory.set(key, value);
  try {localStorage.setItem(prefix + key, JSON.stringify(value));}
  catch {notify('浏览器未允许保存，本轮记录只在当前页面有效');}
}
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(prefix + key);
    if (raw !== null) return JSON.parse(raw);
  } catch {}
  return memory.get(key) ?? fallback;
}
let noticeTimer;
function notify(message) {
  const el = $('#notice');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => el.hidden = true, 3800);
}

// 在五个合法分值上对正态密度重新归一化。对称性使单包期望严格等于 20。
const amounts = [10, 15, 20, 25, 30];
const weights = amounts.map(x => Math.exp(-0.5 * ((x - 20) / 5) ** 2));
const weightSum = weights.reduce((a, b) => a + b, 0);
function sample(u) {
  let remaining = u * weightSum;
  for (let i = 0; i < weights.length; i++) {
    remaining -= weights[i];
    if (remaining < 0) return amounts[i];
  }
  return amounts.at(-1);
}
function drawPoints(quantity) {
  const random = crypto.getRandomValues(new Uint32Array(quantity));
  return Array.from(random, v => sample(v / 4294967296));
}
function stats(points) {
  return {
    sum: points.reduce((a, b) => a + b, 0),
    lucky: points.filter(v => v === 30).length,
    count: points.length
  };
}

const draw = $('#draw');
const result = $('#result');
const historyBox = $('#history');
const confirmBox = $('#confirm');
const classMenu = $('#classMenu');
let group, selected, records, busy = false;
const nameAt = i => group.names?.[i] ?? String(i + 1).padStart(2, '0') + ' 号';
const recordKey = () => (group.names ? 'class:' : 'demo:') + group.id;
const recordFor = i => records.find(row => row.index === i);
const available = () => group.quotas.map((_,i) => i).filter(i => !recordFor(i));

function loadRecords() {
  const saved = read(recordKey(), []);
  if (!Array.isArray(saved)) return [];
  const seen = new Set();
  return saved.filter(r => {
    if (!r || !Number.isInteger(r.index) || seen.has(r.index) || !Array.isArray(r.points) ||
        r.points.length !== group.quotas[r.index] || !r.points.every(x => amounts.includes(x))) return false;
    seen.add(r.index);
    return true;
  });
}

function setGroup(next) {
  if (busy || $('dialog[open]')) return;
  setMenu(false);
  group = next;
  records = loadRecords();
  selected = available()[0];
  $('#classButton span').textContent = group.label;
  $('#classButton').setAttribute('aria-label', '切换班级，当前为' + group.label);
  document.title = group.label + ' · 积分红包';
  for (const [i,btn] of [...classMenu.children].entries()) {
    const current = classes[i] === group;
    btn.classList.toggle('active', current);
    btn.querySelector('svg').style.visibility = current ? '' : 'hidden';
  }
  const roster = $('#roster');
  roster.replaceChildren();
  roster.classList.toggle('large',group.quotas.length > 10);
  group.quotas.forEach((_,i) => {
    const btn = document.createElement('button');
    btn.className = 'student';
    btn.innerHTML = '<span class="tick">' + icon('check') + '</span>';
    btn.append(nameAt(i));
    btn.onclick = () => {
      if (busy) return;
      const record = recordFor(i);
      if (record) return reveal(record, true);
      select(i);
    };
    roster.append(btn);
  });
  refresh();
}

function refresh() {
  const total = group.quotas.length, taken = records.length;
  if (selected === undefined || recordFor(selected)) selected = available()[0];
  [...$('#roster').children].forEach((button, i) => {
    const done = Boolean(recordFor(i));
    button.classList.toggle('done', done);
    button.setAttribute('aria-pressed', String(i === selected));
    button.setAttribute('aria-label', nameAt(i) + (done ? '，查看已抽结果' : ''));
    button.title = done ? '查看已抽结果' : '';
  });
  $('#counter').innerHTML = '已抽 <strong>' + taken + '</strong> / ' + total + ' 人';
  $('#bar').style.width = (taken * 100 / total) + '%';
  const end = taken === total;
  $('#call').textContent = end ? '查看记录' : '拆红包';
  draw.setAttribute('aria-label', end ? '查看记录' : '为' + nameAt(selected) + '拆红包');
  $('#random').disabled = end || busy;
  draw.disabled = busy;
}

function select(i) {
  selected = i;
  refresh();
  sound('select');
}
$('#random').onclick = () => {
  if (busy) return;
  const options = available();
  const pool = options.length > 1 ? options.filter(i => i !== selected) : options;
  if (pool.length) select(pool[Math.floor(Math.random() * pool.length)]);
};

function setMenu(open) {
  classMenu.hidden = !open;
  $('#classButton').setAttribute('aria-expanded', String(open));
}
for (const g of classes) {
  const btn = document.createElement('button');
  btn.innerHTML = icon('check');
  btn.prepend(g.label);
  btn.onclick = () => {
    if (busy) return;
    setGroup(g);
    if (location.hash !== '#' + g.id) location.hash = g.id;
    $('#classButton').focus({preventScroll:true});
  };
  classMenu.append(btn);
}
$('#classButton').onclick = () => {if (!busy) setMenu(classMenu.hidden);};
document.addEventListener('click', e => {if(!e.target.closest('.class-switch')) setMenu(false);});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !classMenu.hidden) {
    setMenu(false);
    $('#classButton').focus({preventScroll:true});
  }
});
function matchClass() {
  const target = classes.find(g => g.id === location.hash.slice(1).split('-')[0]) ?? classes[0];
  if (target !== group) setGroup(target);
}
addEventListener('hashchange', matchClass);

draw.onclick = async () => {
  if (busy || $('dialog[open]')) return;
  if (selected === undefined) return showHistory();
  busy = true;
  draw.disabled = true;
  $('#random').disabled = true;
  const index = selected;
  const claim = () => {
    records = loadRecords();
    if (recordFor(index)) return null;
    const entry = {index, points: drawPoints(group.quotas[index])};
    records.push(entry);
    // 先保存再播动画，途中刷新也能找回同一份结果。
    store(recordKey(), records);
    return entry;
  };
  const entry = navigator.locks ? await navigator.locks.request(prefix + recordKey(), claim) : claim();
  if (entry) {
    sound('opening');
    draw.classList.add('opening');
    if (!reduced.matches) await wait(740);
    draw.classList.remove('opening');
  }
  busy = false;
  refresh();
  reveal(entry || recordFor(index), !entry);
};

function reveal(entry, replay = false) {
  const {sum,lucky,count} = stats(entry.points);
  result.classList.toggle('jackpot', lucky > 0);
  $('#congrats').textContent = replay ? '抽取结果' : lucky ? '好运爆棚' : '红包来啦';
  $('#winner').textContent = (replay ? '' : '恭喜 ') + nameAt(entry.index);
  $('#sum').textContent = sum;
  $('#breakdown').innerHTML = '共 <b>' + count + '</b> 个红包　·　30 分红包 <b>' + lucky + '</b> 个';
  const packets = $('#packets');
  packets.replaceChildren(...entry.points.map(value => {
    const packet = document.createElement('span');
    packet.className = 'packet' + (value === 30 ? ' lucky' : '');
    packet.textContent = value;
    packet.setAttribute('aria-label',value + ' 分');
    return packet;
  }));
  const end = selected === undefined;
  $('#next span').textContent = replay ? '返回' : end ? '查看记录' : '下一位';
  $('#next').onclick = () => {
    result.close();
    if (end && !replay) showHistory();
  };
  result.showModal();
  result.scrollTop = 0;
  if (!replay) {
    sound(lucky ? 'jackpot' : 'win');
    if (!reduced.matches) celebrate(lucky > 0);
  }
}
$('#result .close').onclick = () => result.close();
result.addEventListener('close', () => {
  stopCelebration();
  matchClass();
  draw.focus({preventScroll:true});
});

function renderHistory() {
  $('#historyClass').textContent = group.label + '　·　已抽 ' + records.length + ' / ' + group.quotas.length + ' 人';
  const tbody = $('tbody');
  tbody.replaceChildren();
  for (const entry of [...records].reverse()) {
    const {count,lucky,sum} = stats(entry.points);
    const row = tbody.insertRow();
    [nameAt(entry.index), count, lucky, sum].forEach((val,i) => {
      const cell = row.insertCell();
      cell.textContent = val;
      if (i === 2 && lucky) cell.className = 'hit';
    });
  }
  $('#empty').hidden = records.length > 0;
  $('#reset').hidden = !records.length;
}
function showHistory() {
  if (busy) return;
  renderHistory();
  historyBox.showModal();
  $('.ledger').scrollTop = 0;
}
$('#historyButton').onclick = showHistory;
$('#history .close').onclick = $('.close-history').onclick = () => historyBox.close();
historyBox.addEventListener('close',matchClass);
$('#reset').onclick = () => {
  $('#warning').textContent = '将清空' + group.label + '本轮的抽取记录，其他班级不受影响。清空后无法恢复。';
  confirmBox.showModal();
};
$('#cancel').onclick = () => confirmBox.close();
$('#clear').onclick = () => {
  records = [];
  store(recordKey(),records);
  selected = 0;
  confirmBox.close();
  historyBox.close();
  refresh();
};
addEventListener('storage', event => {
  if (!group || event.key !== prefix + recordKey() || busy) return;
  records = loadRecords();
  refresh();
  if (historyBox.open) renderHistory();
});

let enabled = read('sound',true);
let context;
function sound(event) {
  if (!enabled) return;
  try {
    context ||= new (window.AudioContext || window.webkitAudioContext)();
    if (context.state === 'suspended') context.resume();
    const notes = {
      select:[740],opening:[392,494,587,740],win:[659,784,988,1319],
      jackpot:[523,659,784,1047,1319,1568,2093]
    }[event];
    const short = event === 'select' || event === 'opening';
    const duration = short ? .14 : .55;
    notes.forEach((freq,i) => {
      const start = context.currentTime + i * (event === 'opening' ? .14 : .095);
      const oscillator = context.createOscillator(), volume = context.createGain();
      oscillator.frequency.value = freq;
      oscillator.type = 'sine';
      volume.gain.setValueAtTime(.0001, start);
      volume.gain.exponentialRampToValueAtTime(short ? .075 : .105, start + .012);
      volume.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(volume).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + .02);
    });
  } catch { /* 没有音频支持时仍可正常抽取 */ }
}
function tool(button, name, label) {
  button.title = label;
  button.setAttribute('aria-label',label);
  button.querySelector('use').setAttribute('href','#v-' + name);
}
function updateSound() {
  tool($('#audioButton'), enabled?'sound':'mute', enabled?'关闭音效':'开启音效');
}
$('#audioButton').onclick = () => {
  enabled = !enabled;
  store('sound',enabled);
  updateSound();
  sound('select');
};
const full = $('#fullButton');
if (document.fullscreenEnabled) {
  full.hidden = false;
  const updateFull = () => tool(full,document.fullscreenElement?'contract':'expand',document.fullscreenElement?'退出全屏':'全屏');
  document.addEventListener('fullscreenchange',updateFull);
  updateFull();
  full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {notify('当前浏览器无法全屏');}
  };
}

const canvas = $('canvas');
let frame;
function stopCelebration() {
  cancelAnimationFrame(frame);
  canvas.width = 0;
}
function celebrate(special) {
  stopCelebration();
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(devicePixelRatio, 2);
  const w = innerWidth, h = innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr,dpr);
  const parts = [];
  const random = Math.random;
  const palette = ['#ffad16','#fff5ac','#fff9d9','#ff6a45','#ffbb24'];
  const extent = Math.min(w, h, 850);
  const start = performance.now();
  for (let i=0;i<82;i++) {
    const side = i%2;
    parts.push({type:'paper',time:random()*.25,life:1.3 + random()*1.25,
      x:w*side,y:h*.78,vx:(side?-1:1)*extent*(.07 + random()*.68),
      vy:-h*(.82 + random()*.85),g:h*1.65,color:palette[i%palette.length],
      spin:random()*12-6, size:4 + random()*7});
  }
  if (special) {
    for (const [x,y,t] of [[.19,.26,.02],[.82,.23,.13],[.11,.47,.7],[.87,.45,.9],[.32,.17,1.34],[.73,.14,1.61]]) {
      for (let i=0;i<56;i++) {
        const a = i * Math.PI/28, speed = extent*(.13+random()*.25);
        parts.push({type:'spark',x:w*x,y:h*y,time:t,vx:speed*Math.sin(a),vy:speed*Math.cos(a),
          life:.6+random()*.52,g:extent*.44, color:palette[i%3],size:1+random()*1.8});
      }
    }
  }
  const tick = now => {
    const elapsed = (now-start)/1000;
    ctx.clearRect(0,0,w,h);
    for (const p of parts) {
      const t = elapsed - p.time;
      if (t < 0 || t > p.life) continue;
      const x = p.x+p.vx*t, y = p.y+p.vy*t+.5*p.g*t*t;
      const s = p.size;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (p.life-t)*2.3);
      if (p.type === 'paper') {
        ctx.translate(x,y);
        ctx.rotate(p.spin*t);
        ctx.fillStyle = p.color;
        ctx.fillRect(-s/2, -s/2, s*.65, s*1.4*Math.cos(8*t));
      } else {
        ctx.lineCap = 'round';
        ctx.strokeStyle = p.color;
        ctx.lineWidth = s;
        ctx.beginPath();
        ctx.moveTo(x,y);
        ctx.lineTo(x-p.vx*.065,y-(p.vy+p.g*t)*.065);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (elapsed < (special?2.8:2.6)) frame = requestAnimationFrame(tick);
    else stopCelebration();
  };
  frame = requestAnimationFrame(tick);
}

function decorate() {
  const ornaments = [
    [5,21,15],[17,15,9],[12,69,14],[6,81,8],[49,20,17],[49,73,12],[45,87,6],
    [72,12,11],[94,26,17],[96,71,13],[91,86,9],[57,90,13],[24,89,10],[38,11,13],
    [9,33,21,31],[6,58,18,-42],[18,76,13,-24],[45,30,17,-72],[49,61,13,29],
    [60,13,13,-56],[93,50,24,-36],[82,87,23,47],[70,91,10,-16],[32,94,17,-74]
  ];
  for (let i=0;i<44;i++) ornaments.push([(i*29+13)%98,(i*i*13+11*i+9)%96,2+i%4]);
  ornaments.forEach(([x,y,s,r],i) => {
    const el = document.createElement('i');
    el.className = r?'strip':s<6?'dot':'star';
    el.style.cssText = 'left:'+x+'%;top:'+y+'%;--s:'+s+'px;--r:'+(r||0)+'deg;--c:'+(s<6?'#ffd46f93':'#ffe87d')+';--d:-'+(i*.63)+'s';
    $('#ornaments').append(el);
  });
}
// 教师入口通过本机窗口间消息传递姓名。网址、请求和永久存储中不包含名单。
function start() {
  const classroomLaunch = /^#g[45]-class$/.test(location.hash);
  if (group || classes[0].names) return matchClass();
  const key = prefix + 'names';
  const valid = lists => Array.isArray(lists) && lists.length === classes.length &&
    lists.every((names, i) => Array.isArray(names) && names.length === classes[i].quotas.length &&
      names.every(n => typeof n === 'string' && n.length > 0 && n.length < 12));
  const activate = lists => {
    classes.forEach((g,i) => g.names = lists[i]);
    matchClass();
  };
  if (classroomLaunch && window.opener) {
    const teacher = window.opener;
    const lockUI = locked => { $('header').inert = $('main').inert = locked; };
    lockUI(true);
    function receive(event) {
      if (event.source !== teacher || event.origin !== 'null' ||
          event.data?.type !== 'hongbao-rosters' || !valid(event.data.names)) return;
      removeEventListener('message', receive);
      clearTimeout(timeout);
      try {sessionStorage.setItem(key,JSON.stringify(event.data.names));} catch {}
      history.replaceState(null, '', location.pathname + location.hash.replace('-class',''));
      lockUI(false);
      activate(event.data.names);
      teacher.postMessage('hongbao-received','*');
      window.opener = null;
    }
    const timeout = setTimeout(() => {
      removeEventListener('message', receive);
      lockUI(false);
      matchClass();
      notify('未载入姓名，当前为编号演示版');
    },5000);
    addEventListener('message', receive);
    teacher.postMessage('hongbao-ready','*');
    return;
  }
  let cached;
  try {cached = JSON.parse(sessionStorage.getItem(key));} catch {}
  if (valid(cached)) activate(cached);
  else matchClass();
}
decorate();
updateSound();
start();
