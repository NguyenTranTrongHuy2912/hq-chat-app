export interface AdminStats {
  database: string;
  status: string;
  system_status: string;
  total_users: number;
  total_admins: number;
  total_active_users: number;
  total_rooms: number;
  total_messages: number;
  vector_indexed_messages: number;
  online_users_count?: number;
  active_calls_count?: number;
  gemini_configured?: boolean;
  grpc_connected?: boolean;
}

export interface AdminUserItem {
  user_id: string;
  account: string;
  display_name: string;
  role: 'ADMIN' | 'USER';
  is_active: boolean;
  avatar_url?: string;
  created_at: number;
  is_online?: boolean;
}

export interface AdminRoomItem {
  room_id: string;
  name: string;
  type: 'DIRECT' | 'GROUP';
  member_count: number;
  last_message_at: number;
  created_at: number;
}

export type AdminMenuKey = 'users' | 'overview' | 'rooms' | 'ai' | 'security';
export type FilterType = 'all' | 'admin' | 'user' | 'active' | 'suspended';
