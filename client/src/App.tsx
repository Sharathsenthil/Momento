import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { LockScreen } from '@/components/security/LockScreen';
import { LockProvider, useAppLock } from '@/context/LockContext';
import { SpaceProvider } from '@/context/SpaceContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { useAuth } from '@/hooks/useAuth';
import { AlbumDetailPage } from '@/pages/AlbumDetailPage';
import { AlbumsPage } from '@/pages/AlbumsPage';
import { AuthPage } from '@/pages/AuthPage';
import { ConnectedAccountsPage } from '@/pages/ConnectedAccountsPage';
import { FoldersPage } from '@/pages/FoldersPage';
import { GalleryPage } from '@/pages/GalleryPage';
import { LocationsPage } from '@/pages/LocationsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { SpacesPage } from '@/pages/SpacesPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isError, refetchProfile } = useAuth();
  const { isLocked } = useAppLock();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <p className="text-sm text-muted-foreground">
          Unable to reach the Momento backend server. Make sure the server is running on port
          5000.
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
          <Routes>
            <Route
              path="/login"
              element={
                <PublicOnlyRoute>
                  <AuthPage initialMode="login" />
                </PublicOnlyRoute>
              }
            />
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
              <Route path="timeline" element={<GalleryPage view="timeline" title="Timeline" />} />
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
        </LockProvider>
      </SpaceProvider>
    </ThemeProvider>
  );
}
