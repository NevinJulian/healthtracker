import type { FoodProduct } from '../db/database';
import type { ProductDraft } from '../api/barcodeLookup';

export interface ProductFormProps {
  barcode: string | null;
  initial?: Partial<ProductDraft>;
  notice?: string | null;
  onSaved: (product: FoodProduct) => void;
  onCancel: () => void;
}

export default function ProductForm(_props: ProductFormProps) {
  return null;
}
