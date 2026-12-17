package iuh.fit.grpc.messaging.message;

import com.mongodb.client.MongoDatabase;
import iuh.fit.grpc.chat.*;

import java.util.function.BiConsumer;
import java.util.function.Consumer;

/**
 * Cửa vào duy nhất cho các hành động trên tin nhắn: thu hồi, sửa, thả cảm xúc, bình chọn, ghim, đánh dấu sao.
 * Class này chỉ chuyển lời gọi sang từng nhóm; logic nằm ở RevokeEditActions, ReactionActions, PollActions, PinStarActions.
 * <p>
 * Mọi hàm public ném StatusRuntimeException khi lỗi nghiệp vụ. ChatServiceImpl chuyển lỗi đó
 * sang StreamObserver, còn lỗi khác (Mongo...) thành INTERNAL.
 * <p>
 * Schema Mongo giữ nguyên như gateway cũ đang ghi, để các chỗ gateway còn đọc trực tiếp
 * (lịch sử, danh sách tin đã lưu...) tiếp tục chạy.
 */
public class MessageActions {
    private final RevokeEditActions revokeEdit;
    private final ReactionActions reactions;
    private final PollActions polls;
    private final PinStarActions pinStar;

    public MessageActions(MongoDatabase db,
                          BiConsumer<String, ChatEvent> roomBroadcaster,
                          Consumer<ChatMessage> lastMessageUpdater) {
        MessageSupport support = new MessageSupport(db, roomBroadcaster);
        this.revokeEdit = new RevokeEditActions(db, support);
        this.reactions = new ReactionActions(db, support);
        this.polls = new PollActions(db, support, lastMessageUpdater);
        this.pinStar = new PinStarActions(db, support);
    }

    public RevokeMessageResponse revoke(RevokeMessageRequest r) {
        return revokeEdit.revoke(r);
    }

    public EditMessageResponse edit(EditMessageRequest r) {
        return revokeEdit.edit(r);
    }

    public ReactMessageResponse react(ReactMessageRequest r) {
        return reactions.react(r);
    }

    public PollResponse createPoll(CreatePollRequest r) {
        return polls.createPoll(r);
    }

    public PollResponse votePoll(VotePollRequest r) {
        return polls.votePoll(r);
    }

    public PinMessageResponse pin(PinMessageRequest r) {
        return pinStar.pin(r);
    }

    public UnpinMessageResponse unpin(UnpinMessageRequest r) {
        return pinStar.unpin(r);
    }

    public ToggleStarMessageResponse toggleStar(ToggleStarMessageRequest r) {
        return pinStar.toggleStar(r);
    }
}