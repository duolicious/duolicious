import { listen } from '../../events/events';
import { japi } from '../../api/api';
import { getIsSkipped, setSkipped } from '../../hide-and-block/hide-and-block';
import {
  removeConversation,
  setConversationArchived,
} from '../../chat/application-layer';
import { ButtonWithCenteredText } from '../button/centered-text';
import { CheckBoxCard } from '../check-box';
import {
  DeleteConversationModal,
  openDeleteConversationModal,
} from './delete-conversation-modal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.mock('../logo/logo-activity-indicator', () => ({
  LogoActivityIndicator: () => null,
}));

jest.mock('../../api/api', () => ({ japi: jest.fn() }));

jest.mock('../../chat/application-layer', () => ({
  removeConversation: jest.fn(),
  setConversationArchived: jest.fn(),
}));

type Renderer = ReturnType<typeof create>;
type Node = Renderer['root'];

const SKIP = ['post', '/skip/by-uuid/kai', undefined];
const DELETE = ['post', '/delete-conversation/by-uuid/kai'];

const mockedJapi = jest.mocked(japi);

const respondWith = (isOk: (endpoint: string) => boolean) =>
  mockedJapi.mockImplementation(async (_method, endpoint) => ({
    ok: isOk(endpoint),
    clientError: false,
    json: undefined,
    text: undefined,
    status: isOk(endpoint) ? 200 : 500,
    validationErrors: null,
  }));

const buttons = (renderer: Renderer): string[] =>
  renderer.root
    .findAllByType(ButtonWithCenteredText)
    .map((b: Node) => b.props.children);

const press = async (renderer: Renderer, label: string) => {
  await act(async () => {
    await renderer.root
      .findAllByType(ButtonWithCenteredText)
      .find((b: Node) => b.props.children === label)
      .props.onPress();
  });
};

const untickSkip = async (renderer: Renderer) => {
  await act(async () => {
    renderer.root.findByType(CheckBoxCard).props.onValueChange(false);
  });
};

const open = async (isAvailableUser = true) => {
  const onDeleted = jest.fn();
  let renderer!: Renderer;

  await act(async () => {
    renderer = create(<DeleteConversationModal />);
  });
  await act(async () => {
    openDeleteConversationModal({
      personUuid: 'kai',
      name: 'Kai',
      isAvailableUser,
      onDeleted,
    });
  });

  return { renderer, onDeleted };
};

describe('DeleteConversationModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setSkipped('kai', { isSkipped: false, deletion: 'not requested' });
    respondWith(() => true);
  });

  test('skips and then deletes by default', async () => {
    const { renderer, onDeleted } = await open();

    await press(renderer, 'Delete and skip');

    expect(mockedJapi.mock.calls).toEqual([SKIP, DELETE]);
    expect(removeConversation).toHaveBeenCalledWith('kai');
    expect(getIsSkipped('kai')).toBe(true);
    expect(onDeleted).not.toHaveBeenCalled();
  });

  test('only deletes when the skip box is unticked', async () => {
    const { renderer, onDeleted } = await open();

    await untickSkip(renderer);
    await press(renderer, 'Delete');

    expect(mockedJapi.mock.calls).toEqual([DELETE]);
    expect(getIsSkipped('kai')).toBe(false);
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['is already skipped', true, true],
    ['is unavailable', false, false],
  ])('doesn’t offer to skip someone who %s', async (_, isSkipped, isAvailable) => {
    setSkipped('kai', { isSkipped });
    const { renderer } = await open(isAvailable);

    expect(renderer.root.findAllByType(CheckBoxCard)).toHaveLength(0);
    expect(buttons(renderer)).toContain('Delete');
  });

  test('neither deletes nor closes when skipping fails', async () => {
    respondWith((endpoint) => !endpoint.startsWith('/skip'));
    const onToast = jest.fn();
    const unlisten = listen('toast', onToast);
    const { renderer } = await open();

    await press(renderer, 'Delete and skip');
    unlisten();

    expect(mockedJapi.mock.calls).toEqual([SKIP]);
    expect(removeConversation).not.toHaveBeenCalled();
    expect(onToast).toHaveBeenCalledTimes(1);
    expect(buttons(renderer)).toContain('Delete and skip');
  });

  test('keeps the person skipped and the chat archived when deleting fails', async () => {
    respondWith((endpoint) => endpoint.startsWith('/skip'));
    const { renderer } = await open();

    await press(renderer, 'Delete and skip');

    expect(getIsSkipped('kai')).toBe(true);
    expect(removeConversation).not.toHaveBeenCalled();
    expect(setConversationArchived).toHaveBeenCalledWith('kai', true);
  });

  test('ticks the skip box again each time it opens', async () => {
    const { renderer } = await open();

    await untickSkip(renderer);
    await act(async () => {
      openDeleteConversationModal({
        personUuid: 'kai',
        name: 'Kai',
        isAvailableUser: true,
        onDeleted: jest.fn(),
      });
    });

    expect(buttons(renderer)).toContain('Delete and skip');
  });
});
