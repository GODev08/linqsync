import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import type { ProfessionalCard } from '../types/database';
import { Share2, QrCode, Edit3, Eye, Copy, Check, ExternalLink } from 'lucide-react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import toast from 'react-hot-toast';
import { getShareCardLink, copyToClipboard, getRoleLabel, formatDate } from '../lib/utils';
import { normalizePhoneForTel, PHONE_INPUT_HINT } from '../lib/international';
import { safeHttpUrl } from '../lib/safeUrl';
import { Avatar } from '../components/ui/Avatar';
import { Modal } from '../components/ui/Modal';
import { Spinner } from '../components/ui/Spinner';
import {
  downloadCanvasPng,
  downloadQrSvg,
  getQrSvgElement,
  QR_PNG_EXPORT_SIZE,
} from '../lib/qrDownload';

export function CardPage() {
  const { user } = useAuthStore();
  const [card, setCard] = useState<ProfessionalCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pngDownloading, setPngDownloading] = useState(false);
  const qrContainerRef = useRef<HTMLDivElement>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);

  const [form, setForm] = useState({
    headline: '',
    phone: '',
    website_url: '',
    linkedin_url: '',
    specialties: '',
    services: '',
    project_types: '',
  });

  useEffect(() => {
    if (!user) return;
    (supabase
      .from('professional_cards')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle() as unknown as Promise<{ data: ProfessionalCard | null }>)
      .then(({ data }) => {
        setCard(data);
        if (data) {
          setForm({
            headline: data.headline ?? '',
            phone: data.phone ?? '',
            website_url: data.website_url ?? '',
            linkedin_url: data.linkedin_url ?? '',
            specialties: (data.specialties ?? []).join(', '),
            services: (data.services ?? []).join(', '),
            project_types: (data.project_types ?? []).join(', '),
          });
        }
        setLoading(false);
      });
  }, [user]);

  const shareUrl = card ? getShareCardLink(card.share_token) : '';

  const handleCopy = async () => {
    await copyToClipboard(shareUrl);
    setCopied(true);
    toast.success('Link copied!');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSave = async () => {
    if (!user || !card) return;

    // Only http(s) links are stored — no javascript: or other schemes on the public card.
    const websiteUrl = form.website_url.trim() ? safeHttpUrl(form.website_url) : null;
    const linkedinUrl = form.linkedin_url.trim() ? safeHttpUrl(form.linkedin_url) : null;
    if (form.website_url.trim() && !websiteUrl) {
      toast.error('Website must be a valid http(s) link, e.g. https://yoursite.com');
      return;
    }
    if (form.linkedin_url.trim() && !linkedinUrl) {
      toast.error('LinkedIn must be a valid http(s) link, e.g. https://linkedin.com/in/you');
      return;
    }

    setSaving(true);

    const split = (s: string) => s.split(',').map((v) => v.trim()).filter(Boolean);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase
      .from('professional_cards')
      .update({
        headline: form.headline || null,
        phone: form.phone || null,
        website_url: websiteUrl,
        linkedin_url: linkedinUrl,
        specialties: split(form.specialties),
        services: split(form.services),
        project_types: split(form.project_types),
      } as any)
      .eq('user_id', user.id)
      .select()
      .single() as unknown as Promise<{ data: ProfessionalCard | null; error: Error | null }>);

    if (error) {
      toast.error('Failed to save');
    } else {
      setCard(data);
      setEditing(false);
      toast.success('Card updated!');
    }
    setSaving(false);
  };

  if (loading) return <div className="flex justify-center py-20"><Spinner /></div>;

  return (
    <div className="animate-fade-in">
      <div className="page-header flex items-center justify-between">
        <div>
          <h1 className="page-title">My Professional Card</h1>
          <p className="page-subtitle">Your public-facing profile. Share it with anyone — no account required.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowQr(true)} className="btn-secondary btn-sm">
            <QrCode size={15} /> QR Code
          </button>
          <button onClick={handleCopy} className="btn-secondary btn-sm">
            {copied ? <Check size={15} className="text-success-500" /> : <Copy size={15} />}
            {copied ? 'Copied!' : 'Copy link'}
          </button>
          {card && (
            <Link
              to={`/card/${card.share_token}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary btn-sm"
            >
              <ExternalLink size={15} /> Preview
            </Link>
          )}
          <button onClick={() => setEditing(true)} className="btn-primary btn-sm">
            <Edit3 size={15} /> Edit card
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Card preview */}
        <div className="lg:col-span-2">
          <div className="card overflow-hidden">
            <div className="h-20 bg-gradient-to-r from-primary-600 to-primary-700" />
            <div className="px-6 pb-6">
              <div className="-mt-10 mb-4">
                <Avatar src={user?.avatar_url} name={user?.full_name ?? ''} size="xl" className="ring-4 ring-white" />
              </div>
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-bold text-gray-900">{user?.full_name}</h2>
                    {user?.is_verified && (
                      <span className="badge-primary text-xs">Verified</span>
                    )}
                  </div>
                  <p className="text-sm text-primary-600 font-medium">{getRoleLabel(user?.role ?? '')}</p>
                  {card?.headline && <p className="text-sm text-gray-600 mt-1">{card.headline}</p>}
                  {user?.linqsync_handle && (
                    <p className="text-xs text-gray-400 mt-0.5">@{user.linqsync_handle}</p>
                  )}
                </div>
                <div className="text-right text-sm text-gray-500">
                  <div className="flex items-center gap-1 justify-end">
                    <Eye size={14} /> {card?.view_count ?? 0} views
                  </div>
                  <div className="flex items-center gap-1 justify-end mt-0.5">
                    <Share2 size={14} /> {card?.share_count ?? 0} shares
                  </div>
                </div>
              </div>

              {user?.bio && (
                <p className="mt-4 text-sm text-gray-600 leading-relaxed">{user.bio}</p>
              )}

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
                {(card?.specialties?.length ?? 0) > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Specialties</p>
                    <div className="flex flex-wrap gap-1">
                      {card!.specialties!.map((s) => (
                        <span key={s} className="badge-primary text-xs">{s}</span>
                      ))}
                    </div>
                  </div>
                )}
                {(card?.services?.length ?? 0) > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Services</p>
                    <div className="flex flex-wrap gap-1">
                      {card!.services!.map((s) => (
                        <span key={s} className="badge-gray text-xs">{s}</span>
                      ))}
                    </div>
                  </div>
                )}
                {(card?.project_types?.length ?? 0) > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Project Types</p>
                    <div className="flex flex-wrap gap-1">
                      {card!.project_types!.map((s) => (
                        <span key={s} className="badge-gray text-xs">{s}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {(card?.website_url || card?.linkedin_url || card?.phone) && (
                <div className="mt-5 flex flex-wrap gap-3 text-sm">
                  {safeHttpUrl(card.website_url) && (
                    <a href={safeHttpUrl(card.website_url)!} target="_blank" rel="noopener noreferrer" className="text-primary-600 hover:underline flex items-center gap-1">
                      <ExternalLink size={13} /> Website
                    </a>
                  )}
                  {card.phone && (
                    <a
                      href={`tel:${normalizePhoneForTel(card.phone)}`}
                      className="text-primary-600 hover:underline"
                    >
                      {card.phone}
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          <div className="card card-body">
            <h4 className="font-semibold text-gray-900 mb-3">Share your card</h4>
            <div className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2 border border-gray-200">
              <p className="text-xs text-gray-500 truncate flex-1">{shareUrl}</p>
            </div>
            <div className="flex gap-2 mt-3">
              <button onClick={handleCopy} className="btn-secondary btn-sm flex-1">
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button onClick={() => setShowQr(true)} className="btn-secondary btn-sm flex-1">
                <QrCode size={13} /> QR
              </button>
            </div>
          </div>

          <div className="card card-body">
            <h4 className="font-semibold text-gray-900 mb-3">Card stats</h4>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Total views</span>
                <span className="font-semibold">{card?.view_count ?? 0}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Times shared</span>
                <span className="font-semibold">{card?.share_count ?? 0}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Last updated</span>
                <span className="font-semibold">{card ? formatDate(card.updated_at) : '—'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      <Modal open={editing} onClose={() => setEditing(false)} title="Edit Professional Card" size="lg">
        <div className="space-y-4">
          <div className="form-group">
            <label className="label">Headline</label>
            <input
              type="text"
              className="input"
              placeholder="e.g. 15+ years of high-rise structural design in Texas"
              value={form.headline}
              onChange={(e) => setForm({ ...form, headline: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="form-group">
              <label className="label">Phone</label>
              <input
                type="tel"
                className="input"
                placeholder="+44 20 7946 0958"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                autoComplete="tel"
                inputMode="tel"
              />
              <p className="text-xs text-gray-500 mt-1">{PHONE_INPUT_HINT}</p>
            </div>
            <div className="form-group">
              <label className="label">Website</label>
              <input type="url" className="input" placeholder="https://yoursite.com" value={form.website_url} onChange={(e) => setForm({ ...form, website_url: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label className="label">LinkedIn URL</label>
            <input type="url" className="input" placeholder="https://linkedin.com/in/yourprofile" value={form.linkedin_url} onChange={(e) => setForm({ ...form, linkedin_url: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="label">Specialties <span className="text-gray-400 font-normal">(comma-separated)</span></label>
            <input type="text" className="input" placeholder="Structural Analysis, Foundation Design, Seismic" value={form.specialties} onChange={(e) => setForm({ ...form, specialties: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="label">Services <span className="text-gray-400 font-normal">(comma-separated)</span></label>
            <input type="text" className="input" placeholder="Feasibility Studies, Project Management, Peer Review" value={form.services} onChange={(e) => setForm({ ...form, services: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="label">Project Types <span className="text-gray-400 font-normal">(comma-separated)</span></label>
            <input type="text" className="input" placeholder="High-rise, Commercial, Residential" value={form.project_types} onChange={(e) => setForm({ ...form, project_types: e.target.value })} />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button onClick={() => setEditing(false)} className="btn-secondary">Cancel</button>
            <button onClick={handleSave} className="btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </Modal>

      {/* QR Modal */}
      <Modal open={showQr} onClose={() => setShowQr(false)} title="QR Code" size="sm">
        <div className="flex flex-col items-center gap-4 py-2">
          <div ref={qrContainerRef}>
            <QRCodeSVG value={shareUrl} size={200} includeMargin />
          </div>
          {/* Hi-res canvas used only for PNG export */}
          <QRCodeCanvas
            ref={qrCanvasRef}
            value={shareUrl}
            size={QR_PNG_EXPORT_SIZE}
            includeMargin
            className="sr-only"
            aria-hidden
          />
          <p className="text-sm text-gray-500 text-center">Scan to view {user?.full_name}'s professional profile</p>
          <div className="flex flex-wrap items-center justify-center gap-2 w-full">
            <button
              type="button"
              disabled={pngDownloading}
              onClick={() => {
                const canvas = qrCanvasRef.current;
                if (!canvas) {
                  toast.error('QR code not ready — try again');
                  return;
                }
                setPngDownloading(true);
                void downloadCanvasPng(canvas)
                  .then(() => toast.success('PNG downloaded'))
                  .catch(() => toast.error('PNG download failed'))
                  .finally(() => setPngDownloading(false));
              }}
              className="btn-primary btn-sm"
            >
              {pngDownloading ? 'Preparing…' : 'Download PNG'}
            </button>
            <button
              type="button"
              onClick={() => {
                const svg = getQrSvgElement(qrContainerRef.current);
                if (!svg) {
                  toast.error('QR code not ready — try again');
                  return;
                }
                downloadQrSvg(svg);
                toast.success('SVG downloaded');
              }}
              className="btn-secondary btn-sm"
            >
              Download SVG
            </button>
          </div>
          <p className="text-xs text-gray-400 text-center">
            PNG ({QR_PNG_EXPORT_SIZE}×{QR_PNG_EXPORT_SIZE} px) works best for printing and email signatures.
          </p>
        </div>
      </Modal>
    </div>
  );
}
