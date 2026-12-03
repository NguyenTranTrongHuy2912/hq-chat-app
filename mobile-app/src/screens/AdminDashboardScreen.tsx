import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { API_URL } from '../config';
import { logout, setUser } from '../features/session/sessionSlice';
import { loadSession, saveSession } from '../features/session/sessionStorage';
import { adminStyles as styles } from '../components/admin/adminStyles';
import type {
  AdminMenuKey,
  AdminRoomItem,
  AdminStats,
  AdminUserItem,
  FilterType,
} from '../components/admin/adminTypes';
import { AdminSidebar } from '../components/admin/AdminSidebar';
import { AdminUsersSection } from '../components/admin/AdminUsersSection';
import { AdminRoomsSection } from '../components/admin/AdminRoomsSection';
import {
  AdminAiPanel,
  AdminOverviewPanel,
  AdminSecurityPanel,
  AdminStatsGrid,
} from '../components/admin/AdminSystemPanels';
import { AddUserOtpModal } from '../components/admin/AddUserOtpModal';

export default function AdminDashboardScreen() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 860;

  const token = useAppSelector((state) => state.session.token);
  const myName = useAppSelector((state) => state.session.displayName) || 'Administrator';
  const myAccount = useAppSelector((state) => state.session.userId);
  const myRole = useAppSelector((state) => state.session.role);

  useEffect(() => {
    if (myRole !== 'ADMIN') {
      Alert.alert(
        'Từ chối truy cập',
        'Khu vực này chỉ dành riêng cho Quản trị viên hệ thống. Người dùng không có quyền truy cập.'
      );
      router.replace('/(app)/(tabs)/rooms');
    }
  }, [myRole, router]);

  const topSafePadding = Math.max(
    insets.top,
    Platform.OS === 'android' ? StatusBar.currentHeight || 28 : 20
  );

  const [activeMenu, setActiveMenu] = useState<AdminMenuKey>('users');
  const [isSidebarOpenMobile, setIsSidebarOpenMobile] = useState(false);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [rooms, setRooms] = useState<AdminRoomItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roomSearchQuery, setRoomSearchQuery] = useState('');
  const [roomTypeFilter, setRoomTypeFilter] = useState<'all' | 'DIRECT' | 'GROUP'>('all');
  const [currentFilter, setCurrentFilter] = useState<FilterType>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Modal Thêm người dùng mới với xác thực OTP
  const [showAddModal, setShowAddModal] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'USER' | 'ADMIN'>('USER');
  const [isSubmittingNewUser, setIsSubmittingNewUser] = useState(false);
  const [otpStep, setOtpStep] = useState<'form' | 'otp'>('form');
  const [otpCode, setOtpCode] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);

  const fetchData = useCallback(async () => {
    if (!token) return;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const usersUrl = searchQuery.trim()
        ? `${API_URL}/api/v1/admin/users?q=${encodeURIComponent(searchQuery.trim())}`
        : `${API_URL}/api/v1/admin/users`;

      const [statsRes, usersRes, roomsRes] = await Promise.all([
        fetch(`${API_URL}/api/v1/admin/stats`, { headers }),
        fetch(usersUrl, { headers }),
        fetch(`${API_URL}/api/v1/admin/rooms`, { headers }),
      ]);

      if (statsRes.status === 403) {
        Alert.alert(
          'Thông báo phân quyền',
          'Tài khoản của bạn hiện là Thành viên (USER). Đang chuyển hướng về giao diện chat.'
        );
        const stored = await loadSession();
        if (stored) {
          const u = { ...stored, role: 'USER' as const };
          await saveSession(u).catch(() => {});
          dispatch(setUser(u));
        }
        router.replace('/(app)/(tabs)/rooms');
        return;
      }

      if (statsRes.ok) setStats(await statsRes.json());
      if (usersRes.ok) {
        const usersData = await usersRes.json();
        setUsers(usersData.users || []);
      }
      if (roomsRes.ok) {
        const roomsData = await roomsRes.json();
        setRooms(roomsData.rooms || []);
      }
    } catch (e) {
      console.error('Lỗi tải dữ liệu quản trị:', e);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [token, searchQuery, dispatch, router]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const onRefresh = () => {
    setIsRefreshing(true);
    fetchData();
  };

  const handlePromoteToAdmin = (targetUser: AdminUserItem) => {
    Alert.alert(
      'Thăng cấp Quản trị viên',
      `Bạn có chắc muốn cấp quyền ADMIN cho "${targetUser.display_name}"? Hành động này không thể tự hạ cấp sau đó.`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Cấp quyền ADMIN',
          onPress: async () => {
            setActionLoadingId(targetUser.user_id);
            try {
              const res = await fetch(`${API_URL}/api/v1/admin/users/${targetUser.user_id}/role`, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ role: 'ADMIN' }),
              });
              if (res.ok) {
                Alert.alert('Thành công', `Đã thăng cấp "${targetUser.display_name}" lên ADMIN.`);
                fetchData();
              } else {
                const err = await res.json().catch(() => ({}));
                Alert.alert('Lỗi', err.detail || 'Không thể cập nhật quyền.');
              }
            } catch {
              Alert.alert('Lỗi', 'Lỗi kết nối máy chủ.');
            } finally {
              setActionLoadingId(null);
            }
          },
        },
      ]
    );
  };

  const handleForceLogout = (targetUser: AdminUserItem) => {
    Alert.alert(
      'Ngắt phiên đăng nhập',
      `Buộc tài khoản "${targetUser.display_name}" đăng xuất khỏi tất cả thiết bị hiện tại?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Ngắt phiên',
          style: 'destructive',
          onPress: async () => {
            setActionLoadingId(targetUser.user_id);
            try {
              const res = await fetch(
                `${API_URL}/api/v1/admin/users/${targetUser.user_id}/force-logout`,
                {
                  method: 'POST',
                  headers: { Authorization: `Bearer ${token}` },
                }
              );
              if (res.ok) {
                Alert.alert('Thành công', 'Đã thu hồi phiên đăng nhập.');
                fetchData();
              } else {
                const err = await res.json().catch(() => ({}));
                Alert.alert('Lỗi', err.detail || 'Không thể ngắt phiên.');
              }
            } catch {
              Alert.alert('Lỗi', 'Lỗi kết nối máy chủ.');
            } finally {
              setActionLoadingId(null);
            }
          },
        },
      ]
    );
  };

  const handleToggleStatus = (targetUser: AdminUserItem) => {
    if (targetUser.user_id === myAccount) {
      Alert.alert('Không thể thực hiện', 'Bạn không thể tự khóa tài khoản của chính mình.');
      return;
    }
    const newStatus = !targetUser.is_active;
    const actionText = newStatus ? 'mở khóa tài khoản' : 'tạm khóa tài khoản';

    Alert.alert(
      'Xác nhận trạng thái',
      `Bạn có chắc chắn muốn ${actionText} của "${targetUser.display_name}"?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Đồng ý',
          style: newStatus ? 'default' : 'destructive',
          onPress: async () => {
            setActionLoadingId(targetUser.user_id);
            try {
              const res = await fetch(
                `${API_URL}/api/v1/admin/users/${targetUser.user_id}/status`,
                {
                  method: 'PATCH',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({ is_active: newStatus }),
                }
              );
              if (res.ok) {
                Alert.alert('Thành công', `Đã ${actionText}!`);
                fetchData();
              } else {
                const errData = await res.json().catch(() => ({}));
                Alert.alert('Lỗi', errData.detail || 'Không thể thay đổi trạng thái.');
              }
            } catch {
              Alert.alert('Lỗi', 'Lỗi kết nối máy chủ.');
            } finally {
              setActionLoadingId(null);
            }
          },
        },
      ]
    );
  };

  const handleDeleteUser = (targetUser: AdminUserItem) => {
    Alert.alert(
      'Khóa & Vô hiệu hóa tài khoản',
      `Tài khoản "${targetUser.display_name}" (${targetUser.account}) sẽ bị vô hiệu hóa an toàn và ngắt kết nối ngay lập tức. Tiếp tục?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Vô hiệu hóa',
          style: 'destructive',
          onPress: async () => {
            setActionLoadingId(targetUser.user_id);
            try {
              const res = await fetch(`${API_URL}/api/v1/admin/users/${targetUser.user_id}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${token}` },
              });
              if (res.ok) {
                Alert.alert('Thành công', 'Đã vô hiệu hóa tài khoản an toàn.');
                fetchData();
              } else {
                const errData = await res.json().catch(() => ({}));
                Alert.alert('Lỗi', errData.detail || 'Không thể vô hiệu hóa tài khoản.');
              }
            } catch {
              Alert.alert('Lỗi', 'Lỗi kết nối máy chủ.');
            } finally {
              setActionLoadingId(null);
            }
          },
        },
      ]
    );
  };

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setTimeout(() => setOtpCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [otpCooldown]);

  const handleRequestOtpForNewUser = async () => {
    const cleanMail = newEmail.trim().toLowerCase();
    if (!cleanMail || !cleanMail.includes('@') || !cleanMail.includes('.')) {
      Alert.alert('Thông báo', 'Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      Alert.alert('Thông báo', 'Mật khẩu phải có độ dài ít nhất 6 ký tự.');
      return;
    }

    setIsSendingOtp(true);
    try {
      const res = await fetch(`${API_URL}/api/v1/admin/request-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          account: cleanMail,
          display_name: newName.trim() || cleanMail.split('@')[0],
        }),
      });
      const data = await res.json();
      if (res.ok) {
        Alert.alert(
          'Đã gửi mã OTP',
          `Mã xác thực OTP đã được gửi đến "${cleanMail}". Vui lòng kiểm tra hộp thư đến hoặc Spam.`,
          [{ text: 'Nhập mã ngay' }]
        );
        setOtpStep('otp');
        setOtpCooldown(60);
        setOtpCode('');
      } else {
        Alert.alert('Lỗi', data.detail || 'Không thể gửi mã xác thực OTP.');
      }
    } catch {
      Alert.alert('Lỗi', 'Lỗi kết nối máy chủ khi gửi mã OTP.');
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleCreateUser = async () => {
    if (!otpCode.trim() || otpCode.trim().length < 4) {
      Alert.alert('Thông báo', 'Vui lòng nhập mã xác thực OTP đã được gửi về email.');
      return;
    }
    setIsSubmittingNewUser(true);
    try {
      const res = await fetch(`${API_URL}/api/v1/admin/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          account: newEmail.trim().toLowerCase(),
          display_name: newName.trim() || newEmail.split('@')[0],
          password: newPassword,
          role: newRole,
          otp_code: otpCode.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        Alert.alert('Thành công', 'Đã xác thực OTP và tạo tài khoản người dùng mới thành công!');
        setShowAddModal(false);
        setNewEmail('');
        setNewName('');
        setNewPassword('');
        setOtpCode('');
        setOtpStep('form');
        setNewRole('USER');
        fetchData();
      } else {
        Alert.alert('Lỗi', data.detail || 'Mã xác thực OTP không đúng hoặc đã hết hạn.');
      }
    } catch {
      Alert.alert('Lỗi', 'Lỗi kết nối máy chủ khi xác thực tạo tài khoản.');
    } finally {
      setIsSubmittingNewUser(false);
    }
  };

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (currentFilter === 'admin') return u.role === 'ADMIN';
      if (currentFilter === 'user') return u.role === 'USER';
      if (currentFilter === 'active') return u.is_active;
      if (currentFilter === 'suspended') return !u.is_active;
      return true;
    });
  }, [users, currentFilter]);

  const handleLogout = () => {
    Alert.alert('Đăng xuất', 'Bạn muốn đăng xuất khỏi tài khoản Quản trị viên?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Đăng xuất',
        style: 'destructive',
        onPress: () => {
          dispatch(logout());
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  const pageTitle =
    activeMenu === 'users'
      ? 'Quản Lý Người Dùng'
      : activeMenu === 'overview'
      ? 'Tổng Quan Hệ Thống'
      : activeMenu === 'rooms'
      ? 'Giám Sát Phòng Chat'
      : activeMenu === 'ai'
      ? 'Cấu Hình HQ AI'
      : 'Bảo Mật & Phân Quyền';

  return (
    <View style={[styles.root, { paddingTop: topSafePadding }]}>
      <View style={styles.bodyLayout}>
        <AdminSidebar
          activeMenu={activeMenu}
          onSelectMenu={setActiveMenu}
          usersCount={users.length}
          roomsCount={rooms.length}
          myName={myName}
          isLargeScreen={isLargeScreen}
          isOpenMobile={isSidebarOpenMobile}
          onCloseMobile={() => setIsSidebarOpenMobile(false)}
          onBackToChat={() => router.replace('/(app)/(tabs)/rooms')}
          onLogout={handleLogout}
        />

        {!isLargeScreen && isSidebarOpenMobile && (
          <Pressable
            style={styles.mobileBackdrop}
            onPress={() => setIsSidebarOpenMobile(false)}
          />
        )}

        <View style={styles.mainArea}>
          <View style={styles.topBar}>
            <View style={styles.topBarLeft}>
              {!isLargeScreen && (
                <Pressable
                  style={styles.hamburgerBtn}
                  onPress={() => setIsSidebarOpenMobile(true)}
                >
                  <Ionicons name="menu" size={24} color="#0F172A" />
                </Pressable>
              )}
              <View>
                <Text style={styles.pageTitle}>{pageTitle}</Text>
                <Text style={styles.breadcrumb}>Bảng điều khiển / {activeMenu}</Text>
              </View>
            </View>

            <View style={styles.topBarRight}>
              <View style={styles.statusPill}>
                <View style={styles.statusDot} />
                <Text style={styles.statusPillText}>{stats?.system_status || 'Healthy'}</Text>
              </View>

              <Pressable
                style={styles.addBtnPrimary}
                onPress={() => {
                  setOtpStep('form');
                  setShowAddModal(true);
                }}
              >
                <Ionicons name="person-add" size={16} color="#FFFFFF" />
                <Text style={styles.addBtnText}>Thêm người dùng</Text>
              </Pressable>
            </View>
          </View>

          <ScrollView
            style={styles.mainScroll}
            contentContainerStyle={styles.mainScrollContent}
            refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
            showsVerticalScrollIndicator={false}
          >
            <AdminStatsGrid stats={stats} />

            {activeMenu === 'users' && (
              <AdminUsersSection
                users={users}
                filteredUsers={filteredUsers}
                myAccount={myAccount}
                searchQuery={searchQuery}
                onChangeSearch={setSearchQuery}
                currentFilter={currentFilter}
                onChangeFilter={setCurrentFilter}
                isLoading={isLoading}
                actionLoadingId={actionLoadingId}
                onPromoteToAdmin={handlePromoteToAdmin}
                onForceLogout={handleForceLogout}
                onToggleStatus={handleToggleStatus}
                onDeleteUser={handleDeleteUser}
              />
            )}

            {activeMenu === 'overview' && <AdminOverviewPanel stats={stats} />}

            {activeMenu === 'rooms' && (
              <AdminRoomsSection
                rooms={rooms}
                isLoading={isLoading}
                searchQuery={roomSearchQuery}
                onChangeSearch={setRoomSearchQuery}
                typeFilter={roomTypeFilter}
                onChangeTypeFilter={setRoomTypeFilter}
              />
            )}

            {activeMenu === 'ai' && <AdminAiPanel stats={stats} />}

            {activeMenu === 'security' && <AdminSecurityPanel />}
          </ScrollView>
        </View>
      </View>

      <AddUserOtpModal
        visible={showAddModal}
        onClose={() => {
          setShowAddModal(false);
          setOtpStep('form');
        }}
        otpStep={otpStep}
        onBackToForm={() => setOtpStep('form')}
        newEmail={newEmail}
        onChangeEmail={setNewEmail}
        newName={newName}
        onChangeName={setNewName}
        newPassword={newPassword}
        onChangePassword={setNewPassword}
        newRole={newRole}
        onChangeRole={setNewRole}
        otpCode={otpCode}
        onChangeOtp={setOtpCode}
        otpCooldown={otpCooldown}
        isSendingOtp={isSendingOtp}
        isSubmittingNewUser={isSubmittingNewUser}
        onRequestOtp={handleRequestOtpForNewUser}
        onCreateUser={handleCreateUser}
      />
    </View>
  );
}
