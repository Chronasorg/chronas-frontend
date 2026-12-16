/**
 * Whether an element can take the keyboard focus where it is: still in the
 * document and not inside a `hidden` or `inert` subtree. `isConnected` alone
 * is not enough: an element in a hidden panel is connected, but the browser
 * does not focus it (the focus would go to the page).
 */
export function isShown(element: Element): boolean {
  return element.isConnected && element.closest('[hidden], [inert]') === null;
}
