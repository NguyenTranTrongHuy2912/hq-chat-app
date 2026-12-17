import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  LayoutAnimation,
  Modal,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useHeaderHeight } from '@react-navigation/elements';
import { Spinner, Text, View } from 'tamagui';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Linking from 'expo-linking';
import MediaPickerModal from '../components/MediaPickerModal';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { ActiveBadge } from '../components/ActiveBadge';
import dayjs from 'dayjs';
import { formatChatDivider } from '../utils/dateFormatter';
import AnimatedMessageItem from '../components/AnimatedMessageItem';
import ScalePressable from '../components/ScalePressable';
import * as Clipboard from 'expo-clipboard';
import { useAudioRecorder, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import AudioMessagePlayer from '../components/AudioMessagePlayer';
import AiSummarizeModal from '../components/AiSummarizeModal';
import { FormattedAiContent } from '../components/AiMessageBubble';
import SemanticSearchModal from '../components/SemanticSearchModal';
import ForwardMessageModal from '../components/ForwardMessageModal';
import SavedMessagesModal from '../components/SavedMessagesModal';
import CreatePollModal from '../components/CreatePollModal';
import PollCard from '../components/PollCard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useGetMessagesQuery,
  useGetRoomsQuery,
  useGetFriendsQuery,
  useLoadEarlierMessagesMutation,
  useMarkRoomReadMutation,
  useSendMessageMutation,
  useSummarizeRoomMutation,
  useRewriteTextMutation,
  useRevokeMessageMutation,
  useReactMessageMutation,
  usePinMessageMutation,
  useUnpinMessageMutation,
  useToggleStarMessageMutation,
  useEditMessageMutation,
  useTranslateMessageMutation,
} from '../api/chatApi';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { clearDraft, setDraft } from '../features/chat/chatSlice';
import { startOutgoingCall } from '../features/call/callSlice';
import { isCallWebSocketConnected, sendCallSignal } from '../features/call/callSignalEmitter';
import { newId } from '../utils/newId';
import { useSendImage, type PickedImage } from '../features/chat/useSendImage';
import { useScreenColors, type ScreenColors } from '../features/theme/useScreenColors';
import ChatImage from '../components/ChatImage';
import ChatVideo from '../components/ChatVideo';
import ImageViewer from '../components/ImageViewer';
import type { Message } from '../types/chat';
import { useAvatar } from '../services/avatarCache';

import { HeaderAvatar, SenderSmallAvatar } from '../components/chat/ChatRoomAvatars';
import { makeStyles } from '../features/chat/chatRoomStyles';
import {
  HQ_AI_BOT_ID,
  MAX_IMAGES_PER_PICK,
  QUICK_EMOJIS,
  formatFileSize,
  getFileColor,
  getFileIcon,
  isOnlyEmoji,
  toPicked,
} from '../features/chat/chatRoomUtils';

export default function ChatRoomScreen() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  const dispatch = useAppDispatch();
  const userId = useAppSelector((s) => s.session.userId);
  const draft = useAppSelector((s) => s.chat.drafts[roomId] ?? '');
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();

  const C = useScreenColors();
  const isDark = C.isDark;
  const styles = useMemo(() => makeStyles(C), [C]);

  const { data, isLoading } = useGetMessagesQuery(roomId, {
    pollingInterval: 15000, // Realtime qua WebSocket cập nhật tức thì, polling chỉ là fallback
  });
  const messages = data?.messages ?? [];
  const hasMore = data?.hasMore ?? false;

  const [sendMessage] = useSendMessageMutation();
  const [markRoomRead] = useMarkRoomReadMutation();
  const [loadEarlier, { isLoading: isLoadingEarlier }] = useLoadEarlierMessagesMutation();
  const [revokeMessage] = useRevokeMessageMutation();
  const [reactMessage] = useReactMessageMutation();
  const [pinMessage] = usePinMessageMutation();
  const [unpinMessage] = useUnpinMessageMutation();
  const [toggleStarMessage] = useToggleStarMessageMutation();
  const [editMessageMutation] = useEditMessageMutation();
  const [translateMessageMutation, { isLoading: isTranslating }] = useTranslateMessageMutation();

  const [showForwardModal, setShowForwardModal] = useState(false);
  const [forwardTargetMsg, setForwardTargetMsg] = useState<Message | null>(null);
  const [showSavedModal, setShowSavedModal] = useState(false);
  const [showCreatePollModal, setShowCreatePollModal] = useState(false);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translatingMsgId, setTranslatingMsgId] = useState<string | null>(null);

  const listRef = useRef<FlatList<Message>>(null);
  const prevMessagesRef = useRef<Message[]>([]);
  const isInitialLoadRef = useRef(true);

  // "Ghim đáy": FlatList chỉ vẽ một phần tin lúc đầu và chưa biết chiều cao thật của phần còn lại
  // (ảnh, ngày phân cách...), nên một lần scrollToEnd duy nhất sẽ dừng ở giữa. Trong lúc ghim, mỗi khi
  // nội dung đổi kích thước ta cuộn xuống đáy lại. Ghim tự thả sau một lúc, hoặc ngay khi người dùng kéo.
  const stickToBottomRef = useRef(true);
  const stickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pinToBottom = useCallback((ms: number) => {
    stickToBottomRef.current = true;
    if (stickTimerRef.current) clearTimeout(stickTimerRef.current);
    stickTimerRef.current = setTimeout(() => {
      stickToBottomRef.current = false;
    }, ms);
  }, []);

  const handleContentSizeChange = useCallback(() => {
    if (stickToBottomRef.current) listRef.current?.scrollToEnd({ animated: false });
  }, []);

  const handleScrollBeginDrag = useCallback(() => {
    // Người dùng tự cuộn: không kéo họ về đáy nữa (cũng tránh giật khi tải tin cũ ở đầu danh sách)
    stickToBottomRef.current = false;
  }, []);

  useEffect(
    () => () => {
      if (stickTimerRef.current) clearTimeout(stickTimerRef.current);
    },
    [],
  );

  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const router = useRouter();
  const [summarizeRoom, { isLoading: isSummarizing }] = useSummarizeRoomMutation();
  const [rewriteText, { isLoading: isRewriting }] = useRewriteTextMutation();
  const [showAiModal, setShowAiModal] = useState(false);
  const [showAiToolModal, setShowAiToolModal] = useState(false);

  const handleRewriteDraft = async (tone: 'formal' | 'friendly' | 'short' | 'english') => {
    if (!draft.trim()) return;
    try {
      const res = await rewriteText({ text: draft, tone }).unwrap();
      if (res.rewritten) {
        dispatch(setDraft({ roomId, text: res.rewritten }));
        setShowAiToolModal(false);
      }
    } catch {
      Alert.alert('HQ AI', 'Không thể viết lại tin nhắn lúc này.');
    }
  };
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [reactions, setReactions] = useState<Record<string, string>>({});
  const [reactionTargetMsg, setReactionTargetMsg] = useState<Message | null>(null);
  const [showActionModal, setShowActionModal] = useState(false);
  const [showMediaModal, setShowMediaModal] = useState(false);
  // Quản lý trạng thái thu gọn / mở rộng các nút hành động (Camera, Ảnh, Mic, Thêm)
  const [isActionsExpanded, setIsActionsExpanded] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        setIsKeyboardVisible(true);
        setTimeout(() => {
          listRef.current?.scrollToEnd({ animated: true });
        }, 80);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setIsKeyboardVisible(false);
      }
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const inputBottomPadding = isKeyboardVisible ? 6 : Math.max(insets.bottom, 6);

  const isCollapsed = draft.trim().length > 0 && !isActionsExpanded;

  const toggleActions = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setIsActionsExpanded((prev) => !prev);
  };

  const handleLongPress = (msg: Message) => {
    setReactionTargetMsg(msg);
    setShowActionModal(true);
  };

  const handleSelectReaction = async (emoji: string) => {
    if (reactionTargetMsg) {
      const msgId = reactionTargetMsg.id;
      setReactions((prev) => ({
        ...prev,
        [msgId]: prev[msgId] === emoji ? '' : emoji,
      }));
      try {
        await reactMessage({ roomId, messageId: msgId, emoji }).unwrap();
      } catch (e) {
        console.warn('React message error:', e);
      }
    }
    setShowActionModal(false);
    setReactionTargetMsg(null);
  };

  const handleRevokeMessage = () => {
    if (!reactionTargetMsg) return;
    const msg = reactionTargetMsg;
    setShowActionModal(false);
    setReactionTargetMsg(null);

    Alert.alert(
      'Thu hồi tin nhắn',
      'Bạn có chắc chắn muốn thu hồi tin nhắn này ở cả 2 phía không?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Thu hồi',
          style: 'destructive',
          onPress: async () => {
            try {
              await revokeMessage({ roomId, messageId: msg.id }).unwrap();
            } catch (err: any) {
              Alert.alert('Không thể thu hồi', err?.data?.detail || 'Đã có lỗi xảy ra hoặc tin nhắn đã quá 30 phút.');
            }
          },
        },
      ]
    );
  };

  const navigation = useNavigation();
  const onlineUserIds = useAppSelector((s) => s.presence.onlineUserIds);
  const { data: friends = [] } = useGetFriendsQuery();
  const { data: rooms } = useGetRoomsQuery();
  const currentRoom = rooms?.find((r) => r.id === roomId);
  const isDirect = currentRoom?.type === 'direct';
  const otherMember = isDirect ? currentRoom?.members.find((m) => m.userId !== userId) : undefined;
  const otherUserId = otherMember?.userId;
  // Trạng thái hoạt động: Chỉ hiển thị chính xác cho người dùng ĐÃ KẾT BẠN
  const isFriend = otherUserId ? friends.some((f) => f.userId === otherUserId) : false;
  const isOtherOnline = otherUserId && isFriend ? !!onlineUserIds[otherUserId] : false;
  const otherNote = useAppSelector((s) => (otherUserId ? s.presence.userNotes[otherUserId]?.note : undefined));
  const headerTitle = currentRoom?.name || 'Chat';
  const otherFriend = otherUserId
    ? friends.find(
      (f) =>
        f.userId === otherUserId ||
        (f.displayName && headerTitle && f.displayName.trim().toLowerCase() === headerTitle.trim().toLowerCase())
    )
    : null;
  const headerAvatarUrl = isDirect
    ? otherFriend?.avatarUrl || otherMember?.avatarUrl || currentRoom?.avatarUrl
    : currentRoom?.avatarUrl;

  const handleTogglePinMessage = async () => {
    if (!reactionTargetMsg) return;
    const msg = reactionTargetMsg;
    const isCurrentlyPinned = currentRoom?.pinnedMessage?.id === msg.id;
    setShowActionModal(false);
    setReactionTargetMsg(null);

    try {
      if (isCurrentlyPinned) {
        await unpinMessage({ roomId }).unwrap();
        Alert.alert('Thành công', 'Đã bỏ ghim tin nhắn.');
      } else {
        await pinMessage({ roomId, messageId: msg.id }).unwrap();
        Alert.alert('Thành công', 'Đã ghim tin nhắn lên đầu nhóm.');
      }
    } catch (err: any) {
      Alert.alert('Lỗi', err?.data?.detail || 'Thao tác ghim thất bại.');
    }
  };

  const handleCopyContent = async () => {
    if (reactionTargetMsg?.content) {
      await Clipboard.setStringAsync(reactionTargetMsg.content);
      Alert.alert('Thành công', 'Đã sao chép nội dung tin nhắn.');
    }
    setShowActionModal(false);
    setReactionTargetMsg(null);
  };

  const handleToggleStar = async () => {
    if (!reactionTargetMsg) return;
    const msg = reactionTargetMsg;
    setShowActionModal(false);
    setReactionTargetMsg(null);
    try {
      const res = await toggleStarMessage({ messageId: msg.id, roomId }).unwrap();
      Alert.alert('Thành công', res.starred ? 'Đã lưu tin nhắn vào mục Đã lưu ⭐' : 'Đã bỏ lưu tin nhắn.');
    } catch (e: any) {
      Alert.alert('Lỗi', e?.data?.detail || 'Thao tác lưu thất bại.');
    }
  };

  const handleStartForward = () => {
    if (!reactionTargetMsg) return;
    setForwardTargetMsg(reactionTargetMsg);
    setShowActionModal(false);
    setReactionTargetMsg(null);
    setShowForwardModal(true);
  };

  const handleForwardToRoom = async (targetRoomId: string) => {
    if (!forwardTargetMsg) return;
    await sendMessage({
      roomId: targetRoomId,
      senderId: userId,
      content: forwardTargetMsg.content,
      localId: newId(),
      type: forwardTargetMsg.type,
      imageUrl: forwardTargetMsg.imageUrl,
      videoUrl: forwardTargetMsg.videoUrl,
      fileUrl: forwardTargetMsg.fileUrl,
      fileName: forwardTargetMsg.fileName,
      fileSize: forwardTargetMsg.fileSize,
      imageWidth: forwardTargetMsg.imageWidth,
      imageHeight: forwardTargetMsg.imageHeight,
      durationMs: forwardTargetMsg.videoDurationMs,
      isForwarded: true,
    }).unwrap();
  };

  const handleStartEdit = (msg: Message) => {
    setEditingMessage(msg);
    dispatch(setDraft({ roomId, text: msg.content }));
    setShowActionModal(false);
    setReactionTargetMsg(null);
  };

  const handleCancelEdit = () => {
    setEditingMessage(null);
    dispatch(clearDraft(roomId));
  };

  const handleTranslateMessage = async (msg: Message) => {
    if (!msg.content) return;
    setTranslatingMsgId(msg.id);
    try {
      const res = await translateMessageMutation({ text: msg.content, targetLang: 'vi' }).unwrap();
      if (res.translated_text) {
        setTranslations((prev) => ({ ...prev, [msg.id]: res.translated_text }));
      }
    } catch {
      Alert.alert('HQ AI', 'Không thể dịch tin nhắn lúc này.');
    } finally {
      setTranslatingMsgId(null);
      setShowActionModal(false);
      setReactionTargetMsg(null);
    }
  };

  // Trích xuất từ khóa mention khi người dùng gõ @
  const mentionQuery = useMemo(() => {
    const match = draft.match(/@([^\s@]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [draft]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const list: { id: string; name: string; isAi?: boolean }[] = [];
    if ('hq ai'.includes(mentionQuery) || 'ai'.includes(mentionQuery) || mentionQuery === '') {
      list.push({ id: HQ_AI_BOT_ID, name: 'HQ AI', isAi: true });
    }
    const members = currentRoom?.members ?? [];
    for (const m of members) {
      if (
        m.userId !== userId &&
        m.userId !== HQ_AI_BOT_ID &&
        m.displayName.toLowerCase().includes(mentionQuery)
      ) {
        list.push({ id: m.userId, name: m.displayName, isAi: false });
      }
    }
    return list;
  }, [mentionQuery, currentRoom, userId]);

  const handleSelectMention = (name: string) => {
    const base = draft.replace(/@[^\s@]*$/, '');
    dispatch(setDraft({ roomId, text: (base ? base + ' ' : '') + `@${name} ` }));
  };

  const handleTextChange = (text: string) => {
    dispatch(setDraft({ roomId, text }));
    if (text.trim().length > 0 && isActionsExpanded) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setIsActionsExpanded(false);
    }
  };

  const [summaryData, setSummaryData] = useState<{ summary: string; totalMessages: number }>({
    summary: '',
    totalMessages: 0,
  });

  const handleOpenAiSummarize = async () => {
    if (!roomId) return;
    setShowAiModal(true);
    try {
      const res = await summarizeRoom({ roomId }).unwrap();
      setSummaryData({
        summary: res.summary,
        totalMessages: res.total_messages,
      });
    } catch (e) {
      setSummaryData({
        summary: 'Không thể tóm tắt cuộc trò chuyện lúc này. Vui lòng thử lại sau.',
        totalMessages: 0,
      });
    }
  };

  // 1. Trong useEffect cấu hình Header:
  useEffect(() => {
    navigation.setOptions({
      headerStyle: { backgroundColor: C.card },
      headerTintColor: C.ink,
      headerTitle: () => (
        <Pressable
          style={styles.headerContainer}
          onPress={() => router.push({ pathname: '/(app)/room-detail/[roomId]', params: { roomId } })}
        >
          <View style={styles.headerAvatarWrap}>
            <HeaderAvatar
              userId={otherUserId}
              name={headerTitle}
              fallbackUrl={headerAvatarUrl}
              styles={styles}
            />
            {isDirect && isFriend && isOtherOnline ? (
              <ActiveBadge size={12} style={{ bottom: -2, right: -2 }} />
            ) : null}
          </View>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitleText} numberOfLines={1}>
              {headerTitle}
            </Text>
            {isDirect ? (
              isFriend ? (
                <Text
                  numberOfLines={1}
                  style={{
                    ...styles.headerSubtitleText,
                    ...(isOtherOnline ? styles.headerActiveText : null),
                  }}
                >
                  {otherNote
                    ? `💭 "${otherNote}" • ${isOtherOnline ? 'Đang hoạt động' : 'Hoạt động gần đây'}`
                    : isOtherOnline
                      ? 'Đang hoạt động'
                      : 'Hoạt động gần đây'}
                </Text>
              ) : null
            ) : currentRoom?.members.length ? (
              <Text style={styles.headerSubtitleText} numberOfLines={1}>
                {currentRoom.members.length} thành viên · Chi tiết
              </Text>
            ) : null}
          </View>
        </Pressable>
      ),
      headerRight: () => (
        <View style={styles.headerRightActions}>
          {otherMember?.userId !== HQ_AI_BOT_ID && (
            <>
              <Pressable
                onPress={() => handleStartCall('audio')}
                hitSlop={8}
                style={{ padding: 5 }}
              >
                <Ionicons name="call" size={20} color={C.brand} />
              </Pressable>

              <Pressable
                onPress={() => handleStartCall('video')}
                hitSlop={8}
                style={{ padding: 5 }}
              >
                <Ionicons name="videocam" size={22} color={C.brand} />
              </Pressable>
            </>
          )}

          {!isDirect && (
            <ScalePressable
              style={styles.summarizeHeaderBtn}
              onPress={handleOpenAiSummarize}
            >
              <Ionicons name="sparkles" size={14} color={C.brand} />
              <Text style={styles.summarizeHeaderBtnText}>Tóm tắt</Text>
            </ScalePressable>
          )}

          <Pressable
            onPress={() => router.push({ pathname: '/(app)/room-detail/[roomId]', params: { roomId } })}
            hitSlop={8}
            style={{ padding: 5 }}
          >
            <Ionicons name="information-circle-outline" size={23} color={C.brand} />
          </Pressable>
        </View>
      ),
    });
  }, [navigation, headerTitle, isDirect, isFriend, isOtherOnline, otherNote, currentRoom?.members.length, C, styles]);

  // Cuộn thông minh: chỉ tự cuộn xuống cuối khi vào phòng lần đầu hoặc có tin mới ở cuối
  useEffect(() => {
    if (messages.length > 0) {
      if (isInitialLoadRef.current) {
        isInitialLoadRef.current = false;
        pinToBottom(1500);
        setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 100);
      } else {
        const prev = prevMessagesRef.current;
        const lastOld = prev[prev.length - 1];
        const lastNew = messages[messages.length - 1];
        if (!lastOld || lastNew?.id !== lastOld?.id) {
          // Tin mới (nhất là ảnh) có thể đổi chiều cao sau khi vẽ: ghim đáy thêm một lúc
          pinToBottom(800);
          listRef.current?.scrollToEnd({ animated: true });
        }
      }
      prevMessagesRef.current = messages;
    }
  }, [messages, pinToBottom]);

  const handleLoadEarlier = useCallback(async () => {
    if (isLoadingEarlier || !hasMore || messages.length === 0) return;
    const oldestTimestamp = messages[0].timestamp;
    await loadEarlier({ roomId, beforeTimestamp: oldestTimestamp });
  }, [isLoadingEarlier, hasMore, messages, loadEarlier, roomId]);

  const { sendImages, sendDocument, sendVoiceNote, retryImage } = useSendImage(roomId);
  const [viewerUri, setViewerUri] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [replyingToMessage, setReplyingToMessage] = useState<Message | null>(null);

  // Quản lý ghi âm giọng nói (Voice Message)
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startRecording = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Cần cấp quyền', 'Vui lòng cấp quyền Microphone để ghi âm tin nhắn thoại.');
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.warn('Lỗi bắt đầu ghi âm:', err);
      Alert.alert('Lỗi', 'Không thể khởi động microphone ghi âm.');
    }
  };

  const cancelRecording = async () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    try {
      await recorder.stop();
    } catch {
      // ignore
    }
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  const stopAndSendRecording = async () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      const sec = recordingSeconds;
      setIsRecording(false);
      setRecordingSeconds(0);

      if (!uri) return;
      await sendVoiceNote(uri, sec);
    } catch (err) {
      console.warn('Stop recording error:', err);
    }
  };

  // Thông báo ngắn (ví dụ chưa cấp quyền camera) tự ẩn sau vài giây
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // Tra tên người gửi từ danh sách thành viên của phòng
  const names = useMemo(
    () => new Map((currentRoom?.members ?? []).map((m) => [m.userId, m.displayName] as const)),
    [currentRoom],
  );

  const myDisplayName = useAppSelector((s) => s.session.displayName) || 'Tôi';

  const myAvatar = useAppSelector((s) => s.session.avatarUrl);

  const handleStartCall = async (type: 'audio' | 'video') => {
    if (!isCallWebSocketConnected()) {
      Alert.alert(
        'Đang kết nối lại',
        'Ứng dụng đang kết nối tới máy chủ thời gian thực. Vui lòng chờ vài giây rồi thử lại.'
      );
      return;
    }
    if (Platform.OS === 'android') {
      try {
        const perms: any[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
        if (type === 'video') perms.push(PermissionsAndroid.PERMISSIONS.CAMERA);
        await PermissionsAndroid.requestMultiple(perms);
      } catch (e) { }
    }
    if (isDirect) {
      if (!otherMember) {
        Alert.alert('Lỗi', 'Không tìm thấy thông tin người nhận cuộc gọi.');
        return;
      }
      if (otherMember.userId === HQ_AI_BOT_ID) {
        Alert.alert('Thông báo', 'Không thể gọi điện cho Trợ lý ảo HQ AI.');
        return;
      }

      const callId = `call_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      // Chỉ gửi tín hiệu đổ chuông; hình và tiếng sẽ vào phòng LiveKit khi người kia nhận máy
      const sent = sendCallSignal({
        type: 'CALL_OFFER',
        call_id: callId,
        room_id: roomId,
        call_type: type,
        caller_name: myDisplayName,
        caller_avatar: myAvatar,
      });
      if (!sent) {
        Alert.alert('Không gọi được', 'Mất kết nối tới máy chủ. Vui lòng thử lại.');
        return;
      }
      dispatch(
        startOutgoingCall({
          callId,
          roomId,
          receiverId: otherMember.userId,
          receiverName: otherMember.displayName,
          receiverAvatar: otherMember.avatarUrl,
          callerId: userId,
          callerName: myDisplayName,
          callerAvatar: myAvatar,
          callType: type,
          isGroup: false,
        }),
      );
    } else {
      // Gọi nhóm: một CALL_OFFER duy nhất, gateway tự mời mọi thành viên; tất cả vào chung một phòng LiveKit
      const groupMembers = (currentRoom?.members || []).filter(
        (m) => m.userId !== userId && m.userId !== HQ_AI_BOT_ID
      );
      if (groupMembers.length === 0) {
        Alert.alert('Thông báo', 'Phòng nhóm chưa có thành viên nào khác để thực hiện cuộc gọi.');
        return;
      }

      const callId = `call_grp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const participants = groupMembers.map((m) => ({
        userId: m.userId,
        displayName: m.displayName,
        avatar: m.avatarUrl,
        isMuted: false,
        isVideoOff: false,
        isSpeaking: false,
      }));

      const sentGroup = sendCallSignal({
        type: 'CALL_OFFER',
        call_id: callId,
        room_id: roomId,
        call_type: type,
        caller_name: myDisplayName,
        caller_avatar: myAvatar,
      });
      if (!sentGroup) {
        Alert.alert('Không gọi được', 'Mất kết nối tới máy chủ. Vui lòng thử lại.');
        return;
      }
      dispatch(
        startOutgoingCall({
          callId,
          roomId,
          receiverId: groupMembers[0].userId,
          receiverName: currentRoom?.name || 'Nhóm chat',
          callerId: userId,
          callerName: myDisplayName,
          callerAvatar: myAvatar,
          callType: type,
          isGroup: true,
          groupName: currentRoom?.name || 'Cuộc gọi nhóm',
          participants,
        }),
      );
    }
  };

  // Đánh dấu đã đọc khi mở phòng và mỗi khi có tin mới từ người khác
  const lastIncomingId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].senderId !== userId) return messages[i].id;
    }
    return null;
  }, [messages, userId]);

  useEffect(() => {
    if (lastIncomingId) markRoomRead(roomId);
  }, [roomId, lastIncomingId, markRoomRead]);

  const handleScrollToMessage = useCallback(
    (targetId?: string) => {
      if (!targetId) return;
      const targetIndex = messages.findIndex((m) => m.id === targetId);
      if (targetIndex >= 0) {
        listRef.current?.scrollToIndex({
          index: targetIndex,
          animated: true,
          viewPosition: 0.5,
        });
        setSelectedMsgId(targetId);
      } else {
        Alert.alert('Thông báo', 'Tin nhắn gốc ở xa hơn trong lịch sử trò chuyện.');
      }
    },
    [messages],
  );

  const send = useCallback(
    (content: string, localId?: string) => {
      const text = content.trim();
      if (!text) return;
      const replyData = replyingToMessage
        ? {
          messageId: replyingToMessage.id,
          senderName:
            replyingToMessage.senderId === userId
              ? 'Bạn'
              : (names.get(replyingToMessage.senderId) ?? 'Thành viên'),
          content:
            replyingToMessage.content ||
            (replyingToMessage.type === 'image'
              ? '[Hình ảnh]'
              : replyingToMessage.type === 'video'
                ? '[Video]'
                : replyingToMessage.type === 'file'
                  ? `[Tài liệu] ${replyingToMessage.fileName || ''}`
                  : ''),
        }
        : undefined;
      sendMessage({
        roomId,
        senderId: userId,
        content: text,
        localId: localId ?? newId(),
        replyTo: replyData,
      });
      setReplyingToMessage(null);
    },
    [names, replyingToMessage, roomId, sendMessage, userId],
  );

  const onPressSend = () => {
    if (editingMessage) {
      if (draft.trim()) {
        editMessageMutation({
          roomId,
          messageId: editingMessage.id,
          content: draft.trim(),
        });
      }
      setEditingMessage(null);
      dispatch(clearDraft(roomId));
      return;
    }
    send(draft);
    dispatch(clearDraft(roomId));
  };

  const handlePickEmoji = (emoji: string) => {
    if (!draft.trim()) {
      send(emoji);
    } else {
      dispatch(setDraft({ roomId, text: draft + emoji }));
    }
  };

  // Mở thư viện ảnh & album thiết bị
  const pickFromLibrary = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Quyền truy cập Thư viện', 'Vui lòng cho phép truy cập ảnh trong cài đặt.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        quality: 0.8,
        allowsMultipleSelection: true,
        selectionLimit: MAX_IMAGES_PER_PICK,
      });
      if (res.canceled || res.assets.length === 0) return;
      sendImages(res.assets.slice(0, MAX_IMAGES_PER_PICK).map(toPicked));
    } catch (e) {
      console.warn('[Picker] Error picking from library:', e);
    }
  };

  // Duyệt trực tiếp thư mục tệp máy (Folder / Files)
  const pickFromFolder = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/*', 'video/*'],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) return;
      const picked: PickedImage[] = res.assets.slice(0, MAX_IMAGES_PER_PICK).map((doc) => {
        const isVideo = doc.mimeType?.startsWith('video/') || false;
        return {
          uri: doc.uri,
          type: isVideo ? 'video' : 'image',
          mimeType: doc.mimeType || (isVideo ? 'video/mp4' : 'image/jpeg'),
          width: 800,
          height: 800,
        };
      });
      sendImages(picked);
    } catch (e) {
      console.warn('[Picker] Error picking from folder:', e);
    }
  };

  // Chụp ảnh trực tiếp từ Camera trước (Front Camera)
  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Quyền truy cập Camera', 'Cần cho phép dùng camera trong cài đặt để chụp ảnh.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        cameraType: ImagePicker.CameraType.front, // Mở trực tiếp Camera trước
        quality: 0.8,
        allowsEditing: true,
      });
      if (res.canceled || res.assets.length === 0) return;
      sendImages([toPicked(res.assets[0])]);
    } catch (e) {
      console.warn('[Camera] Error taking photo:', e);
    }
  };

  // Chọn và gửi tài liệu đa định dạng (PDF, Word, Excel, ZIP...)
  const pickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) return;
      const file = res.assets[0];
      await sendDocument({
        uri: file.uri,
        name: file.name,
        size: file.size ?? undefined,
        mimeType: file.mimeType ?? undefined,
      });
    } catch (e) {
      console.warn('[Picker] Error picking document:', e);
    }
  };

  const renderHeader = () => {
    if (!hasMore) return null;
    return (
      <View style={styles.loadEarlierContainer}>
        {isLoadingEarlier ? (
          <View style={styles.loadEarlierLoading}>
            <Spinner size="small" color="$brand" />
            <Text style={styles.loadEarlierText}>Đang tải tin nhắn cũ hơn...</Text>
          </View>
        ) : (
          <View
            style={styles.loadEarlierBtn}
            onPress={handleLoadEarlier}
            hitSlop={8}
          >
            <Ionicons name="time-outline" size={16} color={C.brand} style={{ marginRight: 6 }} />
            <Text style={styles.loadEarlierBtnText}>Tải tin nhắn cũ hơn</Text>
          </View>
        )}
      </View>
    );
  };

  const renderItem = ({ item, index }: { item: Message; index: number }) => {
    // Chỉ tin cậy senderId do server gán. Không suy ra từ nội dung (người dùng có thể gõ tiền tố để giả AI).
    const isHqAi = item.senderId === HQ_AI_BOT_ID;
    const mine = !isHqAi && item.senderId === userId;
    const isImage = item.type === 'image';
    const isVideo = item.type === 'video';
    const isFile = item.type === 'file';
    const isMedia = isImage || isVideo;
    const isBigEmoji = !isMedia && !isFile && isOnlyEmoji(item.content);
    const isSelected = selectedMsgId === item.id;
    const displayContent = isHqAi ? item.content.replace(/^🤖\s*\[HQ AI\]:\s*/, '') : item.content;


    // Tính toán Date Divider giữa các đoạn hội thoại (chuẩn Messenger Ảnh 4)
    const prevMsg = index > 0 ? messages[index - 1] : null;
    const showDateDivider =
      !prevMsg ||
      !dayjs(item.timestamp).isSame(dayjs(prevMsg.timestamp), 'day') ||
      item.timestamp - prevMsg.timestamp > 30 * 60 * 1000;

    const dateLabel = formatChatDivider(item.timestamp);

    return (
      <View key={item.id}>
        {showDateDivider && (
          <View style={styles.dateDividerWrap}>
            <Text style={styles.dateDividerText}>{dateLabel}</Text>
          </View>
        )}
        <AnimatedMessageItem
          style={[
            styles.bubbleRow,
            mine ? styles.rowMine : styles.rowOther,
            isHqAi && styles.bubbleRowAi,
          ]}
        >
          <Pressable
            onPress={() => setSelectedMsgId(isSelected ? null : item.id)}
            onLongPress={() => handleLongPress(item)}
            delayLongPress={250}
            style={{
              ...styles.bubble,
              ...(mine ? styles.bubbleMine : isHqAi ? styles.bubbleAi : styles.bubbleOther),
              ...(isMedia ? styles.bubbleImage : null),
              ...(isBigEmoji ? styles.bubbleBigEmoji : null),
            }}
          >
            {(isHqAi || (!mine && !isDirect)) && (
              <View style={styles.senderRow}>
                {isHqAi ? (
                  <View style={styles.aiBadgeAvatar}>
                    <Ionicons name="sparkles" size={10} color="#fff" />
                  </View>
                ) : (
                  <SenderSmallAvatar
                    userId={item.senderId}
                    name={names.get(item.senderId) ?? 'Người dùng'}
                  />
                )}
                <Text style={{ ...styles.sender, ...(isHqAi ? styles.aiSenderText : null), ...(isMedia || isBigEmoji ? styles.imagePad : null) }}>
                  {isHqAi ? 'HQ AI' : (names.get(item.senderId) ?? 'Người dùng')}
                </Text>
              </View>
            )}

            {/* Huy hiệu tin nhắn chuyển tiếp (Forwarded) */}
            {item.isForwarded && (
              <View style={styles.forwardedBadge}>
                <Ionicons
                  name="arrow-redo"
                  size={12}
                  color={mine ? 'rgba(255,255,255,0.75)' : C.muted}
                  style={{ marginRight: 4 }}
                />
                <Text style={[styles.forwardedText, mine && { color: 'rgba(255,255,255,0.85)' }]}>
                  Được chuyển tiếp
                </Text>
              </View>
            )}

            {/* Trích dẫn tin nhắn đã trả lời (Quote Block) */}
            {item.replyTo && (
              <Pressable
                style={[styles.quoteContainer, mine ? styles.quoteMine : styles.quoteOther]}
                onPress={() => handleScrollToMessage(item.replyTo?.messageId)}
              >
                <View style={[styles.quoteBar, mine ? styles.quoteBarMine : styles.quoteBarOther]} />
                <View style={styles.quoteBody}>
                  <Text style={[styles.quoteAuthor, mine && styles.quoteAuthorMine]} numberOfLines={1}>
                    {item.replyTo.senderName}
                  </Text>
                  <Text style={[styles.quoteText, mine && styles.quoteTextMine]} numberOfLines={2}>
                    {item.replyTo.content}
                  </Text>
                </View>
              </Pressable>
            )}

            {item.isRevoked || item.content === 'Tin nhắn đã được thu hồi' ? (
              <View style={styles.revokedBubbleContent}>
                <Ionicons name="ban-outline" size={14} color={mine ? 'rgba(255,255,255,0.7)' : C.muted} style={{ marginRight: 6 }} />
                <Text style={[styles.revokedText, mine && { color: 'rgba(255,255,255,0.85)' }]}>
                  Tin nhắn đã được thu hồi
                </Text>
              </View>
            ) : isImage ? (
              <ChatImage
                message={item}
                onPress={() => setViewerUri(item.imageUrl ?? item.localUri ?? null)}
              />
            ) : isVideo ? (
              <ChatVideo message={item} />
            ) : (item.content.includes('[Tin nhắn thoại]') || (item.fileUrl && (item.fileUrl.endsWith('.m4a') || item.fileUrl.endsWith('.mp3') || item.fileUrl.endsWith('.wav'))) || (item.imageUrl && (item.imageUrl.endsWith('.m4a') || item.imageUrl.endsWith('.mp3')))) ? (
              <AudioMessagePlayer
                uri={item.fileUrl || item.imageUrl || item.localUri || ''}
                durationMs={item.videoDurationMs}
                isMine={mine}
              />
            ) : isFile ? (
              <Pressable
                style={styles.fileCard}
                onPress={() => item.fileUrl && /^https:\/\//i.test(item.fileUrl) && Linking.openURL(item.fileUrl)}
              >
                <View style={[styles.fileIconWrap, { backgroundColor: getFileColor(item.fileName) }]}>
                  <Ionicons name={getFileIcon(item.fileName)} size={22} color="#fff" />
                </View>
                <View style={styles.fileInfoWrap}>
                  <Text style={[styles.fileNameText, mine && { color: '#fff' }]} numberOfLines={1}>
                    {item.fileName || item.content.replace('[Tài liệu] ', '') || 'Tệp tin'}
                  </Text>
                  <Text style={[styles.fileSizeText, mine && { color: 'rgba(255,255,255,0.75)' }]}>
                    {formatFileSize(item.fileSize)}
                  </Text>
                </View>
                <Ionicons name="arrow-down-circle" size={24} color={mine ? '#fff' : C.brand} />
              </Pressable>
            ) : item.type === 'poll' && item.pollId ? (
              <PollCard pollId={item.pollId} currentUserId={userId} mine={mine} />
            ) : isBigEmoji ? (
              <Text style={styles.textBigEmoji}>{item.content}</Text>
            ) : item.content.startsWith('📞') || item.content.startsWith('📹') || item.content.startsWith('❌') || item.content.startsWith('🚫') ? (
              <View style={styles.callBubbleContent}>
                <View style={[styles.callIconBadge, (item.content.startsWith('❌') || item.content.startsWith('🚫')) && styles.callIconMissed]}>
                  <Ionicons
                    name={item.content.includes('video') ? 'videocam' : 'call'}
                    size={18}
                    color="#fff"
                  />
                </View>
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={[styles.callTitleText, mine && { color: '#fff' }]}>
                    {item.content.includes('video') ? 'Cuộc gọi video' : 'Cuộc gọi thoại'}
                  </Text>
                  <Text style={[styles.callSubText, mine && { color: 'rgba(255,255,255,0.85)' }]}>
                    {item.content}
                  </Text>
                </View>
                {isDirect && (
                  <Pressable
                    style={[styles.callBackBtn, mine && { backgroundColor: 'rgba(255,255,255,0.25)' }]}
                    onPress={() => handleStartCall(item.content.includes('video') ? 'video' : 'audio')}
                    hitSlop={6}
                  >
                    <Text style={[styles.callBackBtnText, mine && { color: '#fff' }]}>Gọi lại</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <View>
                {isHqAi ? (
                  <FormattedAiContent text={displayContent} textColor={C.ink} />
                ) : (
                  <Text style={mine ? styles.textMine : styles.textOther}>
                    {displayContent.split(/(@[^\s@]+)/g).map((part, i) => {
                      if (part.startsWith('@')) {
                        return (
                          <Text
                            key={i}
                            style={{
                              fontWeight: '700',
                              color: mine ? '#FFE082' : C.brand,
                            }}
                          >
                            {part}
                          </Text>
                        );
                      }
                      return part;
                    })}
                  </Text>
                )}

                {/* Bản dịch AI (nếu đã yêu cầu dịch) */}
                {translations[item.id] && (
                  <View style={[styles.translationCard, mine ? styles.translationCardMine : styles.translationCardOther]}>
                    <View style={styles.translationHeader}>
                      <Ionicons name="language" size={13} color={mine ? 'rgba(255,255,255,0.9)' : C.brand} />
                      <Text style={[styles.translationLabel, mine && { color: 'rgba(255,255,255,0.9)' }]}>
                        Bản dịch AI (Tiếng Việt):
                      </Text>
                      <Pressable
                        hitSlop={8}
                        onPress={() => {
                          setTranslations((prev) => {
                            const copy = { ...prev };
                            delete copy[item.id];
                            return copy;
                          });
                        }}
                      >
                        <Ionicons name="close" size={14} color={mine ? 'rgba(255,255,255,0.7)' : C.muted} />
                      </Pressable>
                    </View>
                    <Text style={[styles.translationBody, mine && { color: '#fff' }]}>
                      {translations[item.id]}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {isSelected && (
              <Text
                style={{
                  ...styles.meta,
                  ...(mine ? styles.metaMine : styles.metaOther),
                  ...(isMedia || isBigEmoji ? styles.imagePad : null),
                  ...(isBigEmoji ? styles.metaBigEmoji : null),
                }}
              >
                {dayjs(item.timestamp).format('HH:mm · DD/MM/YYYY')}
                {item.isEdited ? ' · (đã sửa)' : ''}
              </Text>
            )}
            {!isSelected && item.isEdited && (
              <Text
                style={{
                  ...styles.meta,
                  ...(mine ? styles.metaMine : styles.metaOther),
                  fontSize: 10,
                  fontStyle: 'italic',
                  marginTop: 2,
                }}
              >
                (đã sửa)
              </Text>
            )}
            {item.isStarred && (
              <View style={[styles.starBadge, mine ? styles.starBadgeMine : styles.starBadgeOther]}>
                <Ionicons name="star" size={11} color="#F59E0B" />
              </View>
            )}
            {mine && item.status === 'sending' && (
              <Text style={styles.sendingMeta}>Đang gửi…</Text>
            )}
            {item.reactions && Object.keys(item.reactions).length > 0 ? (
              <View style={[styles.reactionBadgeList, mine ? styles.reactionBadgeMine : styles.reactionBadgeOther]}>
                {Object.entries(item.reactions).map(([emoji, users]) =>
                  users.length > 0 ? (
                    <Pressable
                      key={emoji}
                      style={[
                        styles.reactionMiniPill,
                        users.includes(userId) && styles.reactionMiniPillActive,
                      ]}
                      onPress={() => handleSelectReaction(emoji)}
                    >
                      <Text style={styles.reactionMiniText}>
                        {emoji} {users.length}
                      </Text>
                    </Pressable>
                  ) : null
                )}
              </View>
            ) : reactions[item.id] ? (
              <View style={[styles.reactionBadge, mine ? styles.reactionBadgeMine : styles.reactionBadgeOther]}>
                <Text style={styles.reactionBadgeText}>{reactions[item.id]}</Text>
              </View>
            ) : null}
          </Pressable>
          {mine && item.status === 'failed' && (
            <View
              onPress={() => (isMedia ? retryImage(item) : send(item.content, item.id))}
              hitSlop={8}
            >
              <Text style={styles.failed}>Gửi lỗi · Thử lại</Text>
            </View>
          )}
        </AnimatedMessageItem>
      </View>
    );
  };

  if (isLoading) {
    return (
      <View style={styles.center}>
        <Spinner />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      {/* Thanh thông báo tin nhắn đã ghim (Pinned Message Banner) */}
      {currentRoom?.pinnedMessage && (
        <View style={styles.pinnedBanner}>
          <View style={styles.pinnedIconWrap}>
            <Ionicons name="pin" size={16} color={C.brand} />
          </View>
          <Pressable
            style={styles.pinnedContentWrap}
            onPress={() => {
              if (currentRoom?.pinnedMessage?.id) {
                setSelectedMsgId(currentRoom.pinnedMessage.id);
                const idx = messages.findIndex((m) => m.id === currentRoom.pinnedMessage!.id);
                if (idx >= 0) {
                  listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
                }
              }
            }}
          >
            <Text style={styles.pinnedTitle} numberOfLines={1}>
              Tin nhắn đã ghim {currentRoom.pinnedMessage.senderName ? `· ${currentRoom.pinnedMessage.senderName}` : ''}
            </Text>
            <Text style={styles.pinnedText} numberOfLines={1}>
              {currentRoom.pinnedMessage.content}
            </Text>
          </Pressable>
          <Pressable
            style={styles.pinnedCloseBtn}
            hitSlop={8}
            onPress={async () => {
              try {
                await unpinMessage({ roomId }).unwrap();
              } catch { }
            }}
          >
            <Ionicons name="close" size={18} color={C.muted} />
          </Pressable>
        </View>
      )}

      <FlatList
        ref={listRef}
        keyboardShouldPersistTaps="handled"
        data={messages}
        onContentSizeChange={handleContentSizeChange}
        onScrollBeginDrag={handleScrollBeginDrag}
        initialNumToRender={30}
        keyExtractor={(m) => m.id}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        ListHeaderComponent={renderHeader}
        refreshing={isLoadingEarlier}
        onRefresh={hasMore ? handleLoadEarlier : undefined}
        ListEmptyComponent={
          <Text style={styles.empty}>Chưa có tin nhắn. Hãy gửi tin đầu tiên.</Text>
        }
      />
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}

      {/* Thanh chọn emoji nhanh kiểu Facebook Messenger */}
      {showEmojiPicker && (
        <View style={styles.emojiPickerBar}>
          {QUICK_EMOJIS.map((emoji) => (
            <View
              key={emoji}
              onPress={() => handlePickEmoji(emoji)}
              style={styles.emojiItem}
              hitSlop={4}
            >
              <Text style={styles.emojiText}>{emoji}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Banner / Danh sách gợi ý Tag tên (@Mention Suggestions) */}
      {mentionCandidates.length > 0 && (
        <View style={styles.mentionPopupWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.mentionListContent}
          >
            {mentionCandidates.map((c) => (
              <Pressable
                key={c.id}
                style={styles.mentionChip}
                onPress={() => handleSelectMention(c.name)}
              >
                <View style={[styles.mentionChipAvatar, c.isAi && styles.mentionChipAi]}>
                  {c.isAi ? (
                    <Ionicons name="sparkles" size={12} color="#fff" />
                  ) : (
                    <Text style={styles.mentionChipAvatarText}>{c.name.charAt(0).toUpperCase()}</Text>
                  )}
                </View>
                <Text style={styles.mentionChipName}>
                  @{c.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Banner Chỉnh sửa tin nhắn (Edit Message Preview) */}
      {editingMessage && (
        <View style={styles.editBanner}>
          <View style={styles.editBannerBar} />
          <View style={styles.editBannerContent}>
            <Text style={styles.editBannerTitle}>Đang chỉnh sửa tin nhắn</Text>
            <Text style={styles.editBannerText} numberOfLines={1}>
              {editingMessage.content}
            </Text>
          </View>
          <Pressable
            style={styles.replyBannerCloseBtn}
            onPress={handleCancelEdit}
            hitSlop={8}
          >
            <Ionicons name="close" size={18} color={C.muted} />
          </Pressable>
        </View>
      )}

      {/* Banner Trả lời tin nhắn (Reply Preview) */}
      {replyingToMessage && (
        <View style={styles.replyBanner}>
          <View style={styles.replyBannerBar} />
          <View style={styles.replyBannerContent}>
            <Text style={styles.replyBannerAuthor} numberOfLines={1}>
              Đang trả lời {replyingToMessage.senderId === userId ? 'chính bạn' : (names.get(replyingToMessage.senderId) ?? 'Thành viên')}
            </Text>
            <Text style={styles.replyBannerText} numberOfLines={1}>
              {replyingToMessage.content ||
                (replyingToMessage.type === 'image'
                  ? '[Hình ảnh]'
                  : replyingToMessage.type === 'video'
                    ? '[Video]'
                    : replyingToMessage.type === 'file'
                      ? `[Tài liệu] ${replyingToMessage.fileName || ''}`
                      : '[Tin nhắn]')}
            </Text>
          </View>
          <Pressable
            style={styles.replyBannerCloseBtn}
            onPress={() => setReplyingToMessage(null)}
            hitSlop={8}
          >
            <Ionicons name="close" size={18} color={C.muted} />
          </Pressable>
        </View>
      )}

      {isRecording ? (
        <View style={[styles.inputBar, styles.recordingBar, { paddingBottom: inputBottomPadding }]}>
          <Pressable onPress={cancelRecording} hitSlop={8} style={styles.recordCancelBtn}>
            <Ionicons name="trash" size={20} color={C.danger} />
            <Text style={{ color: C.danger, marginLeft: 6, fontWeight: '600', fontSize: 13 }}>Hủy</Text>
          </Pressable>

          <View style={styles.recordTimerWrap}>
            <View style={styles.recordRedDot} />
            <Text style={styles.recordTimerText}>
              Đang ghi âm {Math.floor(recordingSeconds / 60)}:{(recordingSeconds % 60) < 10 ? '0' : ''}{recordingSeconds % 60}
            </Text>
          </View>

          <Pressable onPress={stopAndSendRecording} hitSlop={8} style={styles.recordSendBtn}>
            <Ionicons name="send" size={17} color="#fff" />
          </Pressable>
        </View>
      ) : (
        <View style={[styles.inputBar, { paddingBottom: inputBottomPadding }]}>
          {/* Nút chuyển đổi '>' hoặc hàng nút tính năng: tự động thu gọn khi có chữ để ô nhập rộng nhất */}
          {isCollapsed ? (
            <View onPress={toggleActions} hitSlop={8} style={styles.chevronButton}>
              <Ionicons name="chevron-forward" size={24} color={C.brand} />
            </View>
          ) : (
            <View style={styles.actionButtonsRow}>
              <Pressable
                onPress={() => setShowMediaModal(true)}
                hitSlop={6}
                style={styles.iconButton}
              >
                <Ionicons name="add-circle" size={26} color={C.brand} />
              </Pressable>
              <Pressable onPress={takePhoto} hitSlop={6} style={styles.iconButton}>
                <Ionicons name="camera" size={24} color={C.brand} />
              </Pressable>
              <Pressable onPress={startRecording} hitSlop={6} style={styles.iconButton}>
                <Ionicons name="mic" size={24} color={C.brand} />
              </Pressable>
              <Pressable
                onPress={() => setShowAiToolModal(true)}
                hitSlop={6}
                style={styles.iconButton}
              >
                <Ionicons name="sparkles" size={23} color={C.brand} />
              </Pressable>
              {draft.trim().length > 0 && (
                <Pressable onPress={toggleActions} hitSlop={8} style={styles.iconButton}>
                  <Ionicons name="chevron-back" size={22} color={C.muted} />
                </Pressable>
              )}
            </View>
          )}

          {/* Khung chứa ô nhập văn bản và nút emoji */}
          <View style={styles.inputWrapper}>
            <TextInput
              style={styles.input}
              placeholder="Nhập tin nhắn..."
              placeholderTextColor={C.muted}
              keyboardAppearance={isDark ? 'dark' : 'light'}
              value={draft}
              onChangeText={handleTextChange}
              multiline
            />
            <View
              onPress={() => setShowEmojiPicker((prev) => !prev)}
              hitSlop={6}
              style={styles.innerEmojiButton}
            >
              <Ionicons
                name={showEmojiPicker ? 'happy' : 'happy-outline'}
                size={22}
                color={C.brand}
              />
            </View>
          </View>

          {draft.trim() ? (
            <ScalePressable style={styles.sendButton} onPress={onPressSend}>
              <Ionicons name="send" size={18} color="#fff" />
            </ScalePressable>
          ) : (
            <ScalePressable
              style={styles.likeButton}
              onPress={() => send('👍')}
              hitSlop={6}
            >
              <Ionicons name="thumbs-up" size={24} color={C.brand} />
            </ScalePressable>
          )}
        </View>
      )}
      <ImageViewer uri={viewerUri} onClose={() => setViewerUri(null)} />
      <AiSummarizeModal
        visible={showAiModal}
        onClose={() => setShowAiModal(false)}
        isLoading={isSummarizing}
        roomName={headerTitle}
        summary={summaryData.summary}
        totalMessages={summaryData.totalMessages}
      />
      <MediaPickerModal
        visible={showMediaModal}
        onClose={() => setShowMediaModal(false)}
        onPickGallery={pickFromLibrary}
        onPickFolder={pickFromFolder}
        onPickDocument={pickDocument}
        onPickPoll={() => setShowCreatePollModal(true)}
        onTakePhoto={takePhoto}
      />
      <SemanticSearchModal
        visible={showSearchModal}
        roomId={roomId}
        roomName={headerTitle}
        onClose={() => setShowSearchModal(false)}
      />

      {/* HQ AI Action Modal */}
      <Modal
        visible={showAiToolModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAiToolModal(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setShowAiToolModal(false)}>
          <Pressable style={styles.aiToolCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.aiToolHeader}>
              <View style={styles.aiToolTitleRow}>
                <Ionicons name="sparkles" size={18} color={C.brand} style={{ marginRight: 6 }} />
                <Text style={styles.aiToolTitle}>Công cụ HQ AI</Text>
              </View>
              <Pressable onPress={() => setShowAiToolModal(false)} hitSlop={8}>
                <Ionicons name="close" size={20} color={C.muted} />
              </Pressable>
            </View>

            <Pressable
              style={styles.aiToolRow}
              onPress={() => {
                setShowAiToolModal(false);
                handleOpenAiSummarize();
              }}
            >
              <View style={[styles.aiToolIconWrap, { backgroundColor: C.brandSoft }]}>
                <Ionicons name="document-text-outline" size={20} color={C.brand} />
              </View>
              <View style={styles.aiToolRowText}>
                <Text style={styles.aiToolRowTitle}>Tóm tắt cuộc trò chuyện này</Text>
                <Text style={styles.aiToolRowDesc}>Tự động tổng hợp nội dung và việc cần làm</Text>
              </View>
            </Pressable>

            <View style={styles.aiToolDivider} />

            <View style={styles.aiRewriteSection}>
              <Text style={styles.aiSectionLabel}>Viết lại tin nhắn nháp (Smart Rewrite):</Text>
              {draft.trim() ? (
                <View style={styles.tonePillsRow}>
                  <Pressable
                    style={styles.tonePill}
                    onPress={() => handleRewriteDraft('formal')}
                    disabled={isRewriting}
                  >
                    <Text style={styles.tonePillText}>🎩 Trang trọng</Text>
                  </Pressable>
                  <Pressable
                    style={styles.tonePill}
                    onPress={() => handleRewriteDraft('friendly')}
                    disabled={isRewriting}
                  >
                    <Text style={styles.tonePillText}>😊 Thân thiện</Text>
                  </Pressable>
                  <Pressable
                    style={styles.tonePill}
                    onPress={() => handleRewriteDraft('short')}
                    disabled={isRewriting}
                  >
                    <Text style={styles.tonePillText}>⚡ Ngắn gọn</Text>
                  </Pressable>
                  <Pressable
                    style={styles.tonePill}
                    onPress={() => handleRewriteDraft('english')}
                    disabled={isRewriting}
                  >
                    <Text style={styles.tonePillText}>🌐 Tiếng Anh</Text>
                  </Pressable>
                </View>
              ) : (
                <Text style={styles.aiHintText}>
                  Hãy nhập nội dung vào ô chat trước để HQ AI hỗ trợ viết lại nhé!
                </Text>
              )}
              {isRewriting && (
                <View style={styles.rewritingLoading}>
                  <ActivityIndicator size="small" color={C.brand} />
                  <Text style={styles.rewritingText}>HQ AI đang viết lại câu chữ...</Text>
                </View>
              )}
            </View>

            <View style={styles.aiToolDivider} />

            <Pressable
              style={styles.aiToolRow}
              onPress={() => {
                setShowAiToolModal(false);
                dispatch(setDraft({ roomId, text: '@HQ AI ' }));
              }}
            >
              <View style={[styles.aiToolIconWrap, { backgroundColor: C.brandSoft }]}>
                <Ionicons name="chatbubbles-outline" size={20} color={C.brand} />
              </View>
              <View style={styles.aiToolRowText}>
                <Text style={styles.aiToolRowTitle}>Hỏi @HQ AI trong phòng</Text>
                <Text style={styles.aiToolRowDesc}>Hỏi đáp kiến thức, chia tiền hoặc gợi ý cho cả phòng xem</Text>
              </View>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal Thả Reaction & Sao Chép Tin Nhắn */}
      <Modal
        visible={showActionModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowActionModal(false)}
      >
        <Pressable style={styles.reactionModalOverlay} onPress={() => setShowActionModal(false)}>
          <View style={styles.reactionCard}>
            {/* Thanh biểu cảm Reaction */}
            <View style={styles.reactionBar}>
              {['❤️', '👍', '😂', '😮', '😢'].map((emoji) => (
                <Pressable
                  key={emoji}
                  style={styles.reactionEmojiBtn}
                  onPress={() => handleSelectReaction(emoji)}
                >
                  <Text style={styles.reactionEmojiText}>{emoji}</Text>
                </Pressable>
              ))}
            </View>

            {/* Menu hành động */}
            <View style={styles.actionMenuDivider} />
            <Pressable
              style={styles.actionMenuItem}
              onPress={() => {
                if (reactionTargetMsg) {
                  setReplyingToMessage(reactionTargetMsg);
                  setShowActionModal(false);
                  setReactionTargetMsg(null);
                }
              }}
            >
              <Ionicons name="arrow-undo-outline" size={18} color={C.brand} />
              <Text style={[styles.actionMenuItemText, { color: C.brand, fontWeight: '600' }]}>
                Trả lời tin nhắn
              </Text>
            </Pressable>

            {/* Chỉnh sửa tin nhắn (cho phép trong 30 phút với tin văn bản) */}
            {reactionTargetMsg?.senderId === userId &&
              Date.now() - (reactionTargetMsg?.timestamp || 0) <= 30 * 60 * 1000 &&
              !reactionTargetMsg?.isRevoked &&
              (!reactionTargetMsg?.type || reactionTargetMsg?.type === 'text') &&
              reactionTargetMsg?.content !== 'Tin nhắn đã được thu hồi' && (
                <Pressable
                  style={styles.actionMenuItem}
                  onPress={() => {
                    if (reactionTargetMsg) {
                      handleStartEdit(reactionTargetMsg);
                    }
                  }}
                >
                  <Ionicons name="pencil-outline" size={18} color={C.brand} />
                  <Text style={[styles.actionMenuItemText, { color: C.brand, fontWeight: '600' }]}>
                    Chỉnh sửa tin nhắn
                  </Text>
                </Pressable>
              )}

            {/* Dịch tin nhắn bằng AI */}
            {!reactionTargetMsg?.isRevoked &&
              (!reactionTargetMsg?.type || reactionTargetMsg?.type === 'text') &&
              !!reactionTargetMsg?.content &&
              reactionTargetMsg?.content !== 'Tin nhắn đã được thu hồi' && (
                <Pressable
                  style={styles.actionMenuItem}
                  onPress={() => {
                    if (reactionTargetMsg) {
                      handleTranslateMessage(reactionTargetMsg);
                    }
                  }}
                  disabled={translatingMsgId === reactionTargetMsg?.id}
                >
                  {translatingMsgId === reactionTargetMsg?.id ? (
                    <ActivityIndicator size="small" color="#8B5CF6" />
                  ) : (
                    <Ionicons name="language-outline" size={18} color="#8B5CF6" />
                  )}
                  <Text style={[styles.actionMenuItemText, { color: '#8B5CF6', fontWeight: '600' }]}>
                    Dịch tin nhắn bằng AI 🌐
                  </Text>
                </Pressable>
              )}

            {/* Chuyển tiếp tin nhắn */}
            <Pressable style={styles.actionMenuItem} onPress={handleStartForward}>
              <Ionicons name="arrow-redo-outline" size={18} color={C.brand} />
              <Text style={[styles.actionMenuItemText, { color: C.brand, fontWeight: '600' }]}>
                Chuyển tiếp tin nhắn
              </Text>
            </Pressable>

            {/* Lưu / Bỏ lưu tin nhắn ⭐ */}
            <Pressable style={styles.actionMenuItem} onPress={handleToggleStar}>
              <Ionicons
                name={reactionTargetMsg?.isStarred ? 'star' : 'star-outline'}
                size={18}
                color="#F59E0B"
              />
              <Text style={styles.actionMenuItemText}>
                {reactionTargetMsg?.isStarred ? 'Bỏ lưu tin nhắn' : 'Lưu tin nhắn ⭐'}
              </Text>
            </Pressable>

            <Pressable style={styles.actionMenuItem} onPress={handleCopyContent}>
              <Ionicons name="copy-outline" size={18} color={C.ink} />
              <Text style={styles.actionMenuItemText}>
                Sao chép văn bản
              </Text>
            </Pressable>

            {/* Ghim / Bỏ ghim tin nhắn */}
            <Pressable style={styles.actionMenuItem} onPress={handleTogglePinMessage}>
              <Ionicons
                name={currentRoom?.pinnedMessage?.id === reactionTargetMsg?.id ? 'pin-outline' : 'pin'}
                size={18}
                color={C.ink}
              />
              <Text style={styles.actionMenuItemText}>
                {currentRoom?.pinnedMessage?.id === reactionTargetMsg?.id ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn'}
              </Text>
            </Pressable>

            {/* Thu hồi tin nhắn 2 phía */}
            {reactionTargetMsg?.senderId === userId &&
              Date.now() - (reactionTargetMsg?.timestamp || 0) <= 30 * 60 * 1000 &&
              !reactionTargetMsg?.isRevoked &&
              reactionTargetMsg?.content !== 'Tin nhắn đã được thu hồi' && (
                <Pressable style={styles.actionMenuItem} onPress={handleRevokeMessage}>
                  <Ionicons name="arrow-undo-outline" size={18} color="#EF4444" />
                  <Text style={[styles.actionMenuItemText, { color: '#EF4444' }]}>
                    Thu hồi tin nhắn (2 phía)
                  </Text>
                </Pressable>
              )}
          </View>
        </Pressable>
      </Modal>

      {/* Modal Chuyển tiếp tin nhắn */}
      <ForwardMessageModal
        visible={showForwardModal}
        currentRoomId={roomId}
        message={forwardTargetMsg}
        onClose={() => {
          setShowForwardModal(false);
          setForwardTargetMsg(null);
        }}
        onForward={handleForwardToRoom}
      />

      {/* Modal Danh sách tin nhắn đã lưu ⭐ */}
      <SavedMessagesModal
        visible={showSavedModal}
        onClose={() => setShowSavedModal(false)}
        onSelectMessage={(messageId: string, msgRoomId: string) => {
          if (msgRoomId === roomId) {
            setSelectedMsgId(messageId);
            const idx = messages.findIndex((m) => m.id === messageId);
            if (idx >= 0) {
              listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
            }
          } else {
            router.push({ pathname: '/(app)/chat/[roomId]', params: { roomId: msgRoomId } });
          }
        }}
      />

      {/* Modal Tạo cuộc bình chọn */}
      <CreatePollModal
        visible={showCreatePollModal}
        roomId={roomId}
        onClose={() => setShowCreatePollModal(false)}
      />
    </KeyboardAvoidingView>
  );
}

