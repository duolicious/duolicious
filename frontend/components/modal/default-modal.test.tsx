import { DefaultModal } from './default-modal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.useFakeTimers();

test('covers the screen without taking presses while it fades out', async () => {
  const modal = (visible: boolean) =>
    <DefaultModal visible={visible} transparent={true}>content</DefaultModal>;
  let renderer: ReturnType<typeof create>;
  await act(async () => { renderer = create(modal(true)); });

  await act(async () => renderer.update(modal(false)));

  const cover = renderer.toJSON();
  expect(cover.props.pointerEvents).toBeUndefined();
  expect(cover.children[0].props.pointerEvents).toBe('none');
});
