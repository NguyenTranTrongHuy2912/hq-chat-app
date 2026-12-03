import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { adminStyles as styles } from './adminStyles';
import type { AdminUserItem, FilterType } from './adminTypes';

interface AdminUsersSectionProps {
  users: AdminUserItem[];
  filteredUsers: AdminUserItem[];
  myAccount: string | null;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  currentFilter: FilterType;
  onChangeFilter: (f: FilterType) => void;
  isLoading: boolean;
  actionLoadingId: string | null;
  onPromoteToAdmin: (u: AdminUserItem) => void;
  onForceLogout: (u: AdminUserItem) => void;
  onToggleStatus: (u: AdminUserItem) => void;
  onDeleteUser: (u: AdminUserItem) => void;
}

export function AdminUsersSection({
  users,
  filteredUsers,
  myAccount,
  searchQuery,
  onChangeSearch,
  currentFilter,
  onChangeFilter,
  isLoading,
  actionLoadingId,
  onPromoteToAdmin,
  onForceLogout,
  onToggleStatus,
  onDeleteUser,
}: AdminUsersSectionProps) {
  return (
    <View style={styles.tableCard}>
      <View style={styles.tableHeader}>
        <View>
          <Text style={styles.tableTitle}>Danh sách tài khoản</Text>
          <Text style={styles.tableSubtitle}>
            Quản lý phân quyền RBAC, trạng thái phiên đăng nhập và bảo mật tài khoản
          </Text>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={16} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm theo tên hoặc email..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={onChangeSearch}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => onChangeSearch('')}>
              <Ionicons name="close-circle" size={16} color="#94A3B8" />
            </Pressable>
          )}
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
        {[
          { key: 'all', label: `Tất cả (${users.length})` },
          { key: 'admin', label: `Quản trị (${users.filter((u) => u.role === 'ADMIN').length})` },
          { key: 'user', label: `Thành viên (${users.filter((u) => u.role === 'USER').length})` },
          { key: 'active', label: `Hoạt động (${users.filter((u) => u.is_active).length})` },
          { key: 'suspended', label: `Bị khóa (${users.filter((u) => !u.is_active).length})` },
        ].map((f) => (
          <Pressable
            key={f.key}
            style={[styles.filterChip, currentFilter === f.key && styles.filterChipActive]}
            onPress={() => onChangeFilter(f.key as FilterType)}
          >
            <Text style={[styles.filterChipText, currentFilter === f.key && styles.filterChipTextActive]}>
              {f.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {isLoading ? (
        <ActivityIndicator size="large" color="#2563EB" style={{ marginVertical: 30 }} />
      ) : filteredUsers.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="people-outline" size={40} color="#CBD5E1" />
          <Text style={styles.emptyText}>Không tìm thấy tài khoản nào phù hợp.</Text>
        </View>
      ) : (
        <View style={styles.usersListContainer}>
          {filteredUsers.map((item) => {
            const isSelf = item.user_id === myAccount;
            const isBusy = actionLoadingId === item.user_id;

            return (
              <View key={item.user_id} style={styles.userRow}>
                <View style={styles.userInfoCol}>
                  <View
                    style={[
                      styles.userAvatarCircle,
                      item.role === 'ADMIN' && styles.userAvatarCircleAdmin,
                    ]}
                  >
                    <Text style={styles.userAvatarLetter}>
                      {(item.display_name?.[0] || item.account?.[0] || 'U').toUpperCase()}
                    </Text>
                    {item.is_online && <View style={styles.onlineDotSmall} />}
                  </View>

                  <View style={{ flex: 1 }}>
                    <View style={styles.userNameRow}>
                      <Text style={styles.userNameText} numberOfLines={1}>
                        {item.display_name || item.account.split('@')[0]}
                      </Text>
                      <View
                        style={[
                          styles.roleBadge,
                          item.role === 'ADMIN' ? styles.roleBadgeAdmin : styles.roleBadgeUser,
                        ]}
                      >
                        <Text
                          style={[
                            styles.roleBadgeText,
                            item.role === 'ADMIN' ? styles.roleBadgeTextAdmin : styles.roleBadgeTextUser,
                          ]}
                        >
                          {item.role}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadgeSmall,
                          item.is_active ? styles.statusBadgeActive : styles.statusBadgeSuspended,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeTextSmall,
                            { color: item.is_active ? '#15803D' : '#B91C1C' },
                          ]}
                        >
                          {item.is_active ? 'Hoạt động' : 'Đã khóa'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.userEmailText} numberOfLines={1}>
                      {item.account}
                    </Text>
                  </View>
                </View>

                <View style={styles.actionsCol}>
                  {isBusy ? (
                    <ActivityIndicator size="small" color="#2563EB" />
                  ) : isSelf ? (
                    <View style={styles.protectedBadge}>
                      <Ionicons name="shield-checkmark" size={14} color="#16A34A" />
                      <Text style={{ fontSize: 12, color: '#15803D', marginLeft: 6, fontWeight: '600' }}>
                        Tài khoản của bạn (Được bảo vệ)
                      </Text>
                    </View>
                  ) : (
                    <>
                      {item.role !== 'ADMIN' && (
                        <Pressable
                          style={[styles.actionChipBtn, styles.btnPromote]}
                          onPress={() => onPromoteToAdmin(item)}
                        >
                          <Ionicons name="arrow-up-circle-outline" size={14} color="#4F46E5" />
                          <Text style={[styles.actionChipText, { color: '#4F46E5' }]}>Lên Admin</Text>
                        </Pressable>
                      )}

                      {item.is_online && (
                        <Pressable
                          style={[styles.actionChipBtn, styles.btnForceLogout]}
                          onPress={() => onForceLogout(item)}
                        >
                          <Ionicons name="power-outline" size={14} color="#B45309" />
                          <Text style={[styles.actionChipText, { color: '#B45309' }]}>Ngắt phiên</Text>
                        </Pressable>
                      )}

                      <Pressable
                        style={[
                          styles.actionChipBtn,
                          item.is_active ? styles.btnLock : styles.btnUnlock,
                        ]}
                        onPress={() => onToggleStatus(item)}
                      >
                        <Ionicons
                          name={item.is_active ? 'lock-closed-outline' : 'lock-open-outline'}
                          size={13}
                          color={item.is_active ? '#DC2626' : '#16A34A'}
                        />
                        <Text
                          style={[
                            styles.actionChipText,
                            { color: item.is_active ? '#DC2626' : '#16A34A' },
                          ]}
                        >
                          {item.is_active ? 'Khóa' : 'Mở khóa'}
                        </Text>
                      </Pressable>

                      <Pressable
                        style={styles.actionDeleteIconBtn}
                        onPress={() => onDeleteUser(item)}
                        hitSlop={8}
                      >
                        <Ionicons name="trash-outline" size={16} color="#94A3B8" />
                      </Pressable>
                    </>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
