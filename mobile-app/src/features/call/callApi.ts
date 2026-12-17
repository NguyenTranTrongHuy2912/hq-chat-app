/**
 * callApi.ts
 * Gọi gateway để lấy token vào phòng LiveKit của cuộc gọi.
 */
import { API_URL } from '../../config';

export interface LiveKitConnection {
  url: string;
  token: string;
  roomName: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Người nhận vừa gửi CALL_ANSWER qua WebSocket rồi mới gọi HTTP, nên gateway có thể chưa kịp
 * ghi nhận (403). Thử lại vài lần ngắn trước khi báo lỗi.
 */
export async function fetchLiveKitToken(
  callId: string,
  authToken: string,
  isCancelled: () => boolean = () => false,
): Promise<LiveKitConnection> {
  let lastError = 'Không thể lấy token cuộc gọi';
  for (let attempt = 0; attempt < 5; attempt++) {
    if (isCancelled()) throw new Error('cancelled');
    try {
      const res = await fetch(`${API_URL}/api/v1/calls/livekit-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ call_id: callId }),
      });
      if (res.ok) {
        const data = await res.json();
        return { url: data.url, token: data.token, roomName: data.room_name };
      }
      lastError = `HTTP ${res.status}`;
      if (res.status !== 403 && res.status !== 404) break; // lỗi không thể thử lại (401, 429, 503...)
    } catch (e: any) {
      lastError = e?.message || lastError;
    }
    await sleep(600);
  }
  throw new Error(lastError);
}
