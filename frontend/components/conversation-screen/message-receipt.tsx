import { StyleSheet } from 'react-native';
import { Pressable } from '../pressable';
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome';
import { faLock } from '@fortawesome/free-solid-svg-icons/faLock';
import { DefaultText } from '../default-text';
import { showPointOfSale } from '../modal/point-of-sale-modal';
import { useAppTheme } from '../../app-theme/app-theme';
import { CrossFadeText } from '../cross-fade';
import { useReadReceipt } from '../../chat/application-layer/hooks/read-receipt';
import {
  Content,
  contentKey,
  contentParts,
  receiptContent,
  useReceiptSide,
} from './message-receipt-logic';

const ReceiptText = ({ content }: { content: Content }) => {
  const { label, detail } = contentParts(content);

  return (
    <>
      {label !== '' &&
        <DefaultText disableTheme={true} style={styles.labelText}>
          {label}
        </DefaultText>
      }
      {detail}
    </>
  );
};

const MessageReceipt = ({
  personUuid,
  deliveredAt,
  hasGold,
  pressToggle,
}: {
  personUuid: string
  deliveredAt: Date | null
  hasGold: boolean
  pressToggle: boolean
}) => {
  const { appTheme } = useAppTheme();
  const readAt = useReadReceipt(personUuid, deliveredAt);
  const side = useReceiptSide(deliveredAt, readAt, hasGold, pressToggle);

  const content = receiptContent({ deliveredAt, readAt, hasGold, side });

  return (
    <CrossFadeText triggerKey={contentKey(content)} style={styles.container}>
      {content.kind === 'upsell' ?
        <Pressable
          role="button"
          onPress={() => showPointOfSale('read-receipts')}
          style={[styles.slot, styles.upsellTarget]}
        >
          <FontAwesomeIcon
            icon={faLock}
            size={11}
            color={appTheme.brandColor}
          />
          <DefaultText
            disableTheme={true}
            style={{
              ...styles.upsellText,
              ...{
                color: appTheme.brandColor,
                fontSize: appTheme.timestampFontSize,
              }
            }}
          >
            <ReceiptText content={content} />
          </DefaultText>
        </Pressable>
      :
        <DefaultText
          disableTheme={true}
          style={{
            ...styles.slot,
            ...styles.text,
            ...{
              color: appTheme.hintColor,
              fontSize: appTheme.timestampFontSize,
            }
          }}
        >
          <ReceiptText content={content} />
        </DefaultText>
      }
    </CrossFadeText>
  );
};

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
    margin: -10,
    marginTop: 0,
  },
  slot: {
    padding: 10,
    paddingTop: 5,
  },
  text: {
    textAlign: 'right',
  },
  upsellTarget: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    cursor: 'pointer',
  },
  upsellText: {
    textAlign: 'right',
  },
  labelText: {
    fontWeight: '700',
  },
});

export {
  MessageReceipt,
  ReceiptText,
};
