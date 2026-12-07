import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { Keyboard, TextInput, type ScrollView } from 'react-native';

const INPUT_GAP = 24;

/** Keep the active answer visible once the keyboard or the scroll viewport has moved. */
export function useCheckinInputViewport(
  scroll: RefObject<ScrollView | null>,
  offset: RefObject<number>,
  enabled: boolean,
) {
  const frame = useRef<number | null>(null);
  const cancel = useCallback(() => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
    }
    frame.current = null;
  }, []);

  const revealInput = useCallback(() => {
    if (!enabled) {
      return;
    }
    cancel();
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const viewport = scroll.current;
      const nativeView = viewport?.getNativeScrollRef();
      const input = TextInput.State.currentlyFocusedInput();
      if (!viewport || !nativeView || !input) {
        return;
      }
      nativeView.measureInWindow((_x, top, _width, height) => {
        if (height <= 0) {
          return;
        }
        input.measureInWindow((_inputX, y, _inputWidth, inputHeight) => {
          if (scroll.current !== viewport || TextInput.State.currentlyFocusedInput() !== input || inputHeight <= 0) {
            return;
          }
          const visibleBottom = Math.min(top + height, Keyboard.metrics()?.screenY ?? Infinity);
          const overlap = y + inputHeight + INPUT_GAP - visibleBottom;
          if (overlap > 1) {
            viewport.scrollTo({ y: offset.current + overlap, animated: false });
          }
        });
      });
    });
  }, [cancel, enabled, offset, scroll]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const show = Keyboard.addListener('keyboardDidShow', revealInput);
    const resize = Keyboard.addListener('keyboardDidChangeFrame', revealInput);
    return () => {
      show.remove();
      resize.remove();
      cancel();
    };
  }, [cancel, enabled, revealInput]);

  return revealInput;
}
