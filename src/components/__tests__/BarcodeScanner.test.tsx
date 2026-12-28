import React from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

import BarcodeScanner from '../BarcodeScanner';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { DarkColors } from '../../theme/tokens';

const camera = require('expo-camera') as {
  useCameraPermissions: jest.Mock;
  __cameraViews: Array<{
    barcodeScannerSettings?: { barcodeTypes: string[] };
    onBarcodeScanned?: (result: { data: string; type: string }) => void;
  }>;
};

const DENIED = { granted: false, canAskAgain: false, status: 'denied' };
const GRANTED = { granted: true, canAskAgain: true, status: 'granted' };
const UNDETERMINED = { granted: false, canAskAgain: true, status: 'undetermined' };

function setup(permission: object, request = jest.fn(() => Promise.resolve(GRANTED))) {
  camera.useCameraPermissions.mockReturnValue([permission, request]);
  const props = { visible: true, onBarcode: jest.fn(), onManual: jest.fn(), onClose: jest.fn() };
  const utils = render(<BarcodeScanner {...props} />);
  return { ...utils, props, request };
}

beforeEach(() => {
  camera.__cameraViews.length = 0;
});

describe('BarcodeScanner permission denied', () => {
  it('says the camera is off and offers a typed barcode', () => {
    const { getByText, getByLabelText } = setup(DENIED);

    expect(getByText('Camera access is off.')).toBeTruthy();
    expect(getByLabelText('Barcode (8 to 14 digits)')).toBeTruthy();
    expect(camera.__cameraViews).toHaveLength(0);
  });

  it.each(['1234567', '123456789012345', '12ab5678', ''])('rejects the typed barcode %p', (text) => {
    const { getByLabelText, getByText, props } = setup(DENIED);

    fireEvent.changeText(getByLabelText('Barcode (8 to 14 digits)'), text);
    fireEvent.press(getByLabelText('Use barcode'));

    expect(props.onBarcode).not.toHaveBeenCalled();
    expect(getByText('Enter 8 to 14 digits.')).toBeTruthy();
  });

  it.each(['12345678', '5000159407236', '12345678901234'])('accepts the typed barcode %p', (text) => {
    const { getByLabelText, props } = setup(DENIED);

    fireEvent.changeText(getByLabelText('Barcode (8 to 14 digits)'), ` ${text} `);
    fireEvent.press(getByLabelText('Use barcode'));

    expect(props.onBarcode).toHaveBeenCalledWith(text);
  });

  it('hands over to hand entry and cancels', () => {
    const { getByLabelText, props } = setup(DENIED);

    fireEvent.press(getByLabelText('Enter product by hand'));
    fireEvent.press(getByLabelText('Cancel'));

    expect(props.onManual).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('BarcodeScanner permission granted', () => {
  it('scans only the four food barcode types', () => {
    const { getByText } = setup(GRANTED);

    expect(getByText('Point the camera at the barcode.')).toBeTruthy();
    expect(camera.__cameraViews.at(-1)?.barcodeScannerSettings).toEqual({
      barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'],
    });
  });

  it('reports one barcode once however often the camera sees it', () => {
    const { props } = setup(GRANTED);
    const scan = camera.__cameraViews.at(-1)!.onBarcodeScanned!;

    act(() => {
      scan({ data: '5000159407236', type: 'ean13' });
      scan({ data: '5000159407236', type: 'ean13' });
    });

    expect(props.onBarcode).toHaveBeenCalledTimes(1);
    expect(props.onBarcode).toHaveBeenCalledWith('5000159407236');
  });

  it('ignores a code that is not 8 to 14 digits', () => {
    const { props } = setup(GRANTED);

    act(() => camera.__cameraViews.at(-1)!.onBarcodeScanned!({ data: 'https://example.com', type: 'ean13' }));

    expect(props.onBarcode).not.toHaveBeenCalled();
  });

  it('does not show the camera while closed', () => {
    camera.useCameraPermissions.mockReturnValue([GRANTED, jest.fn()]);
    render(<BarcodeScanner visible={false} onBarcode={jest.fn()} onManual={jest.fn()} onClose={jest.fn()} />);
    expect(camera.__cameraViews).toHaveLength(0);
  });
});

describe('BarcodeScanner permission request', () => {
  it('asks once when opened and shows the typed fallback if refused', async () => {
    const request = jest.fn(() => Promise.resolve(DENIED));
    const { queryByText, findByText } = setup(UNDETERMINED, request);

    expect(request).toHaveBeenCalledTimes(1);
    expect(queryByText('Camera access is off.')).toBeNull();
    expect(await findByText('Camera access is off.')).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not ask while closed', () => {
    const request = jest.fn(() => Promise.resolve(GRANTED));
    camera.useCameraPermissions.mockReturnValue([UNDETERMINED, request]);
    render(<BarcodeScanner visible={false} onBarcode={jest.fn()} onManual={jest.fn()} onClose={jest.fn()} />);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('dark mode', () => {
  beforeEach(() => {
    jest.mocked(useColorScheme).mockReturnValue('dark');
  });

  afterEach(() => {
    jest.mocked(useColorScheme).mockReset();
  });

  it('colours the denied notice from the dark palette', async () => {
    camera.useCameraPermissions.mockReturnValue([DENIED, jest.fn()]);
    const utils = render(
      <BarcodeScanner visible onBarcode={jest.fn()} onManual={jest.fn()} onClose={jest.fn()} />,
      { wrapper: ThemeProvider }
    );

    expect(StyleSheet.flatten(utils.getByText('Camera access is off.').props.style).color).toBe(DarkColors.textPrimary);
  });
});
