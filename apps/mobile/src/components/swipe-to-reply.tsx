import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { colors } from '@/constants/colors';

/** How far a message is dragged before letting go answers it. */
const THRESHOLD = 48;
const MAX = 72;

/**
 * Swiping a message toward the middle of the screen answers it: the person's and the team's (on
 * the left) to the right, mine (on the right) to the left, so it never runs off the edge. The
 * message follows the finger, a reply arrow appears, a tick of the phone says "far enough", and
 * it springs back. Vertical scrolling is left alone: the gesture starts on a clearly sideways move.
 */
export function SwipeToReply({ enabled, mine, onReply, children }: {
  enabled: boolean;
  /** My message, on the right: swiped to the left */
  mine: boolean;
  onReply: () => void;
  children: ReactNode;
}) {
  const x = useSharedValue(0);
  const armed = useSharedValue(false);
  const dir = mine ? -1 : 1;

  const tick = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

  const pan = Gesture.Pan()
    .enabled(enabled)
    // Only the direction that answers starts it; the other lets the list (and the back swipe) have it
    .activeOffsetX(mine ? -10 : 10)
    .failOffsetX(mine ? 10 : -10)
    .failOffsetY([-12, 12])
    .onUpdate(e => {
      const travel = Math.max(0, Math.min(MAX, e.translationX * dir * 0.85));
      x.value = travel * dir;
      const past = travel >= THRESHOLD;
      if (past !== armed.value) {
        armed.value = past;
        if (past) scheduleOnRN(tick);
      }
    })
    .onEnd(() => {
      if (armed.value) scheduleOnRN(onReply);
      armed.value = false;
      x.value = withSpring(0, { damping: 18, stiffness: 220 });
    });

  const row = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const arrow = useAnimatedStyle(() => {
    const travel = Math.abs(x.value);
    return {
      opacity: interpolate(travel, [12, THRESHOLD], [0, 1], 'clamp'),
      transform: [{ scale: interpolate(travel, [12, THRESHOLD], [0.6, 1], 'clamp') }],
    };
  });

  return (
    <GestureDetector gesture={pan}>
      <Animated.View>
        <Animated.View style={[styles.arrow, mine ? styles.arrowRight : styles.arrowLeft, arrow]} pointerEvents="none">
          <SymbolView name={{ ios: 'arrowshape.turn.up.left.fill', android: 'reply' }} size={18} tintColor={colors.secondaryLabel} />
        </Animated.View>
        <Animated.View style={row}>{children}</Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  arrow: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  arrowLeft: {
    left: 14,
  },
  arrowRight: {
    right: 14,
  },
});
