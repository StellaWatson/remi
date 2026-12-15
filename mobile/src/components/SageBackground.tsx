import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { sage } from '@/src/theme';

/**
 * Full-screen sage background. Deliberately calm: one soft top-to-bottom tone shift
 * and no light streaks, so text drawn straight on it (section headers, captions)
 * stays readable everywhere. Decorative only.
 */
export function SageBackground() {
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="sageWall" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={sage.wallTop} />
            <Stop offset="1" stopColor={sage.wallBottom} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#sageWall)" />
      </Svg>
    </View>
  );
}
