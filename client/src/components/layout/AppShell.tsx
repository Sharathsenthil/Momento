import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Clock,
  Cloud,
  Film,
  FolderOpen,
  Heart,
  Images,
  Link2,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useAppLock } from '@/context/LockContext';
import { useSpace } from '@/context/SpaceContext';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/hooks/useAuth';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

const NAV_SECTIONS = [
  {
    title: 'Library',
    items: [
      { to: '/', label: 'Photos', icon: Images, end: true },
      { to: '/memories', label: 'Memories', icon: Sparkles },
      { to: '/recent', label: 'Recently Added', icon: Clock },
      // Favorites hidden for now; route /favorites remains available if re-enabled
      { to: '/videos', label: 'Videos', icon: Film },
    ],
  },
  {
    title: 'Collections',
    items: [
      { to: '/albums', label: 'Albums', icon: FolderOpen },
      { to: '/locations', label: 'Places', icon: MapPin },
    ],
  },
  {
    title: 'Drive & Sharing',
    items: [
      { to: '/spaces', label: 'Spaces & Collabs', icon: Users },
      { to: '/folders', label: 'Folders', icon: Link2 },
      { to: '/accounts', label: 'Connected Accounts', icon: Cloud },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const MOBILE_TABS = [
  { to: '/', label: 'Photos', icon: Images, end: true },
  { to: '/memories', label: 'Memories', icon: Sparkles },
  { to: '/albums', label: 'Albums', icon: FolderOpen },
  { to: '/locations', label: 'Places', icon: MapPin },
  { to: '/folders', label: 'Folders', icon: Link2 },
];

export function AppShell() {
  const { user, stats, logoutMutation } = useAuth();
  const { isLockEnabled, lockNow } = useAppLock();
  const { spaces, activeSpace, activeSpaceId, setActiveSpaceId, pendingInvites } = useSpace();
  const { theme, resolvedTheme, isFollowingSpaceOwner, setTheme } = useTheme();
  const location = useLocation();
  const reducedMotion = useReducedMotion();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showLibrarySummary, setShowLibrarySummary] = useState(false);
  const [searchText, setSearchText] = useState(() => searchParams.get('q') || '');

  useEffect(() => {
    setSearchText(searchParams.get('q') || '');
  }, [searchParams]);

  // Warm lazy route chunks on idle so tab switching is instant with no loading flash
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import('@/pages/MemoriesPage');
      void import('@/pages/AlbumsPage');
      void import('@/pages/FoldersPage');
      void import('@/pages/LocationsPage');
      void import('@/pages/SpacesPage');
      void import('@/pages/AlbumDetailPage');
      void import('@/pages/ConnectedAccountsPage');
      void import('@/pages/SettingsPage');
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const syncStatusQuery = useQuery({
    queryKey: ['sync-status'],
    queryFn: () =>
      apiFetch<{
        isSyncing: boolean;
        activeJobs: { id: string; processedCount: number; totalDiscovered: number }[];
      }>('/api/sync/status'),
    refetchInterval: (query) => (query.state.data?.isSyncing ? 2500 : 30_000),
  });

  const googleAccountsQuery = useQuery({
    queryKey: ['google-accounts'],
    queryFn: () => apiFetch<{ accounts: { id: string; email: string; status: string }[] }>('/api/google-accounts'),
    staleTime: 60_000,
  });
  const expiredAccounts = (googleAccountsQuery.data?.accounts ?? []).filter(
    (a) => a.status === 'expired' || a.status === 'revoked',
  );

  const triggerSyncMutation = useMutation({
    mutationFn: () => apiFetch('/api/sync/trigger', { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sync-status'] });
      queryClient.invalidateQueries({ queryKey: ['folders'] });
    },
  });

  const isSyncing = syncStatusQuery.data?.isSyncing ?? false;
  const wasSyncingRef = useRef(false);

  useEffect(() => {
    if (isSyncing) {
      wasSyncingRef.current = true;
    } else if (wasSyncingRef.current) {
      wasSyncingRef.current = false;
      queryClient.invalidateQueries({ queryKey: ['folders'] });
      queryClient.invalidateQueries({ queryKey: ['albums'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
      queryClient.invalidateQueries({ queryKey: ['media-facets'] });
      queryClient.invalidateQueries({ queryKey: ['memories'] });
    }
  }, [isSyncing, queryClient]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchText.trim();
    if (trimmed) {
      navigate(`/?q=${encodeURIComponent(trimmed)}`);
    } else {
      navigate('/');
    }
  };

  const initials = (user?.displayName || user?.email || 'U')
    .split(/\s+/)
    .map((s) => s[0])
    .join('')
    .slice(0, 2);

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between py-5 px-3.5 overflow-y-auto">
      <div className="space-y-5">
        {/* Brand Header */}
        <Link
          to="/"
          onClick={() => setMobileMenuOpen(false)}
          className="flex items-center gap-3 px-2"
        >
          <img
            src={resolvedTheme === 'dark' ? '/logo-dark.png' : '/logo-light.png'}
            alt="Momento"
            className="h-10 w-10 shrink-0 rounded-2xl object-cover shadow-sm border border-border/50"
          />
          <div className="min-w-0">
            <div className="text-base font-semibold tracking-tight leading-tight">Momento</div>
            <div className="text-xs text-muted-foreground truncate">Every moment, one place.</div>
          </div>
        </Link>

        {/* Active Library / Space Switcher */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="w-full flex items-center justify-between gap-2.5 rounded-2xl border bg-muted/40 hover:bg-accent/70 px-3 py-2.5 text-left transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                    activeSpace
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-background border text-muted-foreground',
                  )}
                >
                  {activeSpace ? <Users className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate leading-tight">
                    {activeSpace ? activeSpace.name : 'Personal Library'}
                  </div>
                  <div className="text-xs text-muted-foreground truncate mt-0.5">
                    {activeSpace
                      ? `${activeSpace.members.length} members · ${activeSpace.sharedFolderCount} folders`
                      : 'Private to you'}
                  </div>
                </div>
              </div>
              <ChevronsUpDown className="h-4 w-4 text-muted-foreground shrink-0" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuItem
              onClick={() => {
                setActiveSpaceId(null);
                setMobileMenuOpen(false);
              }}
            >
              <Lock className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium">Personal Library</div>
                <div className="text-xs text-muted-foreground">Private to you</div>
              </div>
              {!activeSpaceId && <Check className="h-4 w-4 text-primary" />}
            </DropdownMenuItem>
            {spaces.length > 0 && <DropdownMenuSeparator />}
            {spaces.map((s) => (
              <DropdownMenuItem
                key={s.id}
                onClick={() => {
                  setActiveSpaceId(s.id);
                  setMobileMenuOpen(false);
                }}
              >
                <Users className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{s.name}</div>
                  <div className="text-xs text-muted-foreground capitalize">{s.myRole}</div>
                </div>
                {activeSpaceId === s.id && <Check className="h-4 w-4 text-primary" />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                setMobileMenuOpen(false);
                navigate('/spaces');
              }}
            >
              <Plus className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="text-sm font-medium">Manage Spaces</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Google Photos-style Pill Navigation */}
        <nav className="space-y-4">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="space-y-1">
              <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75">
                {section.title}
              </div>
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center justify-between gap-3 rounded-full px-3.5 py-2.5 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-primary/12 text-primary dark:bg-primary/20 dark:text-primary'
                        : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    )
                  }
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <item.icon className="h-[18px] w-[18px] shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.to === '/spaces' && pendingInvites.length > 0 && (
                    <Badge variant="default" className="h-5 px-2 text-[11px]">
                      {pendingInvites.length}
                    </Badge>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </div>

      {/* Collapsible Library Summary Footer */}
      <div className="mt-6 rounded-2xl border bg-muted/30 overflow-hidden text-xs">
        <button
          type="button"
          onClick={() => setShowLibrarySummary((prev) => !prev)}
          aria-expanded={showLibrarySummary}
          className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 font-semibold text-foreground hover:bg-muted/50 transition-colors"
        >
          <span>Library Summary</span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 text-muted-foreground transition-transform duration-200',
              showLibrarySummary && 'rotate-180',
            )}
          />
        </button>

        {showLibrarySummary && (
          <div className="px-3.5 pb-3 pt-1 space-y-1.5 border-t">
            <div className="text-muted-foreground flex justify-between">
              <span>Google Accounts</span>
              <span className="font-medium text-foreground">
                {stats?.connectedAccountsCount ?? 0}
              </span>
            </div>
            <div className="text-muted-foreground flex justify-between">
              <span>Linked Folders</span>
              <span className="font-medium text-foreground">{stats?.linkedFoldersCount ?? 0}</span>
            </div>
            <div className="text-muted-foreground flex justify-between">
              <span>Indexed Media</span>
              <span className="font-medium text-foreground">{stats?.indexedMediaCount ?? 0}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-transparent text-foreground flex overflow-x-clip">
      {/* Desktop Sidebar (fixed to viewport so it never scrolls with content) */}
      <aside className="hidden lg:block lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 w-72 shrink-0 border-r bg-card/70 backdrop-blur-md">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          <aside
            style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
            className="relative z-10 w-72 max-w-[85vw] bg-background border-r h-full shadow-2xl"
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close menu"
              className="absolute right-3 top-4"
              style={{ top: 'calc(1rem + env(safe-area-inset-top))' }}
              onClick={() => setMobileMenuOpen(false)}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-72">
        <header
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
          className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur px-3 sm:px-5 lg:px-8"
        >
          <div className="h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-1 min-w-0 max-w-2xl">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden shrink-0"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </Button>

              <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-0">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
                <Input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search photos, places, cameras..."
                  aria-label="Search library"
                  className={cn(
                    'h-10 pl-10 rounded-full bg-muted/50 border-transparent focus-visible:border-input',
                    searchText && 'pr-10',
                  )}
                />
                {searchText && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchText('');
                      navigate('/');
                    }}
                    className="absolute right-1 top-0.5 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </form>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground rounded-full px-3"
                disabled={triggerSyncMutation.isPending || isSyncing}
                onClick={() => triggerSyncMutation.mutate()}
                title={
                  isSyncing
                    ? 'Synchronization already in progress'
                    : 'Trigger incremental Google Drive sync'
                }
              >
                <RefreshCw className={cn('h-4 w-4', isSyncing && 'animate-spin text-primary')} />
                <span className="hidden md:inline">{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
              </Button>

              {isLockEnabled && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  onClick={lockNow}
                  title="Lock Momento now"
                  aria-label="Lock Momento now"
                >
                  <Lock className="h-4 w-4" />
                </Button>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="rounded-full"
                    aria-label="Choose theme"
                    title={
                      isFollowingSpaceOwner
                        ? `Theme: ${resolvedTheme} (following space owner)`
                        : `Theme: ${resolvedTheme}`
                    }
                  >
                    {resolvedTheme === 'love' ? (
                      <Heart className="h-4 w-4 fill-rose-500 text-rose-500" />
                    ) : resolvedTheme === 'dark' ? (
                      <Sun className="h-4 w-4" />
                    ) : (
                      <Moon className="h-4 w-4" />
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <div className="px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground">
                    {isFollowingSpaceOwner
                      ? "Following space owner's theme"
                      : 'Choose Theme'}
                  </div>
                  {(
                    [
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'love', label: 'Love', icon: Heart },
                      { id: 'system', label: 'System', icon: Sparkles },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = theme === opt.id;
                    return (
                      <DropdownMenuItem
                        key={opt.id}
                        onClick={() => setTheme(opt.id)}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="flex items-center gap-2">
                          <Icon
                            className={cn(
                              'h-4 w-4',
                              opt.id === 'love' && 'fill-rose-500 text-rose-500',
                            )}
                          />
                          <span>{opt.label}</span>
                        </span>
                        {active && <Check className="h-3.5 w-3.5 text-primary" />}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center gap-2 rounded-full p-1 pr-1.5 sm:pr-3 hover:bg-accent transition-colors">
                    <Avatar className="h-8 w-8">
                      {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user.displayName} />}
                      <AvatarFallback>{initials}</AvatarFallback>
                    </Avatar>
                    <span className="hidden md:inline text-sm font-medium max-w-[140px] truncate">
                      {user?.displayName}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <div className="px-3 py-2">
                    <p className="text-sm font-medium truncate">{user?.displayName}</p>
                    <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => navigate('/spaces')}>
                    <Users className="h-4 w-4" />
                    Spaces & Collabs
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate('/accounts')}>
                    <Cloud className="h-4 w-4" />
                    Connected Google Accounts
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate('/settings')}>
                    <Settings className="h-4 w-4" />
                    Profile & Settings
                  </DropdownMenuItem>
                  {isLockEnabled && (
                    <DropdownMenuItem onClick={lockNow}>
                      <Lock className="h-4 w-4" />
                      Lock Momento
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={async () => {
                      await logoutMutation.mutateAsync();
                      navigate('/login');
                    }}
                  >
                    <LogOut className="h-4 w-4" />
                    Sign Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <main className="flex-1 px-3 py-4 sm:px-5 sm:py-6 lg:px-8 pb-24 lg:pb-8">
          <div className="mx-auto w-full max-w-7xl space-y-5">
            {expiredAccounts.length > 0 && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/60 bg-amber-100/70 px-4 py-3 text-sm text-amber-950"
              >
                <span className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Google authorization expired for <strong>{expiredAccounts.map((a) => a.email).join(', ')}</strong>.
                    Photos that aren&apos;t cached yet can&apos;t load until you reauthorize.
                  </span>
                </span>
                <Button asChild size="sm">
                  <Link to="/accounts">Reauthorize</Link>
                </Button>
              </div>
            )}
            {pendingInvites.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm">
                <span>
                  You have <strong>{pendingInvites.length}</strong> pending collaborative space{' '}
                  {pendingInvites.length === 1 ? 'invitation' : 'invitations'}.
                </span>
                <Button asChild size="sm">
                  <Link to="/spaces">Review Invite</Link>
                </Button>
              </div>
            )}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={location.pathname}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              >
                <Outlet />
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Google Photos-style Mobile Bottom Tab Bar */}
        <nav
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t bg-background/95 backdrop-blur flex items-center justify-around min-h-[4rem] px-1"
        >
          {MOBILE_TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                cn(
                  'relative flex flex-col items-center justify-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-medium min-h-[48px] min-w-[60px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  isActive ? 'text-primary' : 'text-muted-foreground',
                )
              }
            >
              <tab.icon className="h-5 w-5" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.to === '/spaces' && pendingInvites.length > 0 && (
                <span className="absolute top-0.5 right-2 h-2 w-2 rounded-full bg-primary" />
              )}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
