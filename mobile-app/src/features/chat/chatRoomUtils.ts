import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import type { PickedImage } from './useSendImage';

export const HQ_AI_BOT_ID = 'hq_ai_bot';
export const MAX_IMAGES_PER_PICK = 5;
export const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '😡', '🔥', '🎉'];

const EMOJI_REGEX = /^(\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F|\u200D){1,8}$/u;

export function isOnlyEmoji(text: string): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (/[a-zA-Z0-9\.,!\?@#\$%\^&\*\(\)_+\-=\[\]\{\};':"\\|<>\/~`]/.test(trimmed)) {
    return false;
  }
  return EMOJI_REGEX.test(trimmed);
}

export const toPicked = (a: ImagePicker.ImagePickerAsset): PickedImage => ({
  uri: a.uri,
  type: a.type === 'video' ? 'video' : 'image',
  width: a.width,
  height: a.height,
  mimeType: a.mimeType,
  duration: a.duration ? Math.round(a.duration * 1000) : undefined,
});

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'Tệp đính kèm';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getFileIcon(fileName?: string): keyof typeof Ionicons.glyphMap {
  if (!fileName) return 'document-attach';
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'document-text';
  if (lower.endsWith('.doc') || lower.endsWith('.docx')) return 'document';
  if (lower.endsWith('.xls') || lower.endsWith('.xlsx') || lower.endsWith('.csv')) return 'grid';
  if (lower.endsWith('.ppt') || lower.endsWith('.pptx')) return 'easel';
  if (
    lower.endsWith('.zip') ||
    lower.endsWith('.rar') ||
    lower.endsWith('.7z') ||
    lower.endsWith('.tar')
  ) {
    return 'archive';
  }
  return 'document-attach';
}

export function getFileColor(fileName?: string): string {
  if (!fileName) return '#64748B';
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return '#EF4444';
  if (lower.endsWith('.doc') || lower.endsWith('.docx')) return '#2563EB';
  if (lower.endsWith('.xls') || lower.endsWith('.xlsx') || lower.endsWith('.csv')) return '#10B981';
  if (lower.endsWith('.ppt') || lower.endsWith('.pptx')) return '#F59E0B';
  if (lower.endsWith('.zip') || lower.endsWith('.rar') || lower.endsWith('.7z')) return '#8B5CF6';
  return '#64748B';
}
