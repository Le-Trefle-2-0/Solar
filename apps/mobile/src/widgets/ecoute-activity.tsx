import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, monospacedDigit, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

/**
 * The volunteer's écoute in progress, on the lock screen and in the Dynamic Island: which one,
 * since when (a timer iOS keeps running by itself, so nothing goes stale with the app closed), and
 * whether it is a call. Never anything of what is said. Drawn by iOS from these props alone.
 */
export type EcouteActivityProps = {
  /** "Écoute n°00042" */
  title: string;
  /** When it opened, in milliseconds: the timer counts from there */
  since: number;
  voice: boolean;
  /** Other écoutes of mine in progress at the same time */
  others: number;
};

const EcouteActivity = (props: EcouteActivityProps, environment: LiveActivityEnvironment) => {
  'widget';
  const green = environment.isLuminanceReduced ? '#FFFFFF' : '#8cc088';
  const symbol = props.voice ? 'phone.fill' : 'bubble.left.and.bubble.right.fill';
  const kind = props.voice ? 'Appel en cours' : 'Écoute en cours';
  const since = new Date(props.since);
  const others = props.others === 0 ? '' : props.others === 1 ? ' · 1 autre écoute' : ` · ${props.others} autres écoutes`;

  return {
    banner: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ all: 16 })]}>
        <HStack spacing={8}>
          <Image systemName={symbol} color={green} />
          <Text modifiers={[font({ weight: 'semibold', size: 15 })]}>{props.title}</Text>
          <Spacer />
          <Text date={since} dateStyle="timer" modifiers={[font({ weight: 'semibold', size: 15 }), foregroundStyle(green), monospacedDigit()]} />
        </HStack>
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#8E8E93')]}>{`${kind}${others}`}</Text>
      </VStack>
    ),
    compactLeading: <Image systemName={symbol} color={green} />,
    compactTrailing: (
      <Text date={since} dateStyle="timer" modifiers={[font({ weight: 'semibold', size: 14 }), foregroundStyle(green), monospacedDigit()]} />
    ),
    minimal: <Image systemName={symbol} color={green} />,
    expandedLeading: (
      <HStack spacing={6} modifiers={[padding({ all: 8 })]}>
        <Image systemName={symbol} color={green} />
        <Text modifiers={[font({ weight: 'semibold', size: 15 })]}>{props.title}</Text>
      </HStack>
    ),
    expandedTrailing: (
      <Text date={since} dateStyle="timer" modifiers={[padding({ all: 8 }), font({ weight: 'bold', size: 20 }), foregroundStyle(green), monospacedDigit()]} />
    ),
    expandedBottom: (
      <HStack modifiers={[padding({ horizontal: 8, bottom: 8 })]}>
        <Text modifiers={[font({ size: 13 }), foregroundStyle('#8E8E93')]}>{`${kind}${others}`}</Text>
        <Spacer />
      </HStack>
    ),
  };
};

export default createLiveActivity('EcouteActivity', EcouteActivity);
