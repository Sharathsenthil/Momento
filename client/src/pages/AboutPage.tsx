import { Link } from 'react-router-dom';

export function AboutPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-5 py-10 text-sm leading-relaxed text-foreground">
      <h1 className="font-romantic text-4xl font-semibold">Momento</h1>
      <p>
        Momento is a private photo and video gallery. It connects to your own Google Drive (read-only)
        and lets you browse your memories by date, album, folder and location, and share chosen
        collections with people you invite.
      </p>
      <h2 className="text-lg font-semibold">How it uses Google data</h2>
      <p>
        With your permission, Momento reads the photos and videos in the Google Drive folders you
        choose, only to display them to you. It never modifies or deletes your files and never shares
        your data with third parties.
      </p>
      <p>
        <Link to="/privacy" className="font-medium underline">
          Privacy Policy
        </Link>
        {' · '}
        <Link to="/login" className="font-medium underline">
          Sign in
        </Link>
      </p>
    </main>
  );
}
