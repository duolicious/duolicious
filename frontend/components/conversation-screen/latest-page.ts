import * as _ from 'lodash';

const mergeLatestPage = ({ latestPage, shown, shownAtRequest, sentAtRequest }: {
  latestPage: string[]
  shown: string[] | null
  shownAtRequest: string[] | null
  sentAtRequest: string[]
}): string[] => {
  if (shown && latestPage.length && latestPage.every((id) => shown.includes(id))) {
    return shown;
  }

  const unsentOrNewer = shown?.filter((id, index) =>
    index >= shown.indexOf(shownAtRequest?.[0] ?? '') &&
    !sentAtRequest.includes(id));

  return _.union(latestPage, unsentOrNewer);
};

export { mergeLatestPage };
