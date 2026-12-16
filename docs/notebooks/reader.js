(() => {
  const key = 'moveit-workshop-v2';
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
