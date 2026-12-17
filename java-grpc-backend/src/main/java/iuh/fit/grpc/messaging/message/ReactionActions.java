package iuh.fit.grpc.messaging.message;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Updates;
import com.mongodb.client.result.UpdateResult;
import io.grpc.Status;
import org.bson.Document;
import org.bson.conversions.Bson;
import iuh.fit.grpc.chat.*;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static iuh.fit.grpc.messaging.message.MessageSupport.require;
import static iuh.fit.grpc.messaging.message.MessageSupport.MAX_CAS_RETRIES;

/** Thả cảm xúc: mỗi người một cảm xúc trên mỗi tin, ghi bằng so sánh-và-ghi (CAS) có thử lại. */
class ReactionActions {
    private static final int MAX_EMOJI_LENGTH = 16;

    private final MongoCollection<Document> messages;
    private final MessageSupport support;

    ReactionActions(MongoDatabase db, MessageSupport support) {
        this.messages = db.getCollection("messages");
        this.support = support;
    }

    // ------------------------------------------------------------------ Cảm xúc

    public ReactMessageResponse react(ReactMessageRequest r) {
        String userId = r.getUserId(), roomId = r.getRoomId(), messageId = r.getMessageId();
        String emoji = r.getEmoji().strip();
        require(!userId.isBlank() && !roomId.isBlank() && !messageId.isBlank(),
                "Thiếu user_id, room_id hoặc message_id");
        // emoji được dùng làm tên trường trong Mongo nên không cho chứa ký tự đặc biệt của đường dẫn
        require(!emoji.isEmpty() && emoji.length() <= MAX_EMOJI_LENGTH
                        && emoji.indexOf('.') < 0 && emoji.indexOf('$') < 0 && emoji.indexOf('\0') < 0,
                "Emoji không hợp lệ.");
        support.requireMember(roomId, userId);

        for (int attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
            Document msg = support.findMessage(roomId, messageId, "Không tìm thấy tin nhắn.");
            Document old = msg.get("reactions", Document.class);
            Map<String, List<String>> next = toReactionMap(old);
            toggleReaction(next, userId, emoji);

            // Chỉ ghi nếu reactions chưa bị ai đổi từ lúc đọc; nếu có thì đọc lại và tính lại
            Bson filter = Filters.and(Filters.eq("_id", messageId), Filters.eq("reactions", old));
            UpdateResult res = messages.updateOne(filter, Updates.set("reactions", toReactionDocument(next)));
            if (res.getMatchedCount() > 0) {
                List<ReactionEntry> entries = toEntries(next);
                support.publish(roomId, ChatEvent.newBuilder()
                        .setEventType(EventType.EVENT_MESSAGE_REACTION)
                        .setTimestamp(System.currentTimeMillis())
                        .setMessageUpdate(MessageUpdate.newBuilder()
                                .setRoomId(roomId).setMessageId(messageId)
                                .addAllReactions(entries).setUserId(userId).setEmoji(emoji))
                        .build());
                return ReactMessageResponse.newBuilder()
                        .setMessageId(messageId).addAllReactions(entries).build();
            }
        }
        throw Status.ABORTED.withDescription("Nhiều người đang thao tác cùng lúc, hãy thử lại.").asRuntimeException();
    }

    /** Bấm lại cùng emoji thì gỡ; bấm emoji khác thì chuyển sang emoji mới (mỗi người một cảm xúc). */
    private static void toggleReaction(Map<String, List<String>> reactions, String userId, String emoji) {
        List<String> current = reactions.get(emoji);
        if (current != null && current.contains(userId)) {
            current.remove(userId);
            if (current.isEmpty()) reactions.remove(emoji);
            return;
        }
        for (Iterator<Map.Entry<String, List<String>>> it = reactions.entrySet().iterator(); it.hasNext(); ) {
            List<String> ids = it.next().getValue();
            ids.remove(userId);
            if (ids.isEmpty()) it.remove();
        }
        reactions.computeIfAbsent(emoji, k -> new ArrayList<>()).add(userId);
    }

    private static Map<String, List<String>> toReactionMap(Document d) {
        Map<String, List<String>> map = new LinkedHashMap<>();
        if (d == null) return map;
        for (Map.Entry<String, Object> e : d.entrySet()) {
            List<String> ids = new ArrayList<>();
            if (e.getValue() instanceof List<?> list) {
                for (Object o : list) if (o != null) ids.add(o.toString());
            }
            if (!ids.isEmpty()) map.put(e.getKey(), ids);
        }
        return map;
    }

    private static Document toReactionDocument(Map<String, List<String>> map) {
        Document d = new Document();
        map.forEach(d::append);
        return d;
    }

    private static List<ReactionEntry> toEntries(Map<String, List<String>> map) {
        List<ReactionEntry> out = new ArrayList<>();
        map.forEach((emoji, ids) -> out.add(
                ReactionEntry.newBuilder().setEmoji(emoji).addAllUserIds(ids).build()));
        return out;
    }
}
