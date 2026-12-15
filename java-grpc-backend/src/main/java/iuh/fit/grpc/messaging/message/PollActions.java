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

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.function.Consumer;

import static iuh.fit.grpc.messaging.message.MessageSupport.require;
import static iuh.fit.grpc.messaging.message.MessageSupport.longOf;
import static iuh.fit.grpc.messaging.message.MessageSupport.shortId;
import static iuh.fit.grpc.messaging.message.MessageSupport.DEFAULT_NAME;
import static iuh.fit.grpc.messaging.message.MessageSupport.MAX_CAS_RETRIES;

/** Bình chọn: tạo cuộc bình chọn (kèm tin nhắn tham chiếu) và bỏ phiếu. */
class PollActions {
    private static final Logger log = LoggerFactory.getLogger(PollActions.class);

    private static final int MAX_QUESTION = 500;
    private static final int MAX_OPTION_TEXT = 500;
    private static final int MIN_POLL_OPTIONS = 2;
    private static final int MAX_POLL_OPTIONS = 10;

    private final MongoCollection<Document> messages;
    private final MongoCollection<Document> polls;
    private final MessageSupport support;
    private final Consumer<ChatMessage> lastMessageUpdater;

    PollActions(MongoDatabase db, MessageSupport support, Consumer<ChatMessage> lastMessageUpdater) {
        this.messages = db.getCollection("messages");
        this.polls = db.getCollection("polls");
        this.support = support;
        this.lastMessageUpdater = lastMessageUpdater;
    }

    // ------------------------------------------------------------------ Bình chọn

    public PollResponse createPoll(CreatePollRequest r) {
        String userId = r.getUserId(), roomId = r.getRoomId();
        String question = r.getQuestion().strip();
        require(!userId.isBlank() && !roomId.isBlank(), "Thiếu user_id hoặc room_id");
        require(!question.isEmpty() && question.length() <= MAX_QUESTION,
                "Câu hỏi phải từ 1 đến " + MAX_QUESTION + " ký tự.");

        List<String> options = new ArrayList<>();
        for (String o : r.getOptionsList()) {
            String t = o.strip();
            if (!t.isEmpty()) options.add(t);
        }
        require(options.size() >= MIN_POLL_OPTIONS, "Cuộc bình chọn cần ít nhất 2 lựa chọn.");
        require(options.size() <= MAX_POLL_OPTIONS, "Tối đa 10 lựa chọn cho một cuộc bình chọn.");
        for (String o : options) {
            require(o.length() <= MAX_OPTION_TEXT, "Mỗi lựa chọn tối đa " + MAX_OPTION_TEXT + " ký tự.");
        }
        support.requireMember(roomId, userId);

        long now = System.currentTimeMillis();
        String pollId = "poll_" + shortId(12);
        String messageId = "msg_" + shortId(16);
        String content = "📊 [Bình chọn] " + question;

        List<Document> optionDocs = new ArrayList<>();
        for (int i = 0; i < options.size(); i++) {
            optionDocs.add(new Document("id", "opt_" + i)
                    .append("text", options.get(i))
                    .append("voter_ids", new ArrayList<String>()));
        }
        Document pollDoc = new Document("_id", pollId)
                .append("room_id", roomId)
                .append("message_id", messageId)
                .append("creator_id", userId)
                .append("creator_name", support.displayName(userId))
                .append("question", question)
                .append("options", optionDocs)
                .append("is_multiple_choice", r.getIsMultipleChoice())
                .append("is_anonymous", r.getIsAnonymous())
                .append("is_closed", false)
                .append("created_at", now);

        // Ghi poll trước, rồi mới ghi tin nhắn tham chiếu nó; tin nhắn hỏng thì gỡ poll
        polls.insertOne(pollDoc);
        try {
            messages.insertOne(new Document("_id", messageId)
                    .append("room_id", roomId)
                    .append("sender_id", userId)
                    .append("content", content)
                    .append("timestamp", now)
                    .append("type", "POLL")
                    .append("poll_id", pollId));
        } catch (RuntimeException e) {
            try {
                polls.deleteOne(Filters.eq("_id", pollId));
            } catch (Exception ignored) {
                log.warn("Không gỡ được poll {} sau khi lưu tin nhắn thất bại", pollId);
            }
            throw e;
        }

        ChatMessage chatMessage = ChatMessage.newBuilder()
                .setMessageId(messageId).setRoomId(roomId).setSenderId(userId)
                .setContent(content).setTimestamp(now)
                .setType(MessageType.MESSAGE_TYPE_TEXT).build();
        lastMessageUpdater.accept(chatMessage);
        support.publish(roomId, ChatEvent.newBuilder()
                .setEventType(EventType.EVENT_NEW_MESSAGE)
                .setMessage(chatMessage).setTimestamp(now).build());

        Poll poll = toPoll(pollDoc);
        support.publish(roomId, ChatEvent.newBuilder()
                .setEventType(EventType.EVENT_POLL_CREATED)
                .setTimestamp(now).setPoll(poll).build());
        return PollResponse.newBuilder().setPoll(poll).build();
    }

    public PollResponse votePoll(VotePollRequest r) {
        String userId = r.getUserId(), pollId = r.getPollId(), optionId = r.getOptionId().strip();
        require(!userId.isBlank() && !pollId.isBlank() && !optionId.isEmpty(),
                "Thiếu user_id, poll_id hoặc option_id");

        for (int attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
            Document poll = polls.find(Filters.eq("_id", pollId)).first();
            if (poll == null) {
                throw Status.NOT_FOUND.withDescription("Không tìm thấy cuộc bình chọn.").asRuntimeException();
            }
            String roomId = poll.getString("room_id");
            support.requireMember(roomId, userId);
            if (poll.getBoolean("is_closed", false)) {
                throw Status.FAILED_PRECONDITION
                        .withDescription("Cuộc bình chọn này đã kết thúc.").asRuntimeException();
            }

            List<Document> oldOptions = poll.getList("options", Document.class, new ArrayList<>());
            boolean valid = false;
            for (Document o : oldOptions) {
                if (optionId.equals(o.getString("id"))) valid = true;
            }
            require(valid, "Lựa chọn không hợp lệ.");

            boolean multiple = poll.getBoolean("is_multiple_choice", false);
            List<Document> newOptions = new ArrayList<>();
            for (Document o : oldOptions) {
                List<String> voters = new ArrayList<>(o.getList("voter_ids", String.class, new ArrayList<>()));
                if (optionId.equals(o.getString("id"))) {
                    if (!voters.remove(userId)) voters.add(userId);   // bấm lại = bỏ phiếu
                } else if (!multiple) {
                    voters.remove(userId);                            // chọn một: chuyển phiếu sang lựa chọn mới
                }
                newOptions.add(new Document(o).append("voter_ids", voters));
            }

            UpdateResult res = polls.updateOne(
                    Filters.and(Filters.eq("_id", pollId), Filters.eq("options", oldOptions)),
                    Updates.set("options", newOptions));
            if (res.getMatchedCount() > 0) {
                poll.put("options", newOptions);
                Poll proto = toPoll(poll);
                support.publish(roomId, ChatEvent.newBuilder()
                        .setEventType(EventType.EVENT_POLL_UPDATED)
                        .setTimestamp(System.currentTimeMillis()).setPoll(proto).build());
                return PollResponse.newBuilder().setPoll(proto).build();
            }
        }
        throw Status.ABORTED.withDescription("Nhiều người đang bình chọn cùng lúc, hãy thử lại.").asRuntimeException();
    }

    private static Poll toPoll(Document d) {
        Poll.Builder b = Poll.newBuilder()
                .setPollId(d.getString("_id"))
                .setRoomId(Objects.toString(d.getString("room_id"), ""))
                .setMessageId(Objects.toString(d.getString("message_id"), ""))
                .setCreatorId(Objects.toString(d.getString("creator_id"), ""))
                .setCreatorName(Objects.toString(d.getString("creator_name"), DEFAULT_NAME))
                .setQuestion(Objects.toString(d.getString("question"), ""))
                .setIsMultipleChoice(d.getBoolean("is_multiple_choice", false))
                .setIsAnonymous(d.getBoolean("is_anonymous", false))
                .setIsClosed(d.getBoolean("is_closed", false))
                .setCreatedAt(longOf(d, "created_at"));
        for (Document o : d.getList("options", Document.class, new ArrayList<>())) {
            b.addOptions(PollOption.newBuilder()
                    .setOptionId(Objects.toString(o.getString("id"), ""))
                    .setText(Objects.toString(o.getString("text"), ""))
                    .addAllVoterIds(o.getList("voter_ids", String.class, new ArrayList<>())));
        }
        return b.build();
    }
}
