package iuh.fit.grpc.messaging.message;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Projections;
import io.grpc.Status;
import iuh.fit.grpc.chat.ChatEvent;
import org.bson.Document;

import java.util.List;
import java.util.UUID;
import java.util.function.BiConsumer;

/** Các hàm dùng chung của nhóm hành động trên tin nhắn: kiểm tra thành viên, tìm tin, phát event, tên hiển thị... */
class MessageSupport {
    static final int MAX_CAS_RETRIES = 4;
    static final String DEFAULT_NAME = "Thành viên";

    private final MongoCollection<Document> messages;
    private final MongoCollection<Document> rooms;
    private final MongoCollection<Document> users;
    private final BiConsumer<String, ChatEvent> roomBroadcaster;

    MessageSupport(MongoDatabase db, BiConsumer<String, ChatEvent> roomBroadcaster) {
        this.messages = db.getCollection("messages");
        this.rooms = db.getCollection("rooms");
        this.users = db.getCollection("users");
        this.roomBroadcaster = roomBroadcaster;
    }

    static void require(boolean ok, String message) {
        if (!ok) throw Status.INVALID_ARGUMENT.withDescription(message).asRuntimeException();
    }

    /** Ném NOT_FOUND / PERMISSION_DENIED nếu phòng không có hoặc user không thuộc phòng. */
    Document requireMember(String roomId, String userId) {
        Document room = rooms.find(Filters.eq("_id", roomId))
                .projection(Projections.include("member_ids")).first();
        if (room == null) {
            throw Status.NOT_FOUND.withDescription("Phòng không tồn tại").asRuntimeException();
        }
        List<String> members = room.getList("member_ids", String.class);
        if (members == null || !members.contains(userId)) {
            throw Status.PERMISSION_DENIED.withDescription("Bạn không thuộc phòng này").asRuntimeException();
        }
        return room;
    }

    Document findMessage(String roomId, String messageId, String notFound) {
        Document msg = messages.find(Filters.and(
                Filters.eq("_id", messageId), Filters.eq("room_id", roomId))).first();
        if (msg == null) {
            throw Status.NOT_FOUND.withDescription(notFound).asRuntimeException();
        }
        return msg;
    }

    String displayName(String userId) {
        if (userId == null || userId.isBlank()) return DEFAULT_NAME;
        Document u = users.find(Filters.eq("_id", userId))
                .projection(Projections.include("display_name")).first();
        String name = u == null ? null : u.getString("display_name");
        return (name == null || name.isBlank()) ? DEFAULT_NAME : name;
    }

    void publish(String roomId, ChatEvent event) {
        roomBroadcaster.accept(roomId, event);
    }

    static long longOf(Document d, String key) {
        Number n = d.get(key, Number.class);
        return n == null ? 0L : n.longValue();
    }

    static String shortId(int length) {
        return UUID.randomUUID().toString().replace("-", "").substring(0, length);
    }
}
