import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { Remi } from '@/src/components/Remi';
import { SproutIcon } from '@/src/components/SproutIcon';
import { useStrings } from '@/src/i18n';
import { fonts, sage } from '@/src/theme';

type IoniconName = ComponentProps<typeof Ionicons>['name'];
/** An Ionicons name, or 'sprout' for the Progress tab's own glyph. */
type TabIcon = IoniconName | 'sprout';

type TabLabel = 'today' | 'upcoming' | 'progress' | 'profile';

const TABS: Record<string, { label: TabLabel; icon: TabIcon }> = {
  index: { label: 'today', icon: 'home-outline' },
  upcoming: { label: 'upcoming', icon: 'calendar-outline' },
  progress: { label: 'progress', icon: 'sprout' },
  settings: { label: 'profile', icon: 'person-outline' },
};

function TabGlyph({ icon, color }: { icon: TabIcon; color: string }) {
  return icon === 'sprout' ? (
    <SproutIcon size={24} color={color} />
  ) : (
    <Ionicons name={icon} size={24} color={color} />
  );
}

/** Height reserved above the safe-area inset; screens pad their content by this much. */
export const TAB_BAR_HEIGHT = 112;

const BAR_HEIGHT = 64;
const BAR_RADIUS = 18;
const SIDE_PADDING = 30; // keeps the notch clear of the rounded corners
const SLOTS = 5; // Today, Upcoming, Remi, Progress, Profile
const REMI_SLOT = 2;

const NOTCH_SPREAD = 52; // half-width of the whole curved dip
const NOTCH_DEPTH = 38;
const BUBBLE = 50;
const BUBBLE_TOP = NOTCH_DEPTH - 8 - BUBBLE; // ~8px gap below the bubble

const BAR_COLOR = sage.bar;
const BAR_EDGE = 'rgba(236,239,208,0.12)';
const ICON = sage.barIcon;
const BUBBLE_COLOR = sage.bubble;
const BUBBLE_ICON = sage.bubbleIcon;

const SPRING = { damping: 18, stiffness: 180, mass: 0.9 };

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Bar outline with a smooth notch centred on `cx`. */
export function liquidPath(width: number, cx: number): string {
  'worklet';
  const h = BAR_HEIGHT;
  const r = BAR_RADIUS;
  const w = NOTCH_SPREAD;
  const d = NOTCH_DEPTH;
  const left = Math.max(r, cx - w);
  const right = Math.min(width - r, cx + w);
  return [
    `M${r},0`,
    `L${left},0`,
    // one smooth "liquid" dip: flat at the lips, round at the bottom
    `C${cx - w * 0.45},0 ${cx - w * 0.5},${d} ${cx},${d}`,
    `C${cx + w * 0.5},${d} ${cx + w * 0.45},0 ${right},0`,
    `L${width - r},0`,
    `Q${width},0 ${width},${r}`,
    `L${width},${h - r}`,
    `Q${width},${h} ${width - r},${h}`,
    `L${r},${h}`,
    `Q0,${h} 0,${h - r}`,
    `L0,${r}`,
    `Q0,0 ${r},0`,
    'Z',
  ].join(' ');
}

function slotCenter(width: number, slot: number): number {
  'worklet';
  const slotWidth = (width - SIDE_PADDING * 2) / SLOTS;
  return SIDE_PADDING + slotWidth * (slot + 0.5);
}

/** Tab routes fill slots 0, 1, 3, 4 around Remi in the middle. */
function slotForTab(tabIndex: number): number {
  return tabIndex < REMI_SLOT ? tabIndex : tabIndex + 1;
}

/**
 * "Liquid" tab bar: the active tab rises into a white bubble that sits in a
 * notch and slides to the tab you tap. Mini Remi in the middle opens the
 * listening screen.
 */
export function LiquidTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const s = useStrings();
  const router = useRouter();
  const routes = state.routes.filter((route) => route.name in TABS);
  const activeKey = state.routes[state.index]?.key;
  const activeTab = Math.max(
    0,
    routes.findIndex((route) => route.key === activeKey),
  );
  const activeSlot = slotForTab(activeTab);

  const [width, setWidth] = useState(0);
  const cx = useSharedValue(0);
  const barWidth = useSharedValue(0);

  useEffect(() => {
    if (!width) return;
    const target = slotCenter(width, activeSlot);
    if (cx.value === 0) {
      cx.value = target; // first layout: no animation
    } else {
      cx.value = withSpring(target, SPRING);
    }
  }, [activeSlot, cx, width]);

  const onLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    barWidth.value = next;
    setWidth(next);
  };

  const pathProps = useAnimatedProps(() => ({
    d: liquidPath(barWidth.value || 1, cx.value),
  }));
  const bubbleStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: cx.value - BUBBLE / 2 }],
  }));

  const activeMeta = TABS[routes[activeTab]?.name ?? 'index'];
  const slotWidth = width ? (width - SIDE_PADDING * 2) / SLOTS : 0;

  const press = (route: (typeof routes)[number]) => {
    const focused = route.key === activeKey;
    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) {
      navigateToTab(route.key);
    }
  };

  const renderTab = (route: (typeof routes)[number], index: number) => {
    const meta = TABS[route.name];
    const focused = route.key === activeKey;
    const label = s.tabs[meta.label];
    const title = descriptors[route.key]?.options.title ?? label;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={title}
        onPress={() => press(route)}
        style={[styles.slot, { width: slotWidth }]}
        testID={`tab-${route.name}`}
      >
        {focused ? (
          <Text numberOfLines={1} style={styles.activeLabel}>
            {label}
          </Text>
        ) : (
          <TabGlyph icon={meta.icon} color={ICON} />
        )}
      </Pressable>
    );
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 14) }]}>
      <View style={styles.bar} onLayout={onLayout}>
        {width ? (
          <Svg width={width} height={BAR_HEIGHT} style={StyleSheet.absoluteFill}>
            <AnimatedPath animatedProps={pathProps} fill={BAR_COLOR} stroke={BAR_EDGE} strokeWidth={1} />
          </Svg>
        ) : null}

        {width ? (
          <View style={styles.row}>
            {routes.slice(0, REMI_SLOT).map((route, i) => renderTab(route, i))}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={s.tabs.talk}
              accessibilityHint="Opens the listening screen"
              onPress={() => router.push('/listening')}
              style={[styles.slot, { width: slotWidth }]}
              testID="tab-remi"
            >
              <View style={styles.remiAvatar}>
                <Remi pose="listening" size={34} accessibilityLabel={null} />
              </View>
            </Pressable>
            {routes.slice(REMI_SLOT).map((route, i) => renderTab(route, i + REMI_SLOT))}
          </View>
        ) : null}

        {width ? (
          <Animated.View pointerEvents="none" style={[styles.bubble, bubbleStyle]}>
            <TabGlyph icon={activeMeta.icon} color={BUBBLE_ICON} />
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
  },
  bar: {
    height: BAR_HEIGHT,
    // The shadow belongs to this box, not to the SVG shape, so keep it rounded like the
    // bar and below it: otherwise its square corners and top edge show around the notch.
    borderRadius: BAR_RADIUS,
    shadowColor: '#1E260E',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 12 },
  },
  row: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    paddingHorizontal: SIDE_PADDING,
  },
  slot: {
    height: BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeLabel: {
    position: 'absolute',
    bottom: 7,
    color: sage.bubble,
    fontSize: 12,
    fontFamily: fonts.bold,
  },
  remiAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
    alignItems: 'center',
    paddingTop: 2,
    backgroundColor: 'rgba(164,201,110,0.28)',
    borderWidth: 1.5,
    borderColor: 'rgba(190,220,140,0.75)',
  },
  bubble: {
    position: 'absolute',
    left: 0,
    top: BUBBLE_TOP,
    width: BUBBLE,
    height: BUBBLE,
    borderRadius: BUBBLE / 2,
    backgroundColor: BUBBLE_COLOR,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1E260E',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
});
