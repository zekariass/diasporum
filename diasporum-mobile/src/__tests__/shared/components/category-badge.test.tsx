import React from 'react';
import { render } from '@testing-library/react-native';
import { CategoryBadge, categoryAccent, showsCategoryBadge } from '@/shared/components/social/category-badge';
import { ThemeProvider } from '@/shared/theme/theme-provider';

describe('CategoryBadge', () => {
  it('maps names to accents and hides General', () => {
    expect(categoryAccent('Jobs & careers')).toBe('Jobs');
    expect(categoryAccent('Random')).toBe('General');
    expect(showsCategoryBadge('General')).toBe(false);
    expect(showsCategoryBadge('Jobs')).toBe(true);
  });
  it('renders', async () => {
    const { getByText } = await render(<ThemeProvider><CategoryBadge name="Jobs" /></ThemeProvider>);
    expect(getByText('Jobs')).toBeTruthy();
  });
});
