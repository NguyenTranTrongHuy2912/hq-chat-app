/**
 * CallLiveKitEngine.tsx (iOS / Android)
 * Kết nối phòng LiveKit của cuộc gọi: truyền tiếng và hình bằng WebRTC thật.
 * Không hiện nút bấm: trạng thái mic / camera / loa lấy từ Redux (callSlice) và được đồng bộ vào LiveKit.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  AudioSession,
  LiveKitRoom,
  VideoTrack,
  isTrackReference,
  registerGlobals,
  useLocalParticipant,
  useRemoteParticipants,
  useTracks,
} from '@livekit/react-native';
import { Track, type LocalVideoTrack } from 'livekit-client';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { addParticipant, removeParticipant } from '../../features/call/callSlice';
import { fetchLiveKitToken, type LiveKitConnection } from '../../features/call/callApi';

// Phải gọi trước khi dùng LiveKit. Module này chỉ được nạp một lần nên an toàn.
registerGlobals();

export interface CallLiveKitEngineProps {
  callId: string;
  isVideo: boolean;
  isGroup: boolean;
  isMuted: boolean;
  isVideoOff: boolean;
  isFrontCamera: boolean;
  isSpeakerOn: boolean;
  /** Không lấy được token hoặc LiveKit báo lỗi nghiêm trọng. */
  onFatalError: (message: string) => void;
  /** LiveKit bị ngắt (mất mạng, bị đá khỏi phòng). */
  onRoomDisconnected: () => void;
}

export function CallLiveKitEngine(props: CallLiveKitEngineProps) {
  const { callId, isVideo, isGroup, isVideoOff, onFatalError, onRoomDisconnected } = props;
  const authToken = useAppSelector((s) => s.session.token);
  const [conn, setConn] = useState<LiveKitConnection | null>(null);
  const onFatalErrorRef = useRef(onFatalError);
  onFatalErrorRef.current = onFatalError;

  useEffect(() => {
    let cancelled = false;
    let audioStarted = false;
    (async () => {
      try {
        if (!authToken) throw new Error('Chưa đăng nhập');
        // Phải bật audio session trước khi vào phòng
        await AudioSession.startAudioSession();
        audioStarted = true;
        const c = await fetchLiveKitToken(callId, authToken, () => cancelled);
        if (!cancelled) setConn(c);
      } catch (e: any) {
        if (!cancelled && e?.message !== 'cancelled') {
          console.warn('[CallLiveKit] connect failed:', e?.message);
          onFatalErrorRef.current('Không thể kết nối cuộc gọi');
        }
      }
    })();
    return () => {
      cancelled = true;
      if (audioStarted) AudioSession.stopAudioSession().catch(() => {});
    };
  }, [callId, authToken]);

  if (!conn) return null;

  const showVideo = isVideo && !isVideoOff;

  return (
    <View
      style={showVideo ? styles.fill : styles.hidden}
      pointerEvents={showVideo ? 'auto' : 'none'}
    >
      <LiveKitRoom
        serverUrl={conn.url}
        token={conn.token}
        connect={true}
        audio={true}
        video={isVideo}
        options={{ adaptiveStream: { pixelDensity: 'screen' }, dynacast: true }}
        onError={(e) => {
          console.warn('[CallLiveKit] room error:', e?.message);
        }}
        onDisconnected={onRoomDisconnected}
      >
        <RoomBody {...props} showVideo={showVideo} isGroup={isGroup} />
      </LiveKitRoom>
    </View>
  );
}

function RoomBody({
  isVideo,
  isGroup,
  isMuted,
  isVideoOff,
  isFrontCamera,
  isSpeakerOn,
  showVideo,
}: CallLiveKitEngineProps & { showVideo: boolean }) {
  const dispatch = useAppDispatch();
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants();

  // Mic
  useEffect(() => {
    localParticipant.setMicrophoneEnabled(!isMuted).catch(() => {});
  }, [localParticipant, isMuted]);

  // Camera
  useEffect(() => {
    if (!isVideo) return;
    localParticipant.setCameraEnabled(!isVideoOff).catch(() => {});
  }, [localParticipant, isVideo, isVideoOff]);

  // Đổi camera trước / sau (bỏ qua lần đầu)
  const firstFacing = useRef(true);
  useEffect(() => {
    if (firstFacing.current) {
      firstFacing.current = false;
      return;
    }
    const pub = localParticipant.getTrackPublication(Track.Source.Camera);
    const track = pub?.videoTrack as LocalVideoTrack | undefined;
    track?.restartTrack({ facingMode: isFrontCamera ? 'user' : 'environment' }).catch(() => {});
  }, [localParticipant, isFrontCamera]);

  // Loa ngoài / loa trong
  useEffect(() => {
    const id =
      Platform.OS === 'ios'
        ? isSpeakerOn
          ? 'force_speaker'
          : 'default'
        : isSpeakerOn
        ? 'speaker'
        : 'earpiece';
    AudioSession.selectAudioOutput(id).catch(() => {});
  }, [isSpeakerOn]);

  // Đồng bộ danh sách người trong cuộc gọi vào Redux (cho GroupCallView)
  const prevIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    const now = new Set<string>();
    remoteParticipants.forEach((p) => {
      now.add(p.identity);
      dispatch(addParticipant({ userId: p.identity, displayName: p.name || p.identity }));
    });
    prevIds.current.forEach((id) => {
      if (!now.has(id)) dispatch(removeParticipant(id));
    });
    prevIds.current = now;
  }, [remoteParticipants, dispatch]);

  const camTracks = useTracks([Track.Source.Camera], { onlySubscribed: false }).filter(
    (t) => isTrackReference(t) && !t.publication.isMuted,
  );

  if (!showVideo) return null;

  if (isGroup) {
    return (
      <View style={styles.grid}>
        {camTracks.map((t) =>
          isTrackReference(t) ? (
            <VideoTrack
              key={`${t.participant.identity}_${t.source}`}
              trackRef={t}
              style={styles.tile}
              objectFit="cover"
              mirror={t.participant.isLocal && isFrontCamera}
            />
          ) : null,
        )}
      </View>
    );
  }

  const remote = camTracks.find((t) => isTrackReference(t) && !t.participant.isLocal);
  const local = camTracks.find((t) => isTrackReference(t) && t.participant.isLocal);
  return (
    <View style={styles.fill}>
      {remote && isTrackReference(remote) ? (
        <VideoTrack trackRef={remote} style={styles.fill} objectFit="cover" />
      ) : null}
      {local && isTrackReference(local) ? (
        <VideoTrack
          trackRef={local}
          style={styles.pip}
          objectFit="cover"
          mirror={isFrontCamera}
          zOrder={1}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1,
    backgroundColor: '#0F141C',
  },
  hidden: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 1,
    height: 1,
    opacity: 0,
    zIndex: 0,
  },
  pip: {
    position: 'absolute',
    top: 90,
    right: 16,
    width: 110,
    height: 160,
    borderRadius: 12,
    overflow: 'hidden',
  },
  grid: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tile: {
    width: '50%',
    height: '50%',
  },
});
