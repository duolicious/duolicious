import { Platform, Text } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import Star from 'react-native-feather/lib/Star';
import { japi } from '../../api/api';
import {
  SatisfactionSurveyModal,
  countQaAnswerForFeedbackPrompts,
  maybeShowSatisfactionSurvey,
  maybeShowSatisfactionSurveyOnAppOpen,
  resetSatisfactionSurvey,
} from './satisfaction-survey-modal';
import { delay } from '../../util/util';
import { maybeRequestReview } from '../../store-review/store-review';

jest.mock('../logo/logo-activity-indicator', () => ({
  LogoActivityIndicator: () => null,
}));

let mockPersonUuid = 'me';

jest.mock('../../events/signed-in-user', () => ({
  getSignedInUser: () => ({ personUuid: mockPersonUuid }),
  useHasGold: () => false,
}));

jest.mock('../../store-review/store-review', () => ({
  maybeRequestReview: jest.fn(),
}));

jest.mock('../../api/api', () => ({
  japi: jest.fn(),
}));

const mockJapi = jest.mocked(japi);

const serverAnswers = (json: boolean) =>
  mockJapi.mockImplementation(async () => ({
    ok: true,
    clientError: false,
    json,
    text: undefined,
    status: 200,
    validationErrors: null,
  }));

const texts = (root: ReactTestRenderer) =>
  root.root.findAllByType(Text).flatMap((t) => t.props.children);

const pressLabel = (root: ReactTestRenderer, label: string) =>
  root.root.findAll((n) => n.props['aria-label'] === label && n.props.onPress)[0]
    .props.onPress();

const pointerEnter = (root: ReactTestRenderer, label: string, pointerType: string) =>
  root.root.findAll((n) => n.props['aria-label'] === label && n.props.onPointerEnter)[0]
    .props.onPointerEnter({ nativeEvent: { pointerType } });

const filledStars = (root: ReactTestRenderer) =>
  root.root.findAllByType(Star).filter((s) => s.props.fill !== 'none').length;

const pressText = (root: ReactTestRenderer, text: string) =>
  root.root.findAll((n) => n.props.onPress && n.findAllByType(Text)
    .some((t) => t.props.children === text))[0]
    .props.onPress();

const rendered: ReactTestRenderer[] = [];

const render = async () => {
  await act(async () => { rendered.push(create(<SatisfactionSurveyModal/>)); });
  return rendered[rendered.length - 1];
};

describe('SatisfactionSurveyModal', () => {
  beforeEach(() => {
    mockJapi.mockReset();
    mockPersonUuid = 'me';
    jest.replaceProperty(Platform, 'OS', 'web');
  });

  afterEach(async () => {
    await act(async () => rendered.splice(0).forEach((root) => root.unmount()));
  });

  it('never asks the server inside the native app', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    serverAnswers(true);

    await maybeShowSatisfactionSurvey('new member app open', 0);

    expect(mockJapi).not.toHaveBeenCalled();
  });

  it('never asks when someone else signs in before the request', async () => {
    serverAnswers(true);

    const pending = maybeShowSatisfactionSurvey('new member app open', 50);
    mockPersonUuid = 'someone else';
    await pending;

    expect(mockJapi).not.toHaveBeenCalled();
  });

  it('shows nothing when the server picks no survey', async () => {
    serverAnswers(false);
    const root = await render();

    await act(() => maybeShowSatisfactionSurvey('new member app open', 0));

    expect(mockJapi).toHaveBeenCalledWith(
      'post', '/satisfaction-survey', { moment: 'new member app open' }, { maxRetries: 0 });
    expect(texts(root)).not.toContain('How are we doing?');
  });

  it('records a star rating and thanks the person', async () => {
    serverAnswers(true);
    const root = await render();

    await act(() => maybeShowSatisfactionSurvey('verification', 0));
    expect(texts(root)).toContain('How are we doing?');

    await act(async () => pressLabel(root, '4 stars'));

    expect(mockJapi).toHaveBeenLastCalledWith(
      'post', '/satisfaction-survey/answer', { rating: 4 });
    expect(texts(root)).toContain('Thanks!');
  });

  it('fills the stars up to the one under the mouse', async () => {
    serverAnswers(true);
    const root = await render();

    await act(() => maybeShowSatisfactionSurvey('verification', 0));
    expect(filledStars(root)).toBe(0);

    await act(async () => pointerEnter(root, '3 stars', 'touch'));
    expect(filledStars(root)).toBe(0);

    await act(async () => pointerEnter(root, '3 stars', 'mouse'));
    expect(filledStars(root)).toBe(3);

    await act(async () => root.root
      .findAll((n) => n.props.onPointerLeave)[0].props.onPointerLeave());
    expect(filledStars(root)).toBe(0);

    await act(async () => pointerEnter(root, '2 stars', 'mouse'));
    await act(async () => pressLabel(root, '5 stars'));
    expect(filledStars(root)).toBe(5);
  });

  it('records “Not now” as no rating', async () => {
    serverAnswers(true);
    const root = await render();

    await act(() => maybeShowSatisfactionSurvey('verification', 0));
    await act(async () => pressText(root, 'Not now'));

    expect(mockJapi).toHaveBeenLastCalledWith(
      'post', '/satisfaction-survey/answer', { rating: null });
  });

  it('hides without recording an answer when the person signs out', async () => {
    serverAnswers(true);
    const root = await render();

    await act(() => maybeShowSatisfactionSurvey('verification', 0));
    mockJapi.mockClear();
    await act(async () => resetSatisfactionSurvey());
    await act(async () => { await delay(300); });

    expect(mockJapi).not.toHaveBeenCalled();
    expect(texts(root)).not.toContain('How are we doing?');
  });

  it('asks after 25 Q&A answers by the same person', async () => {
    serverAnswers(false);

    Array.from({ length: 10 }).forEach(countQaAnswerForFeedbackPrompts);
    resetSatisfactionSurvey();
    Array.from({ length: 24 }).forEach(countQaAnswerForFeedbackPrompts);
    await delay(1100);

    expect(mockJapi).not.toHaveBeenCalled();
    expect(maybeRequestReview).not.toHaveBeenCalled();

    countQaAnswerForFeedbackPrompts();
    await delay(1100);

    expect(maybeRequestReview).toHaveBeenCalledTimes(1);

    expect(mockJapi).toHaveBeenCalledWith(
      'post', '/satisfaction-survey', { moment: 'qa answers' }, { maxRetries: 0 });
  });

  it('asks once, on the first navigation after the app has been open a while', async () => {
    serverAnswers(false);
    const openedAt = Date.now();
    const now = jest.spyOn(Date, 'now');

    now.mockReturnValue(openedAt + 5000);
    maybeShowSatisfactionSurveyOnAppOpen();
    await delay(1100);

    expect(mockJapi).not.toHaveBeenCalled();

    now.mockReturnValue(openedAt + 25000);
    maybeShowSatisfactionSurveyOnAppOpen();
    maybeShowSatisfactionSurveyOnAppOpen();
    await delay(1100);

    expect(mockJapi).toHaveBeenCalledTimes(1);
    expect(mockJapi).toHaveBeenCalledWith(
      'post', '/satisfaction-survey', { moment: 'new member app open' }, { maxRetries: 0 });

    now.mockRestore();
  });
});
