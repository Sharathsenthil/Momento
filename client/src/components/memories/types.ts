import type { MediaFileItem } from '@/types';

export type MemoryKind = 'year' | 'month' | 'place';
export type MemoryFilter = 'all' | 'years' | 'trips' | 'months';

export interface MemoryCardData {
  id: string;
  kind: MemoryKind;
  title: string;
  subtitle: string;
  year: number;
  month?: number;
  city?: string;
  count: number;
  coverId: string;
  previewIds?: string[];
}

export interface OnThisDayGroup {
  year: number;
  yearsAgo: number;
  count: number;
  items: MediaFileItem[];
}

export interface MemoriesResponse {
  summary: { totalPhotos: number; yearsCount: number };
  onThisDay: { month: number; day: number; isExactDay: boolean; groups: OnThisDayGroup[] };
  memories: MemoryCardData[];
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
