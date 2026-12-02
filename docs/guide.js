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
