import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import type { Project, Bid, Invite } from '../types/database';
import { formatCurrency, formatDate, getBidStatusColor, getInviteStatusColor } from '../lib/utils';
import { Spinner } from '../components/ui/Spinner';
import { Modal } from '../components/ui/Modal';
import { Avatar } from '../components/ui/Avatar';
import { ArrowLeft, UserPlus, Send, Calendar, DollarSign, MapPin, Eye, Paperclip } from 'lucide-react';
import toast from 'react-hot-toast';
import { BID_STATUS_LABELS } from '../lib/constants';

export function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [project, setProject] = useState<Project | null>(null);
  const [bids, setBids] = useState<(Bid & { bidder: { full_name: string; avatar_url: string | null; role: string } })[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'overview' | 'bids' | 'invites'>('overview');
  const [inviteModal, setInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [inviting, setInviting] = useState(false);
  const [bidModal, setBidModal] = useState(false);
  const [bidAmount, setBidAmount] = useState('');
  const [bidProposal, setBidProposal] = useState('');
  const [submittingBid, setSubmittingBid] = useState(false);

  useEffect(() => {
    if (!id) return;
    const load = async () => {
      const [projRes, bidsRes, invitesRes] = await Promise.all([
        supabase.from('projects').select('*').eq('id', id).single(),
        supabase.from('bids').select('*, bidder:bidder_id(full_name, avatar_url, role)').eq('project_id', id).order('created_at', { ascending: false }),
        supabase.from('invites').select('*').eq('project_id', id).order('created_at', { ascending: false }),
      ]);
      setProject(projRes.data);
      setBids((bidsRes.data ?? []) as never);
      setInvites(invitesRes.data ?? []);
      setLoading(false);
    };
    load();
  }, [id]);

  const isOwner = project?.owner_id === user?.id;

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !project) return;
    setInviting(true);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recipientData = inviteEmail ? ((await supabase.from('users').select('id').eq('email', inviteEmail).maybeSingle()).data as any) : null;
    const recipient = recipientData?.id ?? null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await supabase.from('invites').insert({
      project_id: project.id,
      sender_id: user.id,
      recipient_id: recipient,
      email: inviteEmail || null,
      role: inviteRole,
      message: inviteMessage || null,
    } as any);

    if (error) { toast.error(error.message); }
    else {
      toast.success('Invite sent!');
      setInviteModal(false);
      setInviteEmail(''); setInviteRole(''); setInviteMessage('');
    }
    setInviting(false);
  };

  const handleBid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !project) return;
    setSubmittingBid(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await supabase.from('bids').insert({
      project_id: project.id,
      bidder_id: user.id,
      amount: bidAmount ? parseFloat(bidAmount) : null,
      proposal: bidProposal || null,
    } as any);
    if (error) { toast.error(error.message); }
    else {
      toast.success('Bid submitted!');
      setBidModal(false);
      setBidAmount(''); setBidProposal('');
    }
    setSubmittingBid(false);
  };

  const updateBidStatus = async (bidId: string, status: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await supabase.from('bids').update({ status, reviewed_at: new Date().toISOString() } as any).eq('id', bidId);
    if (!error) {
      setBids((prev) => prev.map((b) => b.id === bidId ? { ...b, status: status as never } : b));
      toast.success('Bid status updated');
    }
  };

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;
  if (!project) return <div className="text-center py-20 text-gray-500">Project not found</div>;

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <button onClick={() => navigate('/dashboard')} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-4">
          <ArrowLeft size={14} /> Back to Projects
        </button>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="page-title">{project.title}</h1>
            <div className="flex items-center gap-4 mt-2 text-sm text-gray-500">
              <span className="flex items-center gap-1"><Eye size={14} />{project.visibility.replace('_', ' ')}</span>
              {project.location && <span className="flex items-center gap-1"><MapPin size={14} />{project.location}</span>}
              {project.budget_estimate && <span className="flex items-center gap-1"><DollarSign size={14} />{formatCurrency(project.budget_estimate)}</span>}
              {project.bid_deadline && <span className="flex items-center gap-1"><Calendar size={14} />Deadline: {formatDate(project.bid_deadline)}</span>}
            </div>
          </div>
          <div className="flex gap-2">
            {isOwner && (
              <button onClick={() => setInviteModal(true)} className="btn-secondary btn-sm">
                <UserPlus size={15} /> Invite
              </button>
            )}
            {!isOwner && (
              <button onClick={() => setBidModal(true)} className="btn-primary btn-sm">
                <Send size={15} /> Submit Bid
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-100 rounded-lg p-1 w-fit mb-6">
        {(['overview', 'bids', 'invites'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 text-sm font-medium rounded-md transition-all capitalize ${tab === t ? 'bg-white shadow-xs text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
          >
            {t} {t === 'bids' && bids.length > 0 && `(${bids.length})`}
            {t === 'invites' && invites.length > 0 && `(${invites.length})`}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {project.description && (
              <div className="card card-body">
                <h3 className="font-semibold text-gray-900 mb-2">Description</h3>
                <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-wrap">{project.description}</p>
              </div>
            )}
            {(project.roles_needed?.length ?? 0) > 0 && (
              <div className="card card-body">
                <h3 className="font-semibold text-gray-900 mb-3">Roles Needed</h3>
                <div className="flex flex-wrap gap-2">
                  {project.roles_needed!.map((r) => (
                    <span key={r} className="badge-primary">{r.replace('_', ' ')}</span>
                  ))}
                </div>
              </div>
            )}
            {(project.attachments?.length ?? 0) > 0 && (
              <div className="card card-body">
                <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2">
                  <Paperclip size={16} /> Attachments
                </h3>
                <div className="space-y-2">
                  {project.attachments!.map((path) => (
                    <a
                      key={path}
                      href={supabase.storage.from('project-attachments').getPublicUrl(path).data.publicUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 text-sm text-primary-600 hover:underline"
                    >
                      <Paperclip size={13} /> {path.split('/').pop()}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="card card-body space-y-3">
            <h3 className="font-semibold text-gray-900">Details</h3>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">Status</span><span className="badge-success">{project.status}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Type</span><span className="font-medium">{project.project_type}</span></div>
              {project.location && <div className="flex justify-between"><span className="text-gray-500">Location</span><span className="font-medium">{project.location}</span></div>}
              {project.budget_estimate && <div className="flex justify-between"><span className="text-gray-500">Budget</span><span className="font-medium">{formatCurrency(project.budget_estimate)}</span></div>}
              {project.bid_deadline && <div className="flex justify-between"><span className="text-gray-500">Deadline</span><span className="font-medium">{formatDate(project.bid_deadline)}</span></div>}
              <div className="flex justify-between"><span className="text-gray-500">Posted</span><span className="font-medium">{formatDate(project.created_at)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Bids</span><span className="font-medium">{bids.length}</span></div>
            </div>
          </div>
        </div>
      )}

      {tab === 'bids' && (
        <div className="space-y-3">
          {bids.length === 0 ? (
            <div className="card card-body text-center py-10">
              <p className="text-gray-400 text-sm">No bids yet</p>
            </div>
          ) : (
            bids.map((bid) => (
              <div key={bid.id} className="card card-body">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <Avatar src={bid.bidder?.avatar_url} name={bid.bidder?.full_name ?? ''} size="sm" />
                    <div>
                      <p className="font-semibold text-gray-900">{bid.bidder?.full_name}</p>
                      <p className="text-xs text-gray-500">{bid.bidder?.role?.replace('_', ' ')}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {bid.amount && <span className="font-semibold text-gray-900">{formatCurrency(bid.amount)}</span>}
                    <span className={`badge ${getBidStatusColor(bid.status)}`}>{BID_STATUS_LABELS[bid.status]}</span>
                  </div>
                </div>
                {bid.proposal && <p className="mt-3 text-sm text-gray-600 leading-relaxed">{bid.proposal}</p>}
                {isOwner && (
                  <div className="mt-4 flex gap-2">
                    {['under_review', 'shortlisted', 'accepted', 'rejected'].map((s) => (
                      <button
                        key={s}
                        onClick={() => updateBidStatus(bid.id, s)}
                        className={`btn-sm btn-secondary text-xs capitalize ${bid.status === s ? 'border-primary-400 text-primary-600' : ''}`}
                      >
                        {s.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'invites' && (
        <div className="space-y-3">
          {invites.length === 0 ? (
            <div className="card card-body text-center py-10">
              <p className="text-gray-400 text-sm">No invites sent yet</p>
              {isOwner && <button onClick={() => setInviteModal(true)} className="btn-primary btn-sm mt-3"><UserPlus size={14} /> Send Invite</button>}
            </div>
          ) : (
            invites.map((inv) => (
              <div key={inv.id} className="card card-body flex items-center justify-between">
                <div>
                  <p className="font-medium text-gray-900">{inv.email ?? 'Member'}</p>
                  <p className="text-xs text-gray-500 mt-0.5">Role: {inv.role} · Sent {formatDate(inv.created_at)}</p>
                  {inv.message && <p className="text-sm text-gray-600 mt-1 italic">"{inv.message}"</p>}
                </div>
                <span className={`badge ${getInviteStatusColor(inv.status)}`}>{inv.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Invite Modal */}
      <Modal open={inviteModal} onClose={() => setInviteModal(false)} title="Invite Professional">
        <form onSubmit={handleInvite} className="space-y-4">
          <div className="form-group">
            <label className="label">Email or @handle</label>
            <input type="text" className="input" placeholder="user@example.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="label">Role *</label>
            <input type="text" className="input" placeholder="e.g. Structural Engineer" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} required />
          </div>
          <div className="form-group">
            <label className="label">Message <span className="text-gray-400">(optional)</span></label>
            <textarea className="input" rows={3} placeholder="Add a personal note…" value={inviteMessage} onChange={(e) => setInviteMessage(e.target.value)} />
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setInviteModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary" disabled={inviting}>{inviting ? 'Sending…' : 'Send Invite'}</button>
          </div>
        </form>
      </Modal>

      {/* Bid Modal */}
      <Modal open={bidModal} onClose={() => setBidModal(false)} title="Submit a Bid">
        <form onSubmit={handleBid} className="space-y-4">
          <div className="form-group">
            <label className="label">Bid amount</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
              <input type="number" className="input pl-7" placeholder="250,000" value={bidAmount} onChange={(e) => setBidAmount(e.target.value)} />
            </div>
          </div>
          <div className="form-group">
            <label className="label">Proposal *</label>
            <textarea className="input min-h-[120px]" placeholder="Describe your approach, qualifications, and timeline…" value={bidProposal} onChange={(e) => setBidProposal(e.target.value)} required />
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setBidModal(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary" disabled={submittingBid}>{submittingBid ? 'Submitting…' : 'Submit Bid'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
