# Phase 5 report — action: pedestrians, cartoon weapons, fighting, police, wrong-way, minimap

**Status: built and tested; waiting for you to play it before Phase 6.** Everything is cartoon (your option A): nobody is hurt, there is no blood and no deaths. A knocked-out pedestrian lies down with stars circling, then gets up after four seconds; a hit car spins out and drives on.

## Try it

`npm run dev` and open http://127.0.0.1:5173 (any route; "ACTION" is on by default in the setup screen).

| Key | Action |
|---|---|
| **F** (or Left Ctrl) | fire the selected weapon (hold) |
| **Q** | swap weapon: **stun blaster** (rapid bolts, 24 to start) / **fireworks** (3 max, 6 m burst) |
| **J** | punch (reach 3.9 m, to the side or ahead) |
| **K** | kick (reach 4.7 m, bigger shove, slower) |

Setup has two new options: **ACTION** on/off (off gives the plain Phase 4 race) and **INSULTS** family / strong. URL shortcuts: `?action=0`, `?strong=1`.

## What was built

| Feature | How it works |
|---|---|
| **Pedestrians** | About 76–90 per route, deterministic from the race seed, walking the pavement just outside the barrier on both sides. Rendered as one instanced mesh; only those within 100–140 m of you are submitted, so the triangle count stays flat. |
| **Weapons** | Stun blaster and fireworks, with gentle aim assist (22° cone, 46 m). Bolts and rockets hit pedestrians, rivals and police. Fireworks burst KOs everything within 6 m. Five **ammo crates** per lap (blue-yellow boxes, also on the minimap) refill 14 bolts and 1 firework; they respawn after 12 s. |
| **Melee** | Punch and kick auto-target the nearest pedestrian or car beside or ahead. A hit car is shoved and spins out (0.8 s punch, 1.3 s kick). The driver's arm or leg actually swings. |
| **Heat and police** | Each pedestrian KO adds heat (20). Stars at 16 / 44 / 74. One police car per star (up to 3) spawns behind you, chases with nitro and tries to pin you. **Pinned for 1.6 s = cartoon arrest:** your tuk-tuk spins, nitro empties, heat drops to one star and the police back off for a few seconds. Three bolts or one firework or kick spin a police car out. The heat fades after about 5 s of calm and the police give up and drive off. Police use the white-grey repaint of an unused livery cell and a flashing red/blue siren bar; no real insignia. |
| **French shouting** | Pedestrians, police, rivals and "busted" shout in **French** (with an English subtitle when the UI is English): six lines per situation in two sets, **family** (default: "Doucement, bon sang !", "Vous êtes fou !", "Quel malotru !") and **strong** (opt-in French swearing: merde, putain, connard, crétin). No slurs, no threats, nothing about anyone's origin, religion or body. Lines are in `apps/game/src/i18n/shouts.ts`. |
| **Wrong-way warning** | Moving against the traffic faster than 3 m/s for half a second shows a flashing **WRONG WAY / SENS INTERDIT** banner and a shout; it clears after 0.2 s of going the right way. |
| **Minimap** | North-up route outline with start line, rivals (white), police (flashing red/blue), ammo crates and your arrow. |
| **HUD** | Weapon and ammo box, wanted stars, KO counter, banners, speech bubbles and comic "POW! BAM! BONK! BOOM!" callouts. |
| **Spin-out** | New `stun` state on vehicles (controls ignored, speed scrubbed, a yaw kick), used for every hit. |

## Where the code is

- Deterministic sim, no DOM: `packages/shared/src/systems/systems.ts` (pedestrians, projectiles, crates, melee, heat, police, wrong-way), wired into `Race` (`race.systems`).
- Client: `render/actors.ts` (instanced people, bolts, rockets, crates, stars, bursts, sirens), `ui/combatHud.ts`, `i18n/shouts.ts`, driver strike pose in `vehicle/driver.ts`, police cars in the instanced `Fleet`.

## Quality gates

| Gate | Result |
|---|---|
| `npm run lint`, `npm run typecheck` | clean |
| `npm test` | **75 tests** pass (15 new for the systems: pedestrian spawn and determinism, bolt KO and get-up, ammo and cooldown, rockets, punch and whiff, held key is one press, kick spins a rival, heat calls police, police stun and give-up, arrest, wrong-way on and off, same inputs give the same state, combat-off race identical to Phase 2) and the autopilot race still finishes on all 21 districts, dry and wet |
| `npm run e2e` | **39 tests** pass, including 5 new action tests (KO + heat + police + minimap, weapon swap, wrong-way in both languages, action off, police chase on three districts) and the phone budget on all 21 districts **with the action systems on** |
| Frame rate | 60 fps on this Mac (18e at CPU ×4: 59 fps, min 52) |
| Draw calls / triangles, high | 99–133 calls, 173k–191k triangles (limits 150 / 400k) |
| Draw calls / triangles, low (phone) | 56–72 calls, 107k–119k triangles in the perf run; 58–62 calls and ≤ 117k triangles on all 21 districts in the e2e (limits 80 / 150k) |

Measured on this machine only; a phone has not been tested.

## Decisions you may want to overrule

1. **Weapons are cartoon "stun" weapons**, not realistic guns: cyan bolts and firework rockets. That keeps the game portal- and ad-friendly (option A). Say if you want a different look.
2. **Pedestrians stand on the pavement behind the barrier**, not in the road. You reach them with melee by driving close to the edge, or with bolts and fireworks from further away. Letting them cross the road would put them in the racing line and make hit-and-run the main mechanic.
3. **No penalty on your race time** for being arrested (spin, no nitro, heat drops). It is a setback, not a result changer.
4. **Rivals do not shoot back** yet; you can hit them (spin-out), which is the combat's race effect.
5. Strong language is **off by default** and labelled in the setup screen.

## Known limits

- **French needs a native review**, now including the shout lines.
- No sound effects beyond short synth blips; real audio is Phase 6.
- Touch and gamepad controls for fire, punch, kick and swap are Phase 6 (keyboard only now).
- Police are three cars at most and use the same driving AI as the rivals, so they are beatable by driving well; there are no roadblocks.
- Pedestrians have one body shape and tint variants, one walk bounce, and no panic or fleeing behaviour yet.
- The Louvre and Concorde routes have fewer pavement spots, so fewer pedestrians there.

## Before Phase 6 I need from you

1. Play a few routes (try 4e or 18e with police) and tell me what feels wrong: ammo count, reach, how fast police arrive, how loud the heat is.
2. Phase 6 scope check: menus and garage, points and unlocks, audio, gamepad and touch, settings and saves, mobile pass. Where does the **toy-car garage** and the **city kit** from `docs/CITY_KIT_BRIEF.md` go: inside Phase 6, or before it?
3. When to get the native French review.
