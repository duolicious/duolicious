import { TextInput } from 'react-native';
import { TextFormModal } from './text-form-modal';
import { ButtonWithCenteredText } from '../button/centered-text';
import { DefaultText } from '../default-text';
import { listen } from '../../events/events';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.mock('../logo/logo-activity-indicator', () => ({
  LogoActivityIndicator: () => null,
}));

type Renderer = ReturnType<typeof create>;
type Node = Renderer['root'];

const deferred = () => {
  let resolve: (value: string | undefined) => void = () => {};
  const promise = new Promise<string | undefined>((r) => { resolve = r; });
  return { promise, resolve };
};

const render = (
  visible: boolean,
  onClose: () => void,
  onSubmit: (text: string) => Promise<string | undefined>,
) => (
  <TextFormModal
    visible={visible}
    title="Title"
    description="Description"
    onClose={onClose}
    onSubmit={onSubmit}
  />
);

const button = (renderer: Renderer, label: string) =>
  renderer.root
    .findAllByType(ButtonWithCenteredText)
    .find((b: Node) => b.props.children === label);

const texts = (renderer: Renderer): string[] =>
  renderer.root
    .findAllByType(DefaultText)
    .map((t: Node) => t.props.children)
    .filter((c: unknown) => typeof c === 'string');

const type = async (renderer: Renderer, text: string) => {
  await act(async () => {
    renderer.root.findByType(TextInput).props.onChangeText(text);
  });
};

describe('TextFormModal', () => {
  test('shows the error that onSubmit returns and stays open', async () => {
    const onClose = jest.fn();
    const onSubmit = jest.fn(async () => 'You’re doing that too much');

    let renderer!: Renderer;
    await act(async () => {
      renderer = create(render(true, onClose, onSubmit));
    });

    await type(renderer, 'Some feedback');
    await act(async () => { await button(renderer, 'Submit').props.onPress(); });

    expect(onSubmit).toHaveBeenCalledWith('Some feedback');
    expect(texts(renderer)).toContain('You’re doing that too much');
    expect(onClose).not.toHaveBeenCalled();
  });

  test('shows a toast if a submission fails after the form was closed', async () => {
    const onClose = jest.fn();
    const onToast = jest.fn();
    const unlisten = listen('toast', onToast);
    const pending = deferred();
    const onSubmit = jest.fn(() => pending.promise);

    let renderer!: Renderer;
    await act(async () => {
      renderer = create(render(true, onClose, onSubmit));
    });

    await type(renderer, 'First message');

    let submitted!: Promise<void>;
    await act(async () => {
      submitted = button(renderer, 'Submit').props.onPress();
    });
    expect(button(renderer, 'Submit').props.loading).toBe(true);

    await act(async () => { button(renderer, 'Cancel').props.onPress(); });
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => { renderer.update(render(false, onClose, onSubmit)); });
    await act(async () => { renderer.update(render(true, onClose, onSubmit)); });
    expect(button(renderer, 'Submit').props.loading).toBe(false);

    await type(renderer, 'Second message');
    await act(async () => {
      pending.resolve('Something went wrong');
      await submitted;
    });
    unlisten();

    expect(onToast).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(texts(renderer)).not.toContain('Something went wrong');
    expect(renderer.root.findByType(TextInput).props.value).toBe('Second message');
  });
});
