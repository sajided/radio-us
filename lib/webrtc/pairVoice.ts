const ICE: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export type SignalPayload =
  | { type: "offer" | "answer"; from: string; sdp: string }
  | { type: "ice"; from: string; candidate: RTCIceCandidateInit };

export type RtcSignaling = {
  /** Send on the same Realtime channel as hello/player so both peers are already subscribed. */
  send: (p: SignalPayload) => void;
  setOnSignal: (h: (p: unknown) => void) => void;
};

export type PttLinkStatus = {
  connection: RTCPeerConnectionState;
  ice: RTCIceConnectionState;
  signaling: RTCSignalingState;
};

/**
 * P2P voice: lexically smaller `myId` sends the initial offer once the main channel handler is live.
 */
export class PairVoice {
  private pc: RTCPeerConnection;
  private myId: string;
  private peerId: string;
  private isPolite: boolean;
  private onRemote: (s: MediaStream) => void;
  private send: (p: SignalPayload) => void;
  private onLinkStatus: ((s: PttLinkStatus) => void) | null;

  constructor(
    myId: string,
    peerId: string,
    onRemote: (s: MediaStream) => void,
    signaling: RtcSignaling,
    onLinkStatus: ((s: PttLinkStatus) => void) | null = null
  ) {
    this.onLinkStatus = onLinkStatus;
    this.myId = myId;
    this.peerId = peerId;
    this.onRemote = onRemote;
    this.isPolite = myId < peerId;
    this.send = signaling.send;
    const onSignal = (raw: unknown) => {
      void this.applySignal(raw as SignalPayload | null | undefined);
    };
    signaling.setOnSignal(onSignal);

    this.pc = new RTCPeerConnection({ iceServers: ICE });
    this.pc.addTransceiver("audio", { direction: "sendrecv" });
    this.pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.send({ type: "ice", from: this.myId, candidate: e.candidate.toJSON() });
      }
    };
    this.pc.ontrack = (e) => {
      if (e.streams[0] && e.streams[0].getAudioTracks().length) {
        this.onRemote(e.streams[0]);
        return;
      }
      if (e.track) {
        this.onRemote(new MediaStream([e.track]));
      }
    };
    const emit = () => {
      this.onLinkStatus?.({
        connection: this.pc.connectionState,
        ice: this.pc.iceConnectionState,
        signaling: this.pc.signalingState,
      });
    };
    this.pc.onconnectionstatechange = emit;
    this.pc.oniceconnectionstatechange = emit;
    this.pc.onsignalingstatechange = emit;
    emit();

    if (this.isPolite) {
      void this.mkOffer();
    }
  }

  private async applySignal(s: SignalPayload | null | undefined) {
    if (!s || s.from === this.myId || s.from !== this.peerId) {
      return;
    }
    try {
      if (s.type === "offer") {
        await this.pc.setRemoteDescription(new RTCSessionDescription({ type: "offer", sdp: s.sdp }));
        const a = await this.pc.createAnswer();
        await this.pc.setLocalDescription(a);
        this.send({ type: "answer", from: this.myId, sdp: a.sdp! });
        return;
      }
      if (s.type === "answer") {
        await this.pc.setRemoteDescription(new RTCSessionDescription({ type: "answer", sdp: s.sdp }));
        return;
      }
      if (s.type === "ice" && s.candidate) {
        try {
          await this.pc.addIceCandidate(s.candidate);
        } catch {
          void 0;
        }
      }
    } catch {
      void 0;
    }
  }

  private async mkOffer() {
    try {
      const o = await this.pc.createOffer();
      await this.pc.setLocalDescription(o);
      this.send({ type: "offer", from: this.myId, sdp: o.sdp! });
    } catch {
      void 0;
    }
  }

  async pttOn(localStream: MediaStream): Promise<void> {
    for (const t of localStream.getAudioTracks()) {
      const sender = this.pc.getSenders().find((x) => x.track?.kind === "audio");
      if (sender) {
        await sender.replaceTrack(t);
      } else {
        this.pc.addTrack(t, localStream);
      }
    }
    const o = await this.pc.createOffer();
    await this.pc.setLocalDescription(o);
    this.send({ type: "offer", from: this.myId, sdp: o.sdp! });
  }

  async pttOff(): Promise<void> {
    for (const s of this.pc.getSenders()) {
      if (s.track) {
        s.track.stop();
        await s.replaceTrack(null);
      }
    }
    try {
      const o = await this.pc.createOffer();
      await this.pc.setLocalDescription(o);
      this.send({ type: "offer", from: this.myId, sdp: o.sdp! });
    } catch {
      void 0;
    }
  }

  destroy(): void {
    try {
      for (const s of this.pc.getSenders()) {
        if (s.track) {
          s.track.stop();
        }
      }
      this.pc.close();
    } catch {
      void 0;
    }
  }
}
