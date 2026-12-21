import { utcOffsetChoices, utcOffsetLabel } from './utc-offset';

describe('utcOffsetLabel', () => {
  it('writes whole hours without minutes and half hours with them', () => {
    expect(utcOffsetLabel(480)).toBe('UTC+8');
    expect(utcOffsetLabel(0)).toBe('UTC+0');
    expect(utcOffsetLabel(330)).toBe('UTC+5:30');
    expect(utcOffsetLabel(-210)).toBe('UTC−3:30');
    expect(utcOffsetLabel(-720)).toBe('UTC−12');
  });
});

describe('utcOffsetChoices', () => {
  it('lists every whole hour from UTC−12 to UTC+14', () => {
    const choices = utcOffsetChoices(480);
    expect(choices).toHaveLength(27);
    expect(choices[0]).toBe(-720);
    expect(choices.at(-1)).toBe(840);
    expect(choices.every((m) => m % 60 === 0)).toBe(true);
  });

  it('adds a device offset that is not a whole hour, in order', () => {
    const choices = utcOffsetChoices(345); // UTC+5:45, Nepal
    expect(choices).toHaveLength(28);
    expect(choices.indexOf(345)).toBe(choices.indexOf(300) + 1);
  });
});
