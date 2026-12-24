import { TextInput } from 'react-native';
import { notify } from '../../events/events';
import { ButtonWithCenteredText } from '../button/centered-text';
import { CheckBoxWithDescription } from '../check-box';
import { ReportModal } from './report-modal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

const mockJapi = jest.fn(async (..._: unknown[]) => ({ ok: true }));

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

test('deletes the conversation only if the box is ticked for that report', async () => {
  jest.useFakeTimers();
  let renderer!: ReturnType<typeof create>;
  await act(async () => { renderer = create(<ReportModal />); });

  for (const alsoDelete of [true, false]) {
    await act(async () => notify('open-report-modal', {
      name: 'Kai',
      personUuid: 'kai',
      context: 'Conversation Screen',
      canDeleteConversation: true,
    }));
    await act(async () => {
      renderer.root.findByType(TextInput).props.onChangeText('Was rude');
      if (alsoDelete) {
        renderer.root.findByType(CheckBoxWithDescription).props.onValueChange(true);
      }
    });
    await act(async () => renderer.root
      .findAllByType(ButtonWithCenteredText)
      .find((b: typeof renderer.root) => b.props.children === 'Submit')
      .props.onPress());
  }

  expect(mockJapi.mock.calls.map(([, endpoint, payload]) => [endpoint, payload]))
    .toEqual([true, false].map((delete_conversation) => [
      '/skip/by-uuid/kai',
      { report_reason: 'Conversation Screen\nWas rude', delete_conversation },
    ]));
});
