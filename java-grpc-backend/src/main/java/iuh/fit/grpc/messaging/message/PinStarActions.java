package iuh.fit.grpc.messaging.message;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.ReplaceOptions;
import com.mongodb.client.model.Updates;
import io.grpc.Status;
import org.bson.Document;
import iuh.fit.grpc.chat.*;

import java.util.Objects;

import static iuh.fit.grpc.messaging.message.MessageSupport.require;
import static iuh.fit.grpc.messaging.message.MessageSupport.longOf;
import static iuh.fit.grpc.messaging.message.MessageSupport.DEFAULT_NAME;

/** Ghim tin nhắn của phòng và đánh dấu sao (lưu tin nhắn riêng của từng người). */
class PinStarActions {
    private final MongoCollection<Document> messages;
    private final MongoCollection<Document> rooms;
    private final MongoCollection<Document> starred;
    private final MessageSupport support;

    PinStarActions(MongoDatabase db, MessageSupport support) {
        this.messages = db.getCollection("messages");
        this.rooms = db.getCollection("rooms");
        this.starred = db.getCollection("starred_messages");
        this.support = support;
    }

    // ------------------------------------------------------------------ Ghim

    public PinMessageResponse pin(PinMessageRequest r) {
        String userId = r.getUserId(), roomId = r.getRoomId(), messageId = r.getMessageId();
        require(!userId.isBlank() && !roomId.isBlank() && !messageId.isBlank(),
                "Thiếu user_id, room_id hoặc message_id");
        support.requireMember(roomId, userId);
        Document msg = support.findMessage(roomId, messageId, "Không tìm thấy tin nhắn cần ghim.");

        long now = System.currentTimeMillis();
        String senderId = Objects.toString(msg.getString("sender_id"), "");
        Document pinned = new Document("id", messageId)
                .append("content", Objects.toString(msg.getString("content"), ""))
                .append("sender_id", senderId)
                .append("sender_name", support.displayName(senderId))
                .append("timestamp", msg.get("timestamp", Number.class) != null ? longOf(msg, "timestamp") : now)
                .append("pinned_by", userId)
                .append("pinned_at", now);
        rooms.updateOne(Filters.eq("_id", roomId), Updates.set("pinned_message", pinned));

        PinnedMessage proto = toPinned(pinned);
        support.publish(roomId, ChatEvent.newBuilder()
                .setEventType(EventType.EVENT_ROOM_PINNED).setTimestamp(now)
                .setPinUpdate(PinUpdate.newBuilder().setRoomId(roomId).setPinnedMessage(proto))
                .build());
        return PinMessageResponse.newBuilder().setPinnedMessage(proto).build();
    }

    public UnpinMessageResponse unpin(UnpinMessageRequest r) {
        String userId = r.getUserId(), roomId = r.getRoomId();
        require(!userId.isBlank() && !roomId.isBlank(), "Thiếu user_id hoặc room_id");
        support.requireMember(roomId, userId);

        rooms.updateOne(Filters.eq("_id", roomId), Updates.unset("pinned_message"));
        support.publish(roomId, ChatEvent.newBuilder()
                .setEventType(EventType.EVENT_ROOM_PINNED)
                .setTimestamp(System.currentTimeMillis())
                .setPinUpdate(PinUpdate.newBuilder().setRoomId(roomId))
                .build());
        return UnpinMessageResponse.getDefaultInstance();
    }

    private static PinnedMessage toPinned(Document d) {
        return PinnedMessage.newBuilder()
                .setMessageId(Objects.toString(d.getString("id"), ""))
                .setContent(Objects.toString(d.getString("content"), ""))
                .setSenderId(Objects.toString(d.getString("sender_id"), ""))
                .setSenderName(Objects.toString(d.getString("sender_name"), DEFAULT_NAME))
                .setTimestamp(longOf(d, "timestamp"))
                .setPinnedBy(Objects.toString(d.getString("pinned_by"), ""))
                .setPinnedAt(longOf(d, "pinned_at"))
                .build();
    }

    // ------------------------------------------------------------------ Đánh dấu sao

    public ToggleStarMessageResponse toggleStar(ToggleStarMessageRequest r) {
        String userId = r.getUserId(), messageId = r.getMessageId();
        require(!userId.isBlank() && !messageId.isBlank(), "Thiếu user_id hoặc message_id");

        // Đã lưu thì bỏ lưu (không cần còn là thành viên phòng mới được bỏ dấu sao của chính mình)
        long removed = starred.deleteOne(Filters.and(
                Filters.eq("user_id", userId), Filters.eq("message_id", messageId))).getDeletedCount();
        if (removed > 0) {
            return ToggleStarMessageResponse.newBuilder().setMessageId(messageId).setStarred(false).build();
        }

        Document msg = messages.find(Filters.eq("_id", messageId)).first();
        if (msg == null) {
            throw Status.NOT_FOUND.withDescription("Không tìm thấy tin nhắn cần lưu.").asRuntimeException();
        }
        String roomId = Objects.toString(msg.getString("room_id"), "");
        support.requireMember(roomId, userId);   // không cho lưu (và đọc lại) tin của phòng mình không thuộc

        long now = System.currentTimeMillis();
        String senderId = Objects.toString(msg.getString("sender_id"), "");
        String id = userId + "_" + messageId;
        Document doc = new Document("_id", id)
                .append("user_id", userId)
                .append("message_id", messageId)
                .append("room_id", roomId)
                .append("content", Objects.toString(msg.getString("content"), ""))
                .append("sender_id", senderId)
                .append("sender_name", support.displayName(senderId))
                .append("type", Objects.toString(msg.getString("type"), "TEXT"))
                .append("media_url", msg.get("media_url"))
                .append("file_name", msg.get("file_name"))
                .append("file_size", msg.get("file_size"))
                .append("timestamp", msg.get("timestamp", Number.class) != null ? longOf(msg, "timestamp") : now)
                .append("starred_at", now);
        starred.replaceOne(Filters.eq("_id", id), doc, new ReplaceOptions().upsert(true));
        return ToggleStarMessageResponse.newBuilder().setMessageId(messageId).setStarred(true).build();
    }
}
