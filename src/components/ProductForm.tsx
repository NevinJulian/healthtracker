import React, { useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { upsertFoodProduct, type FoodProduct } from '../db/database';
import type { ProductDraft } from '../api/barcodeLookup';
import { Colors, Radius, Spacing, Typography } from '../theme/tokens';
import Button from './Button';
import { validateProductForm, type ProductFormField, type ProductFormFields } from './productInput';

export interface ProductFormProps {
  barcode: string | null;
  /** Set when editing a remembered product, so the same row is updated. */
  productId?: number;
  initial?: Partial<ProductDraft>;
  notice?: string | null;
  onSaved: (product: FoodProduct) => void;
  onCancel: () => void;
}

const FIELD_LABELS: Record<ProductFormField, string> = {
  name: 'Name',
  kcal: 'Calories (kcal)',
  protein: 'Protein (g)',
  carbs: 'Carbs (g)',
  fat: 'Fat (g)',
  packageG: 'Package size (g, optional)',
};

const FIELD_ORDER: ProductFormField[] = ['name', 'kcal', 'protein', 'carbs', 'fat', 'packageG'];

const text = (value: number | null | undefined) => (value == null ? '' : String(value));

export default function ProductForm({ barcode, productId, initial, notice, onSaved, onCancel }: ProductFormProps) {
  const [fields, setFields] = useState<ProductFormFields>(() => ({
    name: initial?.name ?? '',
    kcal: text(initial?.kcal100g),
    protein: text(initial?.protein100g),
    carbs: text(initial?.carbs100g),
    fat: text(initial?.fat100g),
    packageG: text(initial?.packageG),
  }));
  const busyRef = useRef(false);
  const result = useMemo(() => validateProductForm(fields), [fields]);
  const errors = result.valid ? {} : result.errors;

  const handleSave = async () => {
    if (!result.valid || busyRef.current) return;
    busyRef.current = true;
    try {
      const saved = await upsertFoodProduct({
        ...result.input,
        ...(productId === undefined ? {} : { id: productId }),
        barcode,
      });
      onSaved(saved);
    } catch (err) {
      console.error('ProductForm: save error', err);
      Alert.alert('Could not save', 'The product was not saved. Please try again.');
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <View>
      <Text style={styles.title}>Product values per 100 g</Text>
      {notice ? (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}
      {FIELD_ORDER.map((key) => (
        <View key={key} style={styles.field}>
          <Text style={styles.fieldLabel}>{FIELD_LABELS[key]}</Text>
          <TextInput
            style={styles.input}
            value={fields[key]}
            onChangeText={(value) => setFields((prev) => ({ ...prev, [key]: value }))}
            keyboardType={key === 'name' ? 'default' : 'decimal-pad'}
            accessibilityLabel={FIELD_LABELS[key]}
            placeholderTextColor={Colors.textMuted}
          />
          {errors[key] && fields[key] !== '' ? <Text style={styles.errorText}>{errors[key]}</Text> : null}
        </View>
      ))}
      <View style={styles.actions}>
        <Button title="Save product" onPress={handleSave} disabled={!result.valid} style={styles.actionButton} />
        <Button title="Cancel" variant="ghost" onPress={onCancel} style={styles.actionButton} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
  notice: {
    backgroundColor: Colors.goldTint,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  noticeText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textPrimary,
  },
  field: {
    marginBottom: Spacing.md,
  },
  fieldLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: Colors.textMuted,
    marginBottom: Spacing.xs,
  },
  input: {
    backgroundColor: Colors.canvasSunken,
    color: Colors.textPrimary,
    borderRadius: Radius.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    fontFamily: Typography.body,
    fontSize: Typography.sizes.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.line2,
  },
  errorText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: Colors.danger,
    marginTop: Spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  actionButton: {
    flex: 1,
  },
});
