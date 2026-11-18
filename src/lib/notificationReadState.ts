const STORAGE_PREFIX = 'app_read_message_ids:';
const MAX_STORED_IDS = 500;

export function notificationReadId(notificationId: string): string {
  return notificationId.startsWith('message-')
    ? notificationId.slice('message-'.length)
    : notificationId;
}

export function wellnessNotificationId(type: 'pre' | 'post' | 'match', date: string): string {
  return `wellness-${type}-${date}`;
}

export function unreadNotifications<T extends { id: string }>(notifications: T[], readIds: Set<string>): T[] {
  return notifications.filter((notification) => !readIds.has(notificationReadId(notification.id)));
}

export function allNotificationReadIds(
  messageIds: Set<string>, wellnessIds: Set<string>, notifications: Array<{ id: string }>
): Set<string> {
  return new Set([...messageIds, ...wellnessIds, ...notifications.map((item) => notificationReadId(item.id))]);
}

export function readNotificationIds(storage: Storage, userId: string): Set<string> {
  const stored = storage.getItem(`${STORAGE_PREFIX}${userId}`);
  if (!stored) return new Set();
  const ids: unknown = JSON.parse(stored);
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new Error('El estado de las alertas vistas tiene un formato inválido.');
  }
  return new Set(ids);
}

export function persistNotificationIds(storage: Storage, userId: string, ids: Set<string>, today: string): Set<string> {
  const retained = [...ids].filter((id) => !/^wellness-(pre|post|match)-\d{4}-\d{2}-\d{2}$/.test(id) || id.endsWith(today));
  const saved = new Set(retained.slice(-MAX_STORED_IDS));
  storage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify([...saved]));
  return saved;
}
