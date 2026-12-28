import React, { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import { isValidBarcode } from '../db/database';
import { Radius, Spacing, Typography } from '../theme/tokens';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import Button from './Button';

export interface BarcodeScannerProps {
  visible: boolean;
  onBarcode: (barcode: string) => void;
  onManual: () => void;
  onClose: () => void;
}

const BARCODE_TYPES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];
const TYPED_LABEL = 'Barcode (8 to 14 digits)';

export default function BarcodeScanner({ visible, onBarcode, onManual, onClose }: BarcodeScannerProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [permission, requestPermission] = useCameraPermissions();
  const [asked, setAsked] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState(false);
  const requesting = useRef(false);
  const done = useRef(false);

  const canAsk = permission !== null && !permission.granted && permission.canAskAgain;

  useEffect(() => {
    if (!visible) {
      requesting.current = false;
      setAsked(false);
      return;
    }
    done.current = false;
    setTyped('');
    setTypedError(false);
  }, [visible]);

  useEffect(() => {
    if (!visible || !canAsk || asked || requesting.current) return;
    requesting.current = true;
    void requestPermission().finally(() => setAsked(true));
  }, [visible, canAsk, asked, requestPermission]);

  const handleScan = ({ data }: { data: string }) => {
    if (done.current || !isValidBarcode(data)) return;
    done.current = true;
    onBarcode(data);
  };

  const useTyped = () => {
    const code = typed.trim();
    if (!isValidBarcode(code)) {
      setTypedError(true);
      return;
    }
    onBarcode(code);
  };

  const denied = permission !== null && !permission.granted && (!permission.canAskAgain || asked);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.title}>Scan a barcode</Text>
          <Button title="Cancel" variant="ghost" onPress={onClose} />
        </View>

        {permission?.granted ? (
          <View style={styles.content}>
            <View style={styles.camera}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
                onBarcodeScanned={handleScan}
              />
            </View>
            <Text style={styles.hint}>Point the camera at the barcode.</Text>
          </View>
        ) : null}

        {denied ? (
          <View style={styles.content}>
            <Text style={styles.notice}>Camera access is off.</Text>
            <Text style={styles.fieldLabel}>{TYPED_LABEL}</Text>
            <TextInput
              style={styles.input}
              value={typed}
              onChangeText={(text) => {
                setTyped(text);
                setTypedError(false);
              }}
              keyboardType="number-pad"
              accessibilityLabel={TYPED_LABEL}
              placeholderTextColor={colors.textMuted}
            />
            {typedError ? <Text style={styles.errorText}>Enter 8 to 14 digits.</Text> : null}
            <View style={styles.actions}>
              <Button title="Use barcode" onPress={useTyped} />
              <Button title="Enter product by hand" variant="ghost" onPress={onManual} />
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.lg,
  },
  title: {
    fontFamily: Typography.display,
    fontSize: Typography.sizes.xl,
    color: colors.textPrimary,
  },
  content: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  camera: {
    aspectRatio: 1,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.canvasSunken,
  },
  hint: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  notice: {
    fontFamily: Typography.title,
    fontSize: Typography.sizes.md,
    color: colors.textPrimary,
  },
  fieldLabel: {
    fontFamily: Typography.label,
    fontSize: Typography.sizes.xs,
    color: colors.textMuted,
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
  errorText: {
    fontFamily: Typography.body,
    fontSize: Typography.sizes.xs,
    color: colors.danger,
  },
  actions: {
    gap: Spacing.sm,
  },
}));
