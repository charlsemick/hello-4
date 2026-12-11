import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import QRCode from 'qrcode';
import Svg, { Rect } from 'react-native-svg';
import { Colors, Radii } from '@/theme/tokens';

interface QrCodeMatrixProps {
  value: string;
  size?: number;
}

export function QrCodeMatrix({ value, size = 180 }: QrCodeMatrixProps) {
  const modules = useMemo(() => {
    const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const cells: { x: number; y: number }[] = [];
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          cells.push({ x: c, y: r });
        }
      }
    }
    return { count, cells };
  }, [value]);

  const cellSize = size / modules.count;

  return (
    <View style={[styles.quietZone, { width: size + 28, height: size + 28 }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Rect x={0} y={0} width={size} height={size} fill={Colors.white} />
        {modules.cells.map((cell) => (
          <Rect
            key={`${cell.x}-${cell.y}`}
            x={cell.x * cellSize}
            y={cell.y * cellSize}
            width={Math.ceil(cellSize)}
            height={Math.ceil(cellSize)}
            fill={Colors.textPrimary}
          />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  quietZone: {
    backgroundColor: Colors.white,
    padding: 14,
    borderRadius: Radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
});
