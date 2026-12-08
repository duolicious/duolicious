import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { Star } from 'react-native-feather';
import { DefaultModal } from './default-modal';
import { backgroundColors } from './background-colors';
import { DefaultText } from '../default-text';
import { Pressable } from '../pressable';
import { ButtonWithCenteredText } from '../button/centered-text';
import { useAppTheme } from '../../app-theme/app-theme';
import { japi } from '../../api/api';
import { listen, notify } from '../../events/events';
import { getSignedInUser } from '../../events/signed-in-user';
import { delay } from '../../util/util';

type SatisfactionSurveyMoment =
  | 'mutual conversation'
  | 'intro reply'
  | 'club invite'
  | 'relationship'
  | 'qa answers'
  | 'verification'
  | 'gold purchase'
  | 'app open';

const SHOW_EVENT = 'satisfaction-survey';

const STARS = [1, 2, 3, 4, 5];

const maybeShowSatisfactionSurvey = async (
  moment: SatisfactionSurveyMoment,
  delayMs: number = 1000,
) => {
  if (Platform.OS !== 'web') return;

  await delay(delayMs);

  if (!getSignedInUser()) return;

  const response = await japi<boolean>(
    'post',
    '/satisfaction-survey',
    { moment },
  );

  if (response.json === true) {
    notify<SatisfactionSurveyMoment>(SHOW_EVENT, moment);
  }
};

const SatisfactionSurveyModal = () => {
  const { appTheme } = useAppTheme();
  const [moment, setMoment] = useState<SatisfactionSurveyMoment | null>(null);
  const [rating, setRating] = useState<number | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => listen<SatisfactionSurveyMoment>(SHOW_EVENT, (shown) => {
    if (shown === undefined) return;

    setMoment(shown);
    setRating(null);
    setVisible(true);
  }), []);

  const dismiss = useCallback(() => {
    setVisible(false);

    if (rating !== null) return;

    japi('post', '/satisfaction-survey/answer', { moment, rating: null });
  }, [moment, rating]);

  const rate = useCallback((value: number) => {
    if (rating !== null) return;

    setRating(value);

    japi('post', '/satisfaction-survey/answer', { moment, rating: value });
  }, [moment, rating]);

  useEffect(() => {
    if (rating === null) return;

    const timeout = setTimeout(() => setVisible(false), 1200);

    return () => clearTimeout(timeout);
  }, [rating]);

  return (
    <DefaultModal
      transparent={true}
      visible={visible}
      onRequestClose={dismiss}
    >
      <View
        style={{
          width: '100%',
          height: '100%',
          justifyContent: 'center',
          alignItems: 'center',
          padding: 20,
          ...backgroundColors.light,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 400,
            backgroundColor: appTheme.primaryColor,
            borderRadius: 10,
            padding: 20,
            gap: 15,
          }}
        >
          <DefaultText
            style={{
              fontSize: 22,
              fontWeight: 900,
              textAlign: 'center',
            }}
          >
            {rating === null ? 'How are we doing?' : 'Thanks!'}
          </DefaultText>
          <DefaultText
            style={{
              fontSize: 15,
              textAlign: 'center',
            }}
          >
            {rating === null
              ? 'Tap a star. Only the Duolicious team sees your answer.'
              : 'That helps us make Duolicious better.'}
          </DefaultText>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            {STARS.map((star) =>
              <Pressable
                key={star}
                role="button"
                aria-label={star === 1 ? '1 star' : `${star} stars`}
                onPress={() => rate(star)}
                style={{
                  width: 48,
                  height: 48,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Star
                  stroke={appTheme.brandColor}
                  fill={rating !== null && star <= rating ? appTheme.brandColor : 'none'}
                  strokeWidth={2}
                  width={36}
                  height={36}
                />
              </Pressable>
            )}
          </View>
          {rating === null &&
            <ButtonWithCenteredText
              onPress={dismiss}
              secondary={true}
              containerStyle={{ marginTop: 0, marginBottom: 0 }}
              textStyle={{ fontWeight: '700' }}
            >
              Not now
            </ButtonWithCenteredText>
          }
        </View>
      </View>
    </DefaultModal>
  );
};

export {
  SatisfactionSurveyModal,
  maybeShowSatisfactionSurvey,
};
