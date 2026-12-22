import { describe, expect, jest, test } from '@jest/globals';
import { ReactElement } from 'react';
import { Avatar } from './avatar';
import { DonutChart } from './donut-chart';
import { ProfileCard } from './profile-card';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { act, create } = require('react-test-renderer');

jest.mock('../navigation/use-profile-link', () => ({ useProfileLink: () => ({}) }));
jest.mock('./online-indicator', () => ({ OnlineIndicator: () => null }));
jest.mock('../chat/application-layer/hooks/online', () => ({
  useOnline: () => ({ status: 'offline' }),
}));
jest.mock('../chat/websocket-layer', () => ({
  EV_CHAT_WS_CLOSE: 'chat-ws-close',
  EV_CHAT_WS_OPEN: 'chat-ws-open',
  EV_CHAT_WS_RECEIVE: 'chat-ws-receive',
  EV_CHAT_WS_SEND_CLOSE: 'chat-ws-send-close',
  send: jest.fn(),
}));
jest.mock('../notifications/notifications', () => ({
  getAndRegisterPushToken: jest.fn(),
}));

const render = async (element: ReactElement): Promise<string> => {
  let renderer: ReturnType<typeof create>;

  await act(async () => {
    renderer = create(element);
  });

  return JSON.stringify(renderer!.toJSON());
};

describe('match percentages with decimals', () => {
  test.each([
    ['avatar', (
      <Avatar
        percentage={97.31}
        personUuid="person"
        photoUuid={null}
        photoBlurhash={null}
      />
    )],
    ['donut chart', <DonutChart percentage={97.31} />],
    ['profile card', (
      <ProfileCard
        item={{
          name: 'name',
          age: 30,
          match_percentage: 97.31,
          profile_photo_uuid: '',
          profile_photo_blurhash: '',
          prospect_person_id: 1,
          prospect_uuid: 'person',
          url_slug: null,
          person_messaged_prospect: false,
          prospect_messaged_person: false,
          verified: false,
          verification_required_to_view: null,
        }}
        numColumns={1}
        cardWidth={180}
      />
    )],
  ])('are shown rounded on the %s', async (_name, element) => {
    const rendered = await render(element);

    expect(rendered).toContain('97');
    expect(rendered).not.toContain('97.31');
  });
});
