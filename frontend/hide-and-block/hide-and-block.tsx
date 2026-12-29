import {
  useEffect,
  useState,
} from 'react';
import { japi } from '../api/api';
import { listen, notify, lastEvent } from '../events/events';
import {
  removeConversation,
  setConversationArchived,
} from '../chat/application-layer';
import * as _ from 'lodash';

type SkippedNetworkState
  = 'fetching'
  | 'posting'
  | 'settled'

type SkippedState = {
  isSkipped: boolean
  wasReported: boolean
  wasPostSkipFiredInThisSession: boolean
  networkState: SkippedNetworkState
};

const INITIAL_STATE: SkippedState = {
  isSkipped: false,
  wasReported: false,
  wasPostSkipFiredInThisSession: false,
  networkState: 'settled',
};

const eventKey = (personUuid: string) =>
  `skipped-state-${personUuid}`;

const lastState = (personUuid: string | null | undefined) => {
  const _lastEvent = personUuid
    ? lastEvent<SkippedState>(eventKey(personUuid))
    : INITIAL_STATE;

  return {
    ...INITIAL_STATE,
    ..._lastEvent,
    personUuid,
  };
};

const useSkipped = (
  personUuid: string | null | undefined,
  onPostSkip?: (wasReported: boolean) => void
) => {
  const [statePersonUuid, setStatePersonUuid] = useState(personUuid);
  const [state, setState] = useState<SkippedState>(lastState(personUuid));

  if (statePersonUuid !== personUuid) {
    setStatePersonUuid(personUuid);
    setState((oldState) => {
      const newState = lastState(personUuid)

      if (_.isEqual(oldState, newState)) {
        return oldState;
      } else {
        return newState;
      }
    });
  }

  useEffect(() => {
    if (!personUuid) {
      return;
    }

    const onEvent = (newState: SkippedState | undefined) => {
      if (newState === undefined) {
        return;
      }

      setState((oldState) => {
        // Fire `onPostSkip` when a posted skip lands
        if (
          oldState.networkState === 'posting' &&
          oldState.isSkipped !== newState.isSkipped &&
          newState.isSkipped
        ) {
          onPostSkip?.(newState.wasReported);
        }

        if (_.isEqual(oldState, newState)) {
          return oldState;
        } else {
          return newState;
        }
      });
    };

    return listen<SkippedState>(eventKey(personUuid), onEvent);
  }, [personUuid, onPostSkip]);

  return {
    isSkipped: state.isSkipped,
    wasReported: state.wasReported,
    wasPostSkipFiredInThisSession: state.wasPostSkipFiredInThisSession,
    isLoading: state.networkState !== 'settled',
    isFetching: state.networkState === 'fetching',
    isPosting: state.networkState === 'posting',
  };
};

const setSkipped = (
  personUuid: string,
  state: Partial<SkippedState>
) => {
  const key = eventKey(personUuid);

  const _lastEvent = lastEvent<SkippedState>(key);

  notify<SkippedState>(
    key,
    {
      ...INITIAL_STATE,
      ..._lastEvent,
      ...state,
      wasPostSkipFiredInThisSession: (
        _lastEvent?.wasPostSkipFiredInThisSession ||
        state?.isSkipped ||
        false
      ),
    }
  );
};

const deleteConversation = async (personUuid: string): Promise<boolean> => {
  const response = await japi(
    'post',
    `/delete-conversation/by-uuid/${personUuid}`,
    undefined,
    { maxRetries: 0 },
  );

  if (response.ok) {
    removeConversation({ personUuid });
  }

  return response.ok;
};

const postSkipped = async (
  personUuid: string,
  isSkipped: boolean,
  { reportReason, alsoDelete = false }: {
    reportReason?: string
    alsoDelete?: boolean
  } = {},
): Promise<boolean> => {
  const endpoint = (
    isSkipped ?
    `/skip/by-uuid/${personUuid}` :
    `/unskip/by-uuid/${personUuid}`);

  const payload =
    isSkipped ?
    { report_reason: reportReason, delete_conversation: alsoDelete } :
    undefined;

  setSkipped(personUuid, { networkState: 'posting' });

  const response = await japi(
    'post', endpoint, payload, alsoDelete ? { maxRetries: 0 } : undefined);

  if (!response.ok) {
    setSkipped(personUuid, { networkState: 'settled' });
    return false;
  }

  if (alsoDelete) {
    removeConversation({
      personUuid,
      justSkipped: reportReason ? 'reported' : 'skipped',
    });
  }

  setSkipped(
    personUuid,
    {
      isSkipped,
      wasReported: isSkipped && !!reportReason,
      networkState: 'settled',
    }
  );

  setConversationArchived(personUuid, isSkipped);

  return true;
};

const getIsSkipped = (personUuid: string | null | undefined) =>
  lastState(personUuid).isSkipped;

export {
  deleteConversation,
  getIsSkipped,
  postSkipped,
  useSkipped,
  setSkipped,
};
