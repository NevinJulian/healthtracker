import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { listFoodProducts, type FoodProduct } from '../db/database';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';

export function ProductRow({ product, onPress }: { product: FoodProduct; onPress: () => void }) {
  const rowStyles = useRowStyles();
  return (
    <TouchableOpacity style={rowStyles.row} onPress={onPress} accessibilityRole="button">
      <Text style={rowStyles.rowText}>{product.name}</Text>
      <Text style={rowStyles.rowSub}>
        {`${Math.round(product.kcal_100g * 10) / 10} kcal per 100 ${product.unit}`}
      </Text>
    </TouchableOpacity>
  );
}

export default function SavedProductList({ onPick }: { onPick: (product: FoodProduct) => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [products, setProducts] = useState<FoodProduct[] | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        setProducts(await listFoodProducts());
      } catch (err) {
        console.error('SavedProductList: listFoodProducts error', err);
        setProducts([]);
        Alert.alert('Could not load products', 'The saved products could not be read.');
      }
    })();
  }, []);

  const needle = query.trim().toLowerCase();
  const matches = products?.filter((p) => p.name.toLowerCase().includes(needle)) ?? [];

  return (
    <View style={styles.list}>
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        accessibilityLabel="Search saved products"
        placeholder="Search saved products"
        placeholderTextColor={colors.textMuted}
      />
      {products?.length === 0 ? <Text style={styles.hint}>No saved products yet.</Text> : null}
      {products?.length && matches.length === 0 ? <Text style={styles.hint}>No product matches.</Text> : null}
      {matches.map((p) => (
        <ProductRow key={p.id} product={p} onPress={() => onPick(p)} />
      ))}
    </View>
  );
}

export const useRowStyles = makeStyles((colors) => ({
  row: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line2,
    backgroundColor: colors.surface,
  },
  rowText: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: colors.textPrimary,
  },
  rowSub: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
  },
}));

const useStyles = makeStyles((colors) => ({
  list: {
    gap: Spacing.sm,
  },
  input: {
    backgroundColor: colors.canvasSunken,
    color: colors.textPrimary,
    borderRadius: Radius.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line2,
  },
  hint: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textMuted,
  },
}));
