import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { adminStyles as styles } from './adminStyles';
import type { AdminStats } from './adminTypes';

export function AdminStatsGrid({ stats }: { stats: AdminStats | null }) {
  return (
    <View style={styles.statsGrid}>
      <View style={styles.statCard}>
        <View style={styles.statHeader}>
          <Text style={styles.statTitle}>Tổng người dùng</Text>
          <View style={[styles.statIconBox, { backgroundColor: '#EFF6FF' }]}>
            <Ionicons name="people" size={16} color="#2563EB" />
          </View>
        </View>
        <Text style={styles.statValue}>{stats?.total_users ?? 0}</Text>
        <Text style={styles.statSubtext}>
          {stats?.total_active_users ?? 0} hoạt động · {stats?.online_users_count ?? 0} đang online
        </Text>
      </View>

      <View style={styles.statCard}>
        <View style={styles.statHeader}>
          <Text style={styles.statTitle}>Quản trị viên</Text>
          <View style={[styles.statIconBox, { backgroundColor: '#FEF3C7' }]}>
            <Ionicons name="shield" size={16} color="#D97706" />
          </View>
        </View>
        <Text style={styles.statValue}>{stats?.total_admins ?? 0}</Text>
        <Text style={styles.statSubtext}>Bảo vệ RBAC nghiêm ngặt</Text>
      </View>

      <View style={styles.statCard}>
        <View style={styles.statHeader}>
          <Text style={styles.statTitle}>Phòng chat & Cuộc gọi</Text>
          <View style={[styles.statIconBox, { backgroundColor: '#F3E8FF' }]}>
            <Ionicons name="chatbubbles" size={16} color="#7C3AED" />
          </View>
        </View>
        <Text style={styles.statValue}>{stats?.total_rooms ?? 0}</Text>
        <Text style={styles.statSubtext}>
          {stats?.active_calls_count ?? 0} cuộc gọi đang diễn ra
        </Text>
      </View>

      <View style={styles.statCard}>
        <View style={styles.statHeader}>
          <Text style={styles.statTitle}>Tổng tin nhắn</Text>
          <View style={[styles.statIconBox, { backgroundColor: '#DCFCE7' }]}>
            <Ionicons name="mail-unread" size={16} color="#16A34A" />
          </View>
        </View>
        <Text style={styles.statValue}>{stats?.total_messages ?? 0}</Text>
        <Text style={styles.statSubtext}>MongoDB Atlas Cloud</Text>
      </View>
    </View>
  );
}

export function AdminOverviewPanel({ stats }: { stats: AdminStats | null }) {
  return (
    <View style={styles.tableCard}>
      <Text style={styles.tableTitle}>Sức Khỏe Hạ Tầng 3 Tầng (FE · Gateway · BE)</Text>
      <Text style={styles.tableSubtitle}>
        Giám sát trạng thái kết nối gRPC, Cơ sở dữ liệu và Thời gian thực WebSocket
      </Text>
      <View style={{ marginTop: 14, flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
        <View style={styles.infoBox}>
          <Text
            style={[
              styles.infoBoxNumber,
              { color: stats?.grpc_connected ? '#16A34A' : '#D97706' },
            ]}
          >
            {stats?.grpc_connected ? 'Connected' : 'Fallback'}
          </Text>
          <Text style={styles.infoBoxLabel}>Java gRPC Backend Service</Text>
        </View>

        <View style={styles.infoBox}>
          <Text style={styles.infoBoxNumber}>{stats?.online_users_count ?? 0}</Text>
          <Text style={styles.infoBoxLabel}>Thiết bị đang kết nối WebSocket</Text>
        </View>

        <View style={styles.infoBox}>
          <Text style={styles.infoBoxNumber}>{stats?.active_calls_count ?? 0}</Text>
          <Text style={styles.infoBoxLabel}>Phiên đàm thoại WebRTC hoạt động</Text>
        </View>
      </View>
    </View>
  );
}

export function AdminAiPanel({ stats }: { stats: AdminStats | null }) {
  return (
    <View style={styles.tableCard}>
      <Text style={styles.tableTitle}>Trợ Lý Trí Tuệ Nhân Tạo HQ AI (Gemini 2.5)</Text>
      <Text style={styles.tableSubtitle}>
        Chỉ mục hóa tin nhắn bằng TF-IDF Vector Space Model và kết nối Google Gemini API
      </Text>
      <View style={{ marginTop: 14, flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
        <View style={styles.infoBox}>
          <Text style={styles.infoBoxNumber}>{stats?.vector_indexed_messages ?? 0}</Text>
          <Text style={styles.infoBoxLabel}>Vector tin nhắn đã lập chỉ mục</Text>
        </View>
        <View style={styles.infoBox}>
          <Text
            style={[
              styles.infoBoxNumber,
              { color: stats?.gemini_configured ? '#16A34A' : '#D97706' },
            ]}
          >
            {stats?.gemini_configured ? 'Gemini API Active' : 'Smart Local Engine'}
          </Text>
          <Text style={styles.infoBoxLabel}>Trạng thái động cơ suy luận AI</Text>
        </View>
        <View style={styles.infoBox}>
          <Text style={[styles.infoBoxNumber, { color: '#16A34A' }]}>Sẵn sàng</Text>
          <Text style={styles.infoBoxLabel}>Bộ lọc PII Shield bảo mật thông tin</Text>
        </View>
      </View>
    </View>
  );
}

export function AdminSecurityPanel() {
  return (
    <View style={styles.tableCard}>
      <Text style={styles.tableTitle}>Tiêu Chuẩn Bảo Mật & Quyền Riêng Tư</Text>
      <Text style={styles.tableSubtitle}>
        Bảo vệ tài khoản Quản trị viên và phân quyền RBAC đa cấp độ
      </Text>
      <View style={{ marginTop: 12 }}>
        <Text style={styles.securityItem}>
          ✓ Ẩn tài khoản Admin: Người dùng thông thường không nhìn thấy tài khoản của Quản trị viên trong tìm kiếm hay gợi ý.
        </Text>
        <Text style={styles.securityItem}>
          ✓ Chặn kết bạn tới Admin: Gateway tự động từ chối mọi yêu cầu kết bạn gửi đến tài khoản Quản trị.
        </Text>
        <Text style={styles.securityItem}>
          ✓ Bảo vệ bất khả xâm phạm: Không cho phép hạ quyền Admin xuống User hoặc tự khóa tài khoản của chính mình.
        </Text>
        <Text style={styles.securityItem}>
          ✓ Mã hóa mật khẩu chuẩn BCrypt, xác thực JWT kèm thu hồi phiên (Force Logout) tức thì qua WebSocket.
        </Text>
      </View>
    </View>
  );
}
