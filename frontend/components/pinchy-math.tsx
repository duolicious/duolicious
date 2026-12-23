// Pure gesture math for the zoomable image viewer (`pinchy.tsx`). Kept free of
// react-native-reanimated so it can be unit-tested off the UI thread; the
// `'worklet'` directives let the reanimated babel plugin inline these into the
// gesture worklets that call them.

// The screen-space position that keeps the point under the fingers at the
// start of a pinch under them at `newScale`. Screen coordinates relate to
// position as `screen = centre + position + scale * imagePoint`, so the image
// point under the base focal is `(focalBase - centre - basePosition) /
// baseScale`, and we solve for the position that puts it under the current
// focal at the new scale. When the fingers move without spreading this reduces
// to a pan.
const focalZoomPosition = (
  baseScale: number,
  newScale: number,
  basePosition: { x: number, y: number },
  baseFocal: { x: number, y: number },
  focal: { x: number, y: number },
  viewportWidth: number,
  viewportHeight: number,
) => {
  'worklet';
  const cx = viewportWidth / 2;
  const cy = viewportHeight / 2;

  const anchorX = (baseFocal.x - cx - basePosition.x) / baseScale;
  const anchorY = (baseFocal.y - cy - basePosition.y) / baseScale;

  return {
    x: focal.x - cx - newScale * anchorX,
    y: focal.y - cy - newScale * anchorY,
  };
};

// Clamp a position so the image can't be dragged past its own edges: when the
// image is larger than the viewport on an axis it may pan within its overhang,
// and when it's smaller it stays centred.
const constrainPosition = (
  currentScale: number,
  imageWidth: number,
  imageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  x: number,
  y: number,
  dx: number = 0,
  dy: number = 0,
) => {
  'worklet';
  const adjustedWidth = imageWidth * currentScale;
  const adjustedHeight = imageHeight * currentScale;

  const maxTranslateX = (adjustedWidth - viewportWidth) / 2;
  const maxTranslateY = (adjustedHeight - viewportHeight) / 2;

  return {
    x: (adjustedWidth > viewportWidth) ?
       Math.min(maxTranslateX, Math.max(-maxTranslateX, x + dx)) :
       0,
    y: (adjustedHeight > viewportHeight) ?
       Math.min(maxTranslateY, Math.max(-maxTranslateY, y + dy)) :
       0,
  };
};

const isWithinImage = (
  point: { x: number, y: number },
  scale: number,
  position: { x: number, y: number },
  imageWidth: number,
  imageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): boolean => {
  'worklet';
  const dx = point.x - viewportWidth / 2 - position.x;
  const dy = point.y - viewportHeight / 2 - position.y;

  return Math.abs(dx) <= imageWidth * scale / 2
    && Math.abs(dy) <= imageHeight * scale / 2;
};

// Whether a sideways drag of `translationX` heads toward a photo that exists:
// the next when dragging left, the previous when dragging right.
const towardNeighbour = (
  translationX: number,
  atIndex: number,
  count: number,
): boolean => {
  'worklet';
  return translationX < 0 ? atIndex < count - 1 : atIndex > 0;
};

// The mode a fresh drag locks to once it commits to an axis: sideways pages,
// up/down dismisses. A sideways drag away from the album - past either end, or
// anywhere in a one-photo gallery - dismisses instead. Straight after a page
// navigation that dismissal is guarded: the drag still carries the photo,
// showing it can be pulled away, but snaps back on release rather than
// completing, so flicking quickly through the album can't fling the whole
// gallery away on an overshoot. When the committed axis's mode isn't
// available the drag falls through to whichever one is.
const lockedDragMode = (
  horizontal: boolean,
  translationX: number,
  atIndex: number,
  count: number,
  canDismiss: boolean,
  justNavigated: boolean,
): 'none' | 'page' | 'dismiss' | 'guardedDismiss' => {
  'worklet';
  const paging = towardNeighbour(translationX, atIndex, count);
  if (horizontal && paging) return 'page';
  if (horizontal && canDismiss && justNavigated) return 'guardedDismiss';
  if (canDismiss) return 'dismiss';
  if (paging) return 'page';
  return 'none';
};

// Which neighbour a finished page drag lands on: 1 (next), -1 (previous), or
// 0 to slide back, clamped at the album's ends. A drag pages by travelling
// `threshold` px, or by being flicked faster than `flingVelocity` px/s in the
// direction it travelled - a short sharp flick turns the page too.
const pageNavDirection = (
  translationX: number,
  velocityX: number,
  threshold: number,
  flingVelocity: number,
  atIndex: number,
  count: number,
): -1 | 0 | 1 => {
  'worklet';
  const flung = Math.abs(velocityX) >= flingVelocity
    && velocityX * translationX > 0;
  if (Math.abs(translationX) < threshold && !flung) return 0;
  if (!towardNeighbour(translationX, atIndex, count)) return 0;
  return translationX < 0 ? 1 : -1;
};

// How far (screen px) a dismiss drag rounds the photo's corners over, and the
// radius it reaches. The photo rounds as it's dragged away so the user never
// sees square corners lifting off the screen.
const DRAG_DISMISS_RADIUS_RANGE = 60;
const DRAG_DISMISS_MAX_RADIUS = 24;

// How far (screen px) a dismiss drag of `(x, y)` has carried the photo.
const dragDistance = (x: number, y: number): number => {
  'worklet';
  return Math.sqrt(x * x + y * y);
};

// The corner radius for a dismiss drag of `(x, y)` screen px. Shared by the
// dragged photo and the closing one so the two agree at the hand-off.
const dragDismissRadius = (x: number, y: number): number => {
  'worklet';
  return Math.min(dragDistance(x, y) / DRAG_DISMISS_RADIUS_RANGE, 1)
    * DRAG_DISMISS_MAX_RADIUS;
};

const zoomTransform = (
  scale: number,
  x: number,
  y: number,
): [{ translateX: number }, { translateY: number }, { scale: number }] => {
  'worklet';
  return [{ translateX: x }, { translateY: y }, { scale }];
};

export {
  constrainPosition,
  dragDismissRadius,
  dragDistance,
  focalZoomPosition,
  isWithinImage,
  lockedDragMode,
  pageNavDirection,
  zoomTransform,
};
