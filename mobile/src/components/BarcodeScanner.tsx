import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useEffect, useRef } from 'react';
import { Linking, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isBarcode } from '@/lib/barcode';
import { useTheme } from '@/lib/ui';

import { Button } from './Button';

/** Food barcodes only: EAN-13, EAN-8, UPC-A, UPC-E. */
const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const;

/**
 * Full-screen camera that returns the first food barcode it sees, once per opening. It closes itself and reports the
 * code only once it has finished closing, so the caller can show an alert (iOS drops alerts shown mid-dismissal).
 */
export function BarcodeScanner({ visible, onClose, onScanned }: { visible: boolean; onClose: () => void; onScanned: (code: string) => void }) {
  const t = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  // The camera reports the same code many times a second; only the first one counts.
  const done = useRef(false);
  const pending = useRef<string | null>(null);

  useEffect(() => {
    if (visible) done.current = false;
  }, [visible]);

  const handle = ({ data }: BarcodeScanningResult) => {
    const code = data.trim();
    if (done.current || !isBarcode(code)) return;
    done.current = true;
    onClose();
    if (Platform.OS === 'ios') pending.current = code; // reported from onDismiss
    else onScanned(code);
  };

  const dismissed = () => {
    const code = pending.current;
    pending.current = null;
    if (code) onScanned(code);
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose} onDismiss={dismissed}>
      <View style={[styles.fill, { backgroundColor: '#000' }]}>
        {/* Mounted only while open: only one camera preview can run at a time. */}
        {visible && permission?.granted ? (
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }} onBarcodeScanned={handle} />
        ) : null}
        <SafeAreaView style={styles.fill} pointerEvents="box-none">
          {!permission ? null : !permission.granted ? (
            <View style={[styles.ask, { backgroundColor: t.card }]}>
              <Text style={[styles.askText, { color: t.text }]}>FitTrack needs the camera to scan barcodes.</Text>
              {permission.canAskAgain ? (
                <Button title="Allow camera" onPress={requestPermission} />
              ) : (
                <Button title="Open Settings" onPress={() => Linking.openSettings()} />
              )}
            </View>
          ) : (
            <View style={styles.frameWrap} pointerEvents="none">
              <View style={styles.frame} />
              <Text style={styles.hint}>Point at the barcode on the pack</Text>
            </View>
          )}
          <View style={styles.bottom}>
            <Button title="Cancel" variant="secondary" onPress={onClose} />
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  frameWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  frame: { width: '80%', aspectRatio: 2, borderWidth: 3, borderColor: '#fff', borderRadius: 16 },
  hint: { color: '#fff', fontSize: 15, marginTop: 16, fontWeight: '600', textShadowColor: '#000', textShadowRadius: 4 },
  ask: { margin: 24, marginTop: 'auto', marginBottom: 'auto', padding: 20, borderRadius: 16, gap: 16 },
  askText: { fontSize: 16, textAlign: 'center' },
  bottom: { padding: 24, alignItems: 'center' },
});
