import { StatelessCheckBox } from './check-box';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

test.each([true, false])('can be focused, and reads as ticked: %s', async (value) => {
  let renderer: ReturnType<typeof create>;
  await act(async () => {
    renderer = create(
      <StatelessCheckBox value={value} onValueChange={() => {}}>
        Skip Kai too
      </StatelessCheckBox>
    );
  });

  expect(renderer.root.findByProps({ role: 'checkbox' }).props)
    .toMatchObject({ 'aria-checked': value, tabIndex: 0 });
});
