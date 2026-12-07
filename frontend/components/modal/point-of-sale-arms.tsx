import { ComponentType, useLayoutEffect, useRef } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { Pressable } from '../pressable';
import { DefaultText } from '../default-text';
import { FEATURES, goldColor } from './point-of-sale-features';

const fadedWhite = 'rgba(255, 255, 255, 0.85)';

type Feature = typeof FEATURES[number];

type PerksProps = {
  active: number
  setActive: (active: number) => void
  width: number
  compact: boolean
};

type Arm = {
  name: string
  Above: ComponentType<PerksProps>
  plansMarginTop: (compact: boolean) => number
  cta: (feature: Feature) => string
};

const otherFeatures = (active: number) => FEATURES.filter((_, i) => i !== active);

const Headline = ({
  lines,
  size,
  marginTop,
}: {
  lines: readonly string[]
  size: number
  marginTop: number
}) =>
  <View style={{ marginTop, paddingHorizontal: 24 }}>
    {lines.map((line, i) =>
      <DefaultText
        key={line}
        disableTheme
        style={{
          fontSize: size,
          lineHeight: size + 4,
          fontWeight: 900,
          color: i === 0 ? 'white' : goldColor,
        }}
      >
        {line}
      </DefaultText>
    )}
  </View>;

const Art = ({
  feature,
  small,
  marginTop,
}: {
  feature: Feature
  small: boolean
  marginTop: number
}) =>
  <View style={{ marginTop, height: small ? 96 : 150, alignItems: 'center' }}>
    <View
      style={{
        width: 240,
        height: 150,
        transform: [{ scale: small ? 0.64 : 1 }],
        transformOrigin: 'top',
      }}
    >
      <feature.Illustration />
    </View>
  </View>;

const IconCircle = ({
  icon,
  size,
  iconSize,
}: {
  icon: IconDefinition
  size: number
  iconSize: number
}) =>
  <View
    style={{
      width: size,
      height: size,
      borderRadius: size / 2,
      borderWidth: 3,
      borderColor: 'black',
      backgroundColor: goldColor,
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    <FontAwesomeIcon icon={icon} size={iconSize} color="black" />
  </View>;

const Carousel = ({ active, setActive, width, compact }: PerksProps) => {
  const ref = useRef<ScrollView>(null);

  useLayoutEffect(() => {
    ref.current?.scrollTo({ x: active * width, animated: false });
  }, [width]);

  const goTo = (i: number) => ref.current?.scrollTo({ x: i * width });

  return (
    <>
      <ScrollView
        key={width}
        ref={ref}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => setActive(Math.round(e.nativeEvent.contentOffset.x / width))}
        style={{ flexGrow: 0 }}
      >
        {FEATURES.map((feature, i) =>
          <Pressable
            key={feature.key}
            onPress={() => goTo((i + 1) % FEATURES.length)}
            style={{ width }}
          >
            <Art feature={feature} small={compact} marginTop={compact ? 8 : 16} />
            <Headline
              lines={feature.headline}
              size={compact ? 28 : 34}
              marginTop={compact ? 12 : 20}
            />
            <DefaultText
              disableTheme
              style={{
                marginTop: compact ? 8 : 10,
                paddingHorizontal: 24,
                fontSize: compact ? 15 : 16,
                lineHeight: compact ? 21 : 22,
                color: 'white',
              }}
            >
              {feature.subtitle}
            </DefaultText>
          </Pressable>
        )}
      </ScrollView>
      <View
        style={{
          marginTop: 12,
          flexDirection: 'row',
          justifyContent: 'center',
          gap: 8,
        }}
      >
        {FEATURES.map(({ key, headline }, i) =>
          <Pressable
            key={key}
            accessibilityLabel={headline.join(' ')}
            hitSlop={4}
            onPress={() => goTo(i)}
            style={{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center' }}
          >
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: i === active ? 'white' : 'rgba(255, 255, 255, 0.35)',
                transform: [{ scale: i === active ? 1.3 : 1 }],
              }}
            />
          </Pressable>
        )}
      </View>
    </>
  );
};


const FullList = ({ active, compact }: PerksProps) =>
  <>
    <Headline
      lines={['ALL OF THIS', 'COMES WITH GOLD']}
      size={28}
      marginTop={compact ? 16 : 8}
    />
    <View
      style={{
        marginTop: compact ? 24 : 16,
        paddingHorizontal: 24,
        flexDirection: compact ? 'row' : 'column',
        flexWrap: compact ? 'wrap' : 'nowrap',
        columnGap: 12,
        rowGap: compact ? 14 : 6,
      }}
    >
      {[FEATURES[active], ...otherFeatures(active)].map(({ key, name, description, icon }) =>
        <View
          key={key}
          style={{
            flexBasis: compact ? '40%' : 'auto',
            flexGrow: 1,
            height: compact ? 32 : 44,
            flexDirection: 'row',
            alignItems: 'center',
            gap: compact ? 10 : 12,
          }}
        >
          <IconCircle icon={icon} size={compact ? 32 : 36} iconSize={compact ? 14 : 16} />
          <View style={{ flexShrink: 1 }}>
            <DefaultText
              disableTheme
              style={{
                fontSize: compact ? 13 : 15,
                lineHeight: compact ? 18 : 20,
                fontWeight: compact ? 700 : 800,
                color: 'white',
              }}
            >
              {name}
            </DefaultText>
            {!compact &&
              <DefaultText
                disableTheme
                style={{ fontSize: 12, lineHeight: 16, fontWeight: 500, color: fadedWhite }}
              >
                {description}
              </DefaultText>
            }
          </View>
        </View>
      )}
    </View>
  </>;

const Simple = ({ active, compact }: PerksProps) => {
  const others = otherFeatures(active).map((f) => f.name.toLowerCase());

  return (
    <>
      <Art feature={FEATURES[active]} small={compact} marginTop={compact ? 8 : 16} />
      <Headline
        lines={FEATURES[active].headline}
        size={compact ? 28 : 34}
        marginTop={compact ? 12 : 20}
      />
      <DefaultText
        disableTheme
        style={{
          marginTop: compact ? 8 : 10,
          paddingHorizontal: 24,
          fontSize: compact ? 15 : 16,
          lineHeight: compact ? 21 : 22,
          color: 'white',
        }}
      >
        <DefaultText disableTheme style={{ fontWeight: 700, color: 'white' }}>
          Gold includes {FEATURES[active].name.toLowerCase()},
        </DefaultText>
        {} plus {others.slice(0, -1).join(', ')} and {others.at(-1)}
      </DefaultText>
    </>
  );
};

const FEATURE_FIRST: Arm = {
  name: 'feature-first',
  Above: Simple,
  plansMarginTop: (compact) => compact ? 34 : 36,
  cta: (feature) => feature.cta,
};

const ARMS: Arm[] = [
  {
    name: 'carousel',
    Above: Carousel,
    plansMarginTop: (compact) => compact ? 34 : 36,
    cta: (feature) => feature.cta,
  },
  {
    name: 'full-list',
    Above: FullList,
    plansMarginTop: (compact) => compact ? 34 : 26,
    cta: () => `Get all ${FEATURES.length} with Gold`,
  },
  FEATURE_FIRST,
];

const armOf = (personId: number | undefined) =>
  Platform.OS === 'web' ? ARMS[(personId ?? 0) % ARMS.length] : FEATURE_FIRST;

export {
  Arm,
  armOf,
};
