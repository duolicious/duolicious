import { ComponentProps, memo, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Pressable } from '../pressable';
import Animated from 'react-native-reanimated';
import { ImageBackground } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootParamList } from '../../navigation/linking';
import { japi } from '../../api/api';
import * as Clipboard from 'expo-clipboard';
import { IMAGES_URL, INVITE_URL } from '../../env/env';
import { useSignedInUser } from '../../events/signed-in-user';
import { useAppTheme } from '../../app-theme/app-theme';
import { isMobile } from '../../util/util';
import {
  ClubItem,
  OpenClubCard,
  RowPosition,
  closeClubs,
  clubQuota,
  joinClub,
  leaveClub,
  memberCountNow,
  moveClubToFront,
  selectSearchClub,
  useIsClubMember,
  useJoinedClubs,
} from '../../club/club';
import { Avatar } from '../avatar';
import { useProfileLink } from '../../navigation/use-profile-link';
import { Close } from '../button/close';
import { IconButton } from '../button/icon-button';
import { usePressableAnimation } from '../../animation/animation';
import { Club } from '../club';
import { DefaultText } from '../default-text';
import { Skeleton } from '../skeleton';
import { VerificationBadge } from '../verification-badge';
import { ButtonWithCenteredText } from '../button/centered-text';
import { LogoActivityIndicator } from '../logo/logo-activity-indicator';
import { SheetScrollView } from '../modal/modal-bottom-sheet';
import { showPointOfSale } from '../modal/point-of-sale-modal';
import { notifyErrorToast, notifyLinkCopiedToast } from '../toast';
import { maybeRequestReview } from '../../store-review/store-review';
import { maybeShowSatisfactionSurvey } from '../modal/satisfaction-survey-modal';
import { onNextReturn } from '../../util/on-next-return';

const MAX_MEMBERS = 25;

const MAX_MOUNTED_CARDS = 2;

const TITLE_LINE_HEIGHT = 34;

const onPressInvite = (clubName: string) => async () => {
  await Clipboard.setStringAsync(
    `${INVITE_URL}/${encodeURIComponent(clubName)}`);
  notifyLinkCopiedToast('Invite Link Copied!');
  onNextReturn(() => {
    maybeRequestReview(1000);
    maybeShowSatisfactionSurvey('club invite');
  });
};

type ClubMember = {
  person_uuid: string,
  url_slug: string | null,
  name: string,
  age: number | null,
  gender: string | null,
  location: string | null,
  is_verified: boolean,
  match_percentage: number,
  verification_required_to_view: 'basics' | 'photos' | null,
  photo_uuid: string | null,
  photo_blurhash: string | null,
};

type ClubCard = {
  count_members: number,
  related_clubs: ClubItem[],
  members: ClubMember[],
};

type FetchedClubCard = ClubCard & { wasMember: boolean };

type ClubCardCache = Map<string, FetchedClubCard>;

const useClubCard = (
  name: string,
  isMember: boolean,
  cache: ClubCardCache,
): ClubCard | 'error' | null => {
  const [card, setCard] = useState<FetchedClubCard | 'error' | null>(
    () => cache.get(name) ?? null);

  const currentIsMember = useEffectEvent(() => isMember);

  useEffect(() => {
    let isCurrent = true;
    const wasMember = currentIsMember();

    (async () => {
      const response = await japi<ClubCard>(
        'get', `/club-card?name=${encodeURIComponent(name)}`);

      const fetched = response.ok && response.json
        ? { ...response.json, wasMember }
        : null;

      if (fetched) {
        cache.set(name, fetched);
      }

      if (isCurrent) {
        setCard((current) => fetched ?? current ?? 'error');
      }
    })();

    return () => { isCurrent = false; };
  }, [name, cache]);

  return card === null || card === 'error' ? card : {
    ...card,
    count_members: memberCountNow(card.count_members, card.wasMember, isMember),
  };
};

const memberCountText = (n: number) => {
  if (n === 0) {
    return 'No members yet';
  }
  return n === 1 ? '1 member' : `${n.toLocaleString()} members`;
};

const Facepile = memo(({ members }: { members: ClubMember[] }) => {
  const { appTheme } = useAppTheme();

  return (
    <View style={{ flexDirection: 'row' }}>
      {members.map((m, i) =>
        <ImageBackground
          key={m.person_uuid}
          source={{ uri: `${IMAGES_URL}/450-${m.photo_uuid}.jpg` }}
          placeholder={m.photo_blurhash && { blurhash: m.photo_blurhash }}
          transition={150}
          contentFit="cover"
          style={[
            styles.face,
            {
              marginLeft: i === 0 ? 0 : -8,
              borderColor: appTheme.primaryColor,
              backgroundColor: appTheme.avatarBackgroundColor,
            },
          ]}
        />
      )}
    </View>
  );
});

const RelatedClub = memo(({
  name,
  isMutual,
  onPressClub,
}: {
  name: string,
  isMutual: boolean,
  onPressClub: (name: string) => void,
}) =>
  <Club
    name={name}
    isMutual={isMutual}
    textStyle={{ fontSize: 13 }}
    onPress={() => onPressClub(name)}
  />
);

const RelatedClubs = memo(({
  clubs,
  onPressClub,
}: {
  clubs: ClubItem[],
  onPressClub: (name: string) => void,
}) => {
  const joined = new Set(useJoinedClubs());

  const chips = (isMobile() ? clubs : clubs.slice(0, 6)).map((c) =>
    <RelatedClub
      key={c.name}
      name={c.name}
      isMutual={joined.has(c.name)}
      onPressClub={onPressClub}
    />
  );

  return (
    <>
      <DefaultText style={styles.sectionTitle}>Related clubs</DefaultText>
      {isMobile()
        ? <ScrollView
            horizontal={true}
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -20 }}
            contentContainerStyle={{ gap: 6, paddingHorizontal: 20 }}
          >
            {chips}
          </ScrollView>
        : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {chips}
          </View>
      }
    </>
  );
});

const SummarySkeleton = () =>
  <>
    <View style={styles.summary}>
      <Skeleton style={{ width: 92, height: 26, borderRadius: 999 }} />
      <Skeleton style={{ width: 90, height: 16, borderRadius: 4 }} />
    </View>
    <DefaultText style={styles.sectionTitle}>Related clubs</DefaultText>
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {[70, 90, 120].map((width) =>
        <Skeleton key={width} style={{ width, height: 31, borderRadius: 999 }} />
      )}
    </View>
  </>;

const IconLabel = ({
  icon,
  label,
  secondary,
}: {
  icon: ComponentProps<typeof Ionicons>['name'],
  label: string,
  secondary: boolean,
}) => {
  const { appTheme } = useAppTheme();
  const color = secondary ? appTheme.secondaryColor : '#ffffff';

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Ionicons name={icon} style={{ fontSize: 20, color }} />
      <DefaultText style={{ fontSize: 16, color }}>{label}</DefaultText>
    </View>
  );
};

const MemberRow = memo(({ member }: { member: ClubMember }) => {
  const { appTheme } = useAppTheme();
  const profileLink = useProfileLink(
    member.person_uuid,
    member.url_slug,
    member.photo_blurhash,
    member.verification_required_to_view,
  );
  const { backgroundStyle, onPressIn, onPressOut, hoverProps } =
    usePressableAnimation();

  return (
    <Pressable
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      {...hoverProps}
      {...profileLink}
    >
      <Animated.View style={[styles.memberRow, backgroundStyle]}>
        <Avatar
          size={64}
          percentage={member.match_percentage}
          personUuid={member.person_uuid}
          urlSlug={member.url_slug}
          photoUuid={member.photo_uuid}
          photoBlurhash={member.photo_blurhash}
          verificationRequired={member.verification_required_to_view}
          disableProfileNavigation={true}
        />
        <View style={{ flexShrink: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
            <DefaultText style={{ fontWeight: '700', flexShrink: 1 }}>
              {member.name}
            </DefaultText>
            {member.is_verified && <VerificationBadge size={14} />}
          </View>
          <DefaultText style={{ color: appTheme.hintColor }}>
            {[member.age, member.gender].filter(Boolean).join(' • ')}
          </DefaultText>
          {member.location &&
            <DefaultText style={{ color: appTheme.hintColor }}>
              {member.location}
            </DefaultText>
          }
        </View>
      </Animated.View>
    </Pressable>
  );
});

const ClubCardTitle = ({
  name,
  isScrolled,
  onBack,
  onClose,
}: {
  name: string,
  isScrolled: boolean,
  onBack?: () => void,
  onClose?: () => void,
}) => {
  const { appTheme } = useAppTheme();
  const { fontScale } = useWindowDimensions();
  const iconMarginTop = (TITLE_LINE_HEIGHT * fontScale - 24) / 2;

  return (
    <View
      style={[
        styles.title,
        { borderBottomColor: isScrolled ? appTheme.inputColor : 'transparent' },
      ]}
    >
      {onBack &&
        <IconButton
          label="Back"
          onPress={onBack}
          style={{ marginTop: iconMarginTop }}
        >
          <Ionicons
            name="arrow-back"
            style={{
              fontSize: 24,
              lineHeight: 24,
              color: appTheme.secondaryColor,
            }}
          />
        </IconButton>
      }
      <DefaultText
        style={{
          fontFamily: 'TruenoBold',
          fontSize: 28,
          lineHeight: TITLE_LINE_HEIGHT,
          flex: 1,
          wordBreak: 'break-word',
        }}
      >
        {name}
      </DefaultText>
      {onClose &&
        <Close
          onPress={onClose}
          style={{ marginTop: iconMarginTop }}
        />
      }
    </View>
  );
};

const ClubCardContent = ({
  name,
  isOpened,
  rowPosition,
  onPressClub,
  cache,
}: {
  name: string,
  isOpened: boolean,
  rowPosition: RowPosition,
  onPressClub: (name: string) => void,
  cache: ClubCardCache,
}) => {
  const { appTheme } = useAppTheme();
  const [signedInUser] = useSignedInUser();
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  const isMember = useIsClubMember(name);
  const response = useClubCard(name, isMember, cache);
  const fetched = isOpened ? response : null;
  const card = fetched === 'error' ? null : fetched;

  const members = card?.members ?? [];
  const faces = useMemo(
    () => members.filter((m) => m.photo_uuid).slice(0, 5), [members]);
  const countMembers = card?.count_members ?? 0;
  const countHidden = members.length < MAX_MEMBERS
    ? 0
    : countMembers - Number(isMember) - members.length;

  const onPressJoin = () => {
    if (joinClub(name, rowPosition)) {
      return;
    }
    if (signedInUser?.hasGold) {
      return notifyErrorToast(`You can join up to ${clubQuota()} clubs`);
    }
    showPointOfSale('clubs');
  };

  const onPressSearch = () => {
    selectSearchClub(name);
    moveClubToFront(name);
    closeClubs();
    navigation.navigate('Home', {
      screen: 'Search',
      params: { screen: 'Search Screen' },
    });
  };

  const header = (
    <View style={{ paddingBottom: 18 }}>
      {fetched === 'error' &&
        <DefaultText style={{ marginTop: 8, color: appTheme.hintColor }}>
          Couldn’t load this club. Try again later.
        </DefaultText>
      }
      {fetched === null && <SummarySkeleton />}
      {card !== null &&
        <>
          <View style={styles.summary}>
            {faces.length > 0 && <Facepile members={faces} />}
            <DefaultText style={{ fontWeight: '600' }}>
              {memberCountText(countMembers)}
            </DefaultText>
          </View>
          {card.related_clubs.length > 0 &&
            <RelatedClubs
              clubs={card.related_clubs}
              onPressClub={onPressClub}
            />
          }
        </>
      }
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
        <ButtonWithCenteredText
          containerStyle={styles.button}
          secondary={isMember}
          onPress={isMember ? () => leaveClub(name) : onPressJoin}
          extraChildren={
            <IconLabel
              icon={isMember ? 'log-out-outline' : 'add'}
              label={isMember ? 'Leave' : 'Join'}
              secondary={isMember}
            />
          }
        />
        <ButtonWithCenteredText
          containerStyle={styles.button}
          secondary={true}
          onPress={onPressInvite(name)}
          extraChildren={
            <IconLabel icon="person-add-outline" label="Invite" secondary={true} />
          }
        />
      </View>
    </View>
  );

  const footer = (
    <View style={{ paddingVertical: 20 }}>
      {fetched === null &&
        <View style={{ alignItems: 'center' }}>
          <LogoActivityIndicator size="large" color={appTheme.brandColor} />
        </View>
      }
      {countHidden > 0 &&
        <View style={styles.joinPrompt}>
          <DefaultText
            style={{
              fontWeight: '700',
              fontSize: 16,
              textAlign: 'center',
              wordBreak: 'break-word',
            }}
          >
            {countHidden.toLocaleString()}
            {countHidden === 1 ? ' more person is in ' : ' more people are in '}
            {name}
          </DefaultText>
          <DefaultText style={{ color: appTheme.hintColor }}>
            {isMember ? 'Search' : 'Join and search'} to see your matches
          </DefaultText>
          <ButtonWithCenteredText
            containerStyle={{ alignSelf: 'stretch', marginTop: 10 }}
            onPress={isMember ? onPressSearch : onPressJoin}
            extraChildren={
              <IconLabel
                icon={isMember ? 'search' : 'add'}
                label={isMember ? 'Search' : 'Join'}
                secondary={false}
              />
            }
          />
        </View>
      }
    </View>
  );

  return (
    <>
      {header}
      {members.map((m) => <MemberRow key={m.person_uuid} member={m} />)}
      {footer}
    </>
  );
};

const scrollOffsets = new WeakMap<OpenClubCard, number>();

const ClubCardBody = ({
  cards,
  isOpened,
  onPressClub,
  onIsScrolled,
  cache,
}: {
  cards: OpenClubCard[],
  isOpened: boolean,
  onPressClub: (name: string) => void,
  onIsScrolled: (isScrolled: boolean) => void,
  cache: ClubCardCache,
}) => {
  const scrollRef = useRef<ScrollView>(null);
  const top = cards[cards.length - 1];
  const [shallowest, setShallowest] = useState(0);
  const depth = Math.min(
    Math.max(shallowest, cards.length - MAX_MOUNTED_CARDS),
    cards.length - 1,
  );
  if (depth !== shallowest) {
    setShallowest(depth);
  }

  useLayoutEffect(() => {
    const y = scrollOffsets.get(top) ?? 0;
    scrollRef.current?.scrollTo({ y, animated: false });
    onIsScrolled(y > 0);
  }, [top]);

  return (
    <SheetScrollView
      ref={scrollRef}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 20 }}
      onScroll={({ nativeEvent }) => {
        scrollOffsets.set(top, nativeEvent.contentOffset.y);
        onIsScrolled(nativeEvent.contentOffset.y > 0);
      }}
      scrollEventThrottle={16}
    >
      {cards.slice(depth).map((card, i) =>
        <View
          key={`${depth + i}:${card.name}`}
          style={{ display: card === top ? 'flex' : 'none' }}
        >
          <ClubCardContent
            name={card.name}
            isOpened={isOpened}
            rowPosition={card.rowPosition ?? 'front'}
            onPressClub={onPressClub}
            cache={cache}
          />
        </View>
      )}
    </SheetScrollView>
  );
};

const styles = StyleSheet.create({
  title: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    minHeight: 44,
    paddingTop: 2,
    paddingHorizontal: 20,
    paddingBottom: 6,
    borderBottomWidth: 1,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  face: {
    width: 26,
    height: 26,
    borderRadius: 999,
    borderWidth: 2,
    overflow: 'hidden',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 14,
    marginBottom: 6,
  },
  button: {
    flex: 1,
    marginTop: 0,
    marginBottom: 0,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 5,
    marginHorizontal: -10,
    paddingHorizontal: 10,
    borderRadius: 15,
  },
  joinPrompt: {
    paddingTop: 10,
    alignItems: 'center',
    gap: 6,
  },
});

export {
  ClubCardBody,
  ClubCardCache,
  ClubCardTitle,
};
