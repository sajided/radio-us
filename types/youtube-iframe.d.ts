export type YtPlayerApi = {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (s: number, al?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getVideoData: () => { video_id?: string; title?: string; author?: string } | null;
  setVolume: (n: number) => void;
  getVolume: () => number;
  loadVideoById: (id: string, t?: number) => void;
  cueVideoById: (id: string, t?: number) => void;
  destroy: () => void;
};

export {};

declare global {
  interface Window {
    YT?: { Player: new (id: string, config: object) => YtPlayerApi };
    onYouTubeIframeAPIReady?: () => void;
  }
}
