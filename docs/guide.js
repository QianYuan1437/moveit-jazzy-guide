const lessons = [...document.querySelectorAll('[data-lesson]')];
const progress = document.querySelector('#progress');
const storageKey = 'moveit-jazzy-progress';

let completed = {};
try {
  completed = JSON.parse(localStorage.getItem(storageKey)) || {};
} catch {
  // The checkboxes remain usable when storage is unavailable.
}

function updateProgress() {
  const count = lessons.filter((lesson) => lesson.checked).length;
  progress.textContent = `已完成 ${count} / ${lessons.length} 课`;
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

if (navigator.clipboard?.writeText) {
  for (const block of document.querySelectorAll('pre')) {
    const wrapper = document.createElement('div');
    wrapper.className = 'snippet';
    block.before(wrapper);
    wrapper.append(block);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '复制命令';
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(block.textContent.trim());
        button.textContent = '已复制';
      } catch {
        button.textContent = '请手动复制';
      }
    });
    wrapper.append(button);
  }
}

const outline = document.querySelector('aside nav');
for (const link of outline.querySelectorAll('a[href^="#"]')) {
  const chapter = document.querySelector(link.getAttribute('href'));
  const headings = chapter?.querySelectorAll('h3[id]');
  if (!headings?.length) continue;

  const contents = document.createElement('details');
  contents.className = 'chapter-outline';
  const summary = document.createElement('summary');
  summary.textContent = '本章小节';
  summary.setAttribute('aria-label', `${link.textContent}的本章小节`);
  contents.append(summary);

  for (const heading of headings) {
    const sectionLink = document.createElement('a');
    sectionLink.href = `#${heading.id}`;
    sectionLink.textContent = heading.textContent;
    contents.append(sectionLink);
  }

  link.after(contents);
}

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
    text.push(sibling.textContent);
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
