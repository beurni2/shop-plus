/**
 * ENTETES-C — the FRAMING sheet: she slides her photo inside a REPRESENTATIVE
 * frame of her current header, and what she saves is a canon photo focus
 * ({x, y} integers 0–100 — CSS object-position percentages) the buyer render
 * crops to exactly.
 *
 * TWO ENTRY POINTS (screens.tsx): automatically after a successful cover or
 * portrait upload, and « Ajuster le cadrage » next to each live photo on K3.
 * One sheet, two kinds.
 *
 * THE PREVIEW IS THE TESTED MATH: every geometry number on this screen comes
 * from `framing-math.ts` — cover-scale, translate, drag→percent — the same
 * functions the Node tests pin. Nothing is re-derived inline, so what she sees
 * while dragging is what CSS does on her real page. The frame here is
 * REPRESENTATIVE (aspect + silhouette per style, never a pixel replica of the
 * five headers) and the sheet SAYS so — « voir comme cliente » stays the truth
 * mirror.
 *
 * Drag is core RN `PanResponder` — no new gesture/animation dependency.
 * Deterministic only (loi 5): her hand, no detection of any kind.
 *
 * REDESIGN-R4 R29/R30 — the sheet is named for what it frames (« Cadrer la
 * couverture » / « Cadrer votre portrait »), validates with that name, and
 * « Annuler » leaves with nothing saved. Four move buttons do what a drag
 * does, one fixed step at a time (`deplacerFocus`), for a hand that cannot
 * drag. There is no zoom: the stored focus is {x, y} only.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Image, Modal, PanResponder, Pressable, ScrollView, Text, View, type LayoutChangeEvent, type TextStyle, type ViewStyle } from 'react-native';
// R4 sizes — the card runs to the bottom edge, so its padding grows by the
// phone's bottom bar (Android draws edge to edge, a Modal too). Read from the
// app's root provider through context: a safe view INSIDE this see-through
// Modal has no native provider above it and measures nothing while empty.
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../../i18n';
import { focusOf, headerStyleOf, type PhotoFocus, type Storefront } from './storefront';
import {
  STAGE_MAX_H,
  STAGE_MAX_W,
  coverScaledSize,
  defaultFocusFor,
  deplacerFocus,
  directionsPossibles,
  dragToPercent,
  frameSpecFor,
  translateFor,
  type DirectionCadre,
  type FrameKind,
  type Size,
} from './framing-math';
import { K_RAW_STYLES } from './k-styles';
import { GhostButton, PrimaryButton } from '../../ui/kit';

const S = K_RAW_STYLES as unknown as Record<keyof typeof K_RAW_STYLES, ViewStyle & TextStyle>;

// The stage bounds live in framing-math (the pure module) so the regression
// tests execute the sheet's own numbers — see STAGE_MAX_W/H there.

export interface FramingSheetProps {
  readonly visible: boolean;
  readonly kind: FrameKind;
  readonly sf: Storefront;
  /** « Valider » hands the pair; « Réinitialiser » hands null (CLEAR). The
   *  caller owns the save + toast + close — one save, one thing. */
  readonly onSave: (kind: FrameKind, order: PhotoFocus | null) => void;
  /** Cancel — « Annuler », backdrop press, Android back. Leaves everything untouched. */
  readonly onClose: () => void;
}

export function FramingSheet({ visible, kind, sf, onSave, onClose }: FramingSheetProps) {
  const basSur = useSafeAreaInsets().bottom;
  const style = headerStyleOf(sf);
  const part = kind === 'cover' ? sf.cover : sf.avatar;
  const url = typeof part.url === 'string' && part.url !== '' ? part.url : undefined;
  const saved = focusOf(part);
  const start = saved ?? defaultFocusFor(style, kind);

  const spec = frameSpecFor(style, kind);
  const frameW = Math.min(STAGE_MAX_W, STAGE_MAX_H * spec.aspect);
  const frame: Size = { width: frameW, height: frameW / spec.aspect };
  const [tl, tr, br, bl] = spec.radii;
  const radiusPx = (r: number): number => (spec.circle ? Math.min(frame.width, frame.height) / 2 : r * frame.width);

  const [percent, setPercent] = useState<PhotoFocus>(start);
  const [imgSize, setImgSize] = useState<Size | undefined>(undefined);

  // Re-open = a fresh act on the CURRENT photo: reset to what is saved (or the
  // style default) and re-measure the real image.
  useEffect(() => {
    if (!visible) return;
    setPercent(start);
    percentRef.current = start;
    setImgSize(undefined);
    if (url !== undefined) {
      Image.getSize(
        url,
        (width, height) => setImgSize({ width, height }),
        // Unmeasurable (offline, a demo:// url in tests): the photo renders at
        // frame size — nothing overflows, nothing drags, nothing lies.
        () => setImgSize(frame),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, kind, url]);

  const scaled = coverScaledSize(imgSize ?? frame, frame);

  // PanResponder callbacks fire outside React's render cycle — refs carry the
  // live values so a long drag never reads a stale closure.
  const percentRef = useRef<PhotoFocus>(start);
  const grabRef = useRef<PhotoFocus>(start);
  const geomRef = useRef<{ scaled: Size; frame: Size }>({ scaled, frame });
  geomRef.current = { scaled, frame };
  // The sheet now scrolls (R29/R30): while her finger is on the photo the
  // scroll stands still and the drag keeps the gesture, so it moves the photo
  // and never the sheet.
  const [glisse, setGlisse] = useState(false);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        grabRef.current = percentRef.current;
        setGlisse(true);
      },
      onPanResponderRelease: () => setGlisse(false),
      onPanResponderTerminate: () => setGlisse(false),
      onPanResponderMove: (_evt, g) => {
        const geo = geomRef.current;
        const next: PhotoFocus = {
          x: dragToPercent(grabRef.current.x, g.dx, geo.scaled.width, geo.frame.width),
          y: dragToPercent(grabRef.current.y, g.dy, geo.scaled.height, geo.frame.height),
        };
        percentRef.current = next;
        setPercent(next);
      },
    }),
  ).current;

  // A button moves the same live value a drag does, so a drag after a press
  // (or a press after a drag) starts from where the photo now is.
  const deplacer = (d: DirectionCadre): void => {
    const next = deplacerFocus(percentRef.current, d, scaled, frame);
    percentRef.current = next;
    setPercent(next);
  };
  const CLE_DIRECTION: Record<DirectionCadre, string> = {
    haut: 'k.cadrage.haut',
    bas: 'k.cadrage.bas',
    gauche: 'k.cadrage.gauche',
    droite: 'k.cadrage.droite',
  };
  // Only the ways this photo can move in this frame: none while it is not
  // measured, one axis once it is (a cover-fit photo overflows on one at most).
  const possibles = directionsPossibles(scaled, frame);

  const frameStyle: ViewStyle = {
    width: frame.width,
    height: frame.height,
    borderTopLeftRadius: radiusPx(tl),
    borderTopRightRadius: radiusPx(tr),
    borderBottomRightRadius: radiusPx(br),
    borderBottomLeftRadius: radiusPx(bl),
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={S.vSheetBackdrop} onPress={onClose} accessibilityLabel={t('k.retour')}>
        <Pressable style={[S.vSheetCard, { paddingBottom: K_RAW_STYLES.vSheetCard.paddingBottom + basSur }]} onPress={() => undefined} accessibilityViewIsModal>
          <View style={S.vSheetHandle} />
          {/* The move buttons made the sheet taller than a small phone; it
              scrolls, as the voice sheet does, so « Valider » is never cut off. */}
          <ScrollView showsVerticalScrollIndicator={false} scrollEnabled={!glisse}>
            <Text style={S.vSheetTitle}>{t(kind === 'cover' ? 'k.cadrage.titre_couverture' : 'k.cadrage.titre_portrait')}</Text>
            <Text style={S.frHint}>{t(possibles.length > 0 ? 'k.cadrage.hint' : 'k.cadrage.hint_glisser')}</Text>
            <View style={S.frStage}>
              <View style={[S.frFrame, frameStyle]} {...pan.panHandlers}>
                {url !== undefined && (
                  <Image
                    source={{ uri: url }}
                    style={{
                      position: 'absolute',
                      width: scaled.width,
                      height: scaled.height,
                      transform: [
                        { translateX: translateFor(scaled.width, frame.width, percent.x) },
                        { translateY: translateFor(scaled.height, frame.height, percent.y) },
                      ],
                    }}
                    // CADRAGE-PARITÉ — `cover`, not `stretch`: identical once
                    // the photo is measured (the scaled box has the image's own
                    // aspect), and an honest center-crop while unmeasured or
                    // when getSize fails — stretch would distort in exactly
                    // those states.
                    resizeMode="cover"
                  />
                )}
              </View>
            </View>
            {possibles.length > 0 ? (
              <>
                <Text style={S.caps}>{t('k.cadrage.deplacer')}</Text>
                <View style={S.frDeplacer}>
                  {possibles.map((d) => (
                    <View key={d} style={S.frDeplacerCase}>
                      <GhostButton label={t(CLE_DIRECTION[d])} onPress={() => deplacer(d)} />
                    </View>
                  ))}
                </View>
              </>
            ) : null}
            <Text style={S.frVerite}>{t('k.cadrage.verite')}</Text>
            <View style={S.frActions}>
              <PrimaryButton
                label={t(kind === 'cover' ? 'k.cadrage.valider_couverture' : 'k.cadrage.valider_portrait')}
                onPress={() => onSave(kind, percentRef.current)}
              />
              <GhostButton label={t('k.annuler')} onPress={onClose} />
              {saved !== undefined && <GhostButton label={t('k.cadrage.reinitialiser')} onPress={() => onSave(kind, null)} />}
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
