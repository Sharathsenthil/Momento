import type { MediaFileItem } from '@/types';

export interface YearAlbumSummary {
  year: number;
  count: number;
  coverId: string;
  previewIds?: string[];
  colorIndex?: number;
}

export interface YearBookStats {
  totalCount: number;
  imageCount: number;
  videoCount: number;
  favoriteCount: number;
  monthsActive: number;
  monthlyCounts: { month: number; count: number }[];
  topCities: { city: string; count: number }[];
  topCameras: string[];
}

export interface YearBookChapter {
  month: number;
  label: string;
  totalInMonth: number;
  items: MediaFileItem[];
}

export interface YearBookResponse {
  year: number;
  stats: YearBookStats;
  chapters: YearBookChapter[];
}
