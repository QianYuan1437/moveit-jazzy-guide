(() => {
  // Open the requested lab directly, keeping the rest of the chapter in reading mode.
  function openPractice() {
    if (new URLSearchParams(location.search).get('practice') !== 'plan') return;
    const frame = document.getElementById(location.hash.slice(1))?.querySelector('iframe');
    if (frame) {
      const url = new URL(frame.src);
      if (url.searchParams.get('practice') === 'plan') return;
      url.searchParams.set('practice', 'plan');
      frame.src = url.href;
    }
  }
  openPractice();
  window.addEventListener('hashchange', openPractice);
  const key = 'moveit-workshop-v3';
  const boxes = [...document.querySelectorAll('[data-book]')];
  let completed = new Set();
  function load() {
    try { completed = new Set(JSON.parse(localStorage.getItem(key) || '[]')); }
    catch { /* Allow the current session to work without storage. */ }
    for (const box of boxes) box.checked = completed.has(box.dataset.book);
    filter();
  }

  const search = document.getElementById('nb-search');
  const remaining = document.getElementById('nb-remaining');
  const rows = boxes.map(box => box.closest('li')).filter(Boolean);
  function filter() {
    if (!search) return;
    const words = search.value.trim().toLowerCase().split(/\s+/);
    for (const row of rows) {
      const stage = row.closest('.nb-stage').querySelector('h3').textContent;
      const text = [row.dataset.terms, row.textContent, stage].join(' ').toLowerCase();
      row.hidden = (remaining.checked && row.querySelector('input').checked) ||
        !words.every(word => text.includes(word));
    }
    for (const group of document.querySelectorAll('.nb-stage')) {
      group.hidden = !group.querySelector('li:not([hidden])');
    }
    const count = boxes.filter(box => box.checked).length;
    document.querySelector('#nb-count').textContent = `已完成 ${count} / ${boxes.length} 节`;
    document.querySelector('#nb-empty').hidden = rows.some(row => !row.hidden);
  }
  search?.addEventListener('input', filter);
  remaining?.addEventListener('change', filter);
  for (const box of boxes) {
    box.addEventListener('change', () => {
      if (box.checked) completed.add(box.dataset.book);
      else completed.delete(box.dataset.book);
      try { localStorage.setItem(key, JSON.stringify([...completed])); } catch {}
      filter();
    });
  }
  window.addEventListener('storage', load);
  window.addEventListener('pageshow', load);
  load();

  const resume = document.getElementById('resume-cell');
  if (resume) {
    const predict = document.getElementById('predict');
    const answers = document.querySelectorAll('.reader .expected');
    function setPredictionMode() {
      for (const answer of answers) answer.open = !predict.checked;
    }
    try { predict.checked = localStorage.getItem(key + ':predict') === 'yes'; } catch {}
    setPredictionMode();
    predict.addEventListener('change', () => {
      setPredictionMode();
      try { localStorage.setItem(key + ':predict', predict.checked ? 'yes' : 'no'); } catch {}
    });
    const pageKey = key + ':' + location.pathname;
    const cells = [...document.querySelectorAll('.reader .line-unit')];
    const headings = [...document.querySelectorAll('.reader article h2')];
    const links = [...document.querySelectorAll('.steps nav a')];
    try {
      const saved = document.getElementById(localStorage.getItem(pageKey));
      if (saved?.classList.contains('line-unit')) {
        resume.href = '#' + saved.id;
        resume.textContent = '继续阅读 · 第 ' + saved.id.slice(5) + ' 格 ↓';
        resume.hidden = false;
      }
    } catch { /* Reading also works with storage disabled. */ }
    let current = -1;
    function track() {
      const step = headings.findLastIndex(h => h.getBoundingClientRect().top <= 160);
      if (step !== current) {
        links[current]?.removeAttribute('aria-current');
        current = step;
        links[current]?.setAttribute('aria-current', 'location');
        const nav = links[current]?.parentElement;
        if (nav?.clientHeight) nav.scrollTop = links[current].offsetTop - nav.clientHeight / 3;
      }
      const cell = cells.find(el => el.getBoundingClientRect().bottom > 95);
      if (cell && cell.getBoundingClientRect().top < innerHeight && scrollY > 250) {
        try { localStorage.setItem(pageKey, cell.id); } catch {}
      }
    }
    let timer;
    window.addEventListener('scroll', () => {
      clearTimeout(timer);
      timer = setTimeout(track, 120);
    }, { passive: true });
    track();
  }

  for (const cell of document.querySelectorAll('.reader .cell')) {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = '复制';
    copy.setAttribute('aria-label', '复制 ' + cell.querySelector('span').textContent);
    copy.addEventListener('click', async () => {
      const code = cell.querySelector('code');
      try {
        await navigator.clipboard.writeText(code.textContent);
        copy.textContent = '已复制';
      } catch {
        window.getSelection().selectAllChildren(code);
        copy.textContent = '已选中';
      }
      setTimeout(() => { copy.textContent = '复制'; }, 1600);
    });
    cell.append(copy);
  }
})();
