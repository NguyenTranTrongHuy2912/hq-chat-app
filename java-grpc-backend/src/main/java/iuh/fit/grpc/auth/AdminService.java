package iuh.fit.grpc.auth;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Updates;
import io.grpc.Status;
import iuh.fit.grpc.chat.*;
import iuh.fit.grpc.common.Rpc;
import org.bson.Document;

/**
 * Thao tác quản trị: xem trạng thái người dùng, đổi role, khóa/mở tài khoản, xóa người dùng, thống kê hệ thống.
 * Các hàm ném StatusRuntimeException khi lỗi nghiệp vụ; AuthServiceImpl bọc lại bằng Rpc.respond.
 */
class AdminService {
    private final MongoCollection<Document> users;
    private final MongoCollection<Document> rooms;
    private final MongoCollection<Document> messages;

    AdminService(MongoDatabase db) {
        this.users = db.getCollection("users");
        this.rooms = db.getCollection("rooms");
        this.messages = db.getCollection("messages");
    }

    GetUserStatusResponse getUserStatus(GetUserStatusRequest request) {
        String userId = request.getUserId();
        if (userId.isBlank()) {
            throw Rpc.error(Status.INVALID_ARGUMENT, "Thiếu user_id");
        }
        Document user = users.find(Filters.eq("_id", userId)).first();
        if (user == null) {
            throw Rpc.error(Status.NOT_FOUND, "Không tìm thấy người dùng");
        }
        String role = user.getString("role");
        if (role == null || role.isBlank()) role = "USER";
        boolean isActive = user.getBoolean("is_active", true);
        long pwdChanged = 0L;
        if (user.containsKey("password_changed_at")) {
            Object val = user.get("password_changed_at");
            if (val instanceof Number n) pwdChanged = n.longValue();
        }
        return GetUserStatusResponse.newBuilder()
                .setUserId(userId)
                .setRole(role)
                .setIsActive(isActive)
                .setPasswordChangedAt(pwdChanged)
                .build();
    }

    SetUserRoleResponse setUserRole(SetUserRoleRequest request) {
        String userId = request.getUserId();
        String role = request.getRole();
        if (userId.isBlank()) {
            throw Rpc.error(Status.INVALID_ARGUMENT, "Thiếu user_id");
        }
        String normRole = "ADMIN".equalsIgnoreCase(role) ? "ADMIN" : "USER";
        users.updateOne(Filters.eq("_id", userId), Updates.set("role", normRole));
        return SetUserRoleResponse.newBuilder()
                .setIsSuccess(true)
                .setUserId(userId)
                .setRole(normRole)
                .build();
    }

    SetUserActiveResponse setUserActive(SetUserActiveRequest request) {
        String userId = request.getUserId();
        boolean isActive = request.getIsActive();
        if (userId.isBlank()) {
            throw Rpc.error(Status.INVALID_ARGUMENT, "Thiếu user_id");
        }
        users.updateOne(Filters.eq("_id", userId), Updates.set("is_active", isActive));
        return SetUserActiveResponse.newBuilder()
                .setIsSuccess(true)
                .setUserId(userId)
                .setIsActive(isActive)
                .build();
    }

    DeleteUserResponse deleteUser(DeleteUserRequest request) {
        String userId = request.getUserId();
        if (userId.isBlank()) {
            throw Rpc.error(Status.INVALID_ARGUMENT, "Thiếu user_id");
        }
        users.deleteOne(Filters.eq("_id", userId));
        return DeleteUserResponse.newBuilder()
                .setIsSuccess(true)
                .setUserId(userId)
                .build();
    }

    GetSystemStatsResponse getSystemStats(GetSystemStatsRequest request) {
        long totalUsers = users.countDocuments();
        long totalAdmins = users.countDocuments(Filters.eq("role", "ADMIN"));
        long totalActiveUsers = users.countDocuments(Filters.eq("is_active", true));
        long totalRooms = rooms.countDocuments();
        long totalMessages = messages.countDocuments();
        return GetSystemStatsResponse.newBuilder()
                .setTotalUsers(totalUsers)
                .setTotalAdmins(totalAdmins)
                .setTotalActiveUsers(totalActiveUsers)
                .setTotalRooms(totalRooms)
                .setTotalMessages(totalMessages)
                .build();
    }
}
