/**
 * Holds the sim while the map around the car is still arriving (so the car never drives through a wall that is not there yet), but only for so long.
 * A chunk that cannot be had must cost the player a short wait and a gap in the buildings, never a race that is frozen for good.
 */
export class LoadGate {
  private waited = 0;

  /** @param maxWait the longest the sim is held in one go, seconds */
  constructor(private readonly maxWait: number) {}

  /** Call once a frame. True when the sim may run: the map is in, or the wait has run out. False while the car is held. */
  open(mapReady: boolean, dt: number): boolean {
    if (mapReady) {
      this.waited = 0;
      return true;
    }
    this.waited += dt;
    return this.waited >= this.maxWait;
  }

  /** A new race or a pause starts the count again. */
  reset(): void {
    this.waited = 0;
  }
}
