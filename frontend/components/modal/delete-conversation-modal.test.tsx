import { Keyboard } from 'react-native';
import { listen } from '../../events/events';
import { getIsSkipped, setSkipped } from '../../hide-and-block/hide-and-block';
import { removeConversation } from '../../chat/application-layer';
import { ButtonWithCenteredText } from '../button/centered-text';
import { CheckBoxWithDescription } from '../check-box';
import { ChoiceModal } from './choice-modal';
import {
  DeleteConversationModal,
  openDeleteConversationModal,
} from './delete-conversation-modal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

const mockJapi = jest.fn();

jest.mock('../logo/logo-activity-indicator', () => ({
  LogoActivityIndicator: () => null,
}));

jest.mock('../../api/api', () => ({
  japi: (...args: unknown[]) => mockJapi(...args),
}));

jest.mock('../../chat/application-layer', () => ({
  removeConversation: jest.fn(),
  setConversationArchived: jest.fn(),
}));

let renderer: ReturnType<typeof create>;

const isVisible = (): boolean =>
  renderer.root.findByType(ChoiceModal).props.visible;

const button = (label: string) =>
  renderer.root.findAllByType(ButtonWithCenteredText)
    .find((b: typeof renderer.root) => b.props.children === label);

const press = (label: string) =>
  act(async () => button(label).props.onPress?.());

const untickSkip = () => act(async () =>
  renderer.root.findByType(CheckBoxWithDescription).props.onValueChange(false));

const open = (isAvailableUser = true, isSkipped = false) => act(async () =>
  openDeleteConversationModal({
    personUuid: 'kai',
    name: 'Kai',
    isAvailableUser,
    isSkipped,
  }));

describe('DeleteConversationModal', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    setSkipped('kai', { isSkipped: false });
    mockJapi.mockResolvedValue({ ok: true });
    await act(async () => { renderer = create(<DeleteConversationModal />); });
  });

  test('deletes and skips in one request by default', async () => {
    await open();

    await press('Delete and skip');

    expect(mockJapi.mock.calls).toEqual([
      ['post', '/skip/by-uuid/kai', { delete_conversation: true }, { maxRetries: 0 }],
    ]);
    expect(removeConversation)
      .toHaveBeenCalledWith({ personUuid: 'kai', justSkipped: 'skipped' });
    expect(getIsSkipped('kai')).toBe(true);
    expect(isVisible()).toBe(false);
  });

  test('only deletes when the skip box is unticked', async () => {
    await open();

    await untickSkip();
    await press('Delete');

    expect(mockJapi.mock.calls).toEqual([
      ['post', '/delete-conversation/by-uuid/kai', undefined, { maxRetries: 0 }],
    ]);
    expect(removeConversation).toHaveBeenCalledWith({ personUuid: 'kai' });
    expect(getIsSkipped('kai')).toBe(false);
    expect(isVisible()).toBe(false);
  });

  test.each([
    ['is unavailable', false, false],
    ['is already skipped', true, true],
  ])('doesn’t offer to skip someone who %s', async (_, isAvailable, isSkipped) => {
    await open(isAvailable, isSkipped);

    expect(renderer.root.findAllByType(CheckBoxWithDescription)).toHaveLength(0);
    expect(button('Delete')).toBeDefined();
  });

  test('changes nothing and stays open when the request fails', async () => {
    mockJapi.mockResolvedValue({ ok: false });
    const onToast = jest.fn();
    const unlisten = listen('toast', onToast);
    await open();

    await press('Delete and skip');
    unlisten();

    expect(removeConversation).not.toHaveBeenCalled();
    expect(getIsSkipped('kai')).toBe(false);
    expect(onToast).toHaveBeenCalledTimes(1);
    expect(isVisible()).toBe(true);
  });

  test('can’t be cancelled once the request is on its way', async () => {
    let respond!: (response: { ok: boolean }) => void;
    mockJapi.mockReturnValue(new Promise((resolve) => { respond = resolve; }));
    await open();

    await act(async () => {
      renderer.root.findByType(ChoiceModal).props.onPressPrimary();
    });
    await press('Cancel');
    expect(isVisible()).toBe(true);

    await act(async () => respond({ ok: true }));
    expect(isVisible()).toBe(false);
  });

  test('keeps the spinner while it closes, and loses it when opened again', async () => {
    const isLoading = () =>
      renderer.root.findByType(ChoiceModal).props.isPrimaryLoading;
    await open();

    await press('Delete and skip');
    expect(isVisible()).toBe(false);
    expect(isLoading()).toBe(true);

    await open();
    expect(isLoading()).toBe(false);
  });

  test('closes the keyboard, which would cover Cancel', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');

    await open();

    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  test('ticks the skip box again each time it opens', async () => {
    await open();
    await untickSkip();
    await press('Cancel');
    expect(isVisible()).toBe(false);

    await open();

    expect(button('Delete and skip')).toBeDefined();
  });
});
