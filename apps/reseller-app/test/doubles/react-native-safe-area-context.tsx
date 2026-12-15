import React from 'react';

/**
 * RENDU-RÉEL (Shop+ reseller) — the react-native-safe-area-context boundary,
 * doubled.
 *
 * R4 sizes (founder's card 2026-12-15 « Yes, add it »): the app now keeps clear
 * of the phone's status bar and buttons bar with this library, whose views
 * measure the screen natively. Under vitest there is no screen to measure, so:
 *
 * - `SafeAreaProvider` renders its children and nothing else;
 * - `SafeAreaView` is a plain host element that renders its children and
 *   forwards its props (`edges` included, as the app passed it);
 * - `useSafeAreaInsets` answers ZERO on every edge — a phone with no bars.
 *
 * ITS BOUND, stated: it pads NOTHING and measures NOTHING. No walk may claim
 * from here that a button clears a bar, how tall the inset is, or where
 * anything sits — those are appearance, and they are his eyes on a real
 * phone. What a walk on this double still proves is what it always proved:
 * the tree mounts with the views in place, and every control stays reachable
 * and wired.
 */
type AnyProps = Record<string, unknown> & { children?: React.ReactNode };

export function SafeAreaProvider({ children }: { readonly children?: React.ReactNode }): React.ReactElement {
  return React.createElement(React.Fragment, null, children);
}

export const SafeAreaView: React.FC<AnyProps> = (props) => React.createElement('SafeAreaView', props as never);
SafeAreaView.displayName = 'SafeAreaView';

export const useSafeAreaInsets = (): { top: number; right: number; bottom: number; left: number } => ({ top: 0, right: 0, bottom: 0, left: 0 });
