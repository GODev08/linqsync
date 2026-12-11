import { PROJECT_TYPES, USER_ROLES } from '../../lib/constants';
import { LOCATION_INPUT_HINT } from '../../lib/international';
import type { ProjectDetailsForm } from '../../lib/postWizard';
import { MultiSelectDropdown } from '../ui/MultiSelectDropdown';

export function ProjectDetailsStep({
  form,
  onChange,
}: {
  form: ProjectDetailsForm;
  onChange: (patch: Partial<ProjectDetailsForm>) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="form-group">
        <label className="label">Project title *</label>
        <input
          type="text"
          className="input"
          placeholder="Riverside Commons Phase 2 — GC needed"
          value={form.title}
          onChange={(e) => onChange({ title: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="form-group">
          <label className="label">Project type *</label>
          <select
            className="input"
            value={form.project_type}
            onChange={(e) => onChange({ project_type: e.target.value })}
          >
            <option value="">Select type…</option>
            {PROJECT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="label">Location</label>
          <input
            type="text"
            className="input"
            placeholder="London, UK · Toronto, ON · Singapore"
            value={form.location}
            onChange={(e) => onChange({ location: e.target.value })}
            autoComplete="address-level2"
          />
          <p className="text-xs text-gray-500 mt-1">{LOCATION_INPUT_HINT}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="form-group">
          <label className="label">Budget estimate</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">$</span>
            <input
              type="number"
              className="input pl-7"
              placeholder="4200000"
              value={form.budget_estimate}
              onChange={(e) => onChange({ budget_estimate: e.target.value })}
            />
          </div>
        </div>
        <div className="form-group">
          <label className="label">Roles needed</label>
          <MultiSelectDropdown
            options={USER_ROLES}
            value={form.roles_needed}
            onChange={(roles_needed) => onChange({ roles_needed })}
            placeholder="Select one or more roles…"
          />
          <p className="text-xs text-gray-500 mt-1">
            Choose all professionals needed for this project (e.g. GC + Lender).
          </p>
        </div>
      </div>
      <div className="form-group">
        <label className="label">Short description (optional)</label>
        <textarea
          className="input min-h-[100px]"
          placeholder="Seed text for your project overview section…"
          value={form.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </div>
      <label className="flex items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 cursor-pointer hover:bg-gray-100/80 transition-colors">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-orange focus:ring-brand-orange"
          checked={form.open_to_linqsync_partnership}
          onChange={(e) => onChange({ open_to_linqsync_partnership: e.target.checked })}
        />
        <span className="text-sm text-gray-700 leading-snug">
          Open to LinqSync partnership participation
        </span>
      </label>
    </div>
  );
}
