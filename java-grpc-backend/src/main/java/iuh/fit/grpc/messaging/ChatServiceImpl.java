package iuh.fit.grpc.messaging;

import com.mongodb.ErrorCategory;
import com.mongodb.MongoWriteException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.IndexOptions;
import com.mongodb.client.model.Indexes;
import com.mongodb.client.model.Sorts;
import io.grpc.Status;
import io.grpc.stub.StreamObserver;
import iuh.fit.grpc.chat.*;
import iuh.fit.grpc.config.MongoConfig;
import iuh.fit.grpc.messaging.friend.FriendService;
import iuh.fit.grpc.messaging.message.MessageActions;
import iuh.fit.grpc.messaging.realtime.RealtimeHub;
import iuh.fit.grpc.messaging.room.RoomService;
import iuh.fit.grpc.messaging.room.RoomSupport;
import iuh.fit.grpc.user.UserSearchService;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import static iuh.fit.grpc.common.Rpc.respond;

public class ChatServiceImpl extends ChatServiceGrpc.ChatServiceImplBase {
    private static final Logger log = LoggerFactory.getLogger(ChatServiceImpl.class);

    // Quy tắc nghiệp vụ — chỉnh ở đây nếu muốn đổi
    private static final int MAX_MEDIA_URL = 500;

    private final MongoDatabase database = MongoConfig.getDatabase();
    private final MongoCollection<Document> messageCollection = database.getCollection("messages");
    private final MongoCollection<Document> roomCollection = database.getCollection("rooms");


    // Thu hồi, sửa, cảm xúc, bình chọn, ghim, đánh dấu sao: logic nằm ở MessageActions
    // Hạ tầng dùng chung: realtime stream và các hàm đọc phòng. Các service tách ra sau này nhận lại hai đối tượng này.
    private final RealtimeHub hub = new RealtimeHub(database);
    private final RoomSupport support = new RoomSupport(database);
    private final FriendService friends = new FriendService(database, hub);
    private final RoomService rooms = new RoomService(database, hub, support);
    private final UserSearchService userSearch = new UserSearchService(database);

    private final MessageActions actions =
            new MessageActions(database, hub::broadcastToRoom, support::updateLastMessage);

    public ChatServiceImpl() {
        Thread t = new Thread(this::ensureIndexes, "mongo-index-init");
        t.setDaemon(true);
        t.start();
    }

    private void ensureIndexes() {
        try {
            messageCollection.createIndex(Indexes.compoundIndex(
                    Indexes.ascending("room_id"),
                    Indexes.descending("timestamp")));
            roomCollection.createIndex(Indexes.compoundIndex(
                    Indexes.ascending("member_ids"),
                    Indexes.descending("updated_at")));
            roomCollection.createIndex(Indexes.ascending("direct_key"),
                    new IndexOptions().unique(true).sparse(true));
            friends.ensureIndexes();
            log.info("Đã tạo xong index MongoDB");
        } catch (Exception e) {
            log.error("Không tạo được index (sẽ không retry): {}", e.getMessage());
        }
    }

    // ------------------------------------------------------------------ Tin nhắn

    @Override
    public void sendMessage(ChatMessage request, StreamObserver<ChatResponse> out) {
        MessageType type = request.getType();
        if (type != MessageType.MESSAGE_TYPE_TEXT && type != MessageType.MESSAGE_TYPE_IMAGE && type != MessageType.MESSAGE_TYPE_VIDEO) {
            out.onError(Status.INVALID_ARGUMENT
                    .withDescription("Loại tin nhắn chưa được hỗ trợ").asRuntimeException());
            return;
        }
        boolean isMedia = type == MessageType.MESSAGE_TYPE_IMAGE || type == MessageType.MESSAGE_TYPE_VIDEO;

        if (request.getMessageId().isBlank() || request.getRoomId().isBlank()
                || request.getSenderId().isBlank()) {
            out.onError(Status.INVALID_ARGUMENT
                    .withDescription("Thiếu message_id, room_id hoặc sender_id")
                    .asRuntimeException());
            return;
        }
        if (isMedia) {
            String url = request.getMediaUrl();
            if (url.isBlank() || url.length() > MAX_MEDIA_URL || !url.startsWith("https://")) {
                out.onError(Status.INVALID_ARGUMENT
                        .withDescription("media_url không hợp lệ").asRuntimeException());
                return;
            }
        } else if (request.getContent().isBlank()) {
            out.onError(Status.INVALID_ARGUMENT
                    .withDescription("Thiếu content").asRuntimeException());
            return;
        }

        try {
            Status denied = support.checkMembership(request.getRoomId(), request.getSenderId());
            if (denied != null) {
                out.onError(denied.asRuntimeException());
                return;
            }
        } catch (Exception e) {
            log.error("Kiểm tra thành viên phòng {} thất bại", request.getRoomId(), e);
            out.onError(Status.INTERNAL.withDescription("Không gửi được tin nhắn").asRuntimeException());
            return;
        }

        long savedTimestamp = request.getTimestamp();
        boolean inserted = false;
        try {
            String typeStr = type == MessageType.MESSAGE_TYPE_IMAGE ? "IMAGE"
                    : type == MessageType.MESSAGE_TYPE_VIDEO ? "VIDEO" : "TEXT";
            Document message = new Document()
                    .append("_id", request.getMessageId())
                    .append("room_id", request.getRoomId())
                    .append("sender_id", request.getSenderId())
                    .append("content", request.getContent())
                    .append("timestamp", request.getTimestamp())
                    .append("type", typeStr);
            if (isMedia) {
                message.append("media_url", request.getMediaUrl())
                        .append("media_width", request.getMediaWidth())
                        .append("media_height", request.getMediaHeight());
                if (request.getMediaDurationMs() > 0) {
                    message.append("media_duration_ms", request.getMediaDurationMs());
                }
            }
            if (!request.getReplyTo().isBlank()) message.append("reply_to", request.getReplyTo());
            if (!request.getFileName().isBlank()) message.append("file_name", request.getFileName());
            if (request.getFileSize() > 0) message.append("file_size", request.getFileSize());
            if (!request.getPollId().isBlank()) message.append("poll_id", request.getPollId());
            if (request.getIsForwarded()) message.append("is_forwarded", true);
            messageCollection.insertOne(message);
            inserted = true;
        } catch (MongoWriteException e) {
            if (e.getError().getCategory() != ErrorCategory.DUPLICATE_KEY) {
                log.error("Lưu tin nhắn {} thất bại", request.getMessageId(), e);
                out.onError(Status.INTERNAL.withDescription("Không lưu được tin nhắn").asRuntimeException());
                return;
            }
            try {
                Document existing = messageCollection
                        .find(Filters.eq("_id", request.getMessageId())).first();
                if (existing != null && existing.getLong("timestamp") != null) {
                    savedTimestamp = existing.getLong("timestamp");
                }
            } catch (Exception ex) {
                log.warn("Không đọc lại được tin {} sau khi trùng", request.getMessageId(), ex);
            }
        } catch (Exception e) {
            log.error("Lưu tin nhắn {} thất bại", request.getMessageId(), e);
            out.onError(Status.INTERNAL.withDescription("Không lưu được tin nhắn").asRuntimeException());
            return;
        }

        if (inserted) {
            support.updateLastMessage(request);
            ChatEvent event = ChatEvent.newBuilder()
                    .setEventType(EventType.EVENT_NEW_MESSAGE)
                    .setMessage(request)
                    .setTimestamp(savedTimestamp)
                    .build();
            hub.broadcastToRoom(request.getRoomId(), event);
        }

        out.onNext(ChatResponse.newBuilder()
                .setMessageId(request.getMessageId())
                .setIsSuccess(true)
                .setStatusMessage("Đã lưu tin nhắn")
                .setTimestamp(savedTimestamp)
                .build());
        out.onCompleted();
    }

    @Override
    public void getMessageHistory(HistoryRequest request, StreamObserver<HistoryResponse> responseObserver) {
        if (request.getRoomId().isBlank() || request.getUserId().isBlank()) {
            responseObserver.onError(Status.INVALID_ARGUMENT
                    .withDescription("Thiếu room_id hoặc user_id").asRuntimeException());
            return;
        }

        try {
            Status denied = support.checkMembership(request.getRoomId(), request.getUserId());
            if (denied != null) {
                responseObserver.onError(denied.asRuntimeException());
                return;
            }

            int limit = request.getLimit() <= 0 ? 50 : Math.min(request.getLimit(), 100);

            Bson filter = Filters.eq("room_id", request.getRoomId());
            if (request.getBeforeTimestamp() > 0) {
                filter = Filters.and(filter, Filters.lt("timestamp", request.getBeforeTimestamp()));
            }

            List<Document> docs = messageCollection.find(filter)
                    .sort(Sorts.descending("timestamp"))
                    .limit(limit + 1)
                    .into(new ArrayList<>());

            boolean hasMore = docs.size() > limit;
            if (hasMore) docs = docs.subList(0, limit);

            HistoryResponse.Builder builder = HistoryResponse.newBuilder().setHasMore(hasMore);
            for (Document d : docs) {
                ChatMessage.Builder mb = ChatMessage.newBuilder()
                        .setMessageId(d.getString("_id"))
                        .setRoomId(d.getString("room_id"))
                        .setSenderId(d.getString("sender_id"))
                        .setContent(Objects.toString(d.getString("content"), ""))
                        .setTimestamp(d.getLong("timestamp"));
                // Tin cũ không có trường "type" nên mặc định là text
                if ("IMAGE".equals(d.getString("type"))) {
                    mb.setType(MessageType.MESSAGE_TYPE_IMAGE)
                            .setMediaUrl(Objects.toString(d.getString("media_url"), ""))
                            .setMediaWidth(d.getInteger("media_width", 0))
                            .setMediaHeight(d.getInteger("media_height", 0));
                } else if ("VIDEO".equals(d.getString("type"))) {
                    mb.setType(MessageType.MESSAGE_TYPE_VIDEO)
                            .setMediaUrl(Objects.toString(d.getString("media_url"), ""))
                            .setMediaWidth(d.getInteger("media_width", 0))
                            .setMediaHeight(d.getInteger("media_height", 0))
                            .setMediaDurationMs(d.getLong("media_duration_ms") != null ? d.getLong("media_duration_ms") : 0);
                }
                Object replyObj = d.get("reply_to");
                if (replyObj instanceof String replyStr && !replyStr.isEmpty()) {
                    mb.setReplyTo(replyStr);
                } else if (replyObj instanceof Document replyDoc) {
                    mb.setReplyTo(replyDoc.toJson());
                }
                if (d.containsKey("file_name") && d.getString("file_name") != null) mb.setFileName(d.getString("file_name"));
                if (d.containsKey("file_size") && d.get("file_size") instanceof Number n) mb.setFileSize(n.longValue());
                if (d.containsKey("poll_id") && d.getString("poll_id") != null) mb.setPollId(d.getString("poll_id"));
                if (d.containsKey("is_forwarded") && Boolean.TRUE.equals(d.getBoolean("is_forwarded"))) mb.setIsForwarded(true);
                if (d.containsKey("is_edited") && Boolean.TRUE.equals(d.getBoolean("is_edited"))) mb.setIsEdited(true);
                if (d.containsKey("edited_at") && d.get("edited_at") instanceof Number n) mb.setEditedAt(n.longValue());
                builder.addMessages(mb);
            }

            responseObserver.onNext(builder.build());
            responseObserver.onCompleted();
        } catch (Exception e) {
            log.error("Truy vấn lịch sử phòng {} thất bại", request.getRoomId(), e);
            responseObserver.onError(Status.INTERNAL
                    .withDescription("Không lấy được lịch sử tin nhắn").asRuntimeException());
        }
    }

    @Override
    public void revokeMessage(RevokeMessageRequest request, StreamObserver<RevokeMessageResponse> out) {
        respond(out, () -> actions.revoke(request), "Không thu hồi được tin nhắn");
    }

    @Override
    public void editMessage(EditMessageRequest request, StreamObserver<EditMessageResponse> out) {
        respond(out, () -> actions.edit(request), "Không sửa được tin nhắn");
    }

    @Override
    public void reactMessage(ReactMessageRequest request, StreamObserver<ReactMessageResponse> out) {
        respond(out, () -> actions.react(request), "Không thả được cảm xúc");
    }

    @Override
    public void createPoll(CreatePollRequest request, StreamObserver<PollResponse> out) {
        respond(out, () -> actions.createPoll(request), "Không tạo được cuộc bình chọn");
    }

    @Override
    public void votePoll(VotePollRequest request, StreamObserver<PollResponse> out) {
        respond(out, () -> actions.votePoll(request), "Không ghi nhận được bình chọn");
    }

    @Override
    public void pinMessage(PinMessageRequest request, StreamObserver<PinMessageResponse> out) {
        respond(out, () -> actions.pin(request), "Không ghim được tin nhắn");
    }

    @Override
    public void unpinMessage(UnpinMessageRequest request, StreamObserver<UnpinMessageResponse> out) {
        respond(out, () -> actions.unpin(request), "Không bỏ ghim được tin nhắn");
    }

    @Override
    public void toggleStarMessage(ToggleStarMessageRequest request, StreamObserver<ToggleStarMessageResponse> out) {
        respond(out, () -> actions.toggleStar(request), "Không lưu được tin nhắn");
    }

    @Override
    public void searchUsers(SearchUsersRequest request, StreamObserver<SearchUsersResponse> out) {
        userSearch.searchUsers(request, out);
    }

    @Override
    public void createRoom(CreateRoomRequest request, StreamObserver<Room> out) {
        rooms.createRoom(request, out);
    }

    @Override
    public void listRooms(ListRoomsRequest request, StreamObserver<ListRoomsResponse> out) {
        rooms.listRooms(request, out);
    }

    @Override
    public void markRoomRead(MarkRoomReadRequest request, StreamObserver<MarkRoomReadResponse> out) {
        rooms.markRoomRead(request, out);
    }

    @Override
    public void leaveRoom(LeaveRoomRequest request, StreamObserver<LeaveRoomResponse> out) {
        rooms.leaveRoom(request, out);
    }

    @Override
    public void addRoomMembers(AddRoomMembersRequest request, StreamObserver<AddRoomMembersResponse> out) {
        rooms.addRoomMembers(request, out);
    }

    @Override
    public void updateRoomName(UpdateRoomNameRequest request, StreamObserver<UpdateRoomNameResponse> out) {
        rooms.updateRoomName(request, out);
    }

    // ------------------------------------------------------------------ Realtime Streaming

    @Override
    public void subscribeEvents(StreamEventsRequest request, StreamObserver<ChatEvent> responseObserver) {
        hub.subscribe(request, responseObserver);
    }

    // ------------------------------------------------------------------ Hệ thống kết bạn

    @Override
    public void sendFriendRequest(SendFriendRequestReq request, StreamObserver<SendFriendRequestResp> out) {
        friends.sendFriendRequest(request, out);
    }

    @Override
    public void respondFriendRequest(RespondFriendRequestReq request, StreamObserver<RespondFriendRequestResp> out) {
        friends.respondFriendRequest(request, out);
    }

    @Override
    public void listFriends(ListFriendsReq request, StreamObserver<ListFriendsResp> out) {
        friends.listFriends(request, out);
    }

    @Override
    public void listFriendRequests(ListFriendRequestsReq request, StreamObserver<ListFriendRequestsResp> out) {
        friends.listFriendRequests(request, out);
    }
}