import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { shaftStrength, sunOnScreen, type SunOnScreen } from './sunShafts';

function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.3, 1200);
  cam.position.set(0, 2, 0);
  return cam;
}

/** Looks along +z (three's camera looks down -z by default, so turn it round). */
function lookAlong(cam: THREE.PerspectiveCamera, x: number, y: number, z: number): void {
  cam.lookAt(cam.position.x + x, cam.position.y + y, cam.position.z + z);
  cam.updateMatrixWorld(true);
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
}

const out = (): SunOnScreen => ({ u: 0, v: 0, weight: 0 });

describe('how strong the sun shafts are', () => {
  it('belong to the low sun: the evening most, the morning less, never at night or in rain', () => {
    expect(shaftStrength('sunset', 0, 0)).toBe(1);
    expect(shaftStrength('morning', 0, 0)).toBeGreaterThan(0);
    expect(shaftStrength('morning', 0, 0)).toBeLessThan(shaftStrength('sunset', 0, 0));
    expect(shaftStrength('night', 1, 0)).toBe(0);
    expect(shaftStrength('sunset', 0, 1)).toBe(0);
  });

  it('fades smoothly as the rain comes in or the light goes', () => {
    expect(shaftStrength('sunset', 0, 0.5)).toBeCloseTo(0.5, 5);
    expect(shaftStrength('sunset', 0.25, 0)).toBeCloseTo(0.75, 5);
    // out-of-range inputs are clamped, never a negative strength
    expect(shaftStrength('sunset', 3, 0)).toBe(0);
    expect(shaftStrength('sunset', -2, -2)).toBe(1);
  });
});

describe('where the sun lands in the picture', () => {
  it('puts a sun straight ahead in the middle of the screen at full weight', () => {
    const cam = camera();
    lookAlong(cam, 0, 0, 1);
    const r = sunOnScreen(cam, new THREE.Vector3(0, 0, 1), out());
    expect(r.u).toBeCloseTo(0.5, 3);
    expect(r.v).toBeCloseTo(0.5, 3);
    expect(r.weight).toBeCloseTo(1, 3);
  });

  it('puts a sun above the view above the middle, and one to the left on the left (uv, y up)', () => {
    const cam = camera();
    lookAlong(cam, 0, 0, 1);
    const up = sunOnScreen(cam, new THREE.Vector3(0, 0.2, 1).normalize(), out());
    expect(up.v).toBeGreaterThan(0.5);
    expect(up.u).toBeCloseTo(0.5, 3);
    const left = sunOnScreen(cam, new THREE.Vector3(0.3, 0, 1).normalize(), out()); // +x is to the left when looking along +z
    expect(left.u).toBeLessThan(0.5);
  });

  it('gives no weight to a sun behind the camera or square to the side', () => {
    const cam = camera();
    lookAlong(cam, 0, 0, 1);
    expect(sunOnScreen(cam, new THREE.Vector3(0, 0, -1), out()).weight).toBe(0);
    expect(sunOnScreen(cam, new THREE.Vector3(1, 0, 0), out()).weight).toBe(0);
  });

  it('keeps a weight for a sun just outside the frame (its sky still lights the street) and drops it as it drifts far off', () => {
    const cam = camera();
    lookAlong(cam, 0, 0, 1);
    // a little past the right-hand edge of a 62 degree view (the 16:9 picture is about 1.07 wide at that depth)
    const near = sunOnScreen(cam, new THREE.Vector3(-1.3, 0, 1).normalize(), out());
    expect(Math.abs(near.u - 0.5)).toBeGreaterThan(0.5);
    expect(near.weight).toBeGreaterThan(0.5);
    const far = sunOnScreen(cam, new THREE.Vector3(-3, 0, 1).normalize(), out());
    expect(far.weight).toBe(0);
  });

  it('is a plain function of the camera: turning the camera moves the sun the opposite way', () => {
    const cam = camera();
    const dir = new THREE.Vector3(0, 0.1, 1).normalize();
    lookAlong(cam, 0, 0, 1);
    const a = sunOnScreen(cam, dir, out()).u;
    lookAlong(cam, 0.2, 0, 1); // turn the camera toward +x
    const b = sunOnScreen(cam, dir, out()).u;
    expect(b).toBeGreaterThan(a);
  });
});
