package iuh.fit.grpc.config;

import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.IndexOptions;
import com.mongodb.client.model.Indexes;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Index MongoDB của phần nhắn tin: messages, rooms, friend_requests, friendships.
 * Index của users (AuthServiceImpl) và otp_codes (OtpService) vẫn được tạo đồng bộ trong constructor của hai class đó.
 */
public final class MongoIndexes {
    private static final Logger log = LoggerFactory.getLogger(MongoIndexes.class);

    private MongoIndexes() {
    }

    /** Tạo index ở thread nền (một lần lúc khởi động) để không chặn việc mở cổng gRPC. */
    public static void ensureAsync(MongoDatabase db) {
        Thread t = new Thread(() -> ensure(db), "mongo-index-init");
        t.setDaemon(true);
        t.start();
    }

    static void ensure(MongoDatabase db) {
        try {
            // Tin nhắn: lấy lịch sử theo phòng, mới nhất trước
            db.getCollection("messages").createIndex(Indexes.compoundIndex(
                    Indexes.ascending("room_id"),
                    Indexes.descending("timestamp")));

            // Phòng: danh sách phòng của một người, sắp theo hoạt động gần nhất
            db.getCollection("rooms").createIndex(Indexes.compoundIndex(
                    Indexes.ascending("member_ids"),
                    Indexes.descending("updated_at")));
            // Phòng 1-1: mỗi cặp người chỉ có một phòng
            db.getCollection("rooms").createIndex(Indexes.ascending("direct_key"),
                    new IndexOptions().unique(true).sparse(true));

            // Kết bạn: lời mời đang chờ của người nhận
            db.getCollection("friend_requests").createIndex(Indexes.compoundIndex(
                    Indexes.ascending("receiver_id"),
                    Indexes.ascending("status")));
            // Kết bạn: mỗi cặp (user, friend) chỉ có một bản ghi
            db.getCollection("friendships").createIndex(Indexes.compoundIndex(
                            Indexes.ascending("user_id"),
                            Indexes.ascending("friend_id")),
                    new IndexOptions().unique(true));

            log.info("Đã tạo xong index MongoDB");
        } catch (Exception e) {
            log.error("Không tạo được index (sẽ không retry): {}", e.getMessage());
        }
    }
}