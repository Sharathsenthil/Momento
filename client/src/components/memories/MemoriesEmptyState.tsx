import { Link } from 'react-router-dom';
import { FolderPlus, Sparkles } from 'lucide-react';

export function MemoriesEmptyState({ variant }: { variant: 'no-library' | 'no-memories' }) {
  const noLibrary = variant === 'no-library';
  return (
    <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed px-6 py-20 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-terracotta/10 text-terracotta">
        {noLibrary ? (
          <FolderPlus className="h-6 w-6" aria-hidden="true" />
        ) : (
          <Sparkles className="h-6 w-6" aria-hidden="true" />
        )}
      </div>
      <h2 className="text-xl font-semibold tracking-tight">
        {noLibrary ? 'No memories yet' : 'Your memories are still forming'}
      </h2>
      <p className="max-w-md text-sm text-muted-foreground">
        {noLibrary
          ? 'Link a Google Drive folder and Momento will gather your photos into years, trips and months.'
          : 'Memories appear once there are enough photos from the same year, place or month.'}
      </p>
      {noLibrary && (
        <Link
          to="/folders"
          className="inline-flex min-h-11 items-center rounded-full bg-terracotta px-6 text-sm font-semibold text-terracotta-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Link Google Drive folders
        </Link>
      )}
    </div>
  );
}
