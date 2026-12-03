import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyPaint, CarVisual, type CarRig } from './car';

/** Just enough of a rig for the paint and the bonnet: a clearcoated body, an accent, a root, a body node and a hood marker. */
function fakeRig(hex = '#cc2233'): CarRig {
  const paint = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.26, clearcoat: 1 });
  const accent = new THREE.MeshStandardMaterial({ color: '#f0f0f0' });
  const root = new THREE.Group();
  const body = new THREE.Object3D();
  const hood = new THREE.Object3D();
  hood.position.set(0, 1.1, 0.4);
  root.add(body, hood);
  return { root, body, camHood: hood, paint, accent } as unknown as CarRig;
}

const lightness = (c: THREE.Color): number => c.getHSL({ h: 0, s: 0, l: 0 }).l;

describe('a car that has taken a beating', () => {
  it('goes sooty, duller and loses its clearcoat as the damage rises, and comes back when it is repaired', () => {
    const rig = fakeRig();
    const fresh = rig.paint!.color.clone();
    const car = new CarVisual(rig);
    car.setDamage(1);
    expect(lightness(rig.paint!.color)).toBeLessThan(lightness(fresh) * 0.6);
    expect(rig.paint!.roughness).toBeGreaterThan(0.6);
    expect((rig.paint as THREE.MeshPhysicalMaterial).clearcoat).toBeLessThan(0.4);
    car.setDamage(0);
    expect(rig.paint!.color.getHex()).toBe(fresh.getHex());
    expect(rig.paint!.roughness).toBeCloseTo(0.26, 5);
    expect((rig.paint as THREE.MeshPhysicalMaterial).clearcoat).toBeCloseTo(1, 5);
  });

  it('does not drift: wearing and mending over and over leaves the garage colour as it was', () => {
    const rig = fakeRig('#2a6ad0');
    const fresh = rig.paint!.color.getHex();
    const car = new CarVisual(rig);
    for (let i = 0; i < 40; i++) {
      car.setDamage(0.3 + (i % 5) * 0.15);
      car.setDamage(0);
    }
    expect(rig.paint!.color.getHex()).toBe(fresh);
  });

  it('keeps the wear when the garage repaints it, on top of the new colour', () => {
    const rig = fakeRig('#2a6ad0');
    const car = new CarVisual(rig);
    car.setDamage(0.8);
    applyPaint(rig, '#e8c21a');
    const worn = rig.paint!.color.clone();
    car.setDamage(0);
    const clean = rig.paint!.color.clone();
    expect(clean.getHex()).toBe(new THREE.Color('#e8c21a').getHex());
    expect(lightness(worn)).toBeLessThan(lightness(clean));
  });

  it('only touches the materials when the damage moves by a visible step', () => {
    const rig = fakeRig();
    const car = new CarVisual(rig);
    car.setDamage(0.5);
    const c = rig.paint!.color.getHex();
    car.setDamage(0.5 + 0.001);
    expect(rig.paint!.color.getHex()).toBe(c);
    car.setDamage(0.62);
    expect(rig.paint!.color.getHex()).not.toBe(c);
  });

  it('puts the smoke ahead of the hood marker, along the way the car faces', () => {
    const rig = fakeRig();
    const car = new CarVisual(rig);
    const out = new THREE.Vector3();
    rig.root.updateMatrixWorld(true);
    car.bonnetWorld(out, 1);
    expect(out.z).toBeCloseTo(1.4, 5);
    expect(out.y).toBeCloseTo(1.1, 5);
    rig.root.rotation.y = Math.PI / 2; // the car turns to face +x
    rig.root.updateMatrixWorld(true);
    car.bonnetWorld(out, 1);
    expect(out.x).toBeGreaterThan(1.3);
    expect(Math.abs(out.z)).toBeLessThan(0.5);
  });
});
