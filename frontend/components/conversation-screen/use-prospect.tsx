import { useEffect, useState } from 'react';
import { api } from '../../api/api';
import { setSkipped } from '../../hide-and-block/hide-and-block';
import { getProspectHint, setProspectHint } from '../../navigation/prospect-cache';
import { isUuid } from '../../util/util';

type ProspectDetails = {
  person_uuid?: string,
  name?: string,
  photo_uuid?: string | null,
  photo_blurhash?: string | null,
  is_available?: boolean,
  is_skipped?: boolean,
  url_slug?: string | null,
  viewer_photo_uuid?: string | null,
  viewer_photo_blurhash?: string | null,
  match_percentage?: number | null,
};

type Prospect = {
  handle: string
  personUuid: string | undefined
  name: string | undefined
  photoUuid: string | null | undefined
  photoBlurhash: string | null | undefined
  isAvailableUser: boolean
  details: ProspectDetails | null
  isError: boolean
};

const hintedProspect = (handle: string): Prospect => {
  const hint = getProspectHint(handle);

  return {
    handle,
    personUuid: isUuid(handle) ? handle : hint?.personUuid,
    name: hint?.name,
    photoUuid: hint?.photoUuid,
    photoBlurhash: hint?.photoBlurhash,
    isAvailableUser: hint?.isAvailableUser ?? true,
    details: null,
    isError: false,
  };
};

// Descriptive details (name, photo, availability, skipped state) are not
// passed through route params (URL-safe). They are populated from an
// in-memory hint cache for an optimistic render, and confirmed / filled in
// via a single `/conversation-prospect/:uuid` request. We use that endpoint
// rather than `/prospect-profile` because the latter records the request as a
// profile visit — opening a chat shouldn't surface the user in the prospect's
// "Visitors" tab.
const useProspect = (handle: string): Prospect => {
  const [prospect, setProspect] = useState(() => hintedProspect(handle));

  if (prospect.handle !== handle) {
    setProspect(hintedProspect(handle));
  }

  useEffect(() => {
    let isCancelled = false;

    (async () => {
      const response = await api<ProspectDetails>(
        'get', `/conversation-prospect/${handle}`);

      if (isCancelled) return;

      if (response.clientError) {
        // Hard-deleted prospects 404 here. Mark them unavailable so the
        // "this user is no longer reachable" UI renders on a cold-start
        // deep-link to `/chat/<handle>` (where there's no inbox-item
        // hint to seed `isAvailableUser` from).
        setProspectHint(handle, { isAvailableUser: false });
        setProspect((prospect) => ({ ...prospect, isAvailableUser: false }));
        return;
      }

      if (!response.ok) {
        setProspect((prospect) => ({ ...prospect, isError: true }));
        return;
      }

      const details = response.json ?? {};
      const hint = {
        personUuid: details.person_uuid,
        name: details.name ?? undefined,
        photoUuid: details.photo_uuid ?? null,
        photoBlurhash: details.photo_blurhash ?? null,
        isAvailableUser: !!details.is_available,
      };

      if (details.person_uuid) {
        setSkipped(
          details.person_uuid,
          { isSkipped: !!details.is_skipped, networkState: 'settled' },
        );
      }
      setProspectHint(handle, hint);
      setProspect((prospect) => ({
        ...prospect,
        ...hint,
        personUuid: hint.personUuid ?? hintedProspect(handle).personUuid,
        details,
      }));
    })();

    return () => { isCancelled = true; };
  }, [handle]);

  return prospect;
};

export {
  Prospect,
  useProspect,
};
