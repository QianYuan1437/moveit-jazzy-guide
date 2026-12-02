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
