import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  Check,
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
  Sun,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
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
import { useSpace } from '@/context/SpaceContext';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/hooks/useAuth';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { to: '/', label: 'All Photos', icon: Images, end: true },
  { to: '/timeline', label: 'Timeline', icon: Calendar },
  { to: '/recent', label: 'Recently Added', icon: Clock },
  { to: '/albums', label: 'Albums', icon: FolderOpen },
  { to: '/favorites', label: 'Favorites', icon: Heart },
  { to: '/locations', label: 'Locations', icon: MapPin },
  { to: '/videos', label: 'Videos', icon: Film },
  { to: '/folders', label: 'Folders', icon: Link2 },
  { to: '/spaces', label: 'Spaces & Collabs', icon: Users },
  { to: '/accounts', label: 'Connected Accounts', icon: Cloud },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell() {
  const { user, stats, logoutMutation } = useAuth();
  const { spaces, activeSpace, activeSpaceId, setActiveSpaceId, pendingInvites } = useSpace();
  const { resolvedTheme, setTheme } = useTheme();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchText, setSearchText] = useState('');

  const syncStatusQuery = useQuery({
    queryKey: ['sync-status'],
    queryFn: () =>
      apiFetch<{
        isSyncing: boolean;
        activeJobs: { id: string; processedCount: number; totalDiscovered: number }[];
      }>('/api/sync/status'),
    refetchInterval: (query) => (query.state.data?.isSyncing ? 2500 : 30_000),
  });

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
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
      queryClient.invalidateQueries({ queryKey: ['media-facets'] });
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
    <div className="flex h-full flex-col justify-between py-4 px-3">
      <div className="space-y-6">
        <div className="flex items-center gap-2.5 px-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#2a2438] text-white text-xs font-bold tracking-tight">
            M.
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">Momento</div>
            <div className="text-[11px] text-muted-foreground">Every moment, one place.</div>
          </div>
        </div>

        <div className="px-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="w-full flex items-center justify-between gap-2 rounded-xl border bg-muted/40 hover:bg-accent/70 px-3 py-2 text-left transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                      activeSpace
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background border text-muted-foreground',
                    )}
                  >
                    {activeSpace ? (
                      <Users className="h-3.5 w-3.5" />
                    ) : (
                      <Lock className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {activeSpace ? activeSpace.name : 'Personal Library'}
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      {activeSpace
                        ? `${activeSpace.members.length} members · ${activeSpace.sharedFolderCount} folders`
                        : 'Private to you'}
                    </div>
                  </div>
                </div>
                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuItem
                onClick={() => {
                  setActiveSpaceId(null);
                  setMobileMenuOpen(false);
                }}
              >
                <Lock className="h-4 w-4 text-muted-foreground" />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium">Personal Library</div>
                  <div className="text-[10px] text-muted-foreground">Private to you</div>
                </div>
                {!activeSpaceId && <Check className="h-3.5 w-3.5 text-primary" />}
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
                  <Users className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium truncate">{s.name}</div>
                    <div className="text-[10px] text-muted-foreground capitalize">{s.myRole}</div>
                  </div>
                  {activeSpaceId === s.id && <Check className="h-3.5 w-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  setMobileMenuOpen(false);
                  navigate('/spaces');
                }}
              >
                <Plus className="h-4 w-4 text-muted-foreground" />
                <span className="text-xs font-medium">Manage Spaces</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                )
              }
            >
              <span className="flex items-center gap-3">
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {item.to === '/spaces' && pendingInvites.length > 0 && (
                <Badge variant="default" className="h-5 px-1.5 text-[10px]">
                  {pendingInvites.length}
                </Badge>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="rounded-xl border bg-muted/40 p-3 text-xs space-y-1">
        <div className="font-medium text-foreground">Library Summary</div>
        <div className="text-muted-foreground flex justify-between">
          <span>Google Accounts</span>
          <span className="font-medium text-foreground">{stats?.connectedAccountsCount ?? 0}</span>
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
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r bg-card/50 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-background border-r h-full">
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-2 top-3"
              onClick={() => setMobileMenuOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 border-b bg-background/90 backdrop-blur px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>

            <form onSubmit={handleSearchSubmit} className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search photos, cameras, locations, years..."
                className="pl-9 bg-muted/50 border-transparent focus-visible:border-input"
              />
            </form>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex text-muted-foreground"
              disabled={triggerSyncMutation.isPending}
              onClick={() => triggerSyncMutation.mutate()}
              title="Trigger incremental Google Drive sync"
            >
              <RefreshCw className={cn('h-4 w-4', isSyncing && 'animate-spin text-primary')} />
              <span className="hidden md:inline">
                {isSyncing ? 'Syncing...' : 'Sync Now'}
              </span>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              title="Toggle theme"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-full p-1 pr-2 hover:bg-accent transition-colors">
                  <Avatar className="h-8 w-8">
                    {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user.displayName} />}
                    <AvatarFallback>{initials}</AvatarFallback>
                  </Avatar>
                  <span className="hidden md:inline text-sm font-medium max-w-[140px] truncate">
                    {user?.displayName}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-2.5 py-2">
                  <p className="text-sm font-medium truncate">{user?.displayName}</p>
                  <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/accounts')}>
                  <Cloud className="h-4 w-4" />
                  Connected Google Accounts
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate('/settings')}>
                  <Settings className="h-4 w-4" />
                  Profile & Settings
                </DropdownMenuItem>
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
        </header>

        <main className="flex-1 p-4 lg:p-6 space-y-4">
          {pendingInvites.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-2.5 text-sm">
              <span>
                You have <strong>{pendingInvites.length}</strong> pending collaborative space{' '}
                {pendingInvites.length === 1 ? 'invitation' : 'invitations'}.
              </span>
              <Button asChild size="sm">
                <Link to="/spaces">Review Invite</Link>
              </Button>
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
