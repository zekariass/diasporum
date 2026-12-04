jest.mock('@/global.css', () => ({}));

import { Colors } from '@/constants/theme';

describe('theme tokens', () => {
  it('light and dark define exactly the same keys', () => {
    expect(Object.keys(Colors.dark).sort()).toEqual(Object.keys(Colors.light).sort());
  });

  it('every token is a non-empty colour string', () => {
    const colour = /^(#[0-9A-Fa-f]{6}|rgba?\([\d.,\s]+\))$/;
    for (const scheme of ['light', 'dark'] as const) {
      for (const [key, value] of Object.entries(Colors[scheme])) {
        expect(`${scheme}.${key}:${colour.test(value)}`).toBe(`${scheme}.${key}:true`);
      }
    }
  });

  it('matches the Figma brand palette', () => {
    expect(Colors.light.brand).toBe('#7C3AED');
    expect(Colors.dark.brand).toBe('#A78BFA');
    expect(Colors.light.textOnBrand).toBe('#FFFFFF');
    expect(Colors.dark.textOnBrand).toBe('#160B33');
    expect(Colors.dark.canvas).toBe('#0D0C11');
  });

  it('keeps legacy names aliased to the semantic tokens', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const c = Colors[scheme];
      expect(c.primary).toBe(c.brand);
      expect(c.error).toBe(c.danger);
      expect(c.background).toBe(c.canvas);
      expect(c.onPrimary).toBe(c.textOnBrand);
    }
  });
});
