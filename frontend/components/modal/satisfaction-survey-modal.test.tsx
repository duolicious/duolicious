import { Platform, Text } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { japi } from '../../api/api';
import { SatisfactionSurveyModal, surveySatisfaction } from './satisfaction-survey-modal';

jest.mock('../logo/logo-activity-indicator', () => ({
  LogoActivityIndicator: () => null,
}));

jest.mock('../../events/signed-in-user', () => ({
  getSignedInUser: () => ({ personUuid: 'me' }),
}));

jest.mock('../../api/api', () => ({
  japi: jest.fn(),
}));

const mockJapi = jest.mocked(japi);

const serverAnswers = (json: { id: number } | null) =>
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
    jest.replaceProperty(Platform, 'OS', 'web');
  });

  afterEach(async () => {
    await act(async () => rendered.splice(0).forEach((root) => root.unmount()));
  });

  it('never asks the server inside the native app', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    serverAnswers({ id: 7 });

    await surveySatisfaction('app open', 0);

    expect(mockJapi).not.toHaveBeenCalled();
  });

  it('shows nothing when the server picks no survey', async () => {
    serverAnswers(null);
    const root = await render();

    await act(() => surveySatisfaction('app open', 0));

    expect(mockJapi).toHaveBeenCalledWith(
      'post', '/satisfaction-survey', { moment: 'app open' });
    expect(texts(root)).not.toContain('How are we doing?');
  });

  it('records a star rating and thanks the person', async () => {
    serverAnswers({ id: 7 });
    const root = await render();

    await act(() => surveySatisfaction('verification', 0));
    expect(texts(root)).toContain('How are we doing?');

    await act(async () => pressLabel(root, '4 stars'));

    expect(mockJapi).toHaveBeenLastCalledWith(
      'post', '/satisfaction-survey/7', { rating: 4 });
    expect(texts(root)).toContain('Thanks!');
  });

  it('records “Not now” as no rating', async () => {
    serverAnswers({ id: 9 });
    const root = await render();

    await act(() => surveySatisfaction('relationship', 0));
    await act(async () => pressText(root, 'Not now'));

    expect(mockJapi).toHaveBeenLastCalledWith(
      'post', '/satisfaction-survey/9', { rating: null });
  });
});
