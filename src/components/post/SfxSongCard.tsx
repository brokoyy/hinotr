import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Play, Square, Music, GitFork } from 'lucide-react';

export interface SfxSongTrack {
  wave: 'square' | 'triangle' | 'sine' | 'sawtooth' | 'noise' | string;
  volume?: number;
  steps: Array<[number | string, number]>;
}

export interface SfxSongData {
  version?: number;
  title?: string;
  authorName?: string;
  bpm: number;
  loop?: boolean;
  tracks: SfxSongTrack[];
  originalTrackCount?: number;
  isFork?: boolean;
  forkSourceTitle?: string;
  forkSourceAuthor?: string;
}

export type SfxForkPlayMode = 'session' | 'original' | 'added';

const NOTE_FREQ_MAP: Record<string, number> = {
  C4: 261.63,
  'C#4': 277.18,
  DB4: 277.18,
  D4: 293.66,
  'D#4': 311.13,
  EB4: 311.13,
  E4: 329.63,
  F4: 349.23,
  'F#4': 369.99,
  GB4: 369.99,
  G4: 392.0,
  'G#4': 415.3,
  AB4: 415.3,
  A4: 440.0,
  'A#4': 466.16,
  BB4: 466.16,
  B4: 493.88,
  C5: 523.25,
  'C#5': 554.37,
  DB5: 554.37,
  D5: 587.33,
  'D#5': 622.25,
  EB5: 622.25,
  E5: 659.25,
  F5: 698.46,
  'F#5': 739.99,
  GB5: 739.99,
  G5: 783.99,
  'G#5': 830.61,
  AB5: 830.61,
  A5: 880.0,
  'A#5': 932.33,
  BB5: 932.33,
  B5: 987.77,
  C6: 1046.5,
};

function resolvePitchHz(pitch: number | string): number {
  if (typeof pitch === 'number') return Number.isFinite(pitch) ? pitch : 0;
  const trimmed = pitch.trim().toUpperCase();
  if (!trimmed || trimmed === '0' || trimmed === 'REST') return 0;
  if (NOTE_FREQ_MAP[trimmed]) return NOTE_FREQ_MAP[trimmed];
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function extractSfxSongTitleFromTags(tags?: string[][]): string | undefined {
  if (!Array.isArray(tags)) return undefined;
  const dTag = tags.find((t) => t[0] === 'd' && typeof t[1] === 'string');
  if (!dTag) return undefined;
  const raw = dTag[1].trim();
  if (raw.startsWith('sfx-song/')) {
    const sub = raw.slice('sfx-song/'.length).trim();
    return sub || undefined;
  }
  return undefined;
}

export function extractSfxForkMetaFromTags(tags?: string[][]): {
  isFork: boolean;
  originalTrackCount?: number;
  forkSourceTitle?: string;
  forkSourceAuthor?: string;
} {
  if (!Array.isArray(tags)) return { isFork: false };

  let isFork = false;
  let originalTrackCount: number | undefined;
  let forkSourceTitle: string | undefined;
  let forkSourceAuthor: string | undefined;

  for (const tag of tags) {
    if (!Array.isArray(tag) || !tag[0]) continue;
    const key = tag[0].toLowerCase();
    const val = typeof tag[1] === 'string' ? tag[1].trim() : '';

    if (
      key === 'fork' ||
      key === 'fork_of' ||
      key === 'fork_from' ||
      key === 'base' ||
      key === 'parent'
    ) {
      isFork = true;
      if (val && !forkSourceTitle) forkSourceTitle = val;
    }
    if (
      key === 'base_tracks' ||
      key === 'original_tracks' ||
      key === 'original_track_count' ||
      key === 'fork_base_tracks'
    ) {
      const num = Number(val);
      if (Number.isFinite(num) && num > 0) {
        originalTrackCount = Math.floor(num);
        isFork = true;
      }
    }
    if (key === 'fork_title' || key === 'base_title') {
      if (val) {
        forkSourceTitle = val;
        isFork = true;
      }
    }
    if (key === 'fork_author' || key === 'base_author') {
      if (val) forkSourceAuthor = val;
    }
  }

  return { isFork, originalTrackCount, forkSourceTitle, forkSourceAuthor };
}

export function parseSfxSong(
  rawText: string,
  fallbackTitle?: string,
  tags?: string[][]
): SfxSongData | null {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const startIdx = trimmed.indexOf('{');
  const endIdx = trimmed.lastIndexOf('}');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return null;

  try {
    const jsonSlice = trimmed.slice(startIdx, endIdx + 1);
    const parsed = JSON.parse(jsonSlice);
    const candidate =
      parsed && typeof parsed.content === 'string'
        ? JSON.parse(parsed.content)
        : parsed;

    if (
      !candidate ||
      typeof candidate !== 'object' ||
      !Array.isArray(candidate.tracks) ||
      candidate.tracks.length === 0
    ) {
      return null;
    }

    const bpm =
      typeof candidate.bpm === 'number' && candidate.bpm > 0 ? candidate.bpm : 120;

    const resolvedTitle =
      typeof candidate.title === 'string' && candidate.title.trim()
        ? candidate.title.trim()
        : fallbackTitle?.trim() || 'Untitled Song';

    const tagMeta = extractSfxForkMetaFromTags(tags);
    const rawOriginalCount =
      typeof candidate.originalTrackCount === 'number'
        ? candidate.originalTrackCount
        : typeof candidate.baseTrackCount === 'number'
          ? candidate.baseTrackCount
          : tagMeta.originalTrackCount;

    const titleLooksLikeFork = /fork|フォーク/i.test(
      `${resolvedTitle} ${tagMeta.forkSourceTitle || ''}`
    );

    const isFork =
      Boolean(candidate.isFork) ||
      Boolean(candidate.forkOf) ||
      Boolean(candidate.forkFrom) ||
      tagMeta.isFork ||
      titleLooksLikeFork ||
      (typeof rawOriginalCount === 'number' &&
        rawOriginalCount > 0 &&
        rawOriginalCount < candidate.tracks.length);

    return {
      version: typeof candidate.version === 'number' ? candidate.version : 1,
      title: resolvedTitle,
      authorName:
        typeof candidate.authorName === 'string' ? candidate.authorName : undefined,
      bpm,
      loop: Boolean(candidate.loop),
      tracks: candidate.tracks,
      originalTrackCount: rawOriginalCount,
      isFork,
      forkSourceTitle:
        typeof candidate.forkSourceTitle === 'string'
          ? candidate.forkSourceTitle
          : tagMeta.forkSourceTitle,
      forkSourceAuthor:
        typeof candidate.forkSourceAuthor === 'string'
          ? candidate.forkSourceAuthor
          : tagMeta.forkSourceAuthor,
    };
  } catch {
    return null;
  }
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * Math.max(0.05, durationSec)));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function formatDuration(beats: number, bpm: number): string {
  if (!beats || !bpm) return '0:00';
  const totalSec = Math.round((beats * 60) / bpm);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface SfxSongCardProps {
  song: SfxSongData;
  compact?: boolean;
  originalTrackCount?: number;
  originalTracksExternal?: SfxSongTrack[];
  forceForkModes?: boolean;
}

const MODE_LABELS: Record<SfxForkPlayMode, string> = {
  session: 'セッション',
  original: '原曲',
  added: '追加トラック',
};

export const SfxSongCard: React.FC<SfxSongCardProps> = ({
  song,
  compact = false,
  originalTrackCount,
  originalTracksExternal,
  forceForkModes = false,
}) => {
  const [playMode, setPlayMode] = useState<SfxForkPlayMode>('session');
  const [isPlaying, setIsPlaying] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const loopTimerRef = useRef<number | null>(null);
  const activeNodesRef = useRef<Array<{ stop?: () => void; disconnect?: () => void }>>([]);

  const {
    hasForkModes,
    splitIndex,
    originalTracks,
    addedTracks,
    activeTracks,
    displayTrackCount,
  } = useMemo(() => {
    const total = song.tracks.length;
    const explicitCount = originalTrackCount ?? song.originalTrackCount;

    let resolvedSplit = 0;
    let canSplit = false;

    if (
      Array.isArray(originalTracksExternal) &&
      originalTracksExternal.length > 0
    ) {
      canSplit = true;
      resolvedSplit = originalTracksExternal.length;
      const orig = originalTracksExternal;
      const added = song.tracks;
      const session = [...orig, ...added];

      let active = session;
      if (playMode === 'original') active = orig;
      else if (playMode === 'added') active = added;

      return {
        hasForkModes: true,
        splitIndex: resolvedSplit,
        originalTracks: orig,
        addedTracks: added,
        activeTracks: active,
        displayTrackCount: session.length,
      };
    }

    if (typeof explicitCount === 'number' && explicitCount > 0 && explicitCount < total) {
      resolvedSplit = explicitCount;
      canSplit = true;
    } else if ((song.isFork || forceForkModes) && total >= 2) {
      resolvedSplit = Math.floor(total / 2);
      canSplit = resolvedSplit > 0 && resolvedSplit < total;
    }

    const orig = canSplit ? song.tracks.slice(0, resolvedSplit) : song.tracks;
    const added = canSplit ? song.tracks.slice(resolvedSplit) : [];

    let active = song.tracks;
    if (canSplit) {
      if (playMode === 'original') active = orig;
      else if (playMode === 'added') active = added;
      else active = song.tracks;
    }

    return {
      hasForkModes: canSplit,
      splitIndex: resolvedSplit,
      originalTracks: orig,
      addedTracks: added,
      activeTracks: active,
      displayTrackCount: total,
    };
  }, [
    song.tracks,
    song.isFork,
    song.originalTrackCount,
    originalTrackCount,
    originalTracksExternal,
    forceForkModes,
    playMode,
  ]);

  const totalBeats = useMemo(() => {
    let maxBeats = 0;
    for (const track of activeTracks) {
      let sum = 0;
      for (const step of track.steps || []) {
        const beats = typeof step?.[1] === 'number' && step[1] > 0 ? step[1] : 0;
        sum += beats;
      }
      if (sum > maxBeats) maxBeats = sum;
    }
    return maxBeats;
  }, [activeTracks]);

  const stopPlayback = useCallback(() => {
    if (loopTimerRef.current !== null) {
      window.clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    for (const node of activeNodesRef.current) {
      try {
        node.stop?.();
      } catch {}
      try {
        node.disconnect?.();
      } catch {}
    }
    activeNodesRef.current = [];
    setIsPlaying(false);
  }, []);

  const scheduleCycle = useCallback(
    (ctx: AudioContext, tracksToPlay: SfxSongTrack[], beatsLen: number) => {
      if (tracksToPlay.length === 0 || beatsLen <= 0) {
        stopPlayback();
        return;
      }

      const secPerBeat = 60 / Math.max(20, Math.min(400, song.bpm || 120));
      const startTime = ctx.currentTime + 0.03;

      for (const track of tracksToPlay) {
        let cursorSec = startTime;
        const baseVol =
          typeof track.volume === 'number'
            ? Math.max(0, Math.min(1, track.volume)) * 0.25
            : 0.12;

        for (const step of track.steps || []) {
          const rawPitch = step?.[0];
          const beats = typeof step?.[1] === 'number' && step[1] > 0 ? step[1] : 0;
          const durSec = beats * secPerBeat;

          if (durSec > 0) {
            if (track.wave === 'noise') {
              const hitVal = typeof rawPitch === 'number' ? rawPitch : Number(rawPitch);
              if (hitVal > 0 && baseVol > 0) {
                const noiseSrc = ctx.createBufferSource();
                noiseSrc.buffer = createNoiseBuffer(ctx, durSec);
                const gain = ctx.createGain();
                gain.gain.setValueAtTime(baseVol, cursorSec);
                gain.gain.exponentialRampToValueAtTime(0.001, cursorSec + durSec);
                noiseSrc.connect(gain);
                gain.connect(ctx.destination);
                noiseSrc.start(cursorSec);
                noiseSrc.stop(cursorSec + durSec);
                activeNodesRef.current.push(noiseSrc, gain);
              }
            } else {
              const hz = resolvePitchHz(rawPitch);
              if (hz > 0 && baseVol > 0) {
                const osc = ctx.createOscillator();
                const oscType: OscillatorType =
                  track.wave === 'square' ||
                  track.wave === 'triangle' ||
                  track.wave === 'sine' ||
                  track.wave === 'sawtooth'
                    ? track.wave
                    : 'square';
                osc.type = oscType;
                osc.frequency.setValueAtTime(hz, cursorSec);

                const gain = ctx.createGain();
                gain.gain.setValueAtTime(0.0001, cursorSec);
                gain.gain.linearRampToValueAtTime(baseVol, cursorSec + 0.008);
                gain.gain.setValueAtTime(baseVol, cursorSec + Math.max(0.008, durSec - 0.015));
                gain.gain.exponentialRampToValueAtTime(0.0001, cursorSec + durSec);

                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(cursorSec);
                osc.stop(cursorSec + durSec + 0.005);
                activeNodesRef.current.push(osc, gain);
              }
            }
          }

          cursorSec += durSec;
        }
      }

      const cycleDurationSec = Math.max(0.1, beatsLen * secPerBeat);
      loopTimerRef.current = window.setTimeout(() => {
        if (song.loop && audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
          scheduleCycle(audioCtxRef.current, tracksToPlay, beatsLen);
        } else {
          stopPlayback();
        }
      }, Math.ceil(cycleDurationSec * 1000));
    },
    [song.bpm, song.loop, stopPlayback]
  );

  const startPlaybackWith = useCallback(
    async (tracksToPlay: SfxSongTrack[], beatsLen: number) => {
      if (tracksToPlay.length === 0 || beatsLen <= 0) return;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      setIsPlaying(true);
      scheduleCycle(ctx, tracksToPlay, beatsLen);
    },
    [scheduleCycle]
  );

  const handleTogglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isPlaying) {
      stopPlayback();
      return;
    }
    await startPlaybackWith(activeTracks, totalBeats);
  };

  const handleSelectMode = async (e: React.MouseEvent, nextMode: SfxForkPlayMode) => {
    e.stopPropagation();
    if (nextMode === playMode) return;

    const wasPlaying = isPlaying;
    stopPlayback();
    setPlayMode(nextMode);

    if (wasPlaying) {
      let nextTracks = song.tracks;
      if (Array.isArray(originalTracksExternal) && originalTracksExternal.length > 0) {
        if (nextMode === 'original') nextTracks = originalTracksExternal;
        else if (nextMode === 'added') nextTracks = song.tracks;
        else nextTracks = [...originalTracksExternal, ...song.tracks];
      } else if (hasForkModes) {
        if (nextMode === 'original') nextTracks = originalTracks;
        else if (nextMode === 'added') nextTracks = addedTracks;
      }

      let nextBeats = 0;
      for (const track of nextTracks) {
        let sum = 0;
        for (const step of track.steps || []) {
          const beats = typeof step?.[1] === 'number' && step[1] > 0 ? step[1] : 0;
          sum += beats;
        }
        if (sum > nextBeats) nextBeats = sum;
      }
      await startPlaybackWith(nextTracks, nextBeats);
    }
  };

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`rounded-2xl border overflow-hidden transition ${
        compact
          ? 'bg-[#151D28]/95 border-slate-700/80 text-white'
          : 'bg-[#151D28] border-slate-700/90 text-white shadow-sm'
      }`}
    >
      {/* 上部：再生ボタン＋曲情報 */}
      <div className="p-3.5 bg-slate-900/60 flex items-center gap-3.5">
        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={isPlaying ? '停止' : `${MODE_LABELS[playMode]}を再生`}
          className={`w-12 h-12 rounded-full border flex items-center justify-center flex-shrink-0 transition cursor-pointer ${
            isPlaying
              ? 'bg-amber-400/20 border-amber-300 text-amber-200 hover:bg-amber-400/30'
              : 'bg-sky-500/15 border-sky-400/80 text-sky-200 hover:bg-sky-500/25'
          }`}
        >
          {isPlaying ? (
            <Square size={16} className="fill-current" />
          ) : (
            <Play size={18} className="fill-current ml-0.5" />
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-300 flex-wrap">
            <Music size={12} className="text-sky-300 flex-shrink-0" />
            <span className="font-semibold text-white">曲</span>
            <span className="text-slate-400 font-mono">(sfx-song • kind:30078)</span>
            {hasForkModes && (
              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-200 border border-sky-400/30 text-[10px] font-semibold">
                フォーク
              </span>
            )}
          </div>

          <div className="text-base font-bold text-white leading-snug break-words">
            {song.title}
          </div>

          {song.authorName && (
            <div className="text-xs text-slate-300 truncate">{song.authorName}</div>
          )}

          <div className="text-[11px] text-slate-400 font-mono flex flex-wrap items-center gap-1.5">
            <span>BPM {song.bpm}</span>
            {totalBeats > 0 && (
              <>
                <span>•</span>
                <span>{formatDuration(totalBeats, song.bpm)}</span>
              </>
            )}
            <span>•</span>
            <span>{displayTrackCount}トラック</span>
            {song.loop && (
              <>
                <span>•</span>
                <span>ループ</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* フォーク元表記 + 3分割セグメント切替 */}
      {hasForkModes && (
        <div className="px-3.5 py-2.5 border-t border-slate-700/70 space-y-2.5 bg-[#151D28]">
          {(song.forkSourceTitle || song.forkSourceAuthor) && (
            <div className="flex items-center gap-1.5 text-xs text-slate-300 truncate">
              <GitFork size={13} className="text-sky-300 flex-shrink-0" />
              <span className="truncate">
                {song.forkSourceAuthor ? `${song.forkSourceAuthor} ` : ''}
                {song.forkSourceTitle ? `『${song.forkSourceTitle}』` : ''} から
              </span>
            </div>
          )}

          <div className="grid grid-cols-3 rounded-xl border border-slate-600/80 overflow-hidden bg-slate-900/70">
            {(['session', 'original', 'added'] as SfxForkPlayMode[]).map((m, idx) => {
              const selected = playMode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={(e) => handleSelectMode(e, m)}
                  className={`py-2 px-2 text-xs font-bold transition cursor-pointer truncate ${
                    idx > 0 ? 'border-l border-slate-600/80' : ''
                  } ${
                    selected
                      ? 'bg-sky-500/30 text-white'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  {MODE_LABELS[m]}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* トラックチップ */}
      <div className="px-3.5 pb-3 pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-1.5">
        {song.tracks.map((tr, idx) => {
          const isPartOfActive =
            !hasForkModes ||
            playMode === 'session' ||
            (playMode === 'original' && idx < splitIndex) ||
            (playMode === 'added' && idx >= splitIndex);

          const isAddedTrack = hasForkModes && idx >= splitIndex;

          return (
            <span
              key={`${tr.wave}-${idx}`}
              className={`text-[10px] font-mono px-2 py-0.5 rounded-full transition ${
                isPartOfActive
                  ? isAddedTrack
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                    : 'bg-white/10 text-slate-200'
                  : 'bg-white/[0.03] text-slate-500 line-through'
              }`}
            >
              #{idx + 1} {tr.wave} ({tr.steps?.length ?? 0})
            </span>
          );
        })}
      </div>
    </div>
  );
};
