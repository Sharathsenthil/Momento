import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Edit3,
  FolderOpen,
  Loader2,
  Lock,
  Mail,
  MailPlus,
  Plus,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useSpace } from '@/context/SpaceContext';
import { useAuth } from '@/hooks/useAuth';
import { apiFetch, ApiError } from '@/lib/api';

export function SpacesPage() {
  const { user } = useAuth();
  const { spaces, pendingInvites, activeSpaceId, setActiveSpaceId } = useSpace();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [inviteEmails, setInviteEmails] = useState<Record<string, string>>({});
  const [inviteRoles, setInviteRoles] = useState<Record<string, 'contributor' | 'viewer'>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editFolderLabel, setEditFolderLabel] = useState('');
  const [folderToUnlink, setFolderToUnlink] = useState<{
    id: string;
    displayLabel: string;
  } | null>(null);
  const [spaceToDelete, setSpaceToDelete] = useState<{ id: string; name: string } | null>(null);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['spaces'] });
    queryClient.invalidateQueries({ queryKey: ['folders'] });
    queryClient.invalidateQueries({ queryKey: ['media-gallery'] });
    queryClient.invalidateQueries({ queryKey: ['media-facets'] });
    queryClient.invalidateQueries({ queryKey: ['media-locations'] });
    queryClient.invalidateQueries({ queryKey: ['albums'] });
  };

  const createSpaceMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ space: { id: string } }>('/api/spaces', {
        method: 'POST',
        body: JSON.stringify({ name, description }),
      }),
    onSuccess: (res) => {
      invalidateAll();
      setName('');
      setDescription('');
      setCreateOpen(false);
      setActiveSpaceId(res.space.id);
      setFeedback('Collaborative space created. Share folders from the Folders tab or invite collaborators below.');
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create space'),
  });

  const inviteMutation = useMutation({
    mutationFn: ({
      spaceId,
      email,
      role,
    }: {
      spaceId: string;
      email: string;
      role: 'contributor' | 'viewer';
    }) =>
      apiFetch(`/api/spaces/${spaceId}/invite`, {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      }),
    onSuccess: (_data, vars) => {
      setInviteEmails((prev) => ({ ...prev, [vars.spaceId]: '' }));
      setFeedback(`Invitation sent to ${vars.email}. When they sign in to Momento, they can accept it.`);
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to send invite'),
  });

  const respondInviteMutation = useMutation({
    mutationFn: ({ inviteId, action }: { inviteId: string; action: 'accept' | 'decline' }) =>
      apiFetch<{ spaceId?: string }>(`/api/spaces/invites/${inviteId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      }),
    onSuccess: (res, vars) => {
      invalidateAll();
      if (vars.action === 'accept' && res.spaceId) {
        setActiveSpaceId(res.spaceId);
        navigate('/');
      }
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: ({ spaceId, memberUserId }: { spaceId: string; memberUserId: string }) =>
      apiFetch(`/api/spaces/${spaceId}/members/${memberUserId}`, { method: 'DELETE' }),
    onSuccess: invalidateAll,
  });

  const revokeInviteMutation = useMutation({
    mutationFn: ({ spaceId, inviteId }: { spaceId: string; inviteId: string }) =>
      apiFetch(`/api/spaces/${spaceId}/invites/${inviteId}`, { method: 'DELETE' }),
    onSuccess: invalidateAll,
  });

  const deleteSpaceMutation = useMutation({
    mutationFn: (spaceId: string) => apiFetch(`/api/spaces/${spaceId}`, { method: 'DELETE' }),
    onSuccess: (_res, spaceId) => {
      setSpaceToDelete(null);
      if (activeSpaceId === spaceId) setActiveSpaceId(null);
      invalidateAll();
    },
  });

  const updateFolderMutation = useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: { displayLabel?: string; spaceId?: string | null };
    }) =>
      apiFetch(`/api/folders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      setEditingFolderId(null);
      invalidateAll();
    },
  });

  const unlinkFolderMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/folders/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setFolderToUnlink(null);
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      queryClient.invalidateQueries({ queryKey: ['sync-status'] });
      invalidateAll();
    },
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    createSpaceMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Collaborative Spaces</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Create shared libraries, invite collaborators by email, and share Google Drive folders
            (including all nested subfolders) into a Space.
          </p>
        </div>

        <Button onClick={() => setCreateOpen(true)} className="self-start sm:self-auto shrink-0">
          <Plus className="h-4 w-4" />
          New Shared Space
        </Button>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      )}

      {pendingInvites.length > 0 && (
        <Card className="border-primary/40 bg-primary/5">
          <CardHeader>
            <CardTitle className="text-base">Pending Collaboration Invites</CardTitle>
            <CardDescription>
              Accept an invitation to view and collaborate on shared Google Drive photo libraries.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {pendingInvites.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background p-3.5"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{inv.spaceName}</span>
                    <Badge variant="secondary" className="capitalize">
                      {inv.role}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    Invited by {inv.invitedByName} ({inv.invitedByEmail})
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={respondInviteMutation.isPending}
                    onClick={() =>
                      respondInviteMutation.mutate({ inviteId: inv.id, action: 'accept' })
                    }
                  >
                    <Check className="h-3.5 w-3.5" />
                    Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={respondInviteMutation.isPending}
                    onClick={() =>
                      respondInviteMutation.mutate({ inviteId: inv.id, action: 'decline' })
                    }
                  >
                    <X className="h-3.5 w-3.5" />
                    Decline
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {spaces.length === 0 ? (
        <Card>
          <CardContent className="py-14 text-center space-y-3">
            <Users className="h-10 w-10 mx-auto text-muted-foreground" />
            <div className="text-base font-medium">No collaborative spaces yet</div>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Create a shared space like <strong>Family Moments</strong> or <strong>Trips</strong>,
              invite collaborators, and mark folders as Shared in the Folders tab.
            </p>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Shared Space
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {spaces.map((space) => {
            const isOwner = space.myRole === 'owner';
            const isActive = activeSpaceId === space.id;
            return (
              <Card key={space.id} className={isActive ? 'border-primary/60' : undefined}>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <CardTitle className="text-lg">{space.name}</CardTitle>
                        <Badge variant="outline" className="capitalize">
                          {space.myRole}
                        </Badge>
                        {isActive && <Badge variant="success">Active</Badge>}
                      </div>
                      {space.description && (
                        <CardDescription className="mt-1">{space.description}</CardDescription>
                      )}
                      <div className="text-xs text-muted-foreground mt-1">
                        {space.sharedFolderCount} shared folder(s) · {space.members.length}{' '}
                        member(s)
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant={isActive ? 'secondary' : 'default'}
                        onClick={() => {
                          setActiveSpaceId(space.id);
                          navigate('/');
                        }}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Open Gallery
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setActiveSpaceId(space.id);
                          navigate('/folders');
                        }}
                      >
                        Manage Folders
                      </Button>
                      {isOwner ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={deleteSpaceMutation.isPending}
                          onClick={() => setSpaceToDelete({ id: space.id, name: space.name })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            user &&
                            removeMemberMutation.mutate({
                              spaceId: space.id,
                              memberUserId: user.id,
                            })
                          }
                        >
                          Leave
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Members
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {space.members.map((m) => (
                        <div
                          key={m.userId}
                          className="flex items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3.5 py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">{m.displayName}</div>
                            <div className="text-xs text-muted-foreground truncate">{m.email}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Badge variant="secondary" className="capitalize">
                              {m.role}
                            </Badge>
                            {isOwner && m.userId !== space.ownerId && (
                              <button
                                type="button"
                                title="Remove member"
                                onClick={() =>
                                  removeMemberMutation.mutate({
                                    spaceId: space.id,
                                    memberUserId: m.userId,
                                  })
                                }
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <UserMinus className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Shared Folders ({(space.sharedFolders ?? []).length})
                    </div>
                    {(space.sharedFolders ?? []).length === 0 ? (
                      <div className="rounded-xl border border-dashed px-3.5 py-2.5 text-xs text-muted-foreground">
                        No folders shared into this space yet. Click <strong>Manage Folders</strong>{' '}
                        to share a Drive folder.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {space.sharedFolders!.map((sf) => (
                          <div
                            key={sf.id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border bg-muted/20 px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              {editingFolderId === sf.id ? (
                                <div className="flex flex-wrap items-center gap-2 max-w-md">
                                  <Input
                                    value={editFolderLabel}
                                    onChange={(e) => setEditFolderLabel(e.target.value)}
                                    className="h-8 flex-1 min-w-[150px]"
                                  />
                                  <Button
                                    size="sm"
                                    disabled={updateFolderMutation.isPending}
                                    onClick={() =>
                                      updateFolderMutation.mutate({
                                        id: sf.id,
                                        data: { displayLabel: editFolderLabel },
                                      })
                                    }
                                  >
                                    Save
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setEditingFolderId(null)}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-2">
                                  <Link
                                    to={`/folders/${sf.id}`}
                                    className="text-sm font-medium hover:underline truncate"
                                  >
                                    {sf.displayLabel}
                                  </Link>
                                  {sf.driveFolderName && sf.driveFolderName !== sf.displayLabel && (
                                    <span className="text-muted-foreground">
                                      ({sf.driveFolderName})
                                    </span>
                                  )}
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                                <span>{sf.isMine ? 'You' : sf.ownerName}</span>
                                {sf.googleAccountEmail && (
                                  <span className="inline-flex items-center gap-1">
                                    <Mail className="h-3 w-3" />
                                    Drive: {sf.googleAccountEmail}
                                  </span>
                                )}
                                {sf.ownerEmail && sf.ownerEmail !== sf.googleAccountEmail && (
                                  <span>Account: {sf.ownerEmail}</span>
                                )}
                                <span>
                                  {sf.imageCount} photos · {sf.videoCount} videos
                                </span>
                              </div>
                            </div>

                            {sf.isMine && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-xs"
                                  disabled={updateFolderMutation.isPending}
                                  onClick={() =>
                                    updateFolderMutation.mutate({
                                      id: sf.id,
                                      data: { spaceId: null },
                                    })
                                  }
                                >
                                  <Lock className="h-3 w-3" />
                                  Unshare
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  title="Rename folder"
                                  onClick={() => {
                                    setEditingFolderId(sf.id);
                                    setEditFolderLabel(sf.displayLabel);
                                  }}
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-destructive hover:text-destructive"
                                  title="Delete / unlink folder"
                                  disabled={unlinkFolderMutation.isPending}
                                  onClick={() =>
                                    setFolderToUnlink({ id: sf.id, displayLabel: sf.displayLabel })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {isOwner && (space.sentInvites ?? []).length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Pending Invitations
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {space.sentInvites!.map((inv) => (
                          <div
                            key={inv.id}
                            className="inline-flex items-center gap-2 rounded-full border bg-muted/40 px-3.5 py-1.5 text-xs"
                          >
                            <span className="font-medium">{inv.invitedEmail}</span>
                            <Badge variant="outline" className="text-[11px] capitalize">
                              {inv.role}
                            </Badge>
                            <button
                              type="button"
                              title="Revoke invite"
                              onClick={() =>
                                revokeInviteMutation.mutate({
                                  spaceId: space.id,
                                  inviteId: inv.id,
                                })
                              }
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {isOwner && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const email = (inviteEmails[space.id] || '').trim();
                        if (!email) return;
                        inviteMutation.mutate({
                          spaceId: space.id,
                          email,
                          role: inviteRoles[space.id] || 'contributor',
                        });
                      }}
                      className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-3 border-t"
                    >
                      <Input
                        type="email"
                        placeholder="Collaborator's Momento email..."
                        className="h-10 flex-1"
                        value={inviteEmails[space.id] || ''}
                        onChange={(e) =>
                          setInviteEmails((prev) => ({ ...prev, [space.id]: e.target.value }))
                        }
                        required
                      />
                      <div className="flex items-center justify-between sm:justify-start gap-2">
                        <div className="inline-flex rounded-xl border bg-muted/40 p-1 text-xs">
                          {(['contributor', 'viewer'] as const).map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() =>
                                setInviteRoles((prev) => ({ ...prev, [space.id]: r }))
                              }
                              className={`rounded-lg px-3 py-1.5 capitalize transition-colors ${
                                (inviteRoles[space.id] || 'contributor') === r
                                  ? 'bg-background text-foreground shadow-sm font-medium'
                                  : 'text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                        <Button type="submit" className="h-10 px-4" disabled={inviteMutation.isPending}>
                          <MailPlus className="h-4 w-4" />
                          Invite
                        </Button>
                      </div>
                    </form>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Collaborative Space</DialogTitle>
            <DialogDescription>
              Share selected Google Drive folders and subfolders with invited collaborators.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Space Name</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Family Photos or Goa Trip"
                required
                minLength={2}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Description (optional)
              </label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Shared memories from our trip"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createSpaceMutation.isPending}>
                {createSpaceMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Create Space
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(folderToUnlink)}
        onOpenChange={(open) => {
          if (!open) setFolderToUnlink(null);
        }}
        title="Unlink Drive Folder?"
        description={
          folderToUnlink ? (
            <>
              Are you sure you want to unlink{' '}
              <span className="font-medium text-foreground">{folderToUnlink.displayLabel}</span>?
              This will stop any active sync and remove auto-synced albums and media exclusive to
              this folder from Momento. Your original Google Drive files will not be deleted.
            </>
          ) : null
        }
        confirmLabel="Unlink Folder"
        isPending={unlinkFolderMutation.isPending}
        onConfirm={() => {
          if (folderToUnlink) {
            unlinkFolderMutation.mutate(folderToUnlink.id);
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(spaceToDelete)}
        onOpenChange={(open) => {
          if (!open) setSpaceToDelete(null);
        }}
        title="Delete Collaborative Space?"
        description={
          spaceToDelete ? (
            <>
              Are you sure you want to delete{' '}
              <span className="font-medium text-foreground">{spaceToDelete.name}</span>? Shared
              folders will remain in your personal library, and collaborators will lose access to
              this space.
            </>
          ) : null
        }
        confirmLabel="Delete Space"
        isPending={deleteSpaceMutation.isPending}
        onConfirm={() => {
          if (spaceToDelete) {
            deleteSpaceMutation.mutate(spaceToDelete.id);
          }
        }}
      />
    </div>
  );
}
