import sharedCssUrl from './shared.css?url';

const host = document.querySelector<HTMLElement>('#app');
if (!host) throw new Error('Missing app host');

const shadow = host.attachShadow({ mode: 'open' });
const stylesheet = document.createElement('link');
stylesheet.rel = 'stylesheet';
stylesheet.href = sharedCssUrl;
const shell = document.createElement('section');
shell.className = 'app-shell';

let selected = 0;
const labels = ['document', 'catalog', 'entry'];
const tree = document.createElement('div');
tree.className = 'tree';
tree.setAttribute('role', 'tree');
tree.setAttribute('aria-label', 'XML outline');
const status = document.createElement('p');
status.setAttribute('aria-live', 'polite');
const button = document.createElement('button');
button.textContent = 'Increment signal state';
button.addEventListener('click', () => {
  selected = (selected + 1) % labels.length;
  update();
});

function update() {
  tree.replaceChildren();
  labels.forEach((label, index) => {
    const item = document.createElement('div');
    item.setAttribute('role', 'treeitem');
    item.setAttribute('tabindex', index === selected ? '0' : '-1');
    item.setAttribute('aria-selected', String(index === selected));
    item.textContent = label;
    item.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        selected =
          (selected + (event.key === 'ArrowDown' ? 1 : labels.length - 1)) %
          labels.length;
        update();
        tree
          .querySelector<HTMLElement>(
            `[role="treeitem"]:nth-child(${selected + 1})`,
          )
          ?.focus();
      }
    });
    tree.append(item);
  });
  status.textContent = `Selected: ${labels[selected]}`;
}

shell.append(tree, button, status);
shadow.append(stylesheet, shell);
update();
