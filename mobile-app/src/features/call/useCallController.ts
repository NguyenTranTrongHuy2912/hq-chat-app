/**
 * useCallController.ts
 * Custom hook quản lý trạng thái, vòng đời, timer và thao tác cuộc gọi.
 * Tín hiệu (đổ chuông / nhận / từ chối / cúp) đi qua WebSocket; hình và tiếng đi qua LiveKit (CallLiveKitEngine).
 */
import { useEffect, useRef } from 'react';
import { Animated, Vibration } from 'react-native';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import {
  acceptCall,
  incrementDuration,
  resetCall,
  setCallEnded,
  toggleCameraFacing,
  toggleMute,
  toggleSpeaker,
  toggleVideoOff,
} from './callSlice';
import { sendCallSignal } from './callSignalEmitter';
import { requestAndroidCallPermissions } from './callEngine';

export function useCallController() {
  const dispatch = useAppDispatch();
  const call = useAppSelector((s) => s.call);
  const currentUserId = useAppSelector((s) => s.session.userId);

  // Animation hiệu ứng sóng âm / nhịp đập avatar
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0.6)).current;

  const isIncoming = call.status === 'INCOMING';
  const isCalling = call.status === 'CALLING';
  const isConnected = call.status === 'CONNECTED';
  const isEnded = call.status === 'ENDED';
  const isVideo = call.callType === 'video';
  const isGroup = !!call.isGroup;

  // Xác định thông tin người hiển thị
  const isCaller = call.callerId === currentUserId;
  const displayName = isGroup
    ? call.groupName || 'Cuộc gọi nhóm'
    : isCaller
    ? call.receiverName || 'Người nhận'
    : call.callerName || 'Người gọi';
  const displayAvatar = isCaller ? call.receiverAvatar : call.callerAvatar;

  // Thao tác cúp máy / hủy cuộc gọi (lưu ý onPress truyền SyntheticEvent làm tham số đầu tiên nên chỉ nhận string)
  const handleEndCall = (explicitReason?: unknown) => {
    Vibration.cancel();
    const cleanReason = typeof explicitReason === 'string' ? explicitReason : undefined;
    const finalReason =
      cleanReason ||
      (isCalling ? 'canceled' : isIncoming ? 'declined' : 'ended');
    // Gateway tự biết ai đang trong cuộc gọi (kể cả gọi nhóm), chỉ cần call_id
    sendCallSignal({
      type: 'CALL_HANGUP',
      call_id: call.callId,
      reason: finalReason,
    });
    dispatch(
      setCallEnded({
        reason:
          finalReason === 'timeout'
            ? 'Người nhận không trả lời'
            : finalReason === 'declined'
            ? 'Cuộc gọi bị từ chối'
            : finalReason === 'canceled'
            ? 'Đã hủy cuộc gọi'
            : 'Cuộc gọi đã kết thúc',
      })
    );
  };

  // 1. Tự động xin quyền Android (audio session do LiveKit quản lý trong CallLiveKitEngine)
  useEffect(() => {
    if (call.status === 'CALLING' || call.status === 'INCOMING') {
      requestAndroidCallPermissions(isVideo).catch(() => {});
    }
  }, [call.status, isVideo]);

  // 2. Timer đếm giây cuộc gọi khi CONNECTED
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    if (call.status === 'CONNECTED') {
      timer = setInterval(() => {
        dispatch(incrementDuration());
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [call.status, dispatch]);

  // 3. Timeout tự ngắt nếu đổ chuông quá 45s không ai trả lời
  useEffect(() => {
    let ringTimeout: ReturnType<typeof setTimeout> | null = null;
    if (call.status === 'CALLING') {
      ringTimeout = setTimeout(() => {
        handleEndCall('timeout');
      }, 45000);
    }
    return () => {
      if (ringTimeout) clearTimeout(ringTimeout);
    };
  }, [call.status, call.callId]);

  // 4. Tự động đóng modal sau 1.5s khi ENDED
  useEffect(() => {
    let dismissTimeout: ReturnType<typeof setTimeout> | null = null;
    if (call.status === 'ENDED') {
      Vibration.cancel();
      dismissTimeout = setTimeout(() => {
        dispatch(resetCall());
      }, 1500);
    }
    return () => {
      if (dismissTimeout) clearTimeout(dismissTimeout);
    };
  }, [call.status, dispatch]);

  // 5. Vòng lặp animation phát sóng khi đang đổ chuông / gọi
  useEffect(() => {
    if (call.status === 'CALLING' || call.status === 'INCOMING' || call.status === 'CONNECTED') {
      const loop = Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(pulseAnim, {
              toValue: 1.25,
              duration: 1200,
              useNativeDriver: true,
            }),
            Animated.timing(pulseAnim, {
              toValue: 1,
              duration: 1200,
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.timing(pulseOpacity, {
              toValue: 0.1,
              duration: 1200,
              useNativeDriver: true,
            }),
            Animated.timing(pulseOpacity, {
              toValue: 0.6,
              duration: 1200,
              useNativeDriver: true,
            }),
          ]),
        ])
      );
      loop.start();
      return () => loop.stop();
    }
  }, [call.status]);

  // Thao tác chấp nhận cuộc gọi
  const handleAccept = async () => {
    await requestAndroidCallPermissions(isVideo);
    Vibration.cancel();
    // Báo cho gateway: gateway cho phép người này lấy token LiveKit và báo người gọi vào phòng
    sendCallSignal({
      type: 'CALL_ANSWER',
      call_id: call.callId,
      caller_id: call.callerId,
      accepted: true,
    });
    dispatch(acceptCall());
  };

  // Thao tác từ chối cuộc gọi đến
  const handleDecline = () => {
    Vibration.cancel();
    dispatch(setCallEnded({ reason: 'Đã từ chối cuộc gọi' }));
    sendCallSignal({
      type: 'CALL_ANSWER',
      call_id: call.callId,
      caller_id: call.callerId,
      accepted: false,
    });
  };

  // Mic / camera / loa chỉ đổi state; CallLiveKitEngine đồng bộ vào LiveKit
  const handleToggleMute = () => dispatch(toggleMute());
  const handleToggleVideo = () => dispatch(toggleVideoOff());
  const handleToggleCamera = () => dispatch(toggleCameraFacing());
  const handleToggleSpeaker = () => dispatch(toggleSpeaker());

  // Callback cho engine (dùng ref để luôn gọi bản mới nhất mà không làm engine reconnect)
  const endCallRef = useRef(handleEndCall);
  endCallRef.current = handleEndCall;
  const statusRef = useRef(call.status);
  statusRef.current = call.status;

  const handleEngineError = (message: string) => {
    if (statusRef.current === 'IDLE' || statusRef.current === 'ENDED') return;
    Vibration.cancel();
    sendCallSignal({ type: 'CALL_HANGUP', call_id: call.callId, reason: 'error' });
    dispatch(setCallEnded({ reason: message }));
  };

  const handleRoomDisconnected = () => {
    // Chỉ coi là rớt mạng khi đang trong cuộc gọi; tắt máy bình thường thì bỏ qua
    if (statusRef.current === 'CONNECTED') endCallRef.current('ended');
  };

  return {
    call,
    isIncoming,
    isCalling,
    isConnected,
    isEnded,
    isVideo,
    isGroup,
    displayName,
    displayAvatar,
    pulseAnim,
    pulseOpacity,
    handleAccept,
    handleDecline,
    handleEndCall,
    handleToggleMute,
    handleToggleVideo,
    handleToggleCamera,
    handleToggleSpeaker,
    handleEngineError,
    handleRoomDisconnected,
  };
}
