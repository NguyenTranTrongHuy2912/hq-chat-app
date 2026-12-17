package iuh.fit.grpc.auth;

import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.IndexOptions;
import com.mongodb.client.model.Indexes;
import com.mongodb.client.model.Updates;
import iuh.fit.grpc.config.Env;
import org.bson.Document;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Quy tắc role của tài khoản (ADMIN_EMAILS) và khởi tạo dữ liệu collection users lúc server khởi động. */
final class UserBootstrap {
    private static final Logger log = LoggerFactory.getLogger(UserBootstrap.class);

    /** Email được cấp quyền ADMIN: biến ADMIN_EMAILS, cách nhau bằng dấu phẩy. Đọc qua Env nên có hiệu lực cả khi chạy bằng file .env. */
    private static final Set<String> ADMIN_EMAILS = parseAdminEmails(Env.get("ADMIN_EMAILS", ""));

    private UserBootstrap() {
    }

    /**
     * Tạo index unique cho account (đồng bộ: lỗi thì server không khởi động, đảm bảo không trùng email),
     * rồi gán role và is_active mặc định cho các tài khoản cũ.
     */
    static void ensure(MongoCollection<Document> users) {
        users.createIndex(Indexes.ascending("account"), new IndexOptions().unique(true));
        try {
            // Tự động khởi tạo Role (ADMIN / USER) và trạng thái is_active trên MongoDB từ ADMIN_EMAILS
            if (!ADMIN_EMAILS.isEmpty()) {
                users.updateMany(Filters.in("account", ADMIN_EMAILS), Updates.set("role", "ADMIN"));
            }
            users.updateMany(Filters.exists("role", false), Updates.set("role", "USER"));
            users.updateMany(Filters.exists("is_active", false), Updates.set("is_active", true));
        } catch (Exception e) {
            log.warn("Khởi tạo role và is_active cho users thất bại: {}", e.getMessage());
        }
    }

    /** Quyết định role khi tạo tài khoản. */
    static String roleFor(String account) {
        return ADMIN_EMAILS.contains(account) ? "ADMIN" : "USER";
    }

    private static Set<String> parseAdminEmails(String raw) {
        Set<String> emails = new HashSet<>();
        for (String email : raw.split(",")) {
            String clean = email.trim().toLowerCase(Locale.ROOT);
            if (!clean.isEmpty()) emails.add(clean);
        }
        return emails;
    }
}
