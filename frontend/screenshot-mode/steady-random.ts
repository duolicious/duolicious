const steadyRandom = (): (() => number) => {
  const callCounts = new Map<string, number>();

  return () => {
    const site = (new Error().stack ?? '')
      .split('\n')
      .slice(2, 4)
      .map((frame) => frame.replace(/\S*:\d+:\d+\)?/g, '').trim())
      .join();
    const count = (callCounts.get(site) ?? 0) + 1;
    callCounts.set(site, count);

    let hash = 2166136261;
    for (const char of `${site}${count}`) {
      hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }
    return (hash >>> 0) / 4294967296;
  };
};

export {
  steadyRandom,
};
