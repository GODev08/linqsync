import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import type { Invite, Project } from '../types/database';
import { ReceivedInvites } from '../components/invites/ReceivedInvites';
import { SendInviteRow } from '../components/invites/SendInviteRow';
import { InviteStatusBadge } from '../components/invites/InviteStatusBadge';
import {
  formatInviteRecipient,
  isValidInviteContact,
  loadReceivedInvites,
  sendProjectInvite,
  type ReceivedInvite,
} from '../lib/invites';
import { Spinner } from '../components/ui/Spinner';
import { EmptyState } from '../components/ui/EmptyState';
import { Mail } from 'lucide-react';
import { formatDate, formatInvitedRole } from '../lib/utils';

type InviteRow = Invite & {
  project: Pick<Project, 'id' | 'title'> | null;
  recipient?: { full_name: string } | null;
};

export function InvitesPage() {
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [received, setReceived] = useState<ReceivedInvite[]>([]);
  const [projects, setProjects] = useState<Pick<Project, 'id' | 'title'>[]>([]);
  const [projectId, setProjectId] = useState('');
  const [contact, setContact] = useState('');
  const [role, setRole] = useState('');

  const loadReceived = useCallback(async () => {
    const result = await loadReceivedInvites();
    if (result.error) toast.error(`Could not load the invites you received: ${result.error}`);
    setReceived(result.invites);
    return result.invites;
  }, []);

  const loadInvites = useCallback(async () => {
    if (!user) return;
    setLoading(true);

    const [invitesRes, projectsRes, receivedRows] = await Promise.all([
      supabase
        .from('invites')
        .select('*, project:project_id(id, title), recipient:public_profiles!invites_recipient_id_fkey(full_name)')
        .eq('sender_id', user.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('projects')
        .select('id, title')
        .eq('owner_id', user.id)
        .order('updated_at', { ascending: false }),
      loadReceived(),
    ]);

    const rows = (invitesRes.data ?? []) as InviteRow[];
    const projs = (projectsRes.data ?? []) as Pick<Project, 'id' | 'title'>[];

    if (invitesRes.error) {
      // Never show sample invites in place of a failed query.
      toast.error(`Could not load invites: ${invitesRes.error.message}`);
      setInvites([]);
    } else {
      // Samples only for someone with nothing real to look at.
      setInvites(rows.length > 0 || receivedRows.length > 0 ? rows : DEMO_INVITES);
    }
    setProjects(projs);
    setLoading(false);
  }, [user, loadReceived]);

  useEffect(() => {
    loadInvites();
  }, [loadInvites]);

  useEffect(() => {
    if (projects.length > 0 && !projectId) {
      setProjectId(projects[0].id);
    }
  }, [projects, projectId]);

  const handleSend = async () => {
    if (!user) return;
    if (!projectId) {
      toast.error('Select a project first, or post a new brief from Post + Commission.');
      return;
    }
    if (!isValidInviteContact(contact)) {
      toast.error('Enter a valid email or phone number.');
      return;
    }
    if (!role) {
      toast.error('Select the role you are inviting them for.');
      return;
    }

    setSending(true);
    const result = await sendProjectInvite({
      projectId,
      senderId: user.id,
      contact,
      role,
    });
    setSending(false);

    if (result.error) {
      toast.error(result.error.message);
      return;
    }

    if (result.emailSent) {
      toast.success(
        result.emailNote
          ? `Invite saved and email sent. ${result.emailNote}`
          : 'Invite saved and email sent!',
        { duration: result.emailNote ? 9000 : 4000 },
      );
    } else if (result.emailNote) {
      toast.success(result.emailNote, { duration: 7000 });
    } else {
      toast.success('Invite saved!');
    }
    setContact('');
    setRole('');
    await loadInvites();
  };

  const displayRows = invites;
  const usingDemo = invites.length > 0 && invites[0].id.startsWith('demo-');

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="animate-fade-in max-w-5xl">
      <div className="page-header mb-6">
        <h1 className="page-title">Invites</h1>
        <p className="page-subtitle">
          Invites you received, and everyone you have invited to your own briefs.
        </p>
      </div>

      <ReceivedInvites invites={received} onChanged={async () => { await loadReceived(); }} />

      <div className="card card-body shadow-sm mb-6">
        <p className="text-sm font-semibold text-gray-900 mb-3">Send a new invite</p>
        {projects.length === 0 ? (
          <p className="text-sm text-gray-600">
            You need a project brief first.{' '}
            <Link to="/projects/new" className="text-brand-orange font-semibold hover:underline">
              Post a project
            </Link>
          </p>
        ) : (
          <div className="space-y-3">
            <div className="max-w-xs">
              <label className="label">Project</label>
              <select
                className="input w-full"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
            <SendInviteRow
              embedded
              contact={contact}
              role={role}
              onContactChange={setContact}
              onRoleChange={setRole}
              onSend={handleSend}
              sending={sending}
              sendDisabled={!projectId}
            />
          </div>
        )}
      </div>

      {usingDemo && (
        <p className="text-xs text-gray-500 mb-3">
          Sample invites shown below — send a real invite to see your list here.
        </p>
      )}

      <div className="card overflow-hidden shadow-sm">
        <div className="hidden md:grid bg-slate-900 text-white text-sm font-semibold px-4 lg:px-6 py-3 grid-cols-12 gap-2">
          <div className="col-span-4">Sent to</div>
          <div className="col-span-3">Project</div>
          <div className="col-span-2">Role</div>
          <div className="col-span-2">Status</div>
          <div className="col-span-1 text-right">Sent</div>
        </div>
        {displayRows.length === 0 ? (
          <EmptyState
            icon={<Mail size={22} />}
            title="You haven't sent any invites yet"
            description="Send your first invite from a project brief or using the form above."
            action={
              <Link to="/projects/new" className="btn-primary btn-sm">
                Post a brief
              </Link>
            }
          />
        ) : (
          <div>
            {displayRows.map((inv, idx) => (
              <div key={inv.id}>
                <div
                  className={`hidden md:grid px-4 lg:px-6 py-3.5 grid-cols-12 gap-2 text-sm items-center ${
                    idx % 2 === 0 ? 'bg-white' : 'bg-gray-50'
                  }`}
                >
                  <div className="col-span-4 text-gray-800 font-medium truncate">
                    {formatInviteRecipient(inv)}
                  </div>
                  <div className="col-span-3 text-gray-700 truncate">
                    {inv.project?.title ? (
                      usingDemo ? (
                        inv.project.title
                      ) : (
                        <Link
                          to={`/projects/${inv.project_id}`}
                          className="text-brand-orange hover:underline font-medium"
                        >
                          {inv.project.title}
                        </Link>
                      )
                    ) : (
                      '—'
                    )}
                  </div>
                  <div className="col-span-2 text-gray-600">{formatInvitedRole(inv.role)}</div>
                  <div className="col-span-2">
                    <InviteStatusBadge status={inv.status} />
                  </div>
                  <div className="col-span-1 text-right text-xs text-gray-500">
                    {formatDate(inv.created_at, { month: 'short', day: 'numeric' })}
                  </div>
                </div>
                <div
                  className={`md:hidden px-4 py-4 border-b border-gray-100 text-sm space-y-2 ${
                    idx % 2 === 0 ? 'bg-white' : 'bg-gray-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-gray-900">{formatInviteRecipient(inv)}</p>
                    <InviteStatusBadge status={inv.status} />
                  </div>
                  <p className="text-gray-600">
                    <span className="text-gray-400">Project · </span>
                    {inv.project?.title ? (
                      usingDemo ? (
                        inv.project.title
                      ) : (
                        <Link
                          to={`/projects/${inv.project_id}`}
                          className="text-brand-orange hover:underline font-medium"
                        >
                          {inv.project.title}
                        </Link>
                      )
                    ) : (
                      '—'
                    )}
                  </p>
                  <p className="text-gray-500 text-xs">
                    {formatInvitedRole(inv.role)} ·{' '}
                    {formatDate(inv.created_at, { month: 'short', day: 'numeric' })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const DEMO_INVITES = [
  {
    id: 'demo-1',
    project_id: 'demo-p1',
    sender_id: 'demo',
    recipient_id: null,
    email: 'sarah.chen@structural.co',
    role: 'structural_engineer',
    message: null,
    status: 'viewed',
    token: 'demo',
    expires_at: new Date().toISOString(),
    responded_at: null,
    created_at: new Date('2026-05-20').toISOString(),
    project: { id: 'demo-p1', title: 'Riverside Commons Phase 2' },
  },
  {
    id: 'demo-2',
    project_id: 'demo-p2',
    sender_id: 'demo',
    recipient_id: null,
    email: '(512) 555-0142',
    role: 'general_contractor',
    message: null,
    status: 'pending',
    token: 'demo',
    expires_at: new Date().toISOString(),
    responded_at: null,
    created_at: new Date('2026-05-18').toISOString(),
    project: { id: 'demo-p2', title: 'Westlake Medical Office TI' },
  },
  {
    id: 'demo-3',
    project_id: 'demo-p1',
    sender_id: 'demo',
    recipient_id: null,
    email: 'mike@apexgc.com',
    role: 'general_contractor',
    message: null,
    status: 'accepted',
    token: 'demo',
    expires_at: new Date().toISOString(),
    responded_at: new Date('2026-05-15').toISOString(),
    created_at: new Date('2026-05-10').toISOString(),
    project: { id: 'demo-p1', title: 'Riverside Commons Phase 2' },
    recipient: { full_name: 'Mike Torres' },
  },
  {
    id: 'demo-4',
    project_id: 'demo-p3',
    sender_id: 'demo',
    recipient_id: null,
    email: 'jordan.lee@designstudio.io',
    role: 'architect',
    message: null,
    status: 'declined',
    token: 'demo',
    expires_at: new Date().toISOString(),
    responded_at: new Date('2026-05-12').toISOString(),
    created_at: new Date('2026-05-08').toISOString(),
    project: { id: 'demo-p3', title: 'Maple Ave Mixed-Use' },
  },
] as InviteRow[];
