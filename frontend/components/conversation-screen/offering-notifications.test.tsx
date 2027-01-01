import { act, delayProspect, open, setUpEachTest, switchTo } from './test-harness';
import { notify } from '../../events/events';
import { offerNotificationsOnce } from '../modal/notification-offer-modal';

jest.mock('../modal/notification-offer-modal', () => ({
  offerNotificationsOnce: jest.fn(),
}));

setUpEachTest();

const pickGif = () =>
  act(async () => notify('gif-picked', 'https://example.com/cat.gif'));

test('notifications are offered after sending a GIF', async () => {
  await open();
  await pickGif();

  expect(offerNotificationsOnce).toHaveBeenCalledTimes(1);
});

test('notifications aren’t offered if the GIF couldn’t be sent', async () => {
  await open();
  delayProspect();
  await switchTo('eve');
  await pickGif();

  expect(offerNotificationsOnce).not.toHaveBeenCalled();
});
