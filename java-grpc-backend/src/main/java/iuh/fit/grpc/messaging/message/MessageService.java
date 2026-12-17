package iuh.fit.grpc.messaging.message;

import com.mongodb.ErrorCategory;
import com.mongodb.MongoWriteException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Sorts;
import io.grpc.Status;
import io.grpc.stub.StreamObserver;
import iuh.fit.grpc.chat.ChatEvent;
import iuh.fit.grpc.chat.ChatMessage;
import iuh.fit.grpc.chat.ChatResponse;
import iuh.fit.grpc.chat.EventType;
import iuh.fit.grpc.chat.HistoryRequest;
import iuh.fit.grpc.chat.HistoryResponse;
import iuh.fit.grpc.chat.MessageType;
import iuh.fit.grpc.messaging.realtime.RealtimeHub;
import iuh.fit.grpc.messaging.room.RoomSupport;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/** Gửi tin nhắn (text, ảnh, video) và đọc lịch sử tin nhắn của phòng. */
public class MessageService {
    private static final Logger log = LoggerFactory.getLogger(MessageService.class);

    private static final int MAX_MEDIA_URL = 500;

    private final MongoCollection<Document> messageCollection;
    private final RealtimeHub hub;
    private final RoomSupport support;

    public MessageService(MongoDatabase database, RealtimeHub hub, RoomSupport support) {
        this.messageCollection = database.getCollection("messages");
        this.hub = hub;
        this.support = support;
    }

    // ------------------------------------------------------------------ Tin nhắn

    public void sendMessage(ChatMessage request, StreamObserver<ChatResponse> out) {
        MessageType type = request.getType();
        if (type != MessageType.MESSAGE_TYPE_TEXT && type != MessageType.MESSAGE_TYPE_IMAGE
                && type != MessageType.MESSAGE_TYPE_VIDEO && type != MessageType.MESSAGE_TYPE_FILE) {
            out.onError(Status.INVALID_ARGUMENT
                    .withDescription("Loại tin nhắn chưa được hỗ trợ").asRuntimeException());
            return;
        }
        boolean isMedia = type == MessageType.MESSAGE_TYPE_IMAGE || type == MessageType.MESSAGE_TYPE_VIDEO;
        boolean isFile = type == MessageType.MESSAGE_TYPE_FILE;

        if (request.getMessageId().isBlank() || request.getRoomId().isBlank()
                || request.getSenderId().isBlank()) {
            out.onError(Status.INVALID_ARGUMENT
                    .withDescription("Thiếu message_id, room_id hoặc sender_id")
                    .asRuntimeException());
            return;
        }
        if (isMedia || isFile) {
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
                    : type == MessageType.MESSAGE_TYPE_VIDEO ? "VIDEO"
                    : isFile ? "FILE" : "TEXT";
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
            } else if (isFile) {
                message.append("media_url", request.getMediaUrl());
            }
            if (!request.getReplyTo().isBlank()) {
                String reply = request.getReplyTo();
                Object stored = reply;
                if (reply.startsWith("{")) {
                    try {
                        stored = Document.parse(reply);
                    } catch (Exception ignored) {
                        // không phải JSON hợp lệ: lưu nguyên chuỗi
                    }
                }
                message.append("reply_to", stored);
            }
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
                } else if ("FILE".equals(d.getString("type"))) {
                mb.setType(MessageType.MESSAGE_TYPE_FILE)
                        .setMediaUrl(Objects.toString(d.getString("media_url"), ""));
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
}