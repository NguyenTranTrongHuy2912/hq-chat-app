/**
 * CallLiveKitEngine.web.tsx (bản web)
 * Cùng giao diện props với bản native, dùng @livekit/components-react (livekit-client) trên trình duyệt.
 * Loa ngoài/trong và đổi camera trước-sau không áp dụng trên web.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  LiveKitRoom,
  RoomAudioRenderer,
  VideoTrack,
  isTrackReference,
  useLocalParticipant,
  useRemoteParticipants,
  useTracks,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { addParticipant, removeParticipant } from '../../features/call/callSlice';
import { fetchLiveKitToken, type LiveKitConnection } from '../../features/call/callApi';
import type { CallLiveKitEngineProps } from './CallLiveKitEngine';

export type { CallLiveKitEngineProps } from './CallLiveKitEngine';

export function CallLiveKitEngine(props: CallLiveKitEngineProps) {
  const { callId, isVideo, isVideoOff, onFatalError, onRoomDisconnected } = props;
  const authToken = useAppSelector((s) => s.session.token);
  const [conn, setConn] = useState<LiveKitConnection | null>(null);
  const onFatalErrorRef = useRef(onFatalError);
  onFatalErrorRef.current = onFatalError;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!authToken) throw new Error('Chưa đăng nhập');
        const c = await fetchLiveKitToken(callId, authToken, () => cancelled);
        if (!cancelled) setConn(c);
      } catch (e: any) {
        if (!cancelled && e?.message !== 'cancelled') {
          onFatalErrorRef.current('Không thể kết nối cuộc gọi');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [callId, authToken]);

  if (!conn) return null;
  const showVideo = isVideo && !isVideoOff;

  return (
    <div
      style={
        showVideo
          ? { position: 'absolute', inset: 0, zIndex: 1, background: '#0F141C' }
          : { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' }
      }
    >
      <LiveKitRoom
        serverUrl={conn.url}
        token={conn.token}
        connect={true}
        audio={true}
        video={isVideo}
        onDisconnected={onRoomDisconnected}
        onError={(e) => console.warn('[CallLiveKit] room error:', e?.message)}
      >
        <RoomAudioRenderer />
        <WebRoomBody {...props} showVideo={showVideo} />
      </LiveKitRoom>
    </div>
  );
}

function WebRoomBody({
  isVideo,
  isMuted,
  isVideoOff,
  showVideo,
}: CallLiveKitEngineProps & { showVideo: boolean }) {
  const dispatch = useAppDispatch();
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants();

  useEffect(() => {
    localParticipant.setMicrophoneEnabled(!isMuted).catch(() => {});
  }, [localParticipant, isMuted]);

  useEffect(() => {
    if (!isVideo) return;
    localParticipant.setCameraEnabled(!isVideoOff).catch(() => {});
  }, [localParticipant, isVideo, isVideoOff]);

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

  const tracks = useTracks([Track.Source.Camera]).filter(
    (t) => isTrackReference(t) && !t.publication.isMuted,
  );
  if (!showVideo) return null;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', width: '100%', height: '100%' }}>
      {tracks.map((t) =>
        isTrackReference(t) ? (
          <div
            key={`${t.participant.identity}_${t.source}`}
            style={{ flex: tracks.length > 1 ? '1 1 50%' : '1 1 100%', minHeight: 0 }}
          >
            <VideoTrack
              trackRef={t}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          </div>
        ) : null,
      )}
    </div>
  );
}
