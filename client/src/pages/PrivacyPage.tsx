export function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-5 py-10 text-sm leading-relaxed text-foreground">
      <h1 className="font-romantic text-3xl font-semibold">Privacy Policy</h1>
      <p>
        Momento is a private photo and video viewer for a small number of people. It lets you browse
        media that already lives in your own Google Drive.
      </p>
      <h2 className="text-lg font-semibold">What we access</h2>
      <p>
        When you connect a Google account, Momento requests read access to Google Drive so it can list
        your photos and videos and show thumbnails and full-size previews. It does not modify or delete
        anything in your Drive.
      </p>
      <h2 className="text-lg font-semibold">What we store</h2>
      <p>
        Your account email, an encrypted Google access/refresh token, and file metadata (names, dates,
        sizes, locations if present in the photo). Generated thumbnails are cached temporarily on the
        server to make browsing faster.
      </p>
      <h2 className="text-lg font-semibold">Sharing</h2>
      <p>
        Your data is not sold, shared with advertisers, or given to any third party. Content is only
        visible to you and to people you explicitly invite to a shared space.
      </p>
      <h2 className="text-lg font-semibold">Your control</h2>
      <p>
        You can disconnect a Google account in the app at any time, or revoke access at
        myaccount.google.com/permissions. Disconnecting removes the stored tokens.
      </p>
    </main>
  );
}
