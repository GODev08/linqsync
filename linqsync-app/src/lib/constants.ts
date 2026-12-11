export const USER_ROLES = [
  { value: 'civil_engineer', label: 'Civil Engineer' },
  { value: 'architect', label: 'Architect' },
  { value: 'structural_engineer', label: 'Structural Engineer' },
  { value: 'general_contractor', label: 'General Contractor' },
  { value: 'subcontractor', label: 'Subcontractor' },
  { value: 'investor', label: 'Investor' },
  { value: 'developer', label: 'Developer' },
  { value: 'lender', label: 'Lender' },
  { value: 'mortgage_broker', label: 'Mortgage Broker' },
  { value: 'real_estate_attorney', label: 'Real Estate Attorney' },
  { value: 'project_manager', label: 'Project Manager' },
  { value: 'surveyor', label: 'Surveyor' },
  { value: 'appraiser', label: 'Appraiser' },
  { value: 'home_owner', label: 'Home Owner' },
  { value: 'other', label: 'Other' },
];

export const PROJECT_TYPES = [
  'Commercial Building',
  'Residential Development',
  'Infrastructure',
  'Industrial',
  'Mixed-Use',
  'Renovation / Retrofit',
  'Interior Fit-out',
  'Land Development',
  'Bridge / Highway',
  'Environmental',
  'Other',
];

export const BID_STATUS_LABELS: Record<string, string> = {
  submitted: 'Submitted',
  under_review: 'Under Review',
  shortlisted: 'Shortlisted',
  accepted: 'Accepted',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

export const INVITE_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  viewed: 'Viewed',
  accepted: 'Accepted',
  declined: 'Declined',
  expired: 'Expired',
};

export const PROJECT_STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  active: 'Active',
  bidding_closed: 'Bidding Closed',
  in_progress: 'In Progress',
  completed: 'Completed',
  archived: 'Archived',
};

export const COMMISSION_RATES = [
  { level: 1, rate: 20, amount: '$2.00' },
  { level: 2, rate: 10, amount: '$1.00' },
  { level: 3, rate: 5, amount: '$0.50' },
  { level: 4, rate: 2.5, amount: '$0.25' },
  { level: 5, rate: 1, amount: '$0.10' },
];
