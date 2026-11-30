import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, monospacedDigit, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

/**
 * The permanence, on the lock screen and in the Dynamic Island, for those who assign écoutes:
 * how many écoutes wait, and who is free. Drawn by iOS from these props alone: the layout below
 * runs in the widget extension, so it uses nothing from outside the function.
 */
export type PermanenceActivityProps = {
  title: string;
  /** "23:00" */
  endsAt: string;
  waiting: number;
  available: number;
  inTicket: number;
  /** "22:14": when the figures were read */
  updatedAt: string;
};

const PermanenceActivity = (props: PermanenceActivityProps, environment: LiveActivityEnvironment) => {
  'widget';
  const green = environment.isLuminanceReduced ? '#FFFFFF' : '#8cc088';
  const alert = props.waiting > 0 ? (environment.isLuminanceReduced ? '#FFFFFF' : '#FF9F0A') : green;
  const waitingLabel = props.waiting === 0 ? 'Aucune écoute en attente' : props.waiting === 1 ? '1 écoute en attente' : `${props.waiting} écoutes en attente`;

  return {
    banner: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ all: 16 })]}>
        <HStack spacing={8}>
          <Image systemName="person.3.fill" color={green} />
          <Text modifiers={[font({ weight: 'semibold', size: 15 })]}>{props.title}</Text>
          <Spacer />
          <Text modifiers={[font({ size: 13 }), foregroundStyle('#8E8E93')]}>{`jusqu’à ${props.endsAt}`}</Text>
        </HStack>
        <Text modifiers={[font({ weight: 'bold', size: 22 }), foregroundStyle(alert), monospacedDigit()]}>{waitingLabel}</Text>
        <HStack spacing={12}>
          <Text modifiers={[font({ size: 14 }), monospacedDigit()]}>{`${props.available} disponible${props.available > 1 ? 's' : ''}`}</Text>
          <Text modifiers={[font({ size: 14 }), monospacedDigit()]}>{`${props.inTicket} en écoute`}</Text>
          <Spacer />
          <Text modifiers={[font({ size: 12 }), foregroundStyle('#8E8E93')]}>{environment.isStale ? `À ${props.updatedAt}, à rafraîchir` : `À ${props.updatedAt}`}</Text>
        </HStack>
      </VStack>
    ),
    compactLeading: <Image systemName="person.3.fill" color={green} />,
    compactTrailing: (
      <Text modifiers={[font({ weight: 'semibold', size: 14 }), foregroundStyle(alert), monospacedDigit()]}>
        {props.waiting > 0 ? `${props.waiting} en attente` : `${props.available} libre${props.available > 1 ? 's' : ''}`}
      </Text>
    ),
    minimal: (
      <Text modifiers={[font({ weight: 'bold', size: 14 }), foregroundStyle(alert), monospacedDigit()]}>{`${props.waiting}`}</Text>
    ),
    expandedLeading: (
      <VStack alignment="leading" modifiers={[padding({ all: 8 })]}>
        <Text modifiers={[font({ weight: 'bold', size: 26 }), foregroundStyle(alert), monospacedDigit()]}>{`${props.waiting}`}</Text>
        <Text modifiers={[font({ size: 12 })]}>en attente</Text>
      </VStack>
    ),
    expandedTrailing: (
      <VStack alignment="trailing" modifiers={[padding({ all: 8 })]}>
        <Text modifiers={[font({ weight: 'bold', size: 26 }), foregroundStyle(green), monospacedDigit()]}>{`${props.available}`}</Text>
        <Text modifiers={[font({ size: 12 })]}>disponible{props.available > 1 ? 's' : ''}</Text>
      </VStack>
    ),
    expandedBottom: (
      <HStack modifiers={[padding({ horizontal: 8, bottom: 8 })]}>
        <Text modifiers={[font({ size: 13 })]}>{`${props.title} · ${props.inTicket} en écoute`}</Text>
        <Spacer />
        <Text modifiers={[font({ size: 12 }), foregroundStyle('#8E8E93')]}>{`jusqu’à ${props.endsAt}`}</Text>
      </HStack>
    ),
  };
};

export default createLiveActivity('PermanenceActivity', PermanenceActivity);
