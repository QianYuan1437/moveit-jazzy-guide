(() => {
  const key = 'moveit-guide-theme';
  const preference = matchMedia('(prefers-color-scheme: dark)');

  function storedTheme() {
    try { return localStorage.getItem(key); }
    catch { return null; }
  }

  function apply(theme) {
    document.documentElement.dataset.theme = theme;
    const dark = theme === 'dark';
    for (const button of document.querySelectorAll('[data-theme-toggle]')) {
      button.setAttribute('aria-pressed', dark);
      button.setAttribute('aria-label', dark ? '切换浅色模式' : '切换深色模式');
    }
    window.dispatchEvent(new CustomEvent('guide-theme-change', { detail: theme }));
  }

  function current() {
    return storedTheme() ?? (preference.matches ? 'dark' : 'light');
  }

  apply(current());
  preference.addEventListener('change', () => apply(current()));
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) apply(current());
  });
  document.addEventListener('DOMContentLoaded', () => {
    apply(current());
    for (const button of document.querySelectorAll('[data-theme-toggle]')) {
      button.addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem(key, next); } catch { /* Keep this page usable. */ }
        apply(next);
      });
    }
    if (!document.querySelector('#search')) {
      document.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
          const search = document.querySelector('.search-trigger');
          if (!search) return;
          event.preventDefault();
          search.click();
        }
      });
    }
  });
})();
