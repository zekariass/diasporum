import React from 'react';
import { Text } from 'react-native';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';

import { Colors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ThemeProvider, useThemePreference, resolveScheme } from '@/shared/theme/theme-provider';

jest.mock('@/global.css', () => ({}));

jest.mock('expo-secure-store');

let mockSystem: 'light' | 'dark' = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockSystem,
}));

const store = SecureStore as jest.Mocked<typeof SecureStore>;

const holder: { api: ReturnType<typeof useThemePreference> } = {} as never;
function Probe() {
  const value = useThemePreference();
  React.useEffect(() => {
    holder.api = value;
  });
  const t = useTheme();
  return <Text testID="bg">{t.canvas}</Text>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSystem = 'light';
  store.getItemAsync.mockResolvedValue(null);
  store.setItemAsync.mockResolvedValue(undefined);
});

describe('resolveScheme', () => {
  it('follows system only for system preference', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
  });
});

describe('ThemeProvider', () => {
  it('follows the system scheme by default', async () => {
    mockSystem = 'dark';
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    await waitFor(() => expect(store.getItemAsync).toHaveBeenCalled());
    expect(holder.api.preference).toBe('system');
    expect(screen.getByTestId('bg').props.children).toBe(Colors.dark.canvas);
  });

  it('restores a persisted preference', async () => {
    store.getItemAsync.mockResolvedValue('dark');
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    await waitFor(() => expect(holder.api.preference).toBe('dark'));
    expect(screen.getByTestId('bg').props.children).toBe(Colors.dark.canvas);
  });

  it('ignores invalid persisted values', async () => {
    store.getItemAsync.mockResolvedValue('purple');
    render(<ThemeProvider><Probe /></ThemeProvider>);
    await waitFor(() => expect(store.getItemAsync).toHaveBeenCalled());
    expect(holder.api.preference).toBe('system');
  });

  it('persists a changed preference and applies it over the system scheme', async () => {
    mockSystem = 'dark';
    await render(<ThemeProvider><Probe /></ThemeProvider>);
    await waitFor(() => expect(store.getItemAsync).toHaveBeenCalled());
    await act(async () => holder.api.setPreference('light'));
    expect(store.setItemAsync).toHaveBeenCalledWith('dsp_theme_pref', 'light');
    expect(screen.getByTestId('bg').props.children).toBe(Colors.light.canvas);
  });

  it('useTheme works without a provider (system fallback)', async () => {
    mockSystem = 'dark';
    await render(<Probe />);
    expect(screen.getByTestId('bg').props.children).toBe(Colors.dark.canvas);
  });
});
