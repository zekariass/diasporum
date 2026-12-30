import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/** Top edge of the keyboard in window coordinates, or null while it is down. */
export function useKeyboardTop(): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) =>
      setTop(event.endCoordinates.height > 0 ? event.endCoordinates.screenY : null),
    );
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setTop(null));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return top;
}
