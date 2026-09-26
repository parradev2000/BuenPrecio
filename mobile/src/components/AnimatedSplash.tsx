import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

const DURATION = 1600;
const EXIT_MS = 260;

function usePulseDelay(ms: number) {
  const p = useSharedValue(0.3);
  useEffect(() => {
    p.value = withDelay(ms, withRepeat(withTiming(1, { duration: 420 }), -1, true));
  }, [ms, p]);
  const pulse = useAnimatedStyle(() => ({
    opacity: 0.3 + 0.7 * p.value,
    transform: [{ scale: 0.7 + 0.3 * p.value }],
  }));
  return pulse;
}

export function AnimatedSplash({ onHidden }: { onHidden: () => void }) {
  const logo = useSharedValue(0);
  const wordmark = useSharedValue(0);
  const dots = useSharedValue(0);
  const exit = useSharedValue(1);

  const pulse1 = usePulseDelay(0);
  const pulse2 = usePulseDelay(150);
  const pulse3 = usePulseDelay(300);

  useEffect(() => {
    logo.value = withSpring(1, { damping: 13, stiffness: 130 });
    wordmark.value = withDelay(200, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) }));
    dots.value = withDelay(460, withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) }));

    const timer = setTimeout(() => {
      exit.value = withTiming(0, { duration: EXIT_MS, easing: Easing.out(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(onHidden)();
      });
    }, DURATION);

    return () => clearTimeout(timer);
  }, [exit, logo, wordmark, dots, onHidden]);

  const logoStyle = useAnimatedStyle(() => ({
    opacity: logo.value,
    transform: [
      { scale: 0.6 + 0.4 * logo.value },
      { rotate: `${-6 + 6 * logo.value}deg` },
    ],
  }));

  const wordmarkStyle = useAnimatedStyle(() => ({
    opacity: wordmark.value,
    transform: [{ translateY: (1 - wordmark.value) * 12 }],
  }));

  const dotsStyle = useAnimatedStyle(() => ({
    opacity: dots.value,
  }));

  const containerStyle = useAnimatedStyle(() => ({
    opacity: exit.value,
    transform: [{ scale: 1 + (1 - exit.value) * 0.03 }],
  }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="auto">
      <Animated.View style={[styles.container, containerStyle]}>
        <Animated.View style={[styles.logo, logoStyle]}>
          <Text style={styles.logoText}>$</Text>
        </Animated.View>
        <Animated.View style={wordmarkStyle}>
          <Text style={styles.title}>Buen Precio</Text>
          <Text style={styles.subtitle}>MEJORES PRECIOS, MEJOR COMUNIDAD</Text>
        </Animated.View>
        <Animated.View style={[styles.dots, dotsStyle]}>
          <Animated.View style={[styles.dot, pulse1]} />
          <Animated.View style={[styles.dot, pulse2]} />
          <Animated.View style={[styles.dot, pulse3]} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0b7a4b',
    gap: 22,
  },
  logo: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
  },
  logoText: {
    fontSize: 58,
    fontWeight: '800',
    color: '#0b7a4b',
    lineHeight: 64,
  },
  title: {
    textAlign: 'center',
    fontSize: 30,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 1.2,
  },
  subtitle: {
    marginTop: 6,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '600',
    color: '#c9eed8',
    letterSpacing: 3,
  },
  dots: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },
});