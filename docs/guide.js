const params = new URLSearchParams(location.search);
if (location.hash === '#notebook-help') document.querySelector('#notebook-help').open = true;
let distro = params.get('ros');
if (!['humble', 'jazzy'].includes(distro)) {
  try { distro = localStorage.getItem('moveit-ros'); } catch { /* Use the default. */ }
}
if (distro !== 'humble') distro = 'jazzy';
try { localStorage.setItem('moveit-ros', distro); } catch { /* URL selection still works. */ }
const versions = document.querySelector('.versions');
versions.hidden = false;
versions.querySelector(`[data-version="${distro}"]`).setAttribute('aria-current', 'page');

// Render before indexing and adding copy controls. Keep the repository and ROS package names intact.
const localLab = distro === 'humble' && params.get('local') === '1';
if (distro === 'humble') {
  document.title = 'MoveIt 2 学习手册 · ROS 2 Humble';
  for (const label of document.querySelectorAll('[data-distro]')) label.textContent = 'Humble';
  document.querySelector('[data-ubuntu]').textContent = '22.04';
  for (const link of document.querySelectorAll('#references a[href*="/jazzy"]')) {
    link.href = link.href.replace('/jazzy', '/humble');
  }
  document.querySelector('#local-lab').hidden = !localLab;
  if (localLab) {
    versions.querySelector('[data-version=humble]').href = '?ros=humble&local=1';
    document.querySelector('#local-start').hidden = false;
  }
  for (const code of document.querySelectorAll('.lessons code')) {
    let value = code.textContent
      .replaceAll('Ubuntu-24.04', 'Ubuntu-22.04')
      .replaceAll('ros-jazzy-', 'ros-humble-')
      .replaceAll('/opt/ros/jazzy', '/opt/ros/humble')
      .replaceAll('ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST', 'ROS_LOCALHOST_ONLY=1')
      .replaceAll('ROS_AUTOMATIC_DISCOVERY_RANGE', 'ROS_LOCALHOST_ONLY')
      .replaceAll(/\b(ws_panda_lab|ws_robot_config|panda-run)\b/g, '$1_humble')
      .replaceAll('ws_moveit_jazzy', 'ws_moveit_humble')
      .replaceAll(' moveit2/moveit2_jazzy.repos', '')
      .replaceAll('--branch main', '--branch humble')
      .replaceAll('--branch jazzy', '--branch humble')
      .replaceAll('--rosdistro jazzy', '--rosdistro humble');
    if (value === 'jazzy') value = 'humble';
    if (localLab && !code.closest('#source, #apt-install')) {
      value = value.replace('source /opt/ros/humble/setup.bash', 'source ~/Code/ws_panda_lab_humble/panda.bash');
    }
    if (code.textContent !== value) code.textContent = value;
  }
}

for (const chapter of document.querySelectorAll('.lessons section[id]')) {
  const rows = document.querySelectorAll(`.notebook-list li[data-topic="${chapter.id}"]`);
  if (!rows.length) continue;
  const nav = document.createElement('nav');
  nav.className = 'related-books';
  const label = document.createElement('strong');
  label.textContent = '配套练习 · Humble';
  nav.append(label);
  for (const row of rows) nav.append(row.querySelector('.nb-title').cloneNode(true));
  chapter.querySelector('.lesson-goal').after(nav);
}
const lessons = [...document.querySelectorAll('[data-lesson]')];
const progress = document.querySelector('#progress');
const storageKey = `moveit-${distro}-progress`;

let completed = {};
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) completed = saved;
} catch {
  // The checkboxes remain usable when storage is unavailable.
}

function updateProgress() {
  const count = lessons.filter((lesson) => lesson.checked).length;
  progress.textContent = `已完成 ${count} / ${lessons.length} 课`;
  document.querySelector('#home-progress').textContent = progress.textContent;
  const resume = document.querySelector('#resume');
  const next = lessons.find(lesson => !lesson.checked);
  const target = next?.dataset.lesson ?? 'capstone';
  const title = document.querySelector(`.route-group a[href="#${target}"]`).textContent;
  resume.href = '#' + target;
  resume.textContent = !next ? '复习综合实验' : count ? '继续学习 · ' + title : '开始学习';
  document.querySelector('#progress-bar').value = count;
  for (const lesson of lessons) {
    const route = document.querySelector(`.route-group a[href="#${lesson.dataset.lesson}"]`);
    if (route) route.dataset.completed = lesson.checked;
  }
}

for (const lesson of lessons) {
  lesson.checked = Boolean(completed[lesson.dataset.lesson]);
  lesson.addEventListener('change', () => {
    completed[lesson.dataset.lesson] = lesson.checked;
    try {
      localStorage.setItem(storageKey, JSON.stringify(completed));
    } catch {
      // Keep progress for the current page session.
    }
    updateProgress();
  });
}

updateProgress();

for (const block of document.querySelectorAll('pre[data-language]')) {
  const wrapper = document.createElement('div');
  wrapper.className = 'snippet';
  const toolbar = document.createElement('div');
  toolbar.className = 'snippet-toolbar';
  const language = document.createElement('span');
  language.textContent = block.dataset.language;
  const actions = document.createElement('div');
  const wrap = document.createElement('button');
  wrap.type = 'button';
  wrap.textContent = '换行';
  wrap.setAttribute('aria-pressed', 'false');
  wrap.addEventListener('click', () => {
    const enabled = wrapper.classList.toggle('is-wrapped');
    wrap.setAttribute('aria-pressed', enabled);
  });
  actions.append(wrap);
  if (navigator.clipboard?.writeText) {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = '复制';
    copy.setAttribute('aria-label', '复制代码');
    let feedbackTimer;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(block.querySelector('code').textContent.trim());
        copy.textContent = '已复制';
      } catch {
        copy.textContent = '请手动复制';
      }
      clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => { copy.textContent = '复制'; }, 2000);
    });
    actions.append(copy);
  }
  toolbar.append(language, actions);
  block.before(wrapper);
  block.tabIndex = 0;
  block.setAttribute('aria-label', block.dataset.language + ' 代码');
  wrapper.append(toolbar, block);
}

const menu = document.querySelector('#course-menu');
const siteHeader = document.querySelector('.bar');
const narrow = matchMedia('(max-width: 850px)');
function sizeMenu() { menu.open = !narrow.matches; }
sizeMenu();
narrow.addEventListener('change', sizeMenu);

const pageOutline = document.querySelector('.page-outline');
const outlineLinks = document.querySelector('#page-outline-links');
const wideOutline = outlineLinks.parentElement;
const compactOutline = matchMedia('(max-width: 1100px)');
const routes = [...menu.querySelectorAll('a[href^="#"]')];
const chapters = routes.map((route) => document.getElementById(route.hash.slice(1)));
let renderedChapter;
let pendingNavigation = false;

for (const route of routes) {
  route.addEventListener('click', () => {
    if (narrow.matches) menu.open = false;
  });
}

function updateNavigation() {
  pendingNavigation = false;
  const anchorTop = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  const heading = document.querySelector('.lessons h3[id]');
  const margin = parseFloat(getComputedStyle(heading).scrollMarginTop);
  const top = Math.max(siteHeader.offsetHeight + 42, anchorTop + margin + 8);
  let chapter;
  for (const candidate of chapters) {
    if (candidate.getBoundingClientRect().top > top) break;
    chapter = candidate;
  }
  let currentRoute;
  for (const route of routes) {
    if (route.hash === '#' + chapter?.id) {
      route.setAttribute('aria-current', 'location');
      currentRoute = route;
    } else route.removeAttribute('aria-current');
  }
  const headings = chapter ? [...chapter.querySelectorAll('h3[id]')] : [];
  if (renderedChapter !== chapter) {
    renderedChapter = chapter;
    pageOutline.hidden = headings.length === 0;
    outlineLinks.replaceChildren(...headings.map((heading) => {
      const link = document.createElement('a');
      link.href = '#' + heading.id;
      link.textContent = heading.textContent;
      link.addEventListener('click', () => {
        if (narrow.matches) menu.open = false;
      });
      return link;
    }));
  }
  if (compactOutline.matches && currentRoute && headings.length) {
    if (currentRoute.nextElementSibling !== outlineLinks) currentRoute.after(outlineLinks);
  } else if (outlineLinks.parentElement !== wideOutline) {
    wideOutline.append(outlineLinks);
  }
  const current = headings.filter((heading) => heading.getBoundingClientRect().top <= top).at(-1);
  for (const link of outlineLinks.children) {
    if (link.hash === '#' + current?.id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function queueNavigation() {
  if (pendingNavigation) return;
  pendingNavigation = true;
  requestAnimationFrame(updateNavigation);
}
window.addEventListener('scroll', queueNavigation, { passive: true });
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--header-height', siteHeader.offsetHeight + 'px');
  queueNavigation();
}).observe(siteHeader);
window.addEventListener('hashchange', queueNavigation);
compactOutline.addEventListener('change', queueNavigation);
queueNavigation();

const labEmbed = document.querySelector('#lab-embed');
window.addEventListener('message', ({ origin, source, data }) => {
  if (origin !== location.origin || source !== labEmbed?.contentWindow || data?.type !== 'moveit-lab-height') return;
  if (Number.isFinite(data.height) && data.height > 0 && data.height < 3000) {
    labEmbed.style.height = `${Math.ceil(data.height)}px`;
  }
});

const search = document.querySelector('#search');
const searchField = document.querySelector('#search-query');
const searchResults = document.querySelector('#search-results');
const searchIndex = [...document.querySelectorAll('.lessons h2, .lessons h3[id]')].map((heading) => {
  const section = heading.closest('section');
  const topic = section.querySelector('h2').textContent;
  const text = [];
  for (let sibling = heading.nextElementSibling;
       sibling && !sibling.matches('h2, h3'); sibling = sibling.nextElementSibling) {
    if (!sibling.hidden) text.push(sibling.textContent);
  }
  return { title: heading.textContent, topic, id: heading.id || section.id, text: text.join(' ') };
});

function showSearchResults() {
  const keywords = searchField.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const entries = searchIndex.filter((entry) => keywords.every((keyword) =>
    (entry.title + ' ' + entry.topic + ' ' + entry.text).toLowerCase().includes(keyword)));
  searchResults.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement('li');
    empty.textContent = '没有匹配的小节。';
    searchResults.append(empty);
    return;
  }
  for (const entry of entries.slice(0, 9)) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = '#' + entry.id;
    link.textContent = entry.title;
    if (entry.topic !== entry.title) {
      const context = document.createElement('small');
      context.textContent = entry.topic;
      link.append(context);
    }
    link.addEventListener('click', () => search.close());
    item.append(link);
    searchResults.append(item);
  }
}

function openSearch() {
  if (!search.open) search.showModal();
  showSearchResults();
  searchField.select();
}

document.querySelector('#search-open').addEventListener('click', openSearch);
searchField.addEventListener('input', showSearchResults);
searchField.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    search.close();
  }
  if (event.key === 'Enter') searchResults.querySelector('a')?.click();
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    searchResults.querySelector('a')?.focus();
  }
});
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    openSearch();
  }
});
const searchUrl = new URL(location.href);
if (searchUrl.searchParams.get('search') === '1') {
  searchUrl.searchParams.delete('search');
  history.replaceState(null, '', searchUrl);
  openSearch();
}
