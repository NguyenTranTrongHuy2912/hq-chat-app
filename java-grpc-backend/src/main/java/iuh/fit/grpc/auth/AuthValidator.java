package iuh.fit.grpc.auth;

import io.grpc.Status;
import iuh.fit.grpc.common.Rpc;

import java.util.Locale;
import java.util.regex.Pattern;

/** Quy tắc nhập liệu dùng chung cho đăng ký, đặt lại và đổi mật khẩu. */
final class AuthValidator {
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    static final int MAX_DISPLAY_NAME = 50;
    static final int MIN_PASSWORD = 6;
    static final int MAX_PASSWORD = 64;

    private AuthValidator() {
    }

    static String normalizeEmail(String raw) {
        return raw.trim().toLowerCase(Locale.ROOT);
    }

    static boolean isValidEmail(String email) {
        return email.length() <= 254 && EMAIL.matcher(email).matches();
    }

    static String requireValidEmail(String raw) {
        String account = normalizeEmail(raw);
        if (!isValidEmail(account)) {
            throw Rpc.error(Status.INVALID_ARGUMENT, "Email không hợp lệ");
        }
        return account;
    }

    static String requirePassword(String password) {
        if (password.length() < MIN_PASSWORD || password.length() > MAX_PASSWORD) {
            throw Rpc.error(Status.INVALID_ARGUMENT,
                    "Mật khẩu phải từ " + MIN_PASSWORD + " đến " + MAX_PASSWORD + " ký tự");
        }
        return password;
    }

    static String requireOtpCode(String raw) {
        String code = raw.trim();
        if (code.isEmpty()) {
            throw Rpc.error(Status.INVALID_ARGUMENT, "Thiếu mã OTP");
        }
        return code;
    }
}
