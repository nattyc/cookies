// Coleman Christmas Cookies — kitchen helpers. Plain JS, no dependencies.
// Everything here is optional: the pages work fully without it.
(() => {
  const root = document.body.dataset.root || './';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  // ------------------------------------------------------------ cover: drop the reveal mask once printed
  document.querySelectorAll('.halftone-in').forEach((el) => {
    el.addEventListener('animationend', () => el.classList.add('done'), { once: true });
    const go = () => requestAnimationFrame(() => el.classList.add('loaded'));
    if (el.complete && el.naturalWidth) go();
    else { el.addEventListener('load', go, { once: true }); el.addEventListener('error', () => el.classList.add('done'), { once: true }); }
  });

  // ------------------------------------------------------------ contents: preview image follows hover/focus
  const preview = document.querySelector('.toc-preview');
  if (preview && matchMedia('(min-width: 960px)').matches) {
    const pimg = preview.querySelector('img');
    const pno = preview.querySelector('.toc-preview-no');
    const pcap = preview.querySelector('.toc-preview-cap');
    let current = pimg.getAttribute('src');
    const show = (a) => {
      const src = a.dataset.preview;
      const no = a.querySelector('.toc-no')?.textContent;
      if (pno && no) pno.textContent = `No. ${no}`;
      if (pcap) pcap.textContent = a.dataset.previewCap || '';
      if (!src || src === current) return;
      current = src;
      const next = new Image();
      next.src = src;
      next.decode().catch(() => {}).then(() => {
        if (current !== src) return;
        pimg.src = src;
        preview.classList.remove('swap'); void preview.offsetWidth; preview.classList.add('swap');
      });
    };
    document.querySelectorAll('.toc-row a').forEach((a) => {
      a.addEventListener('pointerenter', () => show(a));
      a.addEventListener('focus', () => show(a));
    });
  }

  // ------------------------------------------------------------ page-turn direction for view transitions
  const dirKey = 'cc-turn';
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-dir]');
    if (a) sessionStorage.setItem(dirKey, a.dataset.dir);
  });
  window.addEventListener('pageswap', (e) => {
    const dir = sessionStorage.getItem(dirKey);
    if (e.viewTransition && dir) e.viewTransition.types.add(dir);
  });
  window.addEventListener('pagereveal', (e) => {
    const dir = sessionStorage.getItem(dirKey);
    sessionStorage.removeItem(dirKey);
    if (e.viewTransition && dir) e.viewTransition.types.add(dir);
  });

  // ------------------------------------------------------------ recipe page
  const recipe = document.querySelector('main.recipe');
  if (recipe) {
    const key = `cc-progress:${recipe.dataset.recipe}`;
    const state = store.get(key, { i: [], s: [] });
    const boxes = [...recipe.querySelectorAll('[data-check]')];
    const steps = [...recipe.querySelectorAll('.step')];
    const reset = recipe.querySelector('.tool-reset');
    const progress = recipe.querySelector('.tool-progress');

    const save = () => {
      state.i = boxes.filter((b) => b.checked).map((b) => b.dataset.check);
      state.s = steps.filter((s) => s.classList.contains('done')).map((s) => s.dataset.step);
      if (state.i.length || state.s.length) store.set(key, state); else store.del(key);
      paint();
    };
    const paint = () => {
      const anyStep = steps.some((s) => s.classList.contains('done'));
      let found = false;
      steps.forEach((s) => {
        const done = s.classList.contains('done');
        s.querySelector('.step-no').setAttribute('aria-pressed', String(done));
        const isCurrent = anyStep && !done && !found;
        if (isCurrent) found = true;
        s.classList.toggle('current', isCurrent);
      });
      const got = boxes.filter((b) => b.checked).length;
      const did = steps.filter((s) => s.classList.contains('done')).length;
      if (reset) reset.hidden = !(got || did);
      if (progress) {
        progress.textContent = got || did
          ? `${got}/${boxes.length} ingredients · ${did}/${steps.length} steps`
          : '';
      }
    };

    boxes.forEach((b) => { b.checked = state.i.includes(b.dataset.check); b.addEventListener('change', save); });
    steps.forEach((s) => {
      s.classList.toggle('done', state.s.includes(s.dataset.step));
      s.querySelector('.step-no').addEventListener('click', () => { s.classList.toggle('done'); save(); });
    });
    reset?.addEventListener('click', () => {
      boxes.forEach((b) => { b.checked = false; });
      steps.forEach((s) => s.classList.remove('done'));
      save();
    });
    paint();

    recipe.querySelector('.tool-print')?.addEventListener('click', () => window.print());

    // Arrow keys turn the page.
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target.closest('input, textarea, select, [contenteditable]')) return;
      const link = e.key === 'ArrowRight' ? recipe.querySelector('.turn-next')
        : e.key === 'ArrowLeft' ? recipe.querySelector('.turn-prev') : null;
      if (link) { if (link.dataset.dir) sessionStorage.setItem(dirKey, link.dataset.dir); link.click(); }
    });
  }

  // ------------------------------------------------------------ keep the screen awake while cooking
  const wakeButtons = [...document.querySelectorAll('.tool-wake')];
  if ('wakeLock' in navigator && wakeButtons.length) {
    let lock = null;
    let wanted = false;
    const setPressed = (on) => wakeButtons.forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      const t = b.querySelector('span:not(.visually-hidden)');
      if (t) t.textContent = on ? 'Screen stays on' : 'Keep screen on';
    });
    const acquire = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => { lock = null; if (!wanted) setPressed(false); });
        setPressed(true);
      } catch { wanted = false; setPressed(false); }
    };
    wakeButtons.forEach((b) => {
      b.hidden = false;
      b.addEventListener('click', async () => {
        wanted = !wanted;
        if (wanted) await acquire(); else { await lock?.release(); lock = null; setPressed(false); }
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (wanted && document.visibilityState === 'visible' && !lock) acquire();
    });
  }

  // ------------------------------------------------------------ kitchen timers (shared across pages)
  const dock = document.querySelector('.timers');
  const TKEY = 'cc-timers';
  let timers = store.get(TKEY, []);
  let audio;
  const beep = () => {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audio.currentTime;
      [0, 0.32, 0.64].forEach((d) => {
        const o = audio.createOscillator(); const g = audio.createGain();
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, t0 + d);
        g.gain.exponentialRampToValueAtTime(0.3, t0 + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.25);
        o.connect(g).connect(audio.destination); o.start(t0 + d); o.stop(t0 + d + 0.3);
      });
    } catch { /* no audio */ }
    navigator.vibrate?.([200, 120, 200, 120, 400]);
  };
  const fmt = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
  };
  const saveTimers = () => store.set(TKEY, timers);
  const render = () => {
    if (!dock) return;
    const now = Date.now();
    const ids = new Set(timers.map((t) => t.id));
    dock.querySelectorAll('.timer').forEach((el) => { if (!ids.has(el.dataset.id)) el.remove(); });
    timers.forEach((t) => {
      let el = dock.querySelector(`.timer[data-id="${t.id}"]`);
      if (!el) {
        el = document.createElement('div');
        el.className = 'timer'; el.dataset.id = t.id; el.setAttribute('role', 'status');
        el.innerHTML = `<span class="timer-name"></span><span class="timer-time"></span><button type="button" class="t-add" aria-label="Add one minute">+1</button><button type="button" class="t-stop" aria-label="Stop timer">✕</button>`;
        el.querySelector('.timer-name').textContent = t.label;
        el.querySelector('.t-add').addEventListener('click', () => {
          const x = timers.find((y) => y.id === t.id); if (!x) return;
          x.end = Math.max(Date.now(), x.end) + 60000; x.rang = false; saveTimers(); render();
        });
        el.querySelector('.t-stop').addEventListener('click', () => { timers = timers.filter((y) => y.id !== t.id); saveTimers(); render(); });
        dock.appendChild(el);
      }
      const left = t.end - now;
      el.querySelector('.timer-time').textContent = left > 0 ? fmt(left) : 'Done';
      el.classList.toggle('ringing', left <= 0);
      if (left <= 0 && !t.rang) { t.rang = true; saveTimers(); beep(); }
    });
    document.querySelectorAll('.timer-chip').forEach((c) => c.classList.toggle('running', timers.some((t) => t.chip === c.dataset.chipId && t.end > now)));
    const ringing = timers.find((t) => t.end - now <= 0);
    const soonest = timers.filter((t) => t.end > now).sort((a, b) => a.end - b.end)[0];
    if (!document.documentElement.dataset.title) document.documentElement.dataset.title = document.title;
    document.title = ringing ? `⏰ ${ringing.label} — done!` : soonest ? `${fmt(soonest.end - now)} · ${document.documentElement.dataset.title}` : document.documentElement.dataset.title;
  };
  document.querySelectorAll('.timer-chip').forEach((c, i) => {
    c.dataset.chipId = `${location.pathname}#${i}`;
    c.addEventListener('click', () => {
      // unlock audio on a user gesture (iOS)
      try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { /* ignore */ }
      const mins = Number(c.dataset.minutes);
      const label = c.dataset.label || 'Timer';
      timers.push({ id: Math.random().toString(36).slice(2, 9), label, end: Date.now() + mins * 60000, chip: c.dataset.chipId });
      saveTimers(); render();
    });
  });
  window.addEventListener('storage', (e) => { if (e.key === TKEY) { timers = store.get(TKEY, []); render(); } });
  render();
  setInterval(() => { if (timers.length) render(); }, 1000);

  // ------------------------------------------------------------ offline
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !/[?&]nosw\b/.test(location.search)) {
    window.addEventListener('load', () => navigator.serviceWorker.register(`${root}sw.js`).catch(() => {}));
  }
})();
