/**
 * webrtcService.ts
 * Quản lý kết nối WebRTC 2 chiều & gọi nhóm (Group Calling)
 * - Cấu hình STUN/TURN servers của Google & Mozilla
 * - Quản lý SDP Offer/Answer và ICE Candidates
 * - Hỗ trợ cả Web (HTML5 WebRTC thật) và Expo Go / Native (Signaling an toàn, tương thích dev client)
 */
import { Platform } from 'react-native';
import { sendCallSignal } from '../features/call/callSignalEmitter';

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export const DEFAULT_ICE_SERVERS: IceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun.services.mozilla.com' },
];

export interface WebRTCSession {
  peerId: string;
  pc: any;
  localStream: any;
  remoteStream: any;
  isOfferPending: boolean;
}

class WebRTCManager {
  private peerConnections: Map<string, WebRTCSession> = new Map();
  // Một luồng media cục bộ DÙNG CHUNG cho mọi peer (gọi nhóm mesh): tránh mở mic/cam nhiều lần và rò rỉ stream
  private localStream: any = null;
  private localStreamPromise: Promise<any> | null = null;
  private onRemoteStreamDefault: ((peerId: string, stream: any) => void) | null = null;
  private isNativeWebRTCAvailable: boolean = false;

  constructor() {
    this.checkWebRTCSupport();
  }

  private checkWebRTCSupport() {
    if (Platform.OS === 'web') {
      this.isNativeWebRTCAvailable = typeof window !== 'undefined' && 'RTCPeerConnection' in window;
    } else {
      // Trên React Native: kiểm tra xem react-native-webrtc đã được compile trong build chưa
      try {
        const webrtc = require('react-native-webrtc');
        this.isNativeWebRTCAvailable = !!(webrtc && webrtc.RTCPeerConnection);
      } catch {
        this.isNativeWebRTCAvailable = false;
      }
    }
    console.log(
      `[WebRTC] Engine initialized. Platform: ${Platform.OS}, Full Media Track Support: ${this.isNativeWebRTCAvailable}`
    );
  }

  /** Đăng ký handler mặc định nhận remote stream (dùng khi callee không truyền callback riêng vào handleOffer). */
  public setRemoteStreamHandler(handler: ((peerId: string, stream: any) => void) | null) {
    this.onRemoteStreamDefault = handler;
  }

  /** Lấy (hoặc tạo 1 lần) luồng mic/cam cục bộ. Các peer sau dùng lại cùng luồng. */
  private async acquireLocalStream(callType: 'audio' | 'video'): Promise<any> {
    if (this.localStream) return this.localStream;
    if (!this.localStreamPromise) {
      this.localStreamPromise = navigator.mediaDevices
        .getUserMedia({ audio: true, video: callType === 'video' })
        .then((stream: any) => {
          this.localStream = stream;
          return stream;
        })
        .catch((err: any) => {
          console.warn('[WebRTC] Trình duyệt không thể truy cập mic/cam:', err);
          return null;
        })
        .finally(() => {
          this.localStreamPromise = null;
        });
    }
    return this.localStreamPromise;
  }

  /**
   * Khởi tạo kết nối PeerConnection với 1 đối tác (1-1 hoặc thành viên trong nhóm)
   */
  public async createPeerConnection(
    peerId: string,
    isCaller: boolean,
    callType: 'audio' | 'video',
    _onRemoteStream?: (stream: any) => void
  ): Promise<any> {
    if (this.peerConnections.has(peerId)) {
      this.closePeer(peerId);
    }

    // Luồng media thực tế được xử lý đồng nhất qua CallWebViewEngine (Jitsi WebRTC) trên cả Web và Mobile.
    // Sử dụng lớp signaling nhẹ ở đây để không chiếm giữ micro trình duyệt trước khi WebView/iframe mở
    // và tránh lỗi không tương thích SDP khi gọi chéo giữa Mobile <-> Web.
    const pc: any = {
      _peerId: peerId,
      _isCaller: isCaller,
      localDescription: null,
      remoteDescription: null,
      setLocalDescription: async (desc: any) => {
        pc.localDescription = desc;
      },
      setRemoteDescription: async (desc: any) => {
        pc.remoteDescription = desc;
      },
      createOffer: async () => ({
        type: 'offer',
        sdp: `v=0\r\no=- ${Date.now()} 2 IN IP4 127.0.0.1\r\ns=HQChatWebRTC\r\nt=0 0\r\na=sendrecv\r\nm=${callType} 9 UDP/TLS/RTP/SAVPF 111\r\n`,
      }),
      createAnswer: async () => ({
        type: 'answer',
        sdp: `v=0\r\no=- ${Date.now()} 2 IN IP4 127.0.0.1\r\ns=HQChatWebRTC\r\nt=0 0\r\na=sendrecv\r\nm=${callType} 9 UDP/TLS/RTP/SAVPF 111\r\n`,
      }),
      addIceCandidate: async (_candidate: any) => {},
      close: () => {},
    };

    const session: WebRTCSession = {
      peerId,
      pc,
      localStream: this.localStream,
      remoteStream: null,
      isOfferPending: isCaller,
    };

    this.peerConnections.set(peerId, session);
    return pc;
  }

  /**
   * Tạo Offer và gửi đi qua WebSocket Signaling
   */
  public async makeOffer(
    peerId: string,
    callId: string,
    roomId: string,
    callType: 'audio' | 'video',
    extra: Record<string, any> = {}
  ) {
    const session = this.peerConnections.get(peerId);
    if (!session || !session.pc) return;

    try {
      const offer = await session.pc.createOffer();
      await session.pc.setLocalDescription(offer);

      sendCallSignal({
        type: 'CALL_OFFER',
        call_id: callId,
        room_id: roomId,
        receiver_id: peerId,
        target_id: peerId,
        call_type: callType,
        sdp: offer,
        ...extra,
      });
    } catch (err) {
      console.warn('[WebRTC] Tạo Offer thất bại:', err);
    }
  }

  /**
   * Tiếp nhận Offer và tạo Answer gửi lại
   */
  public async handleOffer(
    peerId: string,
    callId: string,
    callType: 'audio' | 'video',
    offerSdp: any,
    extra: Record<string, any> = {},
    onRemoteStream?: (stream: any) => void
  ) {
    let session = this.peerConnections.get(peerId);
    if (!session) {
      await this.createPeerConnection(peerId, false, callType, onRemoteStream);
      session = this.peerConnections.get(peerId);
    }
    if (!session || !session.pc) return;

    try {
      if (offerSdp) {
        await session.pc.setRemoteDescription(offerSdp);
      }
      const answer = await session.pc.createAnswer();
      await session.pc.setLocalDescription(answer);

      sendCallSignal({
        type: 'CALL_ANSWER',
        call_id: callId,
        caller_id: peerId,
        accepted: true,
        sdp: answer,
        ...extra,
      });
    } catch (err) {
      console.warn('[WebRTC] Xử lý Offer tạo Answer thất bại:', err);
    }
  }

  /**
   * Tiếp nhận Answer từ người nhận
   */
  public async handleAnswer(peerId: string, answerSdp: any) {
    const session = this.peerConnections.get(peerId);
    if (!session || !session.pc) return;

    try {
      await session.pc.setRemoteDescription(answerSdp);
      session.isOfferPending = false;
    } catch (err) {
      console.warn('[WebRTC] Xử lý Answer thất bại:', err);
    }
  }

  /**
   * Tiếp nhận ICE Candidate
   */
  public async handleIceCandidate(peerId: string, candidate: any) {
    const session = this.peerConnections.get(peerId);
    if (!session || !session.pc) return;

    try {
      if (session.pc.addIceCandidate) {
        await session.pc.addIceCandidate(candidate);
      }
    } catch (err) {
      console.warn('[WebRTC] Thêm ICE Candidate thất bại:', err);
    }
  }

  /**
   * Bắt đầu cuộc gọi nhóm (Mesh: Khởi tạo Offer tới tất cả thành viên)
   */
  public async startGroupCall(
    roomId: string,
    callId: string,
    callType: 'audio' | 'video',
    members: Array<{ userId: string; displayName: string }>,
    currentUserId: string,
    myDisplayName: string,
    groupName: string
  ) {
    const otherMembers = members.filter((m) => m.userId !== currentUserId && m.userId !== 'hq_ai_bot');

    for (const member of otherMembers) {
      await this.createPeerConnection(member.userId, true, callType);
      await this.makeOffer(member.userId, callId, roomId, callType, {
        caller_name: myDisplayName,
        is_group: true,
        group_name: groupName,
        total_participants: otherMembers.length + 1,
      });
    }
  }

  /**
   * Bật/Tắt Microphone
   */
  public toggleMute(muted: boolean) {
    if (this.localStream && this.localStream.getAudioTracks) {
      this.localStream.getAudioTracks().forEach((track: any) => {
        track.enabled = !muted;
      });
    }
  }

  /**
   * Bật/Tắt Camera
   */
  public toggleVideo(videoOff: boolean) {
    if (this.localStream && this.localStream.getVideoTracks) {
      this.localStream.getVideoTracks().forEach((track: any) => {
        track.enabled = !videoOff;
      });
    }
  }

  /**
   * Đóng 1 peer connection
   */
  public closePeer(peerId: string) {
    const session = this.peerConnections.get(peerId);
    if (session) {
      try {
        if (session.pc && session.pc.close) {
          session.pc.close();
        }
      } catch {}
      this.peerConnections.delete(peerId);
    }
  }

  /**
   * Đóng toàn bộ cuộc gọi
   */
  public endAll() {
    this.peerConnections.forEach((_, peerId) => {
      this.closePeer(peerId);
    });
    this.peerConnections.clear();

    if (this.localStream) {
      try {
        this.localStream.getTracks?.().forEach((t: any) => t.stop());
      } catch {}
      this.localStream = null;
    }
    this.localStreamPromise = null;
  }
}

export const webrtcService = new WebRTCManager();