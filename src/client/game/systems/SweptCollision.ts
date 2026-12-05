/**
 * Tests whether a moving AABB (center moving from prev -> curr) intersects
 * a target AABB at any continuous point t in [0, 1] using Minkowski expansion.
 *
 * Guarantees high-speed horizontal dashes (550 px/s) never tunnel past collectibles.
 */
export function doesSweptAabbOverlap(
  prevCenterX: number,
  prevCenterY: number,
  currCenterX: number,
  currCenterY: number,
  actorHalfW: number,
  actorHalfH: number,
  targetCenterX: number,
  targetCenterY: number,
  targetHalfW: number,
  targetHalfH: number,
): boolean {
  const expandedHalfW = actorHalfW + targetHalfW;
  const expandedHalfH = actorHalfH + targetHalfH;

  const minX = targetCenterX - expandedHalfW;
  const maxX = targetCenterX + expandedHalfW;
  const minY = targetCenterY - expandedHalfH;
  const maxY = targetCenterY + expandedHalfH;

  const dx = currCenterX - prevCenterX;
  const dy = currCenterY - prevCenterY;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (prevCenterX < minX || prevCenterX > maxX) {
      return false;
    }
  } else {
    const invDx = 1 / dx;
    let tx1 = (minX - prevCenterX) * invDx;
    let tx2 = (maxX - prevCenterX) * invDx;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
    }
    tMin = Math.max(tMin, tx1);
    tMax = Math.min(tMax, tx2);
    if (tMin > tMax) {
      return false;
    }
  }

  if (Math.abs(dy) < 1e-8) {
    if (prevCenterY < minY || prevCenterY > maxY) {
      return false;
    }
  } else {
    const invDy = 1 / dy;
    let ty1 = (minY - prevCenterY) * invDy;
    let ty2 = (maxY - prevCenterY) * invDy;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
    }
    tMin = Math.max(tMin, ty1);
    tMax = Math.min(tMax, ty2);
    if (tMin > tMax) {
      return false;
    }
  }

  return tMin <= 1 && tMax >= 0;
}
