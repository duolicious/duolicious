const steadyText = (text: string): string => text
  .replace(/\b\d{1,2}:\d{2}\s?[ap]m\b/gi, '12:00 pm')
  .replace(/\bYesterday\b/g, 'Today')
  .replace(/\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, '1 Jan');

export {
  steadyText,
};
