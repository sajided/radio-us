"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getOrCreateClientId } from "@/lib/clientId";
import { getVoicemailPlayUrl } from "@/lib/voicemail";
import { unwrapBroadcast, unwrapRtcPayload } from "@/lib/realtime/unwrapBroadcast";
import {
  PairVoice,
  type PttLinkStatus,
  type SignalPayload,
} from "@/lib/webrtc/pairVoice";
import {
  type PlayerState,
  nextVersion,
  positionNeedsSeek,
  shouldApplyRemote,
} from "@/lib/sync/protocol";
import type { YtPlayerApi } from "@/types/youtube-iframe";

const HEARTBEAT_MS = 2000;
const SEEK_BROADCAST_THROTTLE_MS = 160;
const DUCKED_VOLUME = 18;
const NORMAL_VOLUME = 100;

/** YouTube IFrame can return no `getVideoData()` (or missing `video_id`) before a video is cued. */
function ytVideoId(p: YtPlayerApi | null | undefined): string | undefined {
  if (!p) {
    return undefined;
  }
  try {
    const d = p.getVideoData();
    const id = d && typeof d === "object" ? (d as { video_id?: string }).video_id : undefined;
    return id && id.length > 0 ? id : undefined;
  } catch {
    return undefined;
  }
}

function ytVideoTitle(p: YtPlayerApi | null | undefined): string {
  if (!p) {
    return "";
  }
  try {
    const d = p.getVideoData();
    const t = d && typeof d === "object" ? (d as { title?: string }).title : undefined;
    return t && t.length > 0 ? t : "";
  } catch {
    return "";
  }
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) {
    return "0:00";
  }
  const s = Math.floor(sec % 60);
  const m = Math.floor((sec / 60) % 60);
  const h = Math.floor(sec / 3600);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}`;
}

type SearchHit = { videoId: string; title: string; thumbnail: string };

type QueueItem = {
  id: string;
  position: number;
  youtube_video_id: string;
  title: string;
  thumbnail_url: string | null;
  voicemail_storage_path: string | null;
  voicemail_duration_sec: number | null;
  created_at: string;
};

export function CozyCastApp() {
  const room = process.env.NEXT_PUBLIC_COZYCAST_ROOM_ID;
  if (!room) {
    return (
      <div className="p-6 text-center text-sm text-neutral-600">
        Set{" "}
        <code className="rounded border border-neutral-400 bg-zinc-100 px-1.5 font-mono text-sm text-neutral-900">
          NEXT_PUBLIC_COZYCAST_ROOM_ID
        </code>{" "}
        in{" "}
        <code className="rounded border border-neutral-400 bg-zinc-100 px-1.5 font-mono text-sm text-neutral-900">.env</code> (match{" "}
        <code className="rounded border border-neutral-400 bg-zinc-100 px-1.5 font-mono text-sm text-neutral-900">COZYCAST_ROOM_ID</code> on the
        server).
      </div>
    );
  }
  return <CozyCastInner roomId={room} />;
}

type InnerProps = { roomId: string };

function CozyCastInner({ roomId }: InnerProps) {
  const supabase = createClient();
  const myId = getOrCreateClientId();

  const [searchQ, setSearchQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchHit[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueError, setQueueError] = useState<string | null>(null);

  const [realtimeState, setRealtimeState] = useState<"idle" | "subscribed" | "error">("idle");
  const [presenceCount, setPresenceCount] = useState(0);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [recTargetId, setRecTargetId] = useState<string | null>(null);
  const [pttOnAir, setPttOnAir] = useState(false);
  const [intercomHint, setIntercomHint] = useState<string | null>(null);
  const [pttLink, setPttLink] = useState<PttLinkStatus | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [trackLabel, setTrackLabel] = useState("");
  const [progressSec, setProgressSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [panelSection, setPanelSection] = useState<"queue" | "search" | null>(null);
  const [uiVolume, setUiVolume] = useState(100);

  const versionRef = useRef(0);
  const stateRef = useRef<PlayerState | null>(null);
  const applyingRef = useRef(false);
  const playerRef = useRef<YtPlayerApi | null>(null);
  const mainChannel = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const voiceRtcHandlerRef = useRef<((p: unknown) => void) | null>(null);
  const seekTRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubbingRef = useRef(false);
  const heartbeatRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pairRef = useRef<PairVoice | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pttRef = useRef(false);
  const voicemailRecRef = useRef<MediaRecorder | null>(null);
  const introAudioRef = useRef<HTMLAudioElement | null>(null);

  const [introMode, setIntroMode] = useState<{ url: string; after: QueueItem } | null>(null);
  const pendingRef = useRef<QueueItem | null>(null);

  const loadQueue = useCallback(async () => {
    setQueueError(null);
    const res = await fetch("/api/queue");
    if (!res.ok) {
      const t = await res.json().catch(() => ({}));
      setQueueError((t as { error?: string }).error ?? "Queue fetch failed");
      return;
    }
    const j = (await res.json()) as { items: QueueItem[] };
    setQueue(j.items);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadQueue();
    }, 0);
    return () => clearTimeout(t);
  }, [loadQueue]);

  const broadcast = useCallback(
    (next: PlayerState) => {
      const ch = mainChannel.current;
      if (!ch) {
        return;
      }
      void ch
        .send({ type: "broadcast", event: "player", payload: { st: next } })
        .catch(() => {
          void 0;
        });
    },
    []
  );

  const sendVoiceRtc = useCallback((payload: SignalPayload) => {
    const ch = mainChannel.current;
    if (!ch) {
      return;
    }
    void ch
      .send({ type: "broadcast", event: "rtc", payload: { p: payload } })
      .catch(() => {
        void 0;
      });
  }, []);

  const applyRemote = useCallback(
    (st: PlayerState) => {
      const self = myId;
      if (!shouldApplyRemote(stateRef.current, st, self)) {
        return;
      }
      const p = playerRef.current;
      if (!p) {
        return;
      }
      applyingRef.current = true;
      stateRef.current = st;
      versionRef.current = st.v;
      setIsPlaying(st.playing);
      setTrackLabel(ytVideoTitle(p) || st.videoId);
      setProgressSec(st.positionSec);
      const drift = (Date.now() - st.atMs) / 1000;
      const pos = st.playing ? st.positionSec + Math.max(0, drift) : st.positionSec;
      const vid = ytVideoId(p);
      if (vid == null || vid !== st.videoId) {
        p.loadVideoById(st.videoId, pos);
      } else if (positionNeedsSeek(p.getCurrentTime(), pos)) {
        p.seekTo(pos, true);
      }
      if (st.playing) {
        p.playVideo();
      } else {
        p.pauseVideo();
      }
      setTimeout(() => {
        applyingRef.current = false;
        const pl = playerRef.current;
        if (pl) {
          setTrackLabel(ytVideoTitle(pl) || st.videoId);
          const d = pl.getDuration();
          if (typeof d === "number" && d > 0 && !Number.isNaN(d)) {
            setDurationSec(d);
          }
        }
      }, 80);
    },
    [myId]
  );

  const publishState = useCallback(
    (over: Partial<Omit<PlayerState, "v" | "clientId" | "atMs">>) => {
      const p = playerRef.current;
      if (!p) {
        return;
      }
      const resolvedId = over.videoId ?? ytVideoId(p);
      if (!resolvedId) {
        return;
      }
      const v = nextVersion(Math.max(versionRef.current, stateRef.current?.v ?? 0));
      versionRef.current = v;
      const st: PlayerState = {
        v,
        clientId: myId,
        videoId: resolvedId,
        playing: over.playing ?? p.getPlayerState() === 1,
        positionSec: over.positionSec ?? p.getCurrentTime(),
        atMs: Date.now(),
      };
      stateRef.current = st;
      broadcast(st);
    },
    [broadcast, myId]
  );

  useEffect(() => {
    const ch = supabase.channel(`cozycast:room:${roomId}`, {
      config: {
        presence: { key: myId },
        broadcast: { self: true },
      },
    });
    mainChannel.current = ch;
    const sendHello = () => {
      void ch
        .send({ type: "broadcast", event: "hello", payload: { from: myId } })
        .catch(() => {
          void 0;
        });
    };

    ch
      .on("broadcast", { event: "player" }, (msg) => {
        const p = unwrapBroadcast<PlayerState>(msg, "st");
        if (p) {
          applyRemote(p);
        }
      })
      .on("broadcast", { event: "hello" }, (msg) => {
        const from = unwrapBroadcast<string>(msg, "from");
        if (from && from !== myId) {
          setPeerId(from);
        }
      })
      .on("broadcast", { event: "rtc" }, (msg) => {
        const p = unwrapRtcPayload(msg);
        if (p !== undefined) {
          voiceRtcHandlerRef.current?.(p);
        }
      })
      .on("presence", { event: "sync" }, () => {
        setPresenceCount(Object.keys(ch.presenceState()).length);
      });
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        setRealtimeState("subscribed");
        sendHello();
        for (const ms of [400, 1200, 3000]) {
          setTimeout(() => {
            sendHello();
          }, ms);
        }
        void ch.track({ id: myId, online: true });
      } else if (status === "CHANNEL_ERROR") {
        setRealtimeState("error");
      }
    });
    return () => {
      void ch.unsubscribe();
      mainChannel.current = null;
    };
  }, [applyRemote, myId, supabase, roomId]);

  useEffect(() => {
    if (!peerId) {
      pairRef.current?.destroy();
      pairRef.current = null;
      voiceRtcHandlerRef.current = null;
      void Promise.resolve().then(() => setPttLink(null));
      return;
    }
    void Promise.resolve().then(() => setPttLink(null));
    const p = new PairVoice(
      myId,
      peerId,
      (stream) => {
        const a = remoteAudioRef.current;
        if (a) {
          a.muted = false;
          a.volume = 1;
          a.srcObject = stream;
          void a.play().catch(() => {
            setIntercomHint(
              "In this window, click or tap the page once so the browser allows remote voice, then have your partner use PTT again."
            );
          });
        }
      },
      {
        send: sendVoiceRtc,
        setOnSignal: (h) => {
          voiceRtcHandlerRef.current = h;
        },
      },
      (status) => {
        setPttLink(status);
      }
    );
    pairRef.current = p;
    return () => {
      p.destroy();
      pairRef.current = null;
      voiceRtcHandlerRef.current = null;
      void Promise.resolve().then(() => setPttLink(null));
    };
  }, [peerId, myId, sendVoiceRtc]);

  const startTrack = useCallback(
    (item: QueueItem, fromQueue: boolean) => {
      const pl = playerRef.current;
      if (!pl) {
        return;
      }
      if (item.voicemail_storage_path) {
        void (async () => {
          const url = await getVoicemailPlayUrl(item.voicemail_storage_path!);
          if (url) {
            if (fromQueue) {
              pendingRef.current = item;
            }
            setTrackLabel(item.title);
            setIntroMode({ url, after: item });
            return;
          }
          setQueueError("Could not get voicemail playback URL. Check the voicemails bucket and .env (COZYCAST_ROOM_ID must match the path).");
          pl.loadVideoById(item.youtube_video_id, 0);
          pl.playVideo();
          publishState({ videoId: item.youtube_video_id, playing: true, positionSec: 0 });
          setTrackLabel(item.title);
        })();
        return;
      }
      pl.loadVideoById(item.youtube_video_id, 0);
      pl.playVideo();
      publishState({ videoId: item.youtube_video_id, playing: true, positionSec: 0 });
      setTrackLabel(item.title);
    },
    [publishState]
  );

  const onIntroEnded = useCallback(() => {
    setIntroMode(null);
    const item = pendingRef.current;
    const pl = playerRef.current;
    pendingRef.current = null;
    if (!pl || !item) {
      return;
    }
    pl.setVolume(NORMAL_VOLUME);
    pl.loadVideoById(item.youtube_video_id, 0);
    pl.playVideo();
    publishState({ videoId: item.youtube_video_id, playing: true, positionSec: 0 });
    setTrackLabel(item.title);
    setIsPlaying(true);
  }, [publishState]);

  useEffect(() => {
    let done = false;
    const onApiReady = () => {
      if (done) {
        return;
      }
      if (!window.YT?.Player) {
        return;
      }
      done = true;
      new window.YT.Player("cozycast-yt", {
        width: 400,
        height: 0,
        playerVars: {
          controls: 0,
          modestbranding: 1,
          rel: 0,
        },
        events: {
          onReady: (e: { target: YtPlayerApi }) => {
            const pl = e.target;
            playerRef.current = pl;
            pl.setVolume(NORMAL_VOLUME);
            setPlayerReady(true);
            const id = ytVideoId(pl) ?? "";
            setTrackLabel(ytVideoTitle(pl) || id);
            setUiVolume(pl.getVolume());
            const d = pl.getDuration();
            if (typeof d === "number" && d > 0 && !Number.isNaN(d)) {
              setDurationSec(d);
            }
          },
          onStateChange: (ev: { data: number; target: YtPlayerApi }) => {
            if (applyingRef.current) {
              return;
            }
            const pl = ev.target;
            if (ev.data === 0) {
              void (async () => {
                const id = ytVideoId(pl);
                if (!id) {
                  return;
                }
                const res = await fetch("/api/queue/advance", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ endedVideoId: id }),
                });
                const j = (await res.json()) as { next: QueueItem | null };
                await loadQueue();
                if (j.next) {
                  startTrack(j.next, true);
                } else {
                  publishState({ playing: false, positionSec: pl.getCurrentTime(), videoId: id });
                }
              })();
              return;
            }
            setIsPlaying(ev.data === 1);
            if (!applyingRef.current) {
              const vId = ytVideoId(pl);
              if (vId) {
                setTrackLabel(ytVideoTitle(pl) || vId);
                const d = pl.getDuration();
                if (typeof d === "number" && d > 0 && !Number.isNaN(d)) {
                  setDurationSec(d);
                }
                setProgressSec(pl.getCurrentTime());
                publishState({
                  playing: ev.data === 1,
                  positionSec: pl.getCurrentTime(),
                  videoId: vId,
                });
              }
            }
          },
        },
      });
    };

    (window as { onYouTubeIframeAPIReady?: () => void }).onYouTubeIframeAPIReady = onApiReady;
    if (window.YT?.Player) {
      onApiReady();
    } else {
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.async = true;
      document.body.appendChild(s);
    }
    return () => {
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, [loadQueue, publishState, startTrack]);

  useEffect(() => {
    if (!introMode) {
      return;
    }
    const pl = playerRef.current;
    if (pl) {
      pl.setVolume(NORMAL_VOLUME);
      pl.pauseVideo();
      setIsPlaying(false);
    }
    const a = introAudioRef.current;
    if (a) {
      a.load();
      void a.play().catch(() => {
        setQueueError("Voicemail would not play in this browser (format or permissions). The track will start after the intro.");
        onIntroEnded();
      });
    }
  }, [introMode, onIntroEnded]);

  useEffect(() => {
    if (!playerReady) {
      return;
    }
    if (isPlaying) {
      heartbeatRef.current = setInterval(() => {
        if (applyingRef.current) {
          return;
        }
        const pl = playerRef.current;
        if (pl && pl.getPlayerState() === 1) {
          const vId = ytVideoId(pl);
          if (vId) {
            publishState({
              playing: true,
              positionSec: pl.getCurrentTime(),
              videoId: vId,
            });
          }
        }
      }, HEARTBEAT_MS);
    } else {
      if (heartbeatRef.current) {
        clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
    }
    return () => {
      if (heartbeatRef.current) {
        clearInterval(heartbeatRef.current);
        heartbeatRef.current = null;
      }
    };
  }, [isPlaying, playerReady, publishState]);

  useEffect(() => {
    if (!playerReady) {
      return;
    }
    const tick = () => {
      if (scrubbingRef.current) {
        return;
      }
      const pl = playerRef.current;
      if (!pl) {
        return;
      }
      const d = pl.getDuration();
      if (typeof d === "number" && d > 0 && !Number.isNaN(d)) {
        setDurationSec(d);
      }
      setProgressSec(pl.getCurrentTime());
      try {
        setUiVolume(pl.getVolume());
      } catch {
        void 0;
      }
    };
    tick();
    const id = setInterval(tick, 400);
    return () => {
      clearInterval(id);
    };
  }, [playerReady, isPlaying]);

  const onSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQ.trim()) {
      return;
    }
    setSearching(true);
    setResults([]);
    const res = await fetch(
      "/api/youtube/search?" + new URLSearchParams({ q: searchQ.trim() })
    );
    if (!res.ok) {
      setResults([]);
    } else {
      const j = (await res.json()) as { items: SearchHit[] };
      setResults(j.items);
    }
    setSearching(false);
  };

  const addToQueue = async (h: SearchHit) => {
    setQueueError(null);
    const res = await fetch("/api/queue", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ videoId: h.videoId, title: h.title, thumbnail: h.thumbnail }),
    });
    if (!res.ok) {
      const t = await res.json().catch(() => ({}));
      setQueueError((t as { error?: string }).error ?? "Add failed");
      return;
    }
    await loadQueue();
  };

  const removeFromQueue = async (id: string) => {
    await fetch("/api/queue/" + encodeURIComponent(id), { method: "DELETE" });
    await loadQueue();
  };

  const playItemFromQueue = (item: QueueItem) => {
    startTrack(item, true);
  };

  const togglePlayPause = () => {
    const p = playerRef.current;
    if (!p) {
      return;
    }
    if (p.getPlayerState() === 1) {
      p.pauseVideo();
      return;
    }
    if (!introMode && !ytVideoId(p) && queue.length > 0) {
      startTrack(queue[0], true);
      return;
    }
    p.playVideo();
  };

  const seekMax = durationSec > 0 && Number.isFinite(durationSec) ? durationSec : 600;

  const seekToSec = useCallback(
    (t: number) => {
      const max = durationSec > 0 && Number.isFinite(durationSec) ? durationSec : 600;
      const clamped = Math.max(0, Math.min(t, max));
      setProgressSec(clamped);
      const p = playerRef.current;
      if (!p) {
        return;
      }
      p.seekTo(clamped, true);
      if (seekTRef.current) {
        clearTimeout(seekTRef.current);
      }
      seekTRef.current = setTimeout(() => {
        const vId = ytVideoId(p) ?? stateRef.current?.videoId;
        if (!vId) {
          return;
        }
        publishState({
          positionSec: clamped,
          videoId: vId,
          playing: p.getPlayerState() === 1,
        });
      }, SEEK_BROADCAST_THROTTLE_MS);
    },
    [durationSec, publishState],
  );

  const skipToNext = useCallback(async () => {
    const pl = playerRef.current;
    if (!pl) {
      return;
    }
    const id = ytVideoId(pl);
    if (!id) {
      return;
    }
    const res = await fetch("/api/queue/advance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endedVideoId: id }),
    });
    if (!res.ok) {
      return;
    }
    const j = (await res.json()) as { next: QueueItem | null };
    await loadQueue();
    if (j.next) {
      startTrack(j.next, true);
    } else {
      pl.pauseVideo();
      publishState({ playing: false, positionSec: pl.getCurrentTime(), videoId: id });
    }
  }, [loadQueue, publishState, startTrack]);

  const setVolumeLevel = useCallback((raw: number) => {
    const v = Math.max(0, Math.min(100, Math.round(raw)));
    const p = playerRef.current;
    if (p) {
      p.setVolume(v);
    }
    setUiVolume(v);
  }, []);

  const pttUp = useCallback(() => {
    pttRef.current = false;
    setPttOnAir(false);
    setIntercomHint(null);
    const pv = playerRef.current;
    if (pv) {
      pv.setVolume(NORMAL_VOLUME);
    }
    const pair = pairRef.current;
    void (async () => {
      if (pair) {
        await pair.pttOff();
      }
    })();
  }, []);

  const pttDown = useCallback(() => {
    if (recTargetId) {
      return;
    }
    pttRef.current = true;
    void (async () => {
      await Promise.resolve();
      const pair = pairRef.current;
      if (!peerId) {
        setIntercomHint("Open a second tab (same CozyCast URL) or have your partner join this room to use the intercom.");
        return;
      }
      if (!pair) {
        setIntercomHint("Voice link is still starting—release and try again in a second.");
        return;
      }
      const pv = playerRef.current;
      if (pv) {
        pv.setVolume(DUCKED_VOLUME);
      }
      setPttOnAir(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        await pair.pttOn(stream);
      } catch {
        setIntercomHint("Allow microphone access to use the intercom.");
        setPttOnAir(false);
        playerRef.current?.setVolume(NORMAL_VOLUME);
      }
    })();
  }, [recTargetId, peerId]);

  const recordVoicemail = async (queueItemId: string) => {
    setQueueError(null);
    setRecTargetId(queueItemId);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch {
      setQueueError("Microphone access denied or unavailable");
      setRecTargetId(null);
      return;
    }

    const codec =
      (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported
        ? [
            "audio/webm;codecs=opus",
            "audio/webm",
            "audio/mp4",
            "audio/ogg;codecs=opus",
          ].find((t) => MediaRecorder.isTypeSupported(t))
        : undefined) ?? undefined;
    const options = codec ? { mimeType: codec } : {};

    let mr: MediaRecorder;
    try {
      mr = new MediaRecorder(stream, options);
    } catch {
      setQueueError("Recording not supported in this browser");
      stream.getTracks().forEach((t) => t.stop());
      setRecTargetId(null);
      return;
    }

    const chunks: Blob[] = [];
    const blobType = () => (codec && codec.startsWith("audio/") ? codec.split(";")[0]! : "audio/webm");
    const fileExt = () => {
      const t = blobType();
      if (t.includes("mp4")) {
        return "m4a";
      }
      if (t.includes("ogg")) {
        return "ogg";
      }
      return "webm";
    };

    mr.ondataavailable = (ev) => {
      if (ev.data.size) {
        chunks.push(ev.data);
      }
    };
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const bt = blobType();
      const blob = new Blob(chunks, { type: bt });
      if (blob.size < 16) {
        setQueueError("Recording was empty (stop after speaking)");
        setRecTargetId(null);
        return;
      }
      const form = new FormData();
      const ext = fileExt();
      form.set("file", new File([blob], `memo.${ext}`, { type: bt }));
      const res = await fetch("/api/voicemail/upload", { method: "POST", body: form });
      if (!res.ok) {
        const t = (await res.json().catch(() => ({}))) as { error?: string };
        setQueueError(t.error ?? "Upload failed — check voicemails bucket and server env");
        setRecTargetId(null);
        return;
      }
      const { path } = (await res.json()) as { path: string };
      const att = await fetch("/api/queue/attach-voicemail", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          queueItemId,
          storagePath: path,
          durationSec: 0,
        }),
      });
      if (!att.ok) {
        const t = (await att.json().catch(() => ({}))) as { error?: string };
        setQueueError(t.error ?? "Could not link voicemail to queue");
        setRecTargetId(null);
        return;
      }
      setRecTargetId(null);
      await loadQueue();
    };
    voicemailRecRef.current = mr;
    mr.start(250);
  };

  const stopVoicemail = () => {
    const mr = voicemailRecRef.current;
    if (mr && mr.state === "recording") {
      try {
        mr.requestData();
      } catch {
        void 0;
      }
    }
    void mr?.stop();
    setRecTargetId(null);
  };

  return (
    <div className="box-border flex min-h-0 flex-1 flex-col items-center justify-center bg-zinc-100 p-2 md:p-4">
      <div
        className="font-tuner-mono flex w-full max-w-md min-w-0 flex-col gap-2 overflow-y-auto overflow-x-hidden rounded-lg border border-neutral-500/40 bg-zinc-200/95 p-3 shadow-md [scrollbar-width:thin] sm:gap-2.5 sm:p-4"
        style={{ maxHeight: "min(92dvh, 56rem)" }}
      >
        <div id="cozycast-yt" className="pointer-events-none h-0 w-0 overflow-hidden opacity-0" />
        <div className="flex flex-shrink-0 items-center justify-between gap-1 text-[0.65rem] text-neutral-800 sm:text-xs">
          <span className="text-neutral-600">12 TRANSISTOR</span>
          <span className="font-mono tabular-nums">VOL {uiVolume}</span>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1 text-[0.7rem] sm:text-xs">
          <span
            className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${
              pttOnAir ? "animate-pulse bg-red-600" : "bg-zinc-400"
            }`}
            aria-hidden
          />
          {pttOnAir ? (
            <p className="text-[0.7rem] font-bold uppercase leading-tight tracking-tight text-red-600 sm:text-xs">
              [ TRANSMITTING ]
            </p>
          ) : (
            <p>
              {realtimeState === "subscribed" ? (
                <span className="text-emerald-800">[ SYNC : ACTIVE ]</span>
              ) : realtimeState === "error" ? (
                <span className="text-red-600">[ NO SIGNAL ]</span>
              ) : (
                <span className="text-amber-800">[ LINKING... ]</span>
              )}{" "}
              {presenceCount} in room{peerId ? " · co-host" : ""}
            </p>
          )}
        </div>
        {realtimeState === "subscribed" && !peerId && !pttOnAir && (
          <p className="line-clamp-2 text-[0.6rem] leading-tight text-neutral-600 [overflow-wrap:anywhere] sm:text-[0.65rem]">
            Open second window: {typeof window !== "undefined" ? window.location.origin : ""} — tab {myId.slice(0, 8)}…
          </p>
        )}
        {peerId && pttLink && !pttOnAir && (
          <p className="line-clamp-2 text-[0.6rem] text-neutral-600 sm:text-[0.65rem]">
            conn={pttLink.connection} ice={pttLink.ice}
            {pttLink.connection === "connected"
              ? " · ready"
              : pttLink.connection === "failed" || pttLink.ice === "failed"
                ? " · failed"
                : " · pairing"}
          </p>
        )}
        <div className="grid flex-shrink-0 grid-cols-3 gap-0.5 border-b border-neutral-300/50 pb-0.5 text-center text-[0.5rem] text-neutral-500 sm:text-[0.6rem]">
          <span>FM 88</span>
          <span>MW 520</span>
          <span>SW 5.9</span>
        </div>
        <p
          className="line-clamp-2 min-h-0 text-[0.65rem] leading-snug text-neutral-900 sm:text-xs"
          title={trackLabel || undefined}
        >
          {trackLabel || "—"}
        </p>
        <div
          className="relative h-11 flex-shrink-0 cursor-pointer overflow-hidden rounded border border-neutral-300/50 bg-zinc-100/80 sm:h-12"
          onClick={(e) => {
            e.stopPropagation();
            if (!playerReady) {
              return;
            }
            const r = e.currentTarget.getBoundingClientRect();
            const y = (e.clientY - r.top) / r.height;
            seekToSec(y * seekMax);
          }}
          role="presentation"
        >
          <div
            className="pointer-events-none absolute right-0 left-0 h-px bg-red-600"
            style={{
              top: `${seekMax > 0 ? (Math.min(progressSec, seekMax) / seekMax) * 100 : 0}%`,
              transform: "translateY(-50%)",
            }}
          />
        </div>
        <div className="flex flex-shrink-0 flex-col gap-1">
          <label className="text-[0.6rem] text-neutral-600 sm:text-[0.65rem]">VOLUME</label>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={100}
              value={uiVolume}
              onChange={(e) => setVolumeLevel(Number(e.target.value))}
              disabled={!playerReady}
              className="h-1.5 min-w-0 flex-1 cursor-pointer accent-neutral-800 disabled:opacity-50"
              aria-label="Volume"
            />
          </div>
        </div>
        <div className="flex flex-shrink-0 flex-col gap-1">
          <div className="flex items-baseline justify-between text-[0.6rem] text-neutral-600 sm:text-[0.65rem]">
            <span>SEEK / TIME</span>
            <span className="font-mono tabular-nums text-[0.55rem] text-neutral-500">
              {formatClock(progressSec)} / {formatClock(seekMax)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(0.001, seekMax)}
            step={0.1}
            value={Math.min(Math.max(0, progressSec), seekMax)}
            onPointerDown={() => {
              scrubbingRef.current = true;
            }}
            onPointerUp={() => {
              scrubbingRef.current = false;
            }}
            onPointerCancel={() => {
              scrubbingRef.current = false;
            }}
            onInput={(e) => seekToSec(Number((e.target as HTMLInputElement).value))}
            onChange={(e) => seekToSec(Number((e.target as HTMLInputElement).value))}
            disabled={!playerReady}
            className="radio-needle w-full min-w-0 max-w-full cursor-pointer disabled:opacity-50"
            aria-label="Seek position in the current track"
            style={{ width: "100%" }}
          />
        </div>
        <div className="grid flex-shrink-0 grid-cols-2 gap-2">
          <button
            type="button"
            onClick={togglePlayPause}
            disabled={!playerReady}
            className="duration-100 radio-btn-rect min-h-[2.5rem] px-2 py-2 text-xs transition-none sm:text-sm"
          >
            {isPlaying ? "PAUSE" : "PLAY"}
          </button>
          <button
            type="button"
            onClick={() => void skipToNext()}
            disabled={!playerReady}
            className="duration-100 radio-btn-rect min-h-[2.5rem] px-2 py-2 text-xs transition-none sm:text-sm"
          >
            NEXT
          </button>
          <button
            type="button"
            onClick={() => setPanelSection((p) => (p === "queue" ? null : "queue"))}
            className={`duration-100 radio-btn-toggle min-h-[2.5rem] px-2 py-2 text-xs sm:text-sm ${
              panelSection === "queue" ? "radio-btn-toggle--on" : ""
            }`}
          >
            QUEUE
          </button>
          <button
            type="button"
            onClick={() => setPanelSection((p) => (p === "search" ? null : "search"))}
            className={`duration-100 radio-btn-toggle min-h-[2.5rem] px-2 py-2 text-xs sm:text-sm ${
              panelSection === "search" ? "radio-btn-toggle--on" : ""
            }`}
          >
            SEARCH
          </button>
        </div>
        <button
          type="button"
          aria-label="Intercom (push to talk)"
          onPointerDown={pttDown}
          onPointerUp={pttUp}
          onPointerLeave={pttUp}
          className={`duration-100 radio-btn-ptt w-full min-h-[2.75rem] px-2 py-2 text-sm transition-none ${
            pttOnAir ? "ptt-pressed ring-2 ring-amber-200/90" : ""
          } `}
        >
          {pttOnAir ? "ON AIR" : "PTT"}
        </button>
        {intercomHint && <p className="text-[0.6rem] text-neutral-600 sm:text-[0.65rem]">{intercomHint}</p>}
        {panelSection === "queue" && (
          <div className="max-h-32 min-h-0 overflow-y-auto border-t border-neutral-200/50 pt-1 text-[0.6rem]">
            {queueError && <p className="text-red-600">{queueError}</p>}
            <ul className="space-y-0.5">
              {queue.map((it) => (
                <li key={it.id} className="flex flex-col gap-0.5 border-b border-neutral-200/40 py-0.5 last:border-0">
                  <span className="line-clamp-1">{it.title}</span>
                  <div className="flex flex-wrap gap-0.5">
                    <button type="button" onClick={() => playItemFromQueue(it)} className="radio-btn-rect px-1 py-0.5 text-[0.5rem]">
                      Play
                    </button>
                    {recTargetId === it.id ? (
                      <button
                        type="button"
                        onClick={stopVoicemail}
                        className="rounded border border-red-300 bg-red-50 px-1 py-0.5 text-[0.5rem] text-red-700"
                      >
                        Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void recordVoicemail(it.id)}
                        className="rounded border border-neutral-300 bg-white px-1 py-0.5 text-[0.5rem]"
                      >
                        + memo
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void removeFromQueue(it.id)}
                      className="px-0.5 text-[0.5rem] text-neutral-500 underline"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {panelSection === "search" && (
          <div className="max-h-36 min-h-0 overflow-y-auto border-t border-neutral-200/50 pt-1 text-[0.6rem]">
            <form onSubmit={onSearch} className="mb-1 flex gap-1">
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                className="min-w-0 flex-1 border-b border-neutral-500 bg-transparent px-0.5 text-[0.6rem] text-neutral-900 outline-none placeholder:text-neutral-400"
                placeholder="Search"
              />
              <button
                type="submit"
                disabled={searching}
                className="duration-100 radio-btn-rect px-1.5 py-0.5 text-[0.55rem] disabled:opacity-50"
              >
                {searching ? "…" : "Go"}
              </button>
            </form>
            <ul className="max-h-24 space-y-0.5 overflow-y-auto text-[0.6rem]">
              {results.map((r) => (
                <li key={r.videoId} className="flex items-start justify-between gap-1 border-b border-neutral-200/30 py-0.5">
                  <span className="line-clamp-2 min-w-0 flex-1">{r.title}</span>
                  <button
                    type="button"
                    onClick={() => void addToQueue(r)}
                    className="shrink-0 rounded border border-neutral-400 bg-white/80 px-1 py-0.5 text-[0.5rem]"
                  >
                    Add
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {introMode && (
          <audio
            key={introMode.url}
            ref={introAudioRef}
            src={introMode.url}
            autoPlay
            playsInline
            onEnded={onIntroEnded}
            onError={() => {
              setQueueError(
                "Could not play voicemail (Storage: voicemails must be public, or the file is missing / blocked)."
              );
              onIntroEnded();
            }}
            className="hidden"
          />
        )}
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      </div>
    </div>
  );
}
