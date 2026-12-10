let bookModalPromise: Promise<typeof import('./YearlyAlbumBookModal')> | null = null;

/** Start loading the book modal chunk once; safe to call repeatedly. */
export function preloadBookModal() {
  if (!bookModalPromise) {
    bookModalPromise = import('./YearlyAlbumBookModal');
    bookModalPromise.catch(() => {
      bookModalPromise = null;
    });
  }
  return bookModalPromise;
}
