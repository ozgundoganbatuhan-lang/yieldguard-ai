import type { WasteCategory } from './types.js';

/**
 * Food Recovery Hierarchy (US EPA): prevent > feed people > feed animals >
 * industrial uses (e.g. anaerobic digestion) > compost > landfill/incineration.
 * Each waste category gets the highest rung that is normally safe and legal for it.
 */
export type Destination = 'prevent' | 'donate' | 'animal_feed' | 'industrial' | 'compost' | 'landfill';

export const DESTINATIONS: Record<Destination, { rank: number; label: string }> = {
  prevent: { rank: 1, label: 'Prevent at source' },
  donate: { rank: 2, label: 'Feed people (donation / staff shop)' },
  animal_feed: { rank: 3, label: 'Feed animals' },
  industrial: { rank: 4, label: 'Anaerobic digestion / industrial' },
  compost: { rank: 5, label: 'Compost' },
  landfill: { rank: 6, label: 'Landfill / incineration' },
};

export const CATEGORY_INFO: Record<WasteCategory, { label: string; edible: boolean; route: Destination; preventable: boolean; why: string }> = {
  overproduction: { label: 'Overproduction / surplus', edible: true, route: 'donate', preventable: true, why: 'Safe, in-date finished goods. Donate same day; cut the plan to stop it recurring.' },
  off_spec: { label: 'Off-spec but safe', edible: true, route: 'donate', preventable: true, why: 'Cosmetic or weight defects only. Staff shop or food bank, then fix the cause.' },
  packaging: { label: 'Packaging damage', edible: true, route: 'donate', preventable: true, why: 'Food intact. Repack or donate; recycle the packaging separately.' },
  trim_peel: { label: 'Trim & peel', edible: false, route: 'animal_feed', preventable: false, why: 'Clean plant trim is a standard feed or compost input when kept segregated.' },
  changeover: { label: 'Changeover / start-up purge', edible: false, route: 'industrial', preventable: true, why: 'Product pushed out at changeovers. Biogas today; shorter purges and smarter sequencing tomorrow.' },
  spillage: { label: 'Spillage / leaks', edible: false, route: 'industrial', preventable: true, why: 'Collected liquid goes to digestion. Every litre is a maintenance signal.' },
  expired: { label: 'Expired raw material', edible: false, route: 'industrial', preventable: true, why: 'Stock-rotation failure. Digestion for the material, FIFO alerts for the cause.' },
  unsafe: { label: 'Unsafe / contaminated', edible: false, route: 'landfill', preventable: true, why: 'Food-safety reject. Must be destroyed; only prevention helps.' },
};

/** Baseline for the diversion figures: today all recorded waste goes to mixed waste. */
export const ASSUMPTIONS = {
  baselineDestination: 'landfill' as Destination,
};
