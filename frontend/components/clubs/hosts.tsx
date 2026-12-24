import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { isMobile } from '../../util/util';
import {
  OpenClubCard,
  backClubCard,
  closeClubCard,
  closeClubs,
  openClubCard,
  useClubsSheet,
  useOpenClubCard,
} from '../../club/club';
import { ModalBottomSheet } from '../modal/modal-bottom-sheet';
import { ClubsPanel } from './clubs-panel';
import { ClubCardBody, ClubCardCache, ClubCardTitle } from './club-card';
import { placePopover } from './place-popover';
import { POPOVER_EDGE, POPOVER_WIDTH, Popover } from '../popover';
import { useLatest } from '../../util/use-latest';
import { useOnEscape } from '../../util/use-on-escape';

const clubCardChain = (card: OpenClubCard): OpenClubCard[] =>
  card.previous ? [...clubCardChain(card.previous), card] : [card];

const ClubsSheetHost = () => {
  const { height } = useWindowDimensions();
  const sheet = useClubsSheet();
  const shown = useLatest(sheet);

  if (shown === null) {
    return null;
  }

  if (isMobile()) {
    return (
      <ModalBottomSheet
        visible={sheet !== null}
        onRequestClose={closeClubs}
        heightFraction={1}
        top={shown.y + shown.height}
      >
        <ClubsPanel />
      </ModalBottomSheet>
    );
  }

  const top = shown.y + shown.height + 6;

  return (
    <Popover
      visible={sheet !== null}
      onRequestClose={closeClubs}
      left={shown.x + 10}
      top={top}
      maxHeight={height - top - 2 * POPOVER_EDGE}
    >
      <ClubsPanel />
    </Popover>
  );
};

const ClubCardHost = () => {
  const { width, height } = useWindowDimensions();
  const card = useOpenClubCard();
  const shown = useLatest(card);
  const cards = shown ? clubCardChain(shown) : [];
  const cache = useMemo((): ClubCardCache => new Map(), [cards[0]]);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isOpened, setIsOpened] = useState(false);
  const onOpened = useCallback(() => setIsOpened(true), []);

  if (shown === null) {
    return null;
  }

  const onClosed = () => setIsOpened(false);
  const onBack = shown.previous && backClubCard;

  const body =
    <ClubCardBody
      cards={cards}
      isOpened={isOpened}
      onPressClub={(name) =>
        openClubCard({ name, anchor: shown.anchor, previous: shown })}
      onIsScrolled={setIsScrolled}
      cache={cache}
    />;

  if (isMobile()) {
    return (
      <ModalBottomSheet
        visible={card !== null}
        onRequestClose={closeClubCard}
        onBackPress={backClubCard}
        heightFraction={0.8}
        header={
          <ClubCardTitle
            name={shown.name}
            isScrolled={isScrolled}
            onBack={onBack}
          />
        }
        onOpened={onOpened}
        onClosed={onClosed}
      >
        {body}
      </ModalBottomSheet>
    );
  }

  const placement = placePopover({
    anchor: shown.anchor,
    window: { width, height },
    width: POPOVER_WIDTH,
    maxHeight: 620,
    minHeight: 360,
    edge: POPOVER_EDGE,
    gap: 8,
  });

  return (
    <Popover
      visible={card !== null}
      onRequestClose={closeClubCard}
      onOpened={onOpened}
      onClosed={onClosed}
      left={placement.left}
      top={placement.top}
      height={placement.height}
    >
      <ClubCardTitle
        name={shown.name}
        isScrolled={isScrolled}
        onBack={onBack}
        onClose={closeClubCard}
      />
      {body}
    </Popover>
  );
};

const ClubHosts = () => {
  const navigation = useNavigation();
  const card = useOpenClubCard();

  useEffect(() => navigation.addListener('state', closeClubs), [navigation]);

  useOnEscape(card ? closeClubCard : closeClubs);

  return (
    <>
      <ClubsSheetHost />
      <ClubCardHost />
    </>
  );
};

export {
  ClubHosts,
};
