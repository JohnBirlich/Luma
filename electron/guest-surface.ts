import type { BrowserWindow, WebContentsView } from 'electron';

/**
 * Hiding pixels alone can leave a sibling WebContentsView in the window's native
 * focus/accessibility tree. Detach the surface, not the WebContents: the same
 * sandboxed document, viewport size and media session remain available.
 */
export function parkGuestSurface(owner: BrowserWindow, view: WebContentsView) {
  if (owner.isDestroyed()) return;
  const attached = owner.contentView.children.includes(view);
  if (attached && owner.isFocused() && !view.webContents.isDestroyed() && view.webContents.isFocused()
    && !owner.webContents.isDestroyed()) owner.webContents.focus();
  view.setVisible(false);
  if (attached) owner.contentView.removeChildView(view);
}

/** Attach only once per visible run, then apply the box in the mounted hierarchy. */
export function mountGuestSurface(owner: BrowserWindow, view: WebContentsView, box: Electron.Rectangle) {
  if (!owner.contentView.children.includes(view)) owner.contentView.addChildView(view);
  view.setBounds(box);
  view.setVisible(true);
}
