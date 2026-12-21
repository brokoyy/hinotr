export type LiveCategory =
  | 'live-gym'
  | 'showcase'
  | 'bz-presents'
  | 'koshi-inaba'
  | 'tak-matsumoto'
  | 'other';

export interface LiveTour {
  id: string;
  year: number;
  category: Exclude<LiveCategory, 'other'>;
  name: string;
  shortName: string;
  sortOrder: number;
}

export interface CustomLive {
  id: string;
  name: string;
  year: number | null;
}

export interface MyLiveHistory {
  version: 1;
  tourIds: string[];
  customLives: CustomLive[];
}

export type LiveHistoryVisibility =
  | 'public'
  | 'private';

export interface LiveHistorySettings {
  visibility: LiveHistoryVisibility;
}
