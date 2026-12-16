import React from 'react';

/**
 * ═══ RENDU-RÉEL (Shop+ reseller) — the react-native double, and EXACTLY what it is for ═══
 *
 * FOUNDER STANDING ORDER (2026-08-10) — « THE SCREEN IS DRIVEN, NEVER ONLY
 * READ ». He gave it after a single day in which three bugs reached his hand
 * through a fully green board, all the same shape: a screen that renders and
 * cannot be used. The order names the Shop+ reseller surface among the repos
 * with no harness, and « the first slice that touches a screen there BUILDS the
 * equivalent ». This is that build.
 *
 * WHAT IT REPLACES HERE: every screen test in `test/` was a SOURCE SCAN — a
 * `readFileSync` on a `.tsx` and a regex over the text. A source scan cannot see
 * what mounted, whether a press is wired, or whether an effect ran — and the two
 * changes this harness first covered are exactly that kind: a `useEffect`
 * dependency (does Opportunités RE-READ when she opens it?) and a new control
 * (does « Retirer » reach the service, and does the card go?).
 *
 * THE BOUND OF THIS DOUBLE, STATED SO NOBODY OVER-READS IT (§9.8 — « a mock
 * that makes integration look healthier than it is is a bug you own »):
 *
 *   IT PROVIDES: component identity, prop pass-through, children, and the
 *   press/change handlers. That is enough — and is exactly what is needed —
 *   to answer « did it render », « is this button wired », « did the effect
 *   run », « can he get to the next screen ».
 *   Animated.Value keeps the real listener API; it still interpolates nothing.
 *
 *   IT PROVIDES NOTHING ELSE. No layout, no styling, no measurement, no
 *   gesture system, no native animation. So a test written on it may NEVER
 *   claim anything about appearance — not spacing, not contrast, not
 *   touch-target size, not animation timing. Those stay where they already
 *   live: the token-fidelity and contrast scans, and the founder's own eyes on
 *   a phone in sunlight.
 *
 * A test that asserted a colour here would be asserting a fiction. There is no
 * colour here.
 *
 * AND ITS SURFACE IS CERTIFIED, NOT GUESSED. `test/rendu-harness.test.ts`
 * sweeps every `from 'react-native'` import in the app tree and fails if this
 * file does not export it — so a new import cannot silently arrive as
 * `undefined` and render nothing while a test passes over it.
 */

type AnyProps = Record<string, unknown> & { children?: React.ReactNode };

/** A host element of the given name — react-test-renderer keeps the type
 *  string, so `root.findAllByType('Text')` finds real nodes and the props are
 *  the ones the app actually passed. */
function host(name: string): React.FC<AnyProps> {
  const C: React.FC<AnyProps> = (props) => React.createElement(name, props as never);
  C.displayName = name;
  return C;
}

export const View = host('View');
export const Text = host('Text');
/**
 * Image carries the real module's ONE static the app calls: `getSize`. By
 * default it reports FAILURE, asynchronously — exactly what a test:// url does
 * on a device with no network — so a screen's unmeasured branch is the branch
 * a walk drives. A walk that needs the MEASURED branch (REDESIGN-R4 R29/R30:
 * which ways a photo can move in its frame) sets `Image.taille` to the pixel
 * size the native call would report; it is answered asynchronously the same
 * way. THE BOUND HOLDS: this double never loads or draws a photograph; a walk
 * on it may assert what the app DOES with a reported size (the framing it
 * stores), never how an image looks.
 */
export const Image: React.FC<AnyProps> & {
  getSize: (uri: string, ok: (w: number, h: number) => void, fail?: (e: unknown) => void) => void;
  taille: { readonly w: number; readonly h: number } | null;
} = Object.assign(host('Image'), {
  taille: null as { readonly w: number; readonly h: number } | null,
  getSize: (_uri: string, ok: (w: number, h: number) => void, fail?: (e: unknown) => void): void => {
    const taille = Image.taille;
    queueMicrotask(() => (taille === null ? fail?.(new Error('rendu-double: no network, no measurement')) : ok(taille.w, taille.h)));
  },
});
export const SafeAreaView = host('SafeAreaView');
export const ScrollView = host('ScrollView');
/**
 * TextInput is a host element plus the ONE imperative method the app calls on
 * it: `focus()`. It keeps the one native rule a walk can trip on: a field that
 * is not editable (`editable={false}`, the native view disabled) refuses focus,
 * as Android's disabled EditText and iOS's non-editable field do. Each focus
 * the field ACCEPTED is recorded in `TextInput.focused` by its accessibility
 * label. THE BOUND HOLDS: no keyboard, no caret, no selection, no scroll —
 * a walk may assert which field took focus, never how the screen looks.
 */
const focused: string[] = [];
const TextInputHost = React.forwardRef<unknown, AnyProps>((props, ref) => {
  // Read at call time: a focus fired before the re-render that re-enables the
  // field sees the props it still has, exactly as the native view would.
  const courant = React.useRef(props);
  courant.current = props;
  React.useImperativeHandle(ref, () => ({
    focus: (): void => {
      if (courant.current['editable'] === false) return;
      focused.push(String(courant.current['accessibilityLabel'] ?? ''));
    },
    blur: (): void => undefined,
  }), []);
  return React.createElement('TextInput', props as never);
});
TextInputHost.displayName = 'TextInput';
export const TextInput = Object.assign(TextInputHost, { focused });
export const KeyboardAvoidingView = host('KeyboardAvoidingView');

/**
 * Modal renders its children ONLY when visible — the real one's whole point,
 * and the difference between « the overlay is on screen » and « the overlay
 * exists in the file ». A double that always rendered them would let a walk
 * find a control the founder cannot reach.
 */
export const Modal: React.FC<AnyProps> = (props) => {
  const { children, visible, ...rest } = props;
  if (visible === false) return null;
  return React.createElement('Modal', rest as never, children);
};
Modal.displayName = 'Modal';

/**
 * FlatList renders EVERY item — no windowing. Windowing is a performance
 * behaviour and this double makes no performance claim; what a walk needs is
 * that the rows the data produces are reachable.
 *
 * AND IT RENDERS THE HEADER AND THE FOOTER, which this double did NOT until
 * 2026-08-11. They fell into `...rest` and were handed to the host element as
 * plain props, so they never rendered — and Ma Vitrine puts its screen title,
 * its public/privée toggle and « Personnaliser ma boutique » in the header.
 * Every control in that region was invisible to every walk in this repo: a walk
 * asking for one was told it is NOT ON SCREEN, and a walk asserting one is gone
 * would have passed over a header that never existed. That is §9.8 exactly — a
 * double that makes the app look different from what it is — and it is why the
 * K5 walk below could not reach the door it needed.
 *
 * The real list draws header → (items | empty) → footer, and draws header and
 * footer even when `data` is empty; that order is reproduced here.
 */
export const FlatList: React.FC<AnyProps> = (props) => {
  const {
    data,
    renderItem,
    keyExtractor,
    ListEmptyComponent,
    ListHeaderComponent,
    ListFooterComponent,
    ...rest
  } = props;
  const rows = Array.isArray(data) ? data : [];
  const render = renderItem as ((info: { item: unknown; index: number }) => React.ReactNode) | undefined;
  const key = keyExtractor as ((item: unknown, index: number) => string) | undefined;
  /** RN accepts a component TYPE or an already-built element for these three. */
  const slot = (c: unknown): React.ReactNode =>
    typeof c === 'function' ? React.createElement(c as React.FC) : ((c as React.ReactNode) ?? null);
  const body =
    rows.length === 0
      ? slot(ListEmptyComponent)
      : rows.map((item, index) =>
          React.createElement(
            React.Fragment,
            { key: key?.(item, index) ?? String(index) },
            render?.({ item, index }),
          ),
        );
  return React.createElement(
    'FlatList',
    rest as never,
    React.createElement(React.Fragment, { key: 'h' }, slot(ListHeaderComponent)),
    body,
    React.createElement(React.Fragment, { key: 'f' }, slot(ListFooterComponent)),
  );
};
FlatList.displayName = 'FlatList';

/**
 * Pressable renders a function-child in the real library (`({pressed}) => …`).
 * Both forms are supported because the kit uses both; anything else about
 * pressing — ripple, delay, hit slop — is layout, and layout is not here.
 */
export const Pressable: React.FC<AnyProps> = (props) => {
  const { children, ...rest } = props;
  const resolved = typeof children === 'function'
    ? (children as (s: { pressed: boolean }) => React.ReactNode)({ pressed: false })
    : children;
  return React.createElement('Pressable', rest as never, resolved);
};
Pressable.displayName = 'Pressable';

export const StyleSheet = {
  /** Identity: the app's styles are asserted by the token-fidelity scans, not
   *  here, and flattening them would invite exactly the appearance claims the
   *  header forbids. */
  create: <T extends Record<string, unknown>>(styles: T): T => styles,
  flatten: (style: unknown): Record<string, unknown> =>
    Array.isArray(style)
      ? Object.assign({}, ...style.filter((s) => s !== null && s !== undefined && s !== false))
      : ((style ?? {}) as Record<string, unknown>),
  absoluteFill: {},
  hairlineWidth: 1,
};

/** Animation is DRIVEN, not simulated: `start()` invokes its callback at once
 *  so a component that waits on completion is never left hanging in a test.
 *  Nothing here interpolates — a value is whatever it was last set to, and
 *  each listener still attached is told so, as on a phone. What a walk may
 *  read back: every value made, the listeners each still has, and how many
 *  times its animation was stopped — never anything a screen looks like. */
class AnimatedValue {
  static readonly creees: AnimatedValue[] = [];
  private readonly ecoute = new Map<string, (state: { value: number }) => void>();
  private suivant = 0;
  /** Listeners ever attached. */
  ajouts = 0;
  /** Times its animation was stopped. */
  arrets = 0;
  constructor(private value: number) {
    AnimatedValue.creees.push(this);
  }
  setValue(v: number): void {
    this.value = v;
    for (const listener of [...this.ecoute.values()]) listener({ value: v });
  }
  interpolate(): AnimatedValue {
    return this;
  }
  addListener(callback: (state: { value: number }) => void): string {
    const id = String(this.suivant);
    this.suivant += 1;
    this.ajouts += 1;
    this.ecoute.set(id, callback);
    return id;
  }
  removeListener(id: string): void {
    this.ecoute.delete(id);
  }
  removeAllListeners(): void {
    this.ecoute.clear();
  }
  stopAnimation(): void {
    this.arrets += 1;
  }
  get valeur(): number {
    return this.value;
  }
  get ecouteurs(): number {
    return this.ecoute.size;
  }
}

const timing = (
  value: AnimatedValue,
  config: { toValue: number },
): { start: (cb?: () => void) => void; stop: () => void } => ({
  start: (cb?: () => void) => {
    value.setValue(config.toValue);
    cb?.();
  },
  // As on a phone: a timing's stop() stops its value's animation.
  stop: () => value.stopAnimation(),
});

export const Animated = {
  View: host('Animated.View'),
  Text: host('Animated.Text'),
  Value: AnimatedValue,
  timing,
  spring: timing,
  loop: (a: { start: (cb?: () => void) => void; stop: () => void }) => a,
  sequence: (list: { start: (cb?: () => void) => void }[]) => ({
    start: (cb?: () => void) => {
      for (const a of list) a.start();
      cb?.();
    },
    stop: () => {},
  }),
  parallel: (list: { start: (cb?: () => void) => void }[]) => ({
    start: (cb?: () => void) => {
      for (const a of list) a.start();
      cb?.();
    },
    stop: () => {},
  }),
};

const easingFn = (t: number): number => t;
export const Easing = {
  ease: easingFn,
  linear: easingFn,
  bezier: (): ((t: number) => number) => easingFn,
  inOut: (): ((t: number) => number) => easingFn,
  in: (): ((t: number) => number) => easingFn,
  out: (): ((t: number) => number) => easingFn,
};

/** The real one asks the OS. Here it always answers « reduce motion: no » and
 *  never changes — the reduced-motion BRANCHES are covered by their own unit
 *  tests. */
export const AccessibilityInfo = {
  isReduceMotionEnabled: async (): Promise<boolean> => false,
  addEventListener: (): { remove: () => void } => ({ remove: () => {} }),
};

/**
 * LINKING IS A NATIVE BOUNDARY AND IT RECORDS. The console's « appeler le
 * fournisseur » leaves the app through `openURL`; a walk that presses it must
 * be able to ask WHAT was dialled, and a double that silently swallowed the
 * url would let a broken `tel:` pass. `canOpenURL` answers true — whether the
 * OS has a dialler is not this harness's claim to make.
 */
export const Linking = {
  opened: [] as string[],
  openURL: async (url: string): Promise<void> => {
    Linking.opened.push(url);
  },
  canOpenURL: async (): Promise<boolean> => true,
  addEventListener: (): { remove: () => void } => ({ remove: () => {} }),
};

/**
 * The native handle a screen passes to a scroll responder so it can lift THAT
 * row clear of the keypad.
 *
 * BOUND: there is no native view tree here, so this answers a stable sentinel
 * rather than a real tag — enough to prove the screen ASKED, never enough to
 * claim anything moved. `null` for a null ref, because « no field yet » is a
 * case the caller must still handle.
 */
export const findNodeHandle = (ref: unknown): number | null => (ref === null || ref === undefined ? null : 1);

export const Platform = { OS: 'android' as const, select: <T,>(o: { android?: T; default?: T }): T | undefined => o.android ?? o.default };
export const Dimensions = { get: () => ({ width: 360, height: 640, scale: 2, fontScale: 1 }) };
/** A 1GB Android in portrait — the device the whole app is designed for. It is
 *  a NUMBER a component may branch on, never a claim about how anything looks. */
export const useWindowDimensions = (): { width: number; height: number; scale: number; fontScale: number } => ({
  width: 360,
  height: 640,
  scale: 2,
  fontScale: 1,
});

/** A spinner is a spinner. It renders, it says nothing about motion. */
export const ActivityIndicator = host('ActivityIndicator');

/**
 * PanResponder — the gesture system is NOT simulated (see the bound above).
 * The handlers are handed back untouched so a component that builds one still
 * mounts; no test may drive a drag through this, and none does.
 */
export const PanResponder = {
  create: (config: Record<string, unknown>): { panHandlers: Record<string, unknown> } => ({ panHandlers: config }),
};

/**
 * AppState is the OS's FOREGROUND SIGNAL — a native boundary, and it RECORDS
 * its listeners so a walk can bring the app back to the front by hand
 * (`AppState.simuler('active')`), which is how the outbox's « replay when she
 * returns » road is driven. BOUND: it lays out nothing and claims nothing
 * about the phone — whether Android fires 'active' when she unlocks is the
 * OS's fact, never this harness's. `currentState` starts 'active', as a
 * freshly mounted app is.
 */
export const AppState = {
  currentState: 'active' as string,
  listeners: [] as ((etat: string) => void)[],
  addEventListener: (_type: string, fn: (etat: string) => void): { remove: () => void } => {
    AppState.listeners.push(fn);
    return {
      remove: () => {
        AppState.listeners = AppState.listeners.filter((l) => l !== fn);
      },
    };
  },
  simuler: (etat: string): void => {
    AppState.currentState = etat;
    for (const l of AppState.listeners.slice()) l(etat);
  },
};

/**
 * BackHandler is ANDROID'S BACK BUTTON — a native boundary that RECORDS its
 * listeners so a walk can press the phone's Back by hand
 * (`BackHandler.simuler()`). It calls them newest first and stops at the first
 * that answers `true`, as React Native does; when none does, the OS would
 * leave the app, which this double records as `quitte`. BOUND: an open
 * `<Modal>` takes Back before any listener on a real phone (its
 * `onRequestClose`); this double does not simulate that, and no walk claims it.
 */
export const BackHandler = {
  listeners: [] as (() => boolean | null | undefined)[],
  quitte: false,
  addEventListener: (_type: string, fn: () => boolean | null | undefined): { remove: () => void } => {
    BackHandler.listeners.push(fn);
    return {
      remove: () => {
        BackHandler.listeners = BackHandler.listeners.filter((l) => l !== fn);
      },
    };
  },
  exitApp: (): void => {
    BackHandler.quitte = true;
  },
  simuler: (): boolean => {
    for (const l of BackHandler.listeners.slice().reverse()) if (l() === true) return true;
    BackHandler.quitte = true;
    return false;
  },
};

/**
 * Share is a NATIVE BOUNDARY and it RECORDS, like Linking: « Partager » is a
 * primary act on this app's cards, and a walk that pressed it must be able to
 * ask WHAT would have been shared rather than trust that something was.
 */
export const Share = {
  shared: [] as Record<string, unknown>[],
  share: async (content: Record<string, unknown>): Promise<{ action: string }> => {
    Share.shared.push(content);
    return { action: 'sharedAction' };
  },
};

export type StyleProp<T> = T | T[] | null | undefined;
export type DimensionValue = number | string | null;
export type LayoutChangeEvent = { nativeEvent: { layout: { x: number; y: number; width: number; height: number } } };
export type EasingFunction = (t: number) => number;
export type ViewStyle = Record<string, unknown>;
export type TextStyle = Record<string, unknown>;
export type ImageStyle = Record<string, unknown>;
