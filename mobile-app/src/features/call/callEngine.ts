/**
 * callEngine.ts
 * Tiện ích cho cuộc gọi: định dạng thời gian và xin quyền mic/camera (media chạy qua LiveKit)
 */
import { PermissionsAndroid, Platform } from 'react-native';

export function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export async function requestAndroidCallPermissions(isVideo: boolean): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const perms: any[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
    if (isVideo) {
      perms.push(PermissionsAndroid.PERMISSIONS.CAMERA);
    }
    const result = await PermissionsAndroid.requestMultiple(perms);
    const audioOk =
      result[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] ===
      PermissionsAndroid.RESULTS.GRANTED;
    const videoOk =
      !isVideo ||
      result[PermissionsAndroid.PERMISSIONS.CAMERA] ===
        PermissionsAndroid.RESULTS.GRANTED;
    return audioOk && videoOk;
  } catch (err) {
    console.warn('[CallEngine] Lỗi yêu cầu quyền Android:', err);
    return false;
  }
}

