import { setProspectHint } from './prospect-cache';

const notificationRouteParams = (
  params: Record<string, unknown>,
): Record<string, unknown> => {
  const { personUuid, urlSlug } = params ?? {};

  if (typeof personUuid !== 'string' || typeof urlSlug !== 'string') {
    return params;
  }

  setProspectHint(urlSlug, { personUuid });

  return { personUuid: urlSlug };
};

export {
  notificationRouteParams,
};
