import { ageFrom } from '@/shared/utils/date-of-birth';

describe('ageFrom', () => {
  const dob = new Date(2008, 11, 31);

  it('counts a year only once the birthday has arrived', () => {
    expect(ageFrom(dob, new Date(2026, 11, 30))).toBe(17);
    expect(ageFrom(dob, new Date(2026, 11, 31))).toBe(18);
    expect(ageFrom(dob, new Date(2027, 0, 1))).toBe(18);
  });

  it('treats 29 February birthdays as reached on 1 March in other years', () => {
    const leap = new Date(2008, 1, 29);
    expect(ageFrom(leap, new Date(2026, 1, 28))).toBe(17);
    expect(ageFrom(leap, new Date(2026, 2, 1))).toBe(18);
  });
});
