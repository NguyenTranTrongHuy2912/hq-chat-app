import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { adminStyles as styles } from './adminStyles';
import type { AdminMenuKey } from './adminTypes';

interface AdminSidebarProps {
  activeMenu: AdminMenuKey;
  onSelectMenu: (menu: AdminMenuKey) => void;
  usersCount: number;
  roomsCount: number;
  myName: string;
  isLargeScreen: boolean;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  onBackToChat: () => void;
  onLogout: () => void;
}

export function AdminSidebar({
  activeMenu,
  onSelectMenu,
  usersCount,
  roomsCount,
  myName,
  isLargeScreen,
  isOpenMobile,
  onCloseMobile,
  onBackToChat,
  onLogout,
}: AdminSidebarProps) {
  if (!isLargeScreen && !isOpenMobile) return null;

  const selectItem = (key: AdminMenuKey) => {
    onSelectMenu(key);
    onCloseMobile();
  };

  return (
    <View style={[styles.sidebar, !isLargeScreen && styles.sidebarMobileOverlay]}>
      <View style={styles.sidebarHeader}>
        <View style={styles.brandRow}>
          <View style={styles.brandLogo}>
            <Ionicons name="shield-checkmark" size={20} color="#FFFFFF" />
          </View>
          <View>
            <Text style={styles.brandTitle}>ChatApp Admin</Text>
            <Text style={styles.brandSubtitle}>Hệ thống Quản trị v2.2</Text>
          </View>
        </View>
        {!isLargeScreen && (
          <Pressable onPress={onCloseMobile} style={styles.closeSidebarBtn}>
            <Ionicons name="close" size={22} color="#64748B" />
          </Pressable>
        )}
      </View>

      <ScrollView style={styles.sidebarMenu} showsVerticalScrollIndicator={false}>
        <Text style={styles.menuSectionLabel}>QUẢN LÝ CHÍNH</Text>

        <Pressable
          style={[styles.menuItem, activeMenu === 'users' && styles.menuItemActive]}
          onPress={() => selectItem('users')}
        >
          <Ionicons
            name="people-outline"
            size={18}
            color={activeMenu === 'users' ? '#2563EB' : '#64748B'}
          />
          <Text style={[styles.menuItemText, activeMenu === 'users' && styles.menuItemTextActive]}>
            Quản lý người dùng
          </Text>
          <View style={styles.menuBadge}>
            <Text style={styles.menuBadgeText}>{usersCount}</Text>
          </View>
        </Pressable>

        <Pressable
          style={[styles.menuItem, activeMenu === 'overview' && styles.menuItemActive]}
          onPress={() => selectItem('overview')}
        >
          <Ionicons
            name="grid-outline"
            size={18}
            color={activeMenu === 'overview' ? '#2563EB' : '#64748B'}
          />
          <Text style={[styles.menuItemText, activeMenu === 'overview' && styles.menuItemTextActive]}>
            Thống kê tổng quan
          </Text>
        </Pressable>

        <Pressable
          style={[styles.menuItem, activeMenu === 'rooms' && styles.menuItemActive]}
          onPress={() => selectItem('rooms')}
        >
          <Ionicons
            name="chatbubbles-outline"
            size={18}
            color={activeMenu === 'rooms' ? '#2563EB' : '#64748B'}
          />
          <Text style={[styles.menuItemText, activeMenu === 'rooms' && styles.menuItemTextActive]}>
            Giám sát phòng chat
          </Text>
          {roomsCount > 0 && (
            <View style={styles.menuBadge}>
              <Text style={styles.menuBadgeText}>{roomsCount}</Text>
            </View>
          )}
        </Pressable>

        <Text style={[styles.menuSectionLabel, { marginTop: 22 }]}>CẤU HÌNH HỆ THỐNG</Text>

        <Pressable
          style={[styles.menuItem, activeMenu === 'ai' && styles.menuItemActive]}
          onPress={() => selectItem('ai')}
        >
          <Ionicons
            name="sparkles-outline"
            size={18}
            color={activeMenu === 'ai' ? '#2563EB' : '#64748B'}
          />
          <Text style={[styles.menuItemText, activeMenu === 'ai' && styles.menuItemTextActive]}>
            Trợ lý HQ AI Core
          </Text>
          <View style={[styles.menuBadge, { backgroundColor: '#EEF2FF' }]}>
            <Text style={[styles.menuBadgeText, { color: '#4F46E5' }]}>Gemini</Text>
          </View>
        </Pressable>

        <Pressable
          style={[styles.menuItem, activeMenu === 'security' && styles.menuItemActive]}
          onPress={() => selectItem('security')}
        >
          <Ionicons
            name="lock-closed-outline"
            size={18}
            color={activeMenu === 'security' ? '#2563EB' : '#64748B'}
          />
          <Text style={[styles.menuItemText, activeMenu === 'security' && styles.menuItemTextActive]}>
            Bảo mật & Phân quyền
          </Text>
        </Pressable>
      </ScrollView>

      <View style={styles.sidebarFooter}>
        <View style={styles.adminProfileBox}>
          <View style={styles.adminAvatar}>
            <Text style={styles.adminAvatarText}>
              {(myName[0] || 'A').toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.adminProfileName} numberOfLines={1}>
              {myName}
            </Text>
            <Text style={styles.adminProfileRole}>Quản trị viên (ADMIN)</Text>
          </View>
        </View>

        <Pressable style={styles.backToChatBtn} onPress={onBackToChat}>
          <Ionicons name="chatbubble-ellipses-outline" size={16} color="#2563EB" />
          <Text style={styles.backToChatText}>Về giao diện Chat</Text>
        </Pressable>

        <Pressable style={styles.logoutBtn} onPress={onLogout}>
          <Ionicons name="log-out-outline" size={16} color="#DC2626" />
          <Text style={styles.logoutText}>Đăng xuất</Text>
        </Pressable>
      </View>
    </View>
  );
}
