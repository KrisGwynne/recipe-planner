/**
 * Whether the page before this one in the tab's history is in the app, so a
 * back arrow can go back to it as it was (the library with its filters).
 * Not `document.referrer`: it's set when the app is first loaded and moving
 * between pages in the app doesn't change it, so it's empty after opening the
 * app from the home screen or a bookmark.
 */
export function canGoBackInApp(): boolean {
  // Older browsers have no Navigation API. There, any earlier page counts,
  // even one on another site.
  const navigation = window.navigation as Navigation | undefined;
  return navigation ? navigation.canGoBack : window.history.length > 1;
}
