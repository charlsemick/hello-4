import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function NotificationsScreen() {
  const { notifications, markNotificationRead } = useApp();

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title="Notifications" />

      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.container}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="notifications-off-outline" size={36} color={Colors.textMuted} />
            <Text style={styles.emptyText}>Aucune notification pour le moment.</Text>
          </View>
        }
        renderItem={({ item }) => {
          const unread = !item.readAt;
          return (
            <Pressable
              style={[styles.card, unread && styles.cardUnread]}
              onPress={() => markNotificationRead(item.id)}
            >
              <View style={styles.row}>
                <Text style={styles.title}>{item.title}</Text>
                {unread ? <View style={styles.dot} /> : null}
              </View>
              <Text style={styles.body}>{item.body}</Text>
              <Text style={styles.date}>
                {new Date(item.createdAt).toLocaleString('fr-CI')}
              </Text>
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    padding: Spacing.base,
    maxWidth: 580,
    width: '100%',
    alignSelf: 'center',
    gap: Spacing.sm,
  },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.lg,
    padding: Spacing.base,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 4,
  },
  cardUnread: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryLight,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.primary },
  body: { fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },
  date: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  empty: { padding: Spacing.xl, alignItems: 'center', gap: 10 },
  emptyText: { color: Colors.textMuted, fontSize: 14 },
});
