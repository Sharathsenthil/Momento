import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { LockScreen } from '@/components/security/LockScreen';
import { LockProvider, useAppLock } from '@/context/LockContext';
import { SpaceProvider } from '@/context/SpaceContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { useAuth } from '@/hooks/useAuth';
import { AuthPage } from '@/pages/AuthPage';
import { GalleryPage } from '@/pages/GalleryPage';
import { AboutPage } from '@/pages/AboutPage';
import { PrivacyPage } from '@/pages/PrivacyPage';

const AlbumsPage = lazy(() => import('@/pages/AlbumsPage').then((m) => ({ default: m.AlbumsPage })));
const AlbumDetailPage = lazy(() =>
  import('@/pages/AlbumDetailPage').then((m) => ({ default: m.AlbumDetailPage })),
);
const ConnectedAccountsPage = lazy(() =>
  import('@/pages/ConnectedAccountsPage').then((m) => ({ default: m.ConnectedAccountsPage })),
);
const FoldersPage = lazy(() =>
  import('@/pages/FoldersPage').then((m) => ({ default: m.FoldersPage })),
);
const LocationsPage = lazy(() =>
  import('@/pages/LocationsPage').then((m) => ({ default: m.LocationsPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const SpacesPage = lazy(() => import('@/pages/SpacesPage').then((m) => ({ default: m.SpacesPage })));
const MemoriesPage = lazy(() =>
  import('@/pages/MemoriesPage').then((m) => ({ default: m.MemoriesPage })),
);

function RouteFallback() {
  return (
    <div className="flex items-center justify-center py-20">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isError, refetchProfile } = useAuth();
  const { isLocked } = useAppLock();
  const [slowWakeup, setSlowWakeup] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setSlowWakeup(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowWakeup(true), 3000);
    return () => window.clearTimeout(timer);
  }, [isLoading]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        {slowWakeup && (
          <p className="text-xs text-muted-foreground max-w-xs">
            Waking up Momento server... First load after idle can take a few seconds.
          </p>
        )}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <p className="text-sm text-muted-foreground max-w-sm">
          Unable to reach the Momento server right now. If it is waking up from sleep, please try
          again in a moment.
        </p>
        <button
          type="button"
          onClick={() => refetchProfile()}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (isLocked) {
    return <LockScreen />;
  }

  return <>{children}</>;
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ThemeProvider>
      <SpaceProvider>
        <LockProvider>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
            <Route
              path="/login"
              element={
                <PublicOnlyRoute>
                  <AuthPage initialMode="login" />
                </PublicOnlyRoute>
              }
            />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/reset-password" element={<Navigate to="/login" replace />} />

            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route index element={<GalleryPage view="all" title="All Photos" />} />
              <Route path="memories" element={<MemoriesPage />} />
              <Route path="timeline" element={<Navigate to="/memories" replace />} />
              <Route
                path="recent"
                element={<GalleryPage view="recently-added" title="Recently Added" />}
              />
              <Route path="albums" element={<AlbumsPage />} />
              <Route path="albums/:albumId" element={<AlbumDetailPage />} />
              <Route path="favorites" element={<GalleryPage view="favorites" title="Favorites" />} />
              <Route path="locations" element={<LocationsPage />} />
              <Route path="videos" element={<GalleryPage view="videos" title="Videos" />} />
              <Route path="folders" element={<FoldersPage />} />
              <Route path="folders/:folderId" element={<GalleryPage view="folder" title="Folder Gallery" />} />
              <Route path="spaces" element={<SpacesPage />} />
              <Route path="accounts" element={<ConnectedAccountsPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </LockProvider>
      </SpaceProvider>
    </ThemeProvider>
  );
}
