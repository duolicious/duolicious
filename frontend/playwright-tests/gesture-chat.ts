import {
  Session,
  createPerson,
  emery,
  sendMessage,
  sendReaction,
  sendVoiceMessage,
} from './backend';

type GestureChat = {
  viewer: Session,
  partner: Session,
  question: string,
  reply: string,
  link: string,
  thanks: string,
};

const GIF_URL = 'https://static.klipy.com/gestures.gif';

const createGestureChat = async (id: string): Promise<GestureChat> => {
  const person = (name: string) => createPerson({
    ...emery,
    name,
    email: `gestures-${name}-${id}@example.com`.toLowerCase(),
    answers: [],
  });

  const [viewer, partner] = await Promise.all([person('Kit'), person('Robin')]);

  const chat = {
    viewer,
    partner,
    question: `Is recipe ${id} harder than it looks?`,
    reply: `Much harder, recipe ${id} took me a year to get right`,
    link: `https://example.com/${id}`,
    thanks: `Then recipe ${id} is perfect for you`,
  };

  const question = await sendMessage(partner, viewer, chat.question);
  const reply = await sendMessage(viewer, partner, chat.reply);
  await sendVoiceMessage(partner, viewer);
  await sendMessage(partner, viewer, `Read\n${chat.link}\nfirst`);
  await sendMessage(partner, viewer, GIF_URL);
  await sendMessage(viewer, partner, chat.thanks);
  await sendReaction(viewer, question, '👍');
  await sendReaction(partner, reply, '😂');

  return chat;
};

export type { GestureChat };

export {
  GIF_URL,
  createGestureChat,
};
