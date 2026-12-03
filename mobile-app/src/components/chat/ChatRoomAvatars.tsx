import React from 'react';
import { Image } from 'react-native';
import { Text, View } from 'tamagui';
import { useAvatar } from '../../services/avatarCache';

export function HeaderAvatar({
  userId,
  name,
  fallbackUrl,
  styles,
}: {
  userId?: string;
  name: string;
  fallbackUrl?: string;
  styles: any;
}) {
  const avatarUrl = useAvatar(userId, name, fallbackUrl);
  return (
    <View style={styles.headerAvatar}>
      {avatarUrl ? (
        <Image source={{ uri: avatarUrl }} style={styles.headerAvatarImg} />
      ) : (
        <Text style={styles.headerAvatarInitial}>{name.charAt(0).toUpperCase()}</Text>
      )}
    </View>
  );
}

export function SenderSmallAvatar({ userId, name }: { userId: string; name: string }) {
  const avatarUrl = useAvatar(userId, name);
  if (avatarUrl) {
    return (
      <Image
        source={{ uri: avatarUrl }}
        style={{ width: 16, height: 16, borderRadius: 8, marginRight: 5 }}
      />
    );
  }
  return null;
}
