package iuh.fit.grpc.messaging;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.IndexOptions;
import com.mongodb.client.model.Indexes;
import io.grpc.stub.StreamObserver;
import iuh.fit.grpc.chat.*;
import iuh.fit.grpc.config.MongoConfig;
import iuh.fit.grpc.messaging.friend.FriendService;
import iuh.fit.grpc.messaging.message.MessageActions;
import iuh.fit.grpc.messaging.message.MessageService;
import iuh.fit.grpc.messaging.realtime.RealtimeHub;
import iuh.fit.grpc.messaging.room.RoomService;
import iuh.fit.grpc.messaging.room.RoomSupport;
import iuh.fit.grpc.user.UserSearchService;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import static iuh.fit.grpc.common.Rpc.respond;

public class ChatServiceImpl extends ChatServiceGrpc.ChatServiceImplBase {
    private static final Logger log = LoggerFactory.getLogger(ChatServiceImpl.class);

    private final MongoDatabase database = MongoConfig.getDatabase();
    private final MongoCollection<Document> messageCollection = database.getCollection("messages");
    private final MongoCollection<Document> roomCollection = database.getCollection("rooms");


    // Thu hồi, sửa, cảm xúc, bình chọn, ghim, đánh dấu sao: logic nằm ở MessageActions
    // Hạ tầng dùng chung: realtime stream và các hàm đọc phòng. Các service tách ra sau này nhận lại hai đối tượng này.
    private final RealtimeHub hub = new RealtimeHub(database);
    private final RoomSupport support = new RoomSupport(database);
    private final FriendService friends = new FriendService(database, hub);
    private final RoomService rooms = new RoomService(database, hub, support);
    private final MessageService messages = new MessageService(database, hub, support);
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
        messages.sendMessage(request, out);
    }

    @Override
    public void getMessageHistory(HistoryRequest request, StreamObserver<HistoryResponse> out) {
        messages.getMessageHistory(request, out);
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