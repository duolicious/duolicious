import { useState } from 'react';
import { FlatList, Keyboard, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as _ from 'lodash';
import { useAppTheme } from '../app-theme/app-theme';
import { usePressableAnimation } from '../animation/animation';
import { plainText } from '../chat/application-layer/hidden-intros';
import {
  addHiddenWords,
  removeHiddenWords,
  useInboxSettings,
} from '../chat/application-layer/hooks/conversations';
import { useInboxStats } from '../chat/application-layer/hooks/inbox-stats';
import type { InboxParamList } from '../navigation/linking';
import { IconButton } from './button/icon-button';
import { DefaultText } from './default-text';
import { Pressable } from './pressable';
import { SearchField } from './search-field';
import { TopNavBar } from './top-nav-bar';
import { BackButton } from './top-nav-bar-button';

const HideRow = ({ words, onPress }: {
  words: string[]
  onPress: () => void
}) => {
  const { appTheme } = useAppTheme();
  const { backgroundStyle, pressProps, hoverProps } = usePressableAnimation();

  const color = appTheme.brandColor;

  return (
    <Pressable role="button" onPress={onPress} {...pressProps} {...hoverProps}>
      <Animated.View style={[styles.hideRow, backgroundStyle]}>
        <Ionicons name="add" style={{ fontSize: 22, color }} />
        <DefaultText numberOfLines={1} style={[styles.hideText, { color }]}>
          {words.length === 1
            ? `Hide “${words[0]}”`
            : `Hide ${words.length} words`}
        </DefaultText>
      </Animated.View>
    </Pressable>
  );
};

const WordRow = ({ word, isRemoved, onPress }: {
  word: string
  isRemoved: boolean
  onPress: () => void
}) => {
  const { appTheme } = useAppTheme();

  return (
    <View style={[styles.wordRow, { borderBottomColor: appTheme.inputColor }]}>
      <DefaultText
        numberOfLines={1}
        style={[styles.word, isRemoved && styles.removedWord]}
      >
        {word}
      </DefaultText>
      <IconButton
        label={isRemoved ? `Undo removing ${word}` : `Remove ${word}`}
        onPress={onPress}
        padding={11}
      >
        {isRemoved
          ? <DefaultText style={[styles.undo, { color: appTheme.brandColor }]}>
              Undo
            </DefaultText>
          : <Ionicons name="close" style={styles.remove} />
        }
      </IconButton>
    </View>
  );
};

const HiddenWords = ({ wordToFind }: { wordToFind: string }) => {
  const { hiddenWords } = useInboxSettings();
  const isLoaded = useInboxStats() !== null;

  const [listedWords, setListedWords] = useState(hiddenWords);
  const [query, setQuery] = useState(wordToFind);

  const unlistedWords = _.difference(hiddenWords, listedWords);

  if (unlistedWords.length > 0) {
    setListedWords([...unlistedWords, ...listedWords]);
  }

  const typedWords = _.uniq(_.compact(query.split(',').map(plainText)));
  const newWords = _.difference(typedWords, hiddenWords);

  const foundWords = typedWords.length === 1
    ? listedWords.filter((word) => word.includes(typedWords[0]))
    : listedWords;

  const canHide = _.difference(newWords, listedWords).length > 0;

  const hide = () => {
    if (newWords.length === 0) return;
    addHiddenWords(newWords);
    setQuery('');
  };

  return (
    <View style={styles.container}>
      <View style={styles.searchField}>
        <SearchField
          placeholder="Find or add a word"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={hide}
          blurOnSubmit={false}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      <FlatList
        data={foundWords}
        keyExtractor={(word) => word}
        renderItem={({ item: word }) => {
          const isRemoved = !hiddenWords.includes(word);

          return (
            <WordRow
              word={word}
              isRemoved={isRemoved}
              onPress={() =>
                isRemoved ? addHiddenWords([word]) : removeHiddenWords([word])}
            />
          );
        }}
        ListHeaderComponent={
          canHide ? <HideRow words={newWords} onPress={hide} /> : null
        }
        ListEmptyComponent={isLoaded && typedWords.length === 0
          ? <DefaultText style={styles.emptyText}>
              You haven’t hidden any words
            </DefaultText>
          : null
        }
        keyboardShouldPersistTaps="always"
        onScrollBeginDrag={Keyboard.dismiss}
        contentContainerStyle={styles.list}
      />
    </View>
  );
};

const HiddenWordsTitle = () =>
  <DefaultText style={styles.title}>Hidden words</DefaultText>;

const HiddenWordsScreen = ({
  navigation,
  route,
}: NativeStackScreenProps<InboxParamList, 'Hidden Words Screen'>) =>
  <View style={styles.container}>
    <TopNavBar>
      <BackButton onPress={() => navigation.goBack()} position="left" />
      <HiddenWordsTitle />
    </TopNavBar>
    <HiddenWords wordToFind={route.params?.word ?? ''} />
  </View>;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  title: {
    fontWeight: '700',
    fontSize: 20,
  },
  searchField: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingTop: 10,
    paddingBottom: 6,
    paddingHorizontal: 10,
  },
  list: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    paddingBottom: 50,
  },
  hideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 24,
  },
  hideText: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '700',
  },
  wordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    marginHorizontal: 10,
    paddingLeft: 14,
    borderBottomWidth: 1,
  },
  word: {
    flex: 1,
    fontSize: 16,
  },
  removedWord: {
    color: 'grey',
    textDecorationLine: 'line-through',
  },
  remove: {
    fontSize: 22,
    lineHeight: 22,
    color: 'grey',
  },
  undo: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptyText: {
    fontFamily: 'Trueno',
    margin: '20%',
    textAlign: 'center',
  },
});

export {
  HiddenWords,
  HiddenWordsScreen,
  HiddenWordsTitle,
};
