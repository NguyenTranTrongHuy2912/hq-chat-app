import React from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { adminStyles as styles } from './adminStyles';
import type { AdminRoomItem } from './adminTypes';

interface AdminRoomsSectionProps {
  rooms: AdminRoomItem[];
  isLoading: boolean;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  typeFilter: 'all' | 'DIRECT' | 'GROUP';
  onChangeTypeFilter: (f: 'all' | 'DIRECT' | 'GROUP') => void;
}

export function AdminRoomsSection({
  rooms,
  isLoading,
  searchQuery,
  onChangeSearch,
  typeFilter,
  onChangeTypeFilter,
}: AdminRoomsSectionProps) {
  const filtered = rooms.filter((r) => {
    if (typeFilter !== 'all' && r.type !== typeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return r.name.toLowerCase().includes(q) || r.room_id.toLowerCase().includes(q);
    }
    return true;
  });

  const formatTime = (ts: number) => {
    if (!ts) return 'Chưa có hoạt động';
    const d = new Date(ts);
    return `${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${d.toLocaleDateString('vi-VN')}`;
  };

  return (
    <View style={styles.tableCard}>
      <View style={styles.tableHeader}>
        <View>
          <Text style={styles.tableTitle}>Giám Sát Phòng Chat (Metadata)</Text>
          <Text style={styles.tableSubtitle}>
            Theo dõi cấu trúc phòng và hoạt động gần nhất — bảo mật tuyệt đối nội dung tin nhắn riêng tư
          </Text>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={16} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Tìm theo tên phòng..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={onChangeSearch}
          />
        </View>
      </View>

      <View style={[styles.filterRow, { flexWrap: 'wrap', gap: 8 }]}>
        {[
          { key: 'all', label: `Tất cả (${rooms.length})` },
          { key: 'GROUP', label: `Nhóm (${rooms.filter((r) => r.type === 'GROUP').length})` },
          { key: 'DIRECT', label: `Trực tiếp 1-1 (${rooms.filter((r) => r.type === 'DIRECT').length})` },
        ].map((f) => (
          <Pressable
            key={f.key}
            style={[styles.filterChip, typeFilter === f.key && styles.filterChipActive]}
            onPress={() => onChangeTypeFilter(f.key as any)}
          >
            <Text style={[styles.filterChipText, typeFilter === f.key && styles.filterChipTextActive]}>
              {f.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {isLoading ? (
        <ActivityIndicator size="large" color="#2563EB" style={{ marginVertical: 30 }} />
      ) : filtered.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="chatbubbles-outline" size={40} color="#CBD5E1" />
          <Text style={styles.emptyText}>Không có phòng chat nào phù hợp.</Text>
        </View>
      ) : (
        <View style={styles.usersListContainer}>
          {filtered.map((room) => (
            <View key={room.room_id} style={styles.userRow}>
              <View style={styles.userInfoCol}>
                <View
                  style={[
                    styles.userAvatarCircle,
                    room.type === 'GROUP' && styles.userAvatarCircleAdmin,
                  ]}
                >
                  <Ionicons
                    name={room.type === 'GROUP' ? 'people' : 'person'}
                    size={18}
                    color={room.type === 'GROUP' ? '#1D4ED8' : '#475569'}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.userNameRow}>
                    <Text style={styles.userNameText} numberOfLines={1}>
                      {room.name}
                    </Text>
                    <View
                      style={[
                        styles.roleBadge,
                        room.type === 'GROUP' ? styles.roleBadgeAdmin : styles.roleBadgeUser,
                      ]}
                    >
                      <Text
                        style={[
                          styles.roleBadgeText,
                          room.type === 'GROUP' ? styles.roleBadgeTextAdmin : styles.roleBadgeTextUser,
                        ]}
                      >
                        {room.type === 'GROUP' ? 'NHÓM' : '1-1'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.userEmailText}>
                    {room.member_count} thành viên · Hoạt động: {formatTime(room.last_message_at)}
                  </Text>
                </View>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
