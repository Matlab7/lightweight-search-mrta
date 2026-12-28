// The page around the films: play what is in view, the story in one go, the results table, and the live replay on demand.
const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const av1 = document.createElement('video').canPlayType('video/mp4; codecs="av01.0.08M.10"');
const file = film => `video/${film}${av1 ? '.av1' : ''}.mp4`; // the same choice as the <source> elements make

function button(cls, name, label, act) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = cls; b.innerHTML = icon(name); b.setAttribute('aria-label', label);
  b.addEventListener('click', act);
  return b;
}
const face = (b, name, label) => { $('use', b).setAttribute('href', `#${name}`); b.setAttribute('aria-label', label); };

// ---- films play while they are in view, one at a time ---------------------------------------------------------------
const films = $$('video[data-film]').map(video => {
  const f = { video, name: video.dataset.film, seen: 0, held: calm.matches }; // held: the reader has stopped it
  video.controls = false;
  f.toggle = button('round', 'pause', 'Pause the film', () => { f.held = !video.paused; f.held ? video.pause() : start(f); });
  const show = () => face(f.toggle, video.paused ? 'play' : 'pause', video.paused ? 'Play the film' : 'Pause the film');
  video.addEventListener('play', show); video.addEventListener('pause', show); show();
  const caption = $('figcaption', video.parentElement);
  if (caption) {
    caption.append(f.toggle, button('round', 'expand', 'Watch the story from here on the full screen', () => theatre.open(f.name)));
    video.addEventListener('click', () => f.toggle.click());
  } else video.after(f.toggle);
  return f;
});
const start = f => { f.held = false; films.forEach(o => { if (o !== f) o.video.pause(); }); f.video.play().catch(() => {}); };
function settle() {
  if (theatre.on) return;
  const best = films.filter(f => f.seen > .45).sort((a, b) => b.seen - a.seen)[0];
  films.forEach(f => { if (f !== best) f.video.pause(); });
  if (best && !best.held && best.video.paused && !document.hidden) best.video.play().catch(() => {});
}
const watch = new IntersectionObserver(list => {
  for (const e of list) films.find(f => f.video === e.target).seen = Math.max(e.intersectionRatio, e.intersectionRect.height / innerHeight);
  settle();
}, { threshold: [0, .2, .46, .6, .8, 1] });

// ---- the story: every chapter one after the other ------------------------------------------------------------------
const theatre = {
  on: false, at: 0,
  chapters: $$('.step').map(s => ({ film: s.id, title: $('h2', s).textContent, dur: +s.dataset.seconds })),
  build() {
    const d = this.box = document.createElement('dialog');
    d.className = 'theatre'; d.setAttribute('aria-label', 'The story in nine films');
    d.innerHTML = '<div class="booth"><div class="screen"><video muted playsinline></video><video muted playsinline></video></div><div class="deck"><div class="marks"></div><div class="deck-row"></div></div></div>';
    const booth = d.firstChild; // a dialog itself may not fill the screen, and iPhones only enlarge a video
    this.pair = $$('video', d); // one plays while the other already loads the next chapter
    this.marks = this.chapters.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.innerHTML = '<i></i>'; b.style.setProperty('--s', c.dur); b.setAttribute('aria-label', c.title); b.title = c.title;
      b.addEventListener('click', () => this.go(i));
      return b;
    });
    $('.marks', d).append(...this.marks);
    this.title = document.createElement('p'); this.title.setAttribute('aria-live', 'polite');
    this.toggle = button('round', 'pause', 'Pause', () => this.flip());
    $('.deck-row', d).append(button('round', 'prev', 'Previous chapter', () => this.go(this.at - 1)), this.toggle, button('round', 'next', 'Next chapter', () => this.go(this.at + 1)),
      this.title, button('round', 'expand', 'Full screen', () => document.fullscreenElement ? document.exitFullscreen() : booth.requestFullscreen ? booth.requestFullscreen() : this.pair[0].webkitEnterFullscreen?.()), button('round', 'close', 'Close', () => d.close()));
    this.pair.forEach(v => {
      v.addEventListener('ended', () => { if (v === this.pair[0]) this.at + 1 < this.chapters.length ? this.go(this.at + 1) : v.pause(); });
      v.addEventListener('click', () => this.flip());
      for (const k of ['play', 'pause']) v.addEventListener(k, () => { const p = this.pair[0].paused; face(this.toggle, p ? 'play' : 'pause', p ? 'Play' : 'Pause'); });
    });
    d.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) { e.preventDefault(); this.go(this.at + step); } else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); this.flip(); }
    });
    d.addEventListener('close', () => { this.on = false; if (document.fullscreenElement) document.exitFullscreen(); this.pair.forEach(v => v.pause()); document.documentElement.style.overflow = ''; document.getElementById(this.chapters[this.at].film).scrollIntoView({ behavior: 'instant' }); settle(); });
    document.body.append(d);
  },
  open(film) {
    if (!this.box) this.build();
    this.on = true; films.forEach(f => f.video.pause());
    document.documentElement.style.overflow = 'hidden';
    this.box.showModal(); this.toggle.focus({ focusVisible: false });
    this.go(Math.max(0, this.chapters.findIndex(c => c.film === film)));
    this.tick();
  },
  go(i) {
    if (i < 0 || i >= this.chapters.length) return;
    this.at = i;
    const [now, next] = this.pair.reverse(), src = file(this.chapters[i].film);
    if (!now.src.endsWith(src)) now.src = src;
    now.currentTime = 0; now.classList.add('on'); next.classList.remove('on'); next.pause();
    now.play().catch(() => {});
    this.title.textContent = this.chapters[i].title;
    this.marks.forEach((m, k) => k === i ? m.setAttribute('aria-current', 'true') : m.removeAttribute('aria-current'));
    const after = this.chapters[i + 1];
    if (after) setTimeout(() => { if (this.at === i) { next.preload = 'auto'; next.src = file(after.film); } }, 1500);
  },
  flip() { const v = this.pair[0]; v.paused ? v.play().catch(() => {}) : v.pause(); },
  tick() {
    if (!this.on) return;
    const v = this.pair[0], p = v.duration ? v.currentTime / v.duration * 100 : 0;
    this.marks.forEach((m, k) => m.firstChild.style.setProperty('--p', `${k < this.at ? 100 : k > this.at ? 0 : p}%`));
    requestAnimationFrame(() => this.tick());
  },
};
$$('[data-story]').forEach(b => b.addEventListener('click', () => theatre.open(b.dataset.story)));

films.forEach(f => watch.observe(f.video));
document.addEventListener('visibilitychange', settle);

// ---- chapters bar ---------------------------------------------------------------------------------------------------
new IntersectionObserver(([e]) => document.body.classList.toggle('under-way', !e.isIntersecting), { rootMargin: '-40% 0px 0px' }).observe($('.hero'));
const tabs = new Map($$('.bar a').map(a => [a.hash.slice(1), a]));
const inView = new IntersectionObserver(list => {
  for (const e of list) {
    const a = tabs.get(e.target.id);
    if (!e.isIntersecting) { a.removeAttribute('aria-current'); continue; }
    a.setAttribute('aria-current', 'true');
    const ul = a.closest('ul');
    ul.scrollTo({ left: a.offsetLeft - (ul.clientWidth - a.offsetWidth) / 2, behavior: calm.matches ? 'instant' : 'smooth' });
  }
}, { rootMargin: '-50% 0px -50%' });
tabs.forEach((a, id) => inView.observe(document.getElementById(id)));

// ---- results ----------------------------------------------------------------------------------------------------------
const RIVALS = [['CPSAT', 'CP-LNS'], ['PCPSAT', 'Parallel CP-LNS'], ['CPFULL', 'CP-SAT full model'], ['CONSTRUCT', 'Greedy restarts'], ['RL', 'RL policy']], FULL = 36;
const kind = ({ id, tasks }) => id.startsWith('SA-BT') ? 'one skill per robot' : id.startsWith('SA-AT') ? 'one skill per robot, larger teams' : tasks < 500 ? 'several skills per robot' : `several skills, ${id.split('-')[3]} robot types`;

async function results() {
  const root = $('.numbers'), data = await (await fetch(root.dataset.src)).json(), el = (tag, text, more = {}) => Object.assign(document.createElement(tag), { textContent: text }, more);
  const table = document.createElement('table'), head = table.createTHead().insertRow(), body = table.createTBody(), cells = [];
  head.append(el('th', 'Setting', { scope: 'col' }), ...RIVALS.map(([, name]) => el('th', name, { scope: 'col' })));
  for (const s of data.settings) {
    const row = body.insertRow(), th = el('th', `${s.robots} robots, ${s.tasks} jobs`, { scope: 'row' });
    th.append(el('small', kind(s))); row.append(th);
    for (const [key, name] of RIVALS) {
      const td = row.insertCell(), value = el('b', ''), bar = el('span', '', { className: 'cell' });
      td.dataset.name = name; td.append(value, bar); cells.push({ s, key, td, value, bar });
    }
  }
  const draw = how => cells.forEach(({ s, key, td, value, bar }) => {
    const r = data[how][s.id][key], gain = v => (1 - v) * 100, g = gain(r.ratio);
    value.textContent = r.sig ? `${g.toFixed(1)}%` : 'tie';
    bar.style.setProperty('--v', r.sig ? g / FULL * 100 : 0);
    td.title = `${g.toFixed(1)}% shorter on average (95% confidence interval ${gain(r.hi).toFixed(1)} to ${gain(r.lo).toFixed(1)}%), shorter in ${r.wins} of ${r.n} missions`;
  });
  $$('input[name=compute]', root).forEach(i => i.addEventListener('change', () => draw(i.value)));
  $('.table', root).append(table);
  draw($('input[name=compute]:checked', root).value);
}
results().catch(e => console.error('results', e));

// ---- citation ---------------------------------------------------------------------------------------------------------
if (navigator.clipboard) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'button', textContent: 'Copy BibTeX' });
  b.style.paddingLeft = '28px';
  b.addEventListener('click', async () => { await navigator.clipboard.writeText($('.cite code').textContent); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy BibTeX'; }, 2000); });
  $('.cite').append(b);
}

// ---- live replay, loaded when it comes near ---------------------------------------------------------------------------
new IntersectionObserver((list, me) => {
  if (!list[0].isIntersecting) return;
  me.disconnect();
  const viewer = $('.viewer');
  import('./replay.js').then(m => m.mount(viewer, { calm: calm.matches })).catch(e => {
    console.error('replay', e);
    $('.viewer-note').innerHTML = 'This browser cannot draw the live replay. <a href="#race25">The film of the same mission</a> shows it.';
  });
}, { rootMargin: '900px 0px' }).observe($('.viewer'));
