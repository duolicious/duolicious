import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import Star from 'react-native-feather/lib/Star';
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
import { maybeRequestReview } from '../../store-review/store-review';

type SatisfactionSurveyMoment =
  | 'mutual conversation'
  | 'qa answers'
  | 'verification'
  | 'new member mutual conversation'
  | 'high match intro reply'
  | 'long sitting'
  | 'own personality'
  | 'new member app open';

const EVENT = 'satisfaction-survey';

const MIN_MS_OPEN_BEFORE_APP_OPEN_SURVEY = 20000;

const QA_ANSWERS_BEFORE_FEEDBACK_PROMPTS = 25;

const APP_OPENED_AT = Date.now();

let hasTriedAppOpenSurvey = false;

let qaAnswersThisVisit = 0;

const STARS = [1, 2, 3, 4, 5];

const maybeShowSatisfactionSurvey = async (
  moment: SatisfactionSurveyMoment,
  delayMs: number = 1000,
) => {
  if (Platform.OS !== 'web') return;

  const personUuid = getSignedInUser()?.personUuid;

  await delay(delayMs);

  if (!personUuid) return;
  if (getSignedInUser()?.personUuid !== personUuid) return;

  const response = await japi<boolean>(
    'post',
    '/satisfaction-survey',
    { moment },
    { maxRetries: 0 },
  );

  if (response.json === true) {
    notify<boolean>(EVENT, true);
  }
};

const maybeShowSatisfactionSurveyOnAppOpen = () => {
  if (hasTriedAppOpenSurvey) return;
  if (Date.now() - APP_OPENED_AT < MIN_MS_OPEN_BEFORE_APP_OPEN_SURVEY) return;

  hasTriedAppOpenSurvey = true;

  maybeShowSatisfactionSurvey('new member app open');
};

const countQaAnswerForFeedbackPrompts = () => {
  qaAnswersThisVisit++;

  if (qaAnswersThisVisit === QA_ANSWERS_BEFORE_FEEDBACK_PROMPTS) {
    maybeRequestReview(1000);
    maybeShowSatisfactionSurvey('qa answers');
  }
};

const resetSatisfactionSurvey = () => {
  qaAnswersThisVisit = 0;

  notify<boolean>(EVENT, false);
};

const SatisfactionSurveyModal = () => {
  const { appTheme } = useAppTheme();
  const [visible, setVisible] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [hoveredStar, setHoveredStar] = useState<number | null>(null);
  const filledStars = rating ?? hoveredStar ?? 0;

  useEffect(() => listen<boolean>(EVENT, (shown) => {
    setVisible(shown ?? false);
    setRating(null);
    setHoveredStar(null);
  }), []);

  const dismiss = useCallback(() => {
    setVisible(false);

    japi('post', '/satisfaction-survey/answer', { rating: null });
  }, []);

  const rate = useCallback((value: number) => {
    if (rating !== null) return;

    setRating(value);

    japi('post', '/satisfaction-survey/answer', { rating: value });
  }, [rating]);

  useEffect(() => {
    if (rating === null) return;

    const timeout = setTimeout(() => setVisible(false), 1200);

    return () => clearTimeout(timeout);
  }, [rating]);

  return (
    <DefaultModal
      transparent={true}
      visible={visible}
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
            onPointerLeave={() => setHoveredStar(null)}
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
                onPointerEnter={(e) => {
                  if (e.nativeEvent.pointerType !== 'touch') {
                    setHoveredStar(star);
                  }
                }}
                style={{
                  width: 48,
                  height: 48,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Star
                  stroke={appTheme.brandColor}
                  fill={star <= filledStars ? appTheme.brandColor : 'none'}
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
  countQaAnswerForFeedbackPrompts,
  maybeShowSatisfactionSurvey,
  maybeShowSatisfactionSurveyOnAppOpen,
  resetSatisfactionSurvey,
};
