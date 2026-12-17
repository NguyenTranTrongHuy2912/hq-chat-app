package iuh.fit.grpc.messaging.message;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Updates;
import com.mongodb.client.result.UpdateResult;
import io.grpc.Status;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import iuh.fit.grpc.chat.*;


import static iuh.fit.grpc.messaging.message.MessageSupport.require;

/** Thu hồi và sửa tin nhắn (chỉ người gửi, trong 30 phút). */
class RevokeEditActions {
    private static final Logger log = LoggerFactory.getLogger(RevokeEditActions.class);

    private static final long EDIT_WINDOW_MS = 30 * 60 * 1000L;
    private static final int MAX_CONTENT = 5000;        // khớp EditMessageBody ở gateway
    private static final String REVOKED_TEXT = "Tin nhắn đã được thu hồi";

    private final MongoCollection<Document> messages;
    private final MongoCollection<Document> rooms;
    private final MessageSupport support;

    RevokeEditActions(MongoDatabase db, MessageSupport support) {
        this.messages = db.getCollection("messages");
        this.rooms = db.getCollection("rooms");
        this.support = support;
    }

    // ------------------------------------------------------------------ Thu hồi

    public RevokeMessageResponse revoke(RevokeMessageRequest r) {
        String userId = r.getUserId(), roomId = r.getRoomId(), messageId = r.getMessageId();
        require(!userId.isBlank() && !roomId.isBlank() && !messageId.isBlank(),
                "Thiếu user_id, room_id hoặc message_id");
        support.requireMember(roomId, userId);

        Document msg = support.findMessage(roomId, messageId, "Không tìm thấy tin nhắn cần thu hồi.");
        if (!userId.equals(msg.getString("sender_id"))) {
            throw Status.PERMISSION_DENIED
                    .withDescription("Bạn chỉ có thể thu hồi tin nhắn do chính mình gửi.").asRuntimeException();
        }
        if (isRevoked(msg)) {
            return alreadyRevoked(messageId);
        }
        long now = System.currentTimeMillis();
        requireWithinWindow(msg, now, "thu hồi");

        // Điều kiện ne(is_revoked, true) để hai yêu cầu đồng thời không ghi đè nhau
        UpdateResult res = messages.updateOne(
                Filters.and(Filters.eq("_id", messageId), Filters.ne("is_revoked", true)),
                Updates.combine(
                        Updates.set("content", REVOKED_TEXT),
                        Updates.set("is_revoked", true),
                        Updates.set("revoked_at", now)));
        if (res.getModifiedCount() == 0) {
            return alreadyRevoked(messageId);
        }

        refreshLastMessage(roomId, messageId, REVOKED_TEXT);
        support.publish(roomId, ChatEvent.newBuilder()
                .setEventType(EventType.EVENT_MESSAGE_REVOKED)
                .setTimestamp(now)
                .setMessageUpdate(MessageUpdate.newBuilder()
                        .setRoomId(roomId).setMessageId(messageId).setSenderId(userId)
                        .setContent(REVOKED_TEXT).setTimestamp(now))
                .build());

        return RevokeMessageResponse.newBuilder()
                .setMessageId(messageId).setContent(REVOKED_TEXT).build();
    }

    private static RevokeMessageResponse alreadyRevoked(String messageId) {
        return RevokeMessageResponse.newBuilder()
                .setMessageId(messageId).setContent(REVOKED_TEXT).setAlreadyRevoked(true).build();
    }

    // ------------------------------------------------------------------ Sửa

    public EditMessageResponse edit(EditMessageRequest r) {
        String userId = r.getUserId(), roomId = r.getRoomId(), messageId = r.getMessageId();
        String content = r.getContent().strip();
        require(!userId.isBlank() && !roomId.isBlank() && !messageId.isBlank(),
                "Thiếu user_id, room_id hoặc message_id");
        require(!content.isEmpty(), "Nội dung tin nhắn không được để trống.");
        require(content.length() <= MAX_CONTENT, "Tin nhắn tối đa " + MAX_CONTENT + " ký tự.");
        support.requireMember(roomId, userId);

        Document msg = support.findMessage(roomId, messageId, "Không tìm thấy tin nhắn cần chỉnh sửa.");
        if (!userId.equals(msg.getString("sender_id"))) {
            throw Status.PERMISSION_DENIED
                    .withDescription("Bạn chỉ có thể chỉnh sửa tin nhắn do chính mình gửi.").asRuntimeException();
        }
        if (isRevoked(msg)) {
            throw Status.FAILED_PRECONDITION
                    .withDescription("Không thể chỉnh sửa tin nhắn đã thu hồi.").asRuntimeException();
        }
        String type = msg.getString("type");
        if (type != null && !"TEXT".equalsIgnoreCase(type)) {
            throw Status.INVALID_ARGUMENT
                    .withDescription("Chỉ có thể chỉnh sửa tin nhắn văn bản.").asRuntimeException();
        }
        long now = System.currentTimeMillis();
        requireWithinWindow(msg, now, "chỉnh sửa");

        UpdateResult res = messages.updateOne(
                Filters.and(Filters.eq("_id", messageId), Filters.ne("is_revoked", true)),
                Updates.combine(
                        Updates.set("content", content),
                        Updates.set("is_edited", true),
                        Updates.set("edited_at", now)));
        if (res.getMatchedCount() == 0) {
            throw Status.FAILED_PRECONDITION
                    .withDescription("Không thể chỉnh sửa tin nhắn đã thu hồi.").asRuntimeException();
        }

        refreshLastMessage(roomId, messageId, content);
        support.publish(roomId, ChatEvent.newBuilder()
                .setEventType(EventType.EVENT_MESSAGE_EDITED)
                .setTimestamp(now)
                .setMessageUpdate(MessageUpdate.newBuilder()
                        .setRoomId(roomId).setMessageId(messageId).setSenderId(userId)
                        .setContent(content).setIsEdited(true).setEditedAt(now))
                .build());

        return EditMessageResponse.newBuilder()
                .setMessageId(messageId).setContent(content).setEditedAt(now).build();
    }

    // ------------------------------------------------------------------ Hàm riêng

    private static boolean isRevoked(Document msg) {
        return Boolean.TRUE.equals(msg.getBoolean("is_revoked"));
    }

    private static void requireWithinWindow(Document msg, long now, String action) {
        Number ts = msg.get("timestamp", Number.class);
        if (ts != null && now - ts.longValue() > EDIT_WINDOW_MS) {
            throw Status.FAILED_PRECONDITION
                    .withDescription("Đã quá 30 phút kể từ lúc gửi. Không thể " + action + " tin nhắn này nữa.")
                    .asRuntimeException();
        }
    }

    /**
     * Nếu tin vừa đổi đang là "tin cuối" của phòng thì cập nhật nội dung hiển thị ở danh sách phòng.
     * Khớp theo message_id trong last_message (cùng cấu trúc RoomSupport.updateLastMessage ghi).
     */
    private void refreshLastMessage(String roomId, String messageId, String newContent) {
        try {
            UpdateResult res = rooms.updateOne(
                    Filters.and(Filters.eq("_id", roomId), Filters.eq("last_message.message_id", messageId)),
                    Updates.set("last_message.content", newContent));
            if (res.getModifiedCount() > 0) {
                support.publish(roomId, ChatEvent.newBuilder()
                        .setEventType(EventType.EVENT_ROOM_UPDATED)
                        .setRoom(Room.newBuilder().setRoomId(roomId))
                        .setTimestamp(System.currentTimeMillis())
                        .build());
            }
        } catch (Exception e) {
            log.warn("Không cập nhật được tin cuối của phòng {}", roomId, e);
        }
    }
}
