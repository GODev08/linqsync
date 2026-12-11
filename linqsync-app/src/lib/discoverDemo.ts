export type DiscoverBriefItem = {
  id: string;
  title: string;
  location: string | null;
  share_token: string | null;
  ownerName: string;
  ownerRole: string;
  commissionLabel: string;
  commissionCents: number;
  triggerLabel: string;
  colorIndex: number;
  isDemo?: boolean;
};

export const DEMO_DISCOVER_BRIEFS: DiscoverBriefItem[] = [
  {
    id: 'discover-riverside',
    title: 'Riverside Commons Ph.2',
    location: 'Austin, TX',
    share_token: null,
    ownerName: 'James Donovan',
    ownerRole: 'Civil Engineer',
    commissionLabel: 'GC referral commission',
    commissionCents: 250_000,
    triggerLabel: 'On contract signing',
    colorIndex: 0,
    isDemo: true,
  },
  {
    id: 'discover-westlake',
    title: 'Westlake Shopping Center Reno',
    location: 'Austin, TX',
    share_token: null,
    ownerName: 'Amanda Reed',
    ownerRole: 'Developer',
    commissionLabel: 'Architect referral commission',
    commissionCents: 120_000,
    triggerLabel: 'On contract signing',
    colorIndex: 1,
    isDemo: true,
  },
  {
    id: 'discover-maple',
    title: 'Maple Ave Home Renovation',
    location: 'Round Rock, TX',
    share_token: null,
    ownerName: 'Maria Chen',
    ownerRole: 'Homeowner',
    commissionLabel: 'GC referral commission',
    commissionCents: 50_000,
    triggerLabel: 'On contract signing',
    colorIndex: 2,
    isDemo: true,
  },
  {
    id: 'discover-oak-bluff',
    title: 'Oak Bluff Mixed-Use Development',
    location: 'San Antonio, TX',
    share_token: null,
    ownerName: 'Tom Krebs',
    ownerRole: 'Lender',
    commissionLabel: 'Lender referral commission',
    commissionCents: 500_000,
    triggerLabel: 'On contract signing',
    colorIndex: 3,
    isDemo: true,
  },
];
