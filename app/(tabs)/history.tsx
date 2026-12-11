import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, ScreenHeader, TransactionRow } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { Colors, Radii, Spacing } from '@/theme/tokens';

type FilterType = 'ALL' | 'OUT' | 'IN' | 'BILLS' | 'COFFRE';

export default function HistoryScreen() {
  const { t, transactions } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterType>('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((item) => {
      if (filter === 'OUT' && item.direction !== 'OUT') return false;
      if (filter === 'IN' && item.direction !== 'IN') return false;
      if (
        filter === 'BILLS' &&
        item.txType !== 'BILL_PAYMENT' &&
        item.txType !== 'AIRTIME'
      ) {
        return false;
      }
      if (filter === 'COFFRE' && item.txType !== 'COFFRE_TRANSFER') return false;
      if (!q) return true;
      return (
        item.counterpartyName.toLowerCase().includes(q) ||
        item.referenceCode.toLowerCase().includes(q) ||
        (item.counterpartyPhone ?? '').includes(q)
      );
    });
  }, [transactions, search, filter]);

  const chips: { key: FilterType; label: string }[] = [
    { key: 'ALL', label: 'Tout' },
    { key: 'OUT', label: 'Envoyé' },
    { key: 'IN', label: 'Reçu' },
    { key: 'BILLS', label: 'Factures' },
    { key: 'COFFRE', label: 'Coffre' },
  ];

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={t.tabHistory} showBack={false} />

      <View style={styles.container}>
        <TextInput
          style={styles.search}
          placeholder="Rechercher un nom, numéro ou référence..."
          placeholderTextColor={Colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />

        <View style={styles.chipsRow}>
          {chips.map((c) => (
            <Pressable
              key={c.key}
              onPress={() => setFilter(c.key)}
              style={[styles.chip, filter === c.key && styles.chipActive]}
            >
              <Text style={[styles.chipText, filter === c.key && styles.chipTextActive]}>
                {c.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          style={styles.list}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyText}>Aucune opération trouvée.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <TransactionRow
              item={item}
              onPress={() =>
                router.push({
                  pathname: '/transfer/receipt',
                  params: {
                    referenceCode: item.referenceCode,
                    counterpartyName: item.counterpartyName,
                    amountXof: String(item.amountXof),
                    feeXof: String(item.feeXof),
                    status: item.status,
                    createdAt: item.createdAt,
                    txType: item.txType,
                  },
                })
              }
            />
          )}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    flex: 1,
    paddingHorizontal: Spacing.base,
    maxWidth: 580,
    width: '100%',
    alignSelf: 'center',
    gap: Spacing.md,
  },
  search: {
    height: 46,
    backgroundColor: Colors.card,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    fontSize: 14,
    color: Colors.textPrimary,
  },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.full,
    backgroundColor: Colors.subtle,
  },
  chipActive: { backgroundColor: Colors.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  chipTextActive: { color: Colors.white },
  list: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  empty: { padding: Spacing.xl, alignItems: 'center' },
  emptyText: { color: Colors.textMuted, fontSize: 14 },
});
