import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export interface UserThoughtNote {
  userId: string;
  displayName?: string;
  note: string;
  createdAt: number;
  expiresAt: number;
}

interface PresenceState {
  onlineUserIds: Record<string, boolean>;
  lastSeen: Record<string, number>;
  userNotes: Record<string, UserThoughtNote>;
}

const initialState: PresenceState = {
  onlineUserIds: {},
  lastSeen: {},
  userNotes: {},
};

export const presenceSlice = createSlice({
  name: 'presence',
  initialState,
  reducers: {
    setInitialPresence: (state, action: PayloadAction<string[]>) => {
      const map: Record<string, boolean> = {};
      for (const id of action.payload) {
        map[id] = true;
      }
      state.onlineUserIds = map;
    },
    setUserPresence: (
      state,
      action: PayloadAction<{ userId: string; isOnline: boolean; lastSeen?: number }>,
    ) => {
      const { userId, isOnline, lastSeen } = action.payload;
      if (isOnline) {
        state.onlineUserIds[userId] = true;
      } else {
        delete state.onlineUserIds[userId];
        if (lastSeen) {
          state.lastSeen[userId] = lastSeen;
        }
      }
    },
    setInitialNotes: (state, action: PayloadAction<UserThoughtNote[]>) => {
      const now = Date.now();
      const map: Record<string, UserThoughtNote> = {};
      for (const item of action.payload) {
        if (item.note && (!item.expiresAt || item.expiresAt > now)) {
          map[item.userId] = item;
        }
      }
      state.userNotes = map;
    },
    setUserNote: (state, action: PayloadAction<UserThoughtNote>) => {
      const { userId, note, expiresAt } = action.payload;
      if (!note || (expiresAt && Date.now() >= expiresAt)) {
        delete state.userNotes[userId];
      } else {
        state.userNotes[userId] = action.payload;
      }
    },
    removeUserNote: (state, action: PayloadAction<{ userId: string }>) => {
      delete state.userNotes[action.payload.userId];
    },
    clearExpiredNotes: (state) => {
      const now = Date.now();
      for (const [uid, n] of Object.entries(state.userNotes)) {
        if (n.expiresAt && now >= n.expiresAt) {
          delete state.userNotes[uid];
        }
      }
    },
  },
});

export const {
  setInitialPresence,
  setUserPresence,
  setInitialNotes,
  setUserNote,
  removeUserNote,
  clearExpiredNotes,
} = presenceSlice.actions;
export default presenceSlice.reducer;
