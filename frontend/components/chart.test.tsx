import { expect, test } from '@jest/globals';
import { ReactElement } from 'react';
import { Chart } from './chart';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

const renderExpanded = async (element: ReactElement): Promise<string> => {
  let renderer: ReturnType<typeof create>;

  await act(async () => {
    renderer = create(element);
  });
  await act(async () => {
    renderer.root.find(
      (node: { props: { onPress?: () => void } }) => node.props.onPress
    ).props.onPress();
  });

  const text = (node: string | null | { children: null | [] }): string =>
    typeof node === 'string' ? node : (node?.children ?? []).map(text).join('');

  return [renderer!.toJSON()].flat().map(text).join('');
};

test.each([
  [30, 70, 'introversion', 'extraversion'],
  [70, 70, 'extraversion', 'introversion'],
  [50, 50, 'extraversion', 'introversion'],
])('%i on a two-sided chart is %i%% on the %s side', async (
  percentage, shown, side, otherSide,
) => {
  const text = await renderExpanded(
    <Chart
      minLabel="Introversion"
      maxLabel="Extraversion"
      name1="Blake"
      percentage1={percentage}
      name2="You"
    />
  );

  expect(text).toContain(`Blake (${shown}%)`);
  expect(text).toContain(
    `A score of ${shown}% on the ${side} side means that about ${shown}% ` +
    `of people on Duolicious scored closer to ${otherSide}.`);
  expect(text).toContain('You (Not enough Q&A answers)');
});
