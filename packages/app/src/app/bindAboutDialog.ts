/** About dialog. */
import type { AppContext } from './context';

export function bindAboutDialog(ctx: AppContext): void {
  const { aboutBtn, aboutDialog, aboutCloseBtn } = ctx.dom;

  aboutBtn.addEventListener('click', () => {
    if (!aboutDialog.open) {
      aboutDialog.showModal();
    }
  });

  aboutCloseBtn.addEventListener('click', () => {
    aboutDialog.close();
  });

  aboutDialog.addEventListener('close', () => {
    aboutBtn.focus();
  });
}
