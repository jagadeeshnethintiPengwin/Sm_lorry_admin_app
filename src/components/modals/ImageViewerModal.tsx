import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type {
  LayoutChangeEvent,
  ListRenderItem,
  NativeScrollEvent,
  NativeSyntheticEvent,
} from 'react-native';
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { Icon } from '@components/common/Icon';
import { authedImageSource } from '@utils/mediaUrl';
import { openExternalUrl } from '@utils/openExternalUrl';
import {
  pageAtOffset,
  pageCounter,
  slidesTo,
  stepIndex,
  wrapIndex,
} from '@utils/photoPager';
import { palette } from '@theme/colors';
import { font } from '@theme/fonts';
import { radius } from '@theme/radius';
import { s } from '@theme/metrics';

/**
 * A stored scan, shown inside the app.
 *
 * The eye buttons used to hand every document to the OS, which took the
 * operator out of the panel and into a gallery or browser to read one paper.
 * An image opens here instead — a dark, full-bleed viewer over the screen it
 * was tapped on. PDFs still leave the app: there is no in-app renderer for one,
 * and pretending otherwise would show a blank frame.
 *
 * Built from the app's own Modal/Icon/theme, and dependency-free, so a Metro
 * reload is all it takes.
 *
 * Three ways in: one `uri`; the Front / Back `images` of one paper; or, with
 * `paging="swipe"`, a gallery of any number of photos — a trip section's
 * pickup or delivery photos — paged by swipe or the ‹ › arrows.
 */
/**
 * One side of a paper shown in the pager — the front, or the back.
 *
 * `isPdf` marks a side filed as a PDF. An `<Image>` cannot draw one, so the
 * page shows a PDF card that hands it to the phone's viewer instead of a
 * broken picture — which is what lets a card with a PDF front and a
 * photographed back open as one pager.
 */
export type ViewerImage = {
  uri: string;
  label?: string;
  isPdf?: boolean;
  /** Gallery mode: a second line under the name in the bar (type · date). */
  caption?: string;
  /** Gallery mode, with `onReplace`: this photo can be replaced from the viewer. */
  replaceable?: boolean;
};

export type ImageViewerModalProps = {
  visible: boolean;
  /** The stored file's link — re-rooted onto the reachable host before it loads. */
  uri?: string | null;
  /**
   * Several sides of one paper — front and back — shown as a swipeable pager.
   * When given (and non-empty) it wins over `uri`; a single-`uri` caller keeps
   * the plain one-image view unchanged.
   */
  images?: ViewerImage[];
  /** The paper's name, shown in the bar. */
  title?: string;
  /**
   * How several `images` are paged. `'sides'` (the default) is the Front /
   * Back switch under the picture — two sides of one paper. `'swipe'` is a
   * gallery of any number of photos: swipe, or the ‹ › arrows (which wrap
   * round), with each photo's own name and `3 of 7` in the bar.
   */
  paging?: 'sides' | 'swipe';
  /** Gallery mode: the photo it opens on. */
  startIndex?: number;
  /**
   * Gallery mode: offers "Original" in the bar — the photo on screen handed to
   * the phone's own viewer, where it can be zoomed, saved or shared.
   */
  onOpenOriginal?: (index: number) => void;
  /**
   * Gallery mode: offers "Replace photo" under a photo marked `replaceable` —
   * the office correcting a blurred or wrong delivery snap. The caller closes
   * the viewer and starts the replacement.
   */
  onReplace?: (index: number) => void;
  /** Called once the viewer has fully gone (iOS) — to open another modal after it. */
  onDismissed?: () => void;
  onClose: () => void;
};

/**
 * A PDF side: named, with the one thing that can be done with it here —
 * opening it in the phone's own viewer (the link is signed, so it needs no
 * token). A failure to open is said on the card rather than swallowed.
 */
const PdfCard: React.FC<{ uri: string; label: string }> = ({ uri, label }) => {
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const open = async () => {
    setOpening(true);
    setFailure(null);
    try {
      await openExternalUrl(uri);
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : 'That file could not be opened.',
      );
    } finally {
      setOpening(false);
    }
  };
  return (
    // Claims its own taps, so reading the card does not close the viewer —
    // only the space around it does, as around a picture.
    <View style={styles.pdfCard} onStartShouldSetResponder={() => true}>
      <View style={styles.pdfTile}>
        <Icon name="file-text" size={26} color={palette.gold} />
      </View>
      <Text style={styles.pdfTitle} numberOfLines={2}>
        {label}
      </Text>
      <Text style={styles.pdfMeta}>PDF document</Text>
      <Pressable
        onPress={open}
        disabled={opening}
        accessibilityRole="button"
        accessibilityLabel={`Open ${label} PDF`}
        style={({ pressed }) => [styles.pdfOpen, pressed && styles.pressed]}
      >
        {opening ? (
          <ActivityIndicator size="small" color={palette.navy} />
        ) : (
          <>
            <Icon name="external-link" size={14} color={palette.navy} />
            <Text style={styles.pdfOpenText}>Open PDF</Text>
          </>
        )}
      </Pressable>
      {failure ? <Text style={styles.pdfFailure}>{failure}</Text> : null}
    </View>
  );
};

/**
 * One full-screen page of the pager, with its own spinner and failure.
 *
 * Tracked per page rather than for the pager as a whole, so a back that 404s
 * shows its own error while a front that loaded stays readable beside it. Sized
 * from the stage the pager measured, so each page snaps exactly one width.
 */
const PagerPage: React.FC<{
  image: ViewerImage;
  title?: string;
  width: number;
  height: number;
  onPress: () => void;
}> = ({ image, title, width, height, onPress }) => {
  // Reset when the source changes — a recycled page must not inherit the last
  // side's spinner or its failure.
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLoading(true);
    setFailed(false);
  }, [image.uri]);

  // With the session token, so a raw `/uploads/…` link loads as well as a
  // signed one (which ignores the header).
  const source = useMemo(
    () => authedImageSource(image.uri) ?? (image.uri ? { uri: image.uri } : undefined),
    [image.uri],
  );
  const label = image.label ? `${title ?? 'Document'} · ${image.label}` : title ?? 'Document preview';
  // A side with no link at all can never finish loading — say so rather than
  // spin over an empty page.
  const broken = failed || !source;

  if (image.isPdf) {
    return (
      <Pressable
        onPress={onPress}
        style={[styles.page, { width, height }]}
        accessibilityRole="button"
        accessibilityLabel="Close preview"
      >
        <PdfCard uri={image.uri} label={label} />
      </Pressable>
    );
  }

  return (
    // Tap anywhere on the page to dismiss — the pager sits over the backdrop
    // and swallows its taps, so each page carries the gesture itself.
    <Pressable
      onPress={onPress}
      style={[styles.page, { width, height }]}
      accessibilityRole="button"
      accessibilityLabel="Close preview"
    >
      {source && !failed ? (
        <Image
          source={source}
          style={styles.image}
          resizeMode="contain"
          // Downsample to the screen during decode: a full-resolution scan
          // decoded at its own size can be tens of MB as a bitmap and crash
          // the viewer on a large document.
          resizeMethod="resize"
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onError={() => {
            setLoading(false);
            setFailed(true);
          }}
          accessibilityLabel={label}
        />
      ) : null}

      {loading && !broken ? (
        <ActivityIndicator size="large" color={palette.gold} style={styles.spinner} />
      ) : null}

      {broken ? (
        <View style={styles.error} pointerEvents="none">
          <Icon name="alert-circle" size={22} color={palette.white} />
          <Text style={styles.errorText}>That scan could not be loaded.</Text>
        </View>
      ) : null}
    </Pressable>
  );
};

/**
 * The front/back viewer, shown when several sides are handed in.
 *
 * One side is on screen at a time and the Front / Back buttons beneath it swap
 * which — pressing Back shows the back, pressing Front shows the front, with no
 * swipe to discover. The stage is measured rather than taken from the window so
 * the image fits the area under the bar exactly; the bar names the side shown.
 */
const Pager: React.FC<{
  images: ViewerImage[];
  title?: string;
  visible: boolean;
  onClose: () => void;
}> = ({ images, title, visible, onClose }) => {
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [index, setIndex] = useState(0);
  // Back to the front each time the sheet opens or its set changes.
  useEffect(() => {
    setIndex(0);
  }, [visible, images.length]);

  // The one side on screen. Clamped, so a set that shrank under a stale index
  // still resolves to a real image rather than `undefined`.
  const active = Math.min(index, images.length - 1);
  const current = images[active];
  const label = current?.label;
  const heading = (title ?? 'Document') + (label ? ` · ${label}` : '');

  const onMeasure = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setStage(prev =>
      prev.width === width && prev.height === height ? prev : { width, height },
    );
  };

  return (
    <>
      <View style={styles.bar}>
        <Text style={styles.title} numberOfLines={1}>
          {heading}
        </Text>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Icon name="x" size={18} color={palette.white} />
        </Pressable>
      </View>

      {/* One side at a time; the Front / Back buttons below swap which shows.
          Keyed on the uri so switching mounts a fresh page (its own spinner). */}
      <View style={styles.stage} onLayout={onMeasure}>
        {stage.width > 0 && current ? (
          <PagerPage
            key={current.uri}
            image={current}
            title={title}
            width={stage.width}
            height={stage.height}
            onPress={onClose}
          />
        ) : null}
      </View>

      {/* Front / Back — tap to show that side; the active one is lit, and
          the strip stays clear of the home indicator — the stage above is
          measured, so it simply gives up the room. */}
      {images.length > 1 ? (
        <View
          style={[
            styles.tabs,
            { marginBottom: Math.max(s(28), insets.bottom + s(12)) },
          ]}
        >
          {images.map((image, i) => (
            <Pressable
              key={`${i}-${image.uri}`}
              onPress={() => setIndex(i)}
              accessibilityRole="button"
              accessibilityState={{ selected: i === active }}
              accessibilityLabel={image.label ?? `Side ${i + 1}`}
              style={[
                styles.tab,
                i > 0 && styles.tabGap,
                i === active && styles.tabActive,
              ]}
            >
              <Text style={[styles.tabText, i === active && styles.tabTextActive]}>
                {image.label ?? `Side ${i + 1}`}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
};

/**
 * The gallery: any number of photos, one full screen at a time.
 *
 * A horizontal, paged list — the platform's own swipe, nothing to discover —
 * with ‹ › arrows over the picture for anyone who does not swipe (they wrap
 * round, as on the web panel). Only the photo on screen and its neighbours
 * are mounted, so a section of twenty camera photos does not load twenty
 * full-size images at once. The bar names the photo shown, its caption and
 * `3 of 7`; "Original" hands that photo to the phone.
 */
const SwipeGallery: React.FC<{
  images: ViewerImage[];
  title?: string;
  startIndex?: number;
  visible: boolean;
  onOpenOriginal?: (index: number) => void;
  onReplace?: (index: number) => void;
  onClose: () => void;
}> = ({ images, title, startIndex = 0, visible, onOpenOriginal, onReplace, onClose }) => {
  const insets = useSafeAreaInsets();
  const count = images.length;
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [index, setIndex] = useState(() => wrapIndex(startIndex, count));
  // Where the list starts — read by the list once, when it mounts.
  const [firstIndex] = useState(index);
  const list = useRef<FlatList<ViewerImage>>(null);

  // A set that shrank under the index still resolves to a real photo.
  const active = Math.min(index, Math.max(0, count - 1));
  const current = images[active];

  const onMeasure = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setStage(prev =>
      prev.width === width && prev.height === height ? prev : { width, height },
    );
  };

  /*
   * Seat the list on a photo without animating. Read through refs so the
   * effects below run only on what they are about — a new stage width (the
   * first layout, a rotation) or a new opening.
   */
  const seat = useRef({ index: active, width: stage.width });
  seat.current = { index: active, width: stage.width };
  useEffect(() => {
    if (stage.width > 0) {
      list.current?.scrollToOffset({
        offset: seat.current.index * stage.width,
        animated: false,
      });
    }
  }, [stage.width]);

  // Opened again (on iOS the modal can stay mounted through a quick close and
  // reopen) — start from the photo tapped this time.
  useEffect(() => {
    if (!visible) {
      return;
    }
    const start = wrapIndex(startIndex, images.length);
    setIndex(start);
    if (seat.current.width > 0) {
      list.current?.scrollToOffset({
        offset: start * seat.current.width,
        animated: false,
      });
    }
  }, [visible, startIndex, images]);

  const go = useCallback(
    (delta: number) => {
      if (count < 2 || stage.width <= 0) {
        return;
      }
      const next = stepIndex(active, delta, count);
      setIndex(next);
      list.current?.scrollToOffset({
        offset: next * stage.width,
        animated: slidesTo(active, next),
      });
    },
    [active, count, stage.width],
  );

  const onSettle = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      setIndex(pageAtOffset(e.nativeEvent.contentOffset.x, stage.width, count));
    },
    [stage.width, count],
  );

  const renderPage = useCallback<ListRenderItem<ViewerImage>>(
    ({ item }) => (
      <PagerPage
        image={item}
        title={title}
        width={stage.width}
        height={stage.height}
        onPress={onClose}
      />
    ),
    [title, stage.width, stage.height, onClose],
  );

  const getItemLayout = useCallback(
    (_: ArrayLike<ViewerImage> | null | undefined, at: number) => ({
      length: stage.width,
      offset: stage.width * at,
      index: at,
    }),
    [stage.width],
  );

  const heading = current?.label ?? title ?? 'Photo';
  const sub = [current?.caption, pageCounter(active, count)].filter(Boolean).join(' · ');

  return (
    <>
      <View style={styles.bar}>
        <View style={styles.barText}>
          <Text style={styles.galleryTitle} numberOfLines={1}>
            {heading}
          </Text>
          {sub ? (
            <Text style={styles.gallerySub} numberOfLines={1}>
              {sub}
            </Text>
          ) : null}
        </View>
        {onOpenOriginal && current ? (
          <Pressable
            onPress={() => onOpenOriginal(active)}
            accessibilityRole="button"
            accessibilityLabel={`Open the original of ${heading}`}
            style={({ pressed }) => [styles.original, pressed && styles.pressed]}
          >
            <Icon name="external-link" size={13} color={palette.white} />
            <Text style={styles.originalText}>Original</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Icon name="x" size={18} color={palette.white} />
        </Pressable>
      </View>

      <View style={styles.stage} onLayout={onMeasure}>
        {stage.width > 0 && count > 0 ? (
          <FlatList
            ref={list}
            style={styles.galleryList}
            data={images}
            horizontal
            pagingEnabled
            bounces={false}
            showsHorizontalScrollIndicator={false}
            keyExtractor={(item, at) => `${at}-${item.uri}`}
            renderItem={renderPage}
            getItemLayout={getItemLayout}
            initialScrollIndex={firstIndex}
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            windowSize={3}
            onMomentumScrollEnd={onSettle}
          />
        ) : null}

        {count > 1 ? (
          <>
            <Pressable
              onPress={() => go(-1)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Previous photo"
              style={({ pressed }) => [
                styles.arrow,
                styles.arrowLeft,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="chevron-left" size={22} color={palette.white} />
            </Pressable>
            <Pressable
              onPress={() => go(1)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Next photo"
              style={({ pressed }) => [
                styles.arrow,
                styles.arrowRight,
                pressed && styles.pressed,
              ]}
            >
              <Icon name="chevron-right" size={22} color={palette.white} />
            </Pressable>
          </>
        ) : null}
      </View>

      {/*
        "Replace photo" under the picture. The strip stays while paging past a
        photo that cannot be replaced, so the stage keeps its height and the
        pager does not jump.
      */}
      {onReplace ? (
        <View style={[styles.galleryFoot, { paddingBottom: insets.bottom + s(14) }]}>
          {current?.replaceable ? (
            <Pressable
              onPress={() => onReplace(active)}
              accessibilityRole="button"
              accessibilityLabel={`Replace photo ${heading}`}
              style={({ pressed }) => [styles.replace, pressed && styles.pressed]}
            >
              <Icon name="refresh-cw" size={13} color={palette.navy} />
              <Text style={styles.replaceText}>Replace photo</Text>
            </Pressable>
          ) : (
            <View style={styles.replacePlaceholder} />
          )}
        </View>
      ) : null}
    </>
  );
};

/**
 * Everything inside the modal. Split from it so the safe-area insets are read
 * under the modal's own provider: the modal is a separate native window, and
 * the bar is pushed below the status bar / notch by them rather than sitting
 * under it.
 */
const ViewerBody: React.FC<ImageViewerModalProps> = ({
  visible,
  uri,
  images,
  title,
  paging = 'sides',
  startIndex,
  onOpenOriginal,
  onReplace,
  onClose,
}) => {
  const insets = useSafeAreaInsets();

  // A pager when several sides were handed in; the plain single view otherwise,
  // which is the path `DocumentsScreen` and any other one-image caller uses.
  const gallery = images && images.length > 0 ? images : null;

  // Reset per open, so a fresh scan never inherits the last one's spinner or
  // its failure — the source can change while the modal stays mounted. (Only
  // the single-image path reads these; the pager tracks its own per page.)
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setLoading(true);
    setFailed(false);
  }, [uri, visible]);

  /*
   * The same source the rest of the app uses at an `<Image>`: a `/uploads/…`
   * link the backend stamped against its internal host is re-based onto the
   * public API origin the handset can actually reach, and it carries the
   * session token. This path used to send the bare URL — fine for a signed
   * link, but a raw `/uploads/…` scan (which `/uploads` serves only to a
   * token) failed here while the same file opened in the Front / Back pager,
   * which already sent it.
   */
  const source = useMemo(
    () => authedImageSource(uri) ?? (uri ? { uri } : undefined),
    [uri],
  );
  // No link at all: nothing will ever load, so the failure shows at once.
  const broken = failed || !source;

  return (
    <View style={[styles.scrim, { paddingTop: insets.top }]}>
      {/* Tap the backdrop to dismiss — the whole area behind the image. */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close preview"
      />

      {gallery && paging === 'swipe' ? (
        <SwipeGallery
          images={gallery}
          title={title}
          startIndex={startIndex}
          visible={visible}
          onOpenOriginal={onOpenOriginal}
          onReplace={onReplace}
          onClose={onClose}
        />
      ) : gallery ? (
        <Pager images={gallery} title={title} visible={visible} onClose={onClose} />
      ) : (
        <>
          <View style={styles.bar}>
            <Text style={styles.title} numberOfLines={1}>
              {title ?? 'Document'}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Icon name="x" size={18} color={palette.white} />
            </Pressable>
          </View>

          {/* `box-none`, so a tap that lands beside the image still reaches the
              backdrop behind it and dismisses. */}
          <View style={styles.stage} pointerEvents="box-none">
            {source && !failed ? (
              <Image
                source={source}
                style={styles.image}
                resizeMode="contain"
                // Downsample to the screen during decode — a large scan at full
                // bitmap size can run the viewer out of memory.
                resizeMethod="resize"
                onLoadStart={() => setLoading(true)}
                onLoadEnd={() => setLoading(false)}
                onError={() => {
                  setLoading(false);
                  setFailed(true);
                }}
                accessibilityLabel={title ?? 'Document preview'}
              />
            ) : null}

            {loading && !broken ? (
              <ActivityIndicator
                size="large"
                color={palette.gold}
                style={styles.spinner}
              />
            ) : null}

            {broken ? (
              <View style={styles.error} pointerEvents="none">
                <Icon name="alert-circle" size={22} color={palette.white} />
                <Text style={styles.errorText}>That scan could not be loaded.</Text>
              </View>
            ) : null}
          </View>
        </>
      )}
    </View>
  );
};

/*
 * Drawn under the status bar (`statusBarTranslucent`) so the dark scrim fills
 * the screen, with its own safe-area provider — a modal is a separate native
 * window and must measure its own insets.
 */
const ImageViewerModalComponent: React.FC<ImageViewerModalProps> = props => (
  <Modal
    visible={props.visible}
    transparent
    animationType="fade"
    onRequestClose={props.onClose}
    onDismiss={props.onDismissed}
    statusBarTranslucent
  >
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ViewerBody {...props} />
    </SafeAreaProvider>
  </Modal>
);

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(4,10,20,0.94)' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(16),
    paddingTop: s(16),
    paddingBottom: s(10),
  },
  title: {
    ...font(12, '800', { color: palette.white }),
    flex: 1,
    minWidth: 0,
    marginRight: s(10),
  },
  close: {
    width: s(34),
    height: s(34),
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  // Gallery mode — the photo's name over its caption and `3 of 7`, then
  // "Original" and the close button.
  barText: { flex: 1, minWidth: 0, marginRight: s(10) },
  galleryTitle: font(12, '800', { color: palette.white }),
  gallerySub: {
    ...font(9.5, '600', { color: palette.white }),
    opacity: 0.65,
    marginTop: s(2),
  },
  original: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(34),
    paddingHorizontal: s(11),
    marginRight: s(8),
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  originalText: { ...font(10.5, '800', { color: palette.white }), marginLeft: s(5) },
  // "Replace photo" — a gold pill centred under the picture.
  galleryFoot: { alignItems: 'center', paddingTop: s(12) },
  replace: {
    flexDirection: 'row',
    alignItems: 'center',
    height: s(36),
    paddingHorizontal: s(16),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
  },
  replaceText: { ...font(11, '800', { color: palette.navy }), marginLeft: s(6) },
  replacePlaceholder: { height: s(36) },
  galleryList: { alignSelf: 'stretch' },
  // ‹ › over the picture, vertically centred on the stage.
  arrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -s(21),
    width: s(42),
    height: s(42),
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowLeft: { left: s(10) },
  arrowRight: { right: s(10) },
  // One pager page, sized to the measured stage so a swipe snaps exactly one.
  page: { alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  spinner: { position: 'absolute' },
  error: { alignItems: 'center', padding: s(20) },
  errorText: { ...font(11, '600', { color: palette.white }), marginTop: s(8) },

  // Front / Back switch under the image.
  tabs: {
    flexDirection: 'row',
    alignSelf: 'center',
    marginBottom: s(28),
    padding: s(4),
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  tab: {
    paddingVertical: s(8),
    paddingHorizontal: s(22),
    borderRadius: radius.full,
  },
  tabGap: { marginLeft: s(8) },
  tabActive: { backgroundColor: palette.gold },
  tabText: font(11, '800', { color: palette.white }),
  tabTextActive: { color: palette.navy },

  // A PDF side — a card in place of the picture an `<Image>` cannot draw.
  pdfCard: {
    alignItems: 'center',
    paddingVertical: s(22),
    paddingHorizontal: s(20),
    marginHorizontal: s(28),
    borderRadius: radius.xl,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  pdfTile: {
    width: s(56),
    height: s(56),
    borderRadius: radius.lg,
    backgroundColor: palette.white,
    borderWidth: s(2),
    borderColor: palette.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfTitle: {
    ...font(12, '800', { color: palette.white }),
    textAlign: 'center',
    marginTop: s(10),
  },
  pdfMeta: {
    ...font(9, '600', { color: palette.white }),
    opacity: 0.7,
    marginTop: s(2),
  },
  pdfOpen: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(14),
    paddingVertical: s(9),
    paddingHorizontal: s(18),
    borderRadius: radius.full,
    backgroundColor: palette.gold,
  },
  pdfOpenText: {
    ...font(11, '800', { color: palette.navy }),
    marginLeft: s(6),
  },
  pdfFailure: {
    ...font(10, '600', { color: palette.white }),
    textAlign: 'center',
    marginTop: s(10),
  },

  pressed: { opacity: 0.7 },
});

export const ImageViewerModal = memo(ImageViewerModalComponent);
ImageViewerModal.displayName = 'ImageViewerModal';
