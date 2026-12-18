export interface BarcodeScannerProps {
  visible: boolean;
  onBarcode: (barcode: string) => void;
  onManual: () => void;
  onClose: () => void;
}

export default function BarcodeScanner(_props: BarcodeScannerProps) {
  return null;
}
