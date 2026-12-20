import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { listFoodProducts, type CookedDishItemInput, type FoodProduct, type FoodUnit } from '../db/database';
import { lookupBarcode, type ProductDraft } from '../api/barcodeLookup';
import { lookupNutrition } from '../api/openfoodfacts';
import { Colors, Radius, Spacing, Typography } from '../theme/tokens';
import BarcodeScanner from './BarcodeScanner';
import Button from './Button';
import ProductForm from './ProductForm';
import { MANUAL_NOTICES } from './QuickAddSheet';
import { parseGrams, searchBasics, wholePackLabel, type BasicsMatch } from './dishInput';
import { validateProductForm, type ProductFormField, type ProductFormFields } from './productInput';

export interface AddIngredientSheetProps {
  visible: boolean;
  onClose: () => void;
  onAdd: (item: CookedDishItemInput) => Promise<void>;
}

interface Candidate {
  name: string;
  kcal100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  productId: number | null;
  packageG: number | null;
  unit?: FoodUnit;
}

type Step = 'menu' | 'saved' | 'basics' | 'search' | 'hand' | 'form' | 'amount';

interface FormState {
  barcode: string | null;
  initial?: Partial<ProductDraft>;
  notice: string | null;
}

const BASICS_SHOWN = 30;
const EMPTY_HAND: ProductFormFields = { name: '', kcal: '', protein: '', carbs: '', fat: '', packageG: '' };
const HAND_LABELS: Record<Exclude<ProductFormField, 'packageG'>, string> = {
  name: 'Name',
  kcal: 'Calories per 100 g (kcal)',
  protein: 'Protein per 100 g (g)',
  carbs: 'Carbs per 100 g (g)',
  fat: 'Fat per 100 g (g)',
};
const HAND_ORDER = ['name', 'kcal', 'protein', 'carbs', 'fat'] as const;
const NOT_FOUND = 'Nothing found online, or no network. Enter it by hand.';
const BUSY = 'Open Food Facts is busy. Try again later.';
const short = (value: number) => String(Math.round(value * 10) / 10);

const fromProduct = (p: FoodProduct): Candidate => ({
  name: p.name,
  kcal100g: p.kcal_100g,
  protein100g: p.protein_100g,
  carbs100g: p.carbs_100g,
  fat100g: p.fat_100g,
  productId: p.id,
  packageG: p.package_g,
  unit: p.unit,
});

const fromBasics = (b: BasicsMatch): Candidate => ({ ...b, productId: null, packageG: null });

export default function AddIngredientSheet({ visible, onClose, onAdd }: AddIngredientSheetProps) {
  const [step, setStep] = useState<Step>('menu');
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [amountText, setAmountText] = useState('');
  const [products, setProducts] = useState<FoodProduct[]>([]);
  const [query, setQuery] = useState('');
  const [hand, setHand] = useState<ProductFormFields>(EMPTY_HAND);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [onlineMessage, setOnlineMessage] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const lookupRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    if (visible) return;
    lookupRef.current?.abort();
    setStep('menu');
    setCandidate(null);
    setAmountText('');
    setQuery('');
    setHand(EMPTY_HAND);
    setScannerOpen(false);
    setLookingUp(false);
    setOnlineMessage(null);
    setForm(null);
  }, [visible]);

  const loadProducts = async () => {
    try {
      setProducts(await listFoodProducts());
    } catch (err) {
      console.error('AddIngredientSheet: listFoodProducts error', err);
      setProducts([]);
      Alert.alert('Could not load products', 'The saved products could not be read.');
    }
  };

  const openStep = (next: Step) => {
    setOnlineMessage(null);
    setQuery('');
    setStep(next);
    if (next === 'saved' || next === 'search') void loadProducts();
  };

  const pick = (picked: Candidate) => {
    setCandidate(picked);
    setAmountText('');
    setStep('amount');
  };

  const handleBarcode = async (barcode: string) => {
    setScannerOpen(false);
    lookupRef.current?.abort();
    const controller = new AbortController();
    lookupRef.current = controller;
    setLookingUp(true);
    try {
      const found = await lookupBarcode(barcode, controller.signal);
      if (controller.signal.aborted) return;
      if (found.kind === 'product') {
        pick(fromProduct(found.product));
      } else {
        setForm({ barcode, initial: found.draft, notice: MANUAL_NOTICES[found.reason] });
        setStep('form');
      }
    } catch (err) {
      console.error('AddIngredientSheet: lookupBarcode error', err);
      if (!controller.signal.aborted) {
        Alert.alert('Could not look up the product', 'Please try again.');
      }
    } finally {
      if (lookupRef.current === controller) setLookingUp(false);
    }
  };

  const searchOnline = async () => {
    const name = query.trim();
    if (name === '') return;
    lookupRef.current?.abort();
    const controller = new AbortController();
    lookupRef.current = controller;
    setLookingUp(true);
    setOnlineMessage(null);
    try {
      const found = await lookupNutrition(name, controller.signal);
      if (controller.signal.aborted) return;
      if (found === 'not-looked-up') setOnlineMessage(BUSY);
      else if (found === null) setOnlineMessage(NOT_FOUND);
      else {
        pick({
          name,
          kcal100g: found.kcal,
          protein100g: found.protein,
          carbs100g: found.carbs,
          fat100g: found.fat,
          productId: null,
          packageG: null,
        });
      }
    } catch (err) {
      console.error('AddIngredientSheet: lookupNutrition error', err);
      if (!controller.signal.aborted) Alert.alert('Could not search', 'Please try again.');
    } finally {
      if (lookupRef.current === controller) setLookingUp(false);
    }
  };

  const handResult = useMemo(() => validateProductForm(hand), [hand]);
  const handErrors = handResult.valid ? {} : handResult.errors;
  const grams = parseGrams(amountText);
  const unit = candidate?.unit ?? 'g';

  const handleAdd = async () => {
    if (!candidate || grams === null || busyRef.current) return;
    busyRef.current = true;
    try {
      await onAdd({
        name: candidate.name,
        grams,
        ...(unit === 'ml' ? { unit } : {}),
        kcal100g: candidate.kcal100g,
        protein100g: candidate.protein100g,
        carbs100g: candidate.carbs100g,
        fat100g: candidate.fat100g,
        productId: candidate.productId,
      });
      onClose();
    } catch (err) {
      console.error('AddIngredientSheet: add error', err);
      Alert.alert('Could not add the ingredient', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      busyRef.current = false;
    }
  };

  const needle = query.trim().toLowerCase();
  const savedMatches = products.filter((p) => p.name.toLowerCase().includes(needle));
  const basicsMatches = searchBasics(query).slice(0, BASICS_SHOWN);

  const productRow = (p: FoodProduct) => (
    <TouchableOpacity key={`p${p.id}`} style={styles.row} onPress={() => pick(fromProduct(p))} accessibilityRole="button">
      <Text style={styles.rowText}>{p.name}</Text>
      <Text style={styles.rowSub}>{`${short(p.kcal_100g)} kcal per 100 ${p.unit}`}</Text>
    </TouchableOpacity>
  );
  const basicsRow = (b: BasicsMatch) => (
    <TouchableOpacity key={`b${b.name}`} style={styles.row} onPress={() => pick(fromBasics(b))} accessibilityRole="button">
      <Text style={styles.rowText}>{b.name}</Text>
      <Text style={styles.rowSub}>{`${short(b.kcal100g)} kcal per 100 g`}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.title}>Add ingredient</Text>
          <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
            <Text style={styles.closeText}>Close</Text>
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {step !== 'menu' ? <Button title="Back" variant="ghost" onPress={() => setStep('menu')} /> : null}

          {step === 'menu' ? (
            <>
              <Button title="Scan" onPress={() => setScannerOpen(true)} disabled={lookingUp} />
              {lookingUp ? <Text style={styles.hint}>Looking up the product…</Text> : null}
              <Button title="Saved products" variant="ghost" onPress={() => openStep('saved')} />
              <Button title="Basics" variant="ghost" onPress={() => openStep('basics')} />
              <Button title="Search by name" variant="ghost" onPress={() => openStep('search')} />
              <Button title="By hand" variant="ghost" onPress={() => openStep('hand')} />
            </>
          ) : null}

          {step === 'saved' ? (
            products.length === 0 ? <Text style={styles.hint}>No saved products yet.</Text> : products.map(productRow)
          ) : null}

          {step === 'basics' ? (
            <>
              <TextInput
                style={styles.input}
                value={query}
                onChangeText={setQuery}
                accessibilityLabel="Search basics"
                placeholder="e.g. olive oil"
                placeholderTextColor={Colors.textMuted}
              />
              {basicsMatches.map(basicsRow)}
            </>
          ) : null}

          {step === 'search' ? (
            <>
              <TextInput
                style={styles.input}
                value={query}
                onChangeText={(text) => {
                  setQuery(text);
                  setOnlineMessage(null);
                }}
                accessibilityLabel="Ingredient name"
                placeholderTextColor={Colors.textMuted}
              />
              {needle === '' ? null : savedMatches.map(productRow)}
              {needle === '' ? null : basicsMatches.map(basicsRow)}
              <Button title="Search online" variant="ghost" onPress={() => void searchOnline()} disabled={needle === '' || lookingUp} />
              {lookingUp ? <Text style={styles.hint}>Searching…</Text> : null}
              {onlineMessage ? <Text style={styles.notice}>{onlineMessage}</Text> : null}
            </>
          ) : null}

          {step === 'hand' ? (
            <>
              {HAND_ORDER.map((key) => (
                <View key={key}>
                  <Text style={styles.label}>{HAND_LABELS[key]}</Text>
                  <TextInput
                    style={styles.input}
                    value={hand[key]}
                    onChangeText={(text) => setHand((prev) => ({ ...prev, [key]: text }))}
                    keyboardType={key === 'name' ? 'default' : 'decimal-pad'}
                    accessibilityLabel={HAND_LABELS[key]}
                    placeholderTextColor={Colors.textMuted}
                  />
                  {handErrors[key] && hand[key] !== '' ? <Text style={styles.errorText}>{handErrors[key]}</Text> : null}
                </View>
              ))}
              <Button
                title="Next"
                disabled={!handResult.valid}
                onPress={() => {
                  if (!handResult.valid) return;
                  const { name, kcal100g, protein100g, carbs100g, fat100g } = handResult.input;
                  pick({ name, kcal100g, protein100g, carbs100g, fat100g, productId: null, packageG: null });
                }}
              />
            </>
          ) : null}

          {step === 'form' && form ? (
            <ProductForm
              barcode={form.barcode}
              initial={form.initial}
              notice={form.notice}
              onSaved={(saved) => pick(fromProduct(saved))}
              onCancel={() => setStep('menu')}
            />
          ) : null}

          {step === 'amount' && candidate ? (
            <>
              <View style={styles.card}>
                <Text style={styles.rowText}>{candidate.name}</Text>
                <Text style={styles.rowSub}>
                  {`Per 100 ${unit}: ${short(candidate.kcal100g)} kcal · ${short(candidate.protein100g)} g protein · ${short(candidate.carbs100g)} g carbs · ${short(candidate.fat100g)} g fat`}
                </Text>
              </View>
              <Text style={styles.label}>{`Amount (${unit})`}</Text>
              <TextInput
                style={styles.input}
                value={amountText}
                onChangeText={setAmountText}
                keyboardType="decimal-pad"
                accessibilityLabel={`Amount (${unit})`}
                placeholderTextColor={Colors.textMuted}
              />
              {amountText !== '' && grams === null ? (
                <Text style={styles.errorText}>{`${unit === 'ml' ? 'Amount' : 'Grams'} must be above 0 and at most 10000`}</Text>
              ) : null}
              {candidate.packageG !== null ? (
                <Button
                  title={wholePackLabel(candidate.packageG, unit)}
                  variant="ghost"
                  onPress={() => setAmountText(String(candidate.packageG))}
                />
              ) : null}
              <Button title="Add" onPress={() => void handleAdd()} disabled={grams === null} />
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
      <BarcodeScanner
        visible={scannerOpen}
        onBarcode={(barcode) => void handleBarcode(barcode)}
        onManual={() => {
          setScannerOpen(false);
          setForm({ barcode: null, notice: null });
          setStep('form');
        }}
        onClose={() => setScannerOpen(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.line2,
  },
  title: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: Colors.textPrimary,
  },
  closeText: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.sm,
    color: Colors.sageDeep,
    fontWeight: Typography.weights.semibold,
  },
  content: {
    padding: Spacing.lg,
    gap: Spacing.sm,
    paddingBottom: Spacing.xxl,
  },
  label: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: Colors.textMuted,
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
  row: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.line2,
    backgroundColor: Colors.surface,
  },
  rowText: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: Colors.textPrimary,
  },
  rowSub: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textSecondary,
  },
  card: {
    gap: Spacing.xs,
    padding: Spacing.md,
    borderRadius: Radius.md,
    backgroundColor: Colors.sageTint,
  },
  hint: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textMuted,
  },
  notice: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: Colors.textSecondary,
  },
  errorText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: Colors.danger,
  },
});
