# Cars, police and weapons (2026-12-03)

The tuk-tuk and the toy racers are gone. The game now has **nine garage cars**, **three patrol cars** and a **mounted officer on a horse**, all modelled in
Blender from the owner's reference sheets, plus an automatic **machine gun** and a **rocket launcher** on every player and patrol car.

## The cars

| Id | In-game name (EN) | Top speed | Pick-up | Grip | Turning | Drift | Price | Notes |
|---|---|---|---|---|---|---|---|---|
| `chevelle` | Strongarm 70 | 168 km/h | 17.5 | 0.95 | 0.88 | 0.60 | free | starter |
| `charger` | Blower Coupe 70 | 176 | 19.5 | 0.93 | 0.86 | 0.70 | free | **the only car that rears up on its back wheels at the green light**; stronger nitro |
| `eclipse` | Green Flash 95 | 160 | 18.5 | 1.02 | 1.08 | 0.60 | 350 | light and agile |
| `evo` | Rally Four 01 | 172 | 20.5 | 1.12 | 1.10 | 0.45 | 500 | rally grip, quickest out of a corner |
| `supra` | Orange Drop 94 | 190 | 21.0 | 1.00 | 1.02 | 0.95 | 900 | the drift car: holds a slide, charges the boost fast; open top |
| `r34` | Silver Blade 99 | 186 | 20.5 | 1.05 | 1.04 | 0.85 | 1100 | balanced, great in a drift |
| `daytona` | Wingback 69 | 198 | 16.5 | 0.95 | 0.86 | 0.50 | 1500 | fastest in a straight line, long and wide in a bend |
| `offroad` | Dune Coupe | 142 | 15.5 | 1.12 | 0.90 | 0.55 | 1800 | lifted, big tyres, grips everything |
| `ice` | Frost Jet | 150 | 14.0 | 1.00 | 0.78 | 0.40 | 2400 | armoured (half damage from bullets), jet engine, huge nitro |
| `patrol_hatch` / `patrol_estate` / `patrol_suv` | Patrol hatchback / estate / SUV | 168 / 162 / 156 | 17.5-19 | 1.0-1.08 | 0.95-1.12 | | police | white with the blue band, red line and POLICE letters, roof light bar |

Each car has its own `VehicleParams` (`carParams(id)` in `packages/shared/src/sim/cars.ts`): top speed, pick-up, brakes, tyre grip, turning circle (low and high
speed), yaw agility, drift radius, how willingly the tail steps out (`kLatDrift`, `slipSoft/Hard`), how fast a drift charges the boost, nitro strength, and the collision
body (three circles sized from the car's width and length). The player, every rival and every patrol car drive with their own constants. Rivals are the garage cars the
player did not pick, in an order that depends on the race seed. The first two cars are free; the rest are bought with points. Old saves keep their points and get the new garage.

## Weapons

| Control | Does |
|---|---|
| **F** (Y on a pad, FIRE on a phone) | the **machine gun** on the roof turret: automatic while held, about 14 rounds a second, 300 rounds (crates give 90). It aims with a little assist and the turret swings to where it fires. Nine hits within 1.6 s spin a rival out; a patrol car takes about nine hits to be stunned; it never hits pedestrians |
| **E** (RB on a pad, ROCKET on a phone) | a **rocket** from the pod on the rear deck. Start with 3, up to 6 (crates give 2). It leaves a trail of smoke puffs and little stars and bursts with fire, smoke and flying debris; everything within 6.5 m is knocked over or spun |
| **Q** (L3, SWAP) | toggles the machine gun and the stun blaster (the old cartoon bolt, which still knocks pedestrians out) |
| J / K | punch and kick (the boxing glove comes out of the door) |

**Police shoot back.** From two stars the patrol cars fire a burst of four bullets (tracers) when the player is ahead and close; from three stars they also launch **rockets**
(blue, with a star) now and then, fast and nearly straight, which the player can dodge. Bullets and rockets wear down the player's **armour** (bar under the weapon box);
at zero the car spins out and is patched up (the Frost Jet takes half damage; armour comes back after four quiet seconds). The player's car shows it: below 70 armour the paint goes sooty and dull (a car that has been wrecked stays a little burnt for the rest of the race), the headlamps stutter when it is bad, and below 45 the bonnet pours out smoke that thickens as the armour falls, with flames at the very end. It is cosmetic only (`Game.showDamage`, `CarVisual.setDamage`); QA can pin it with `__paname.setArmor(n)` or `tools/qa-gp.ts --armor n`. Everything stays cartoon: a hit officer is stunned, never hurt.

**Rivals shoot too.** Every rival carries the same roof gun and rocket pod and uses them on the player, paced by the difficulty (easy 0.4, normal 0.75, hard 1.1).
A rival's turret tracks the player while he is within 49 degrees of the rival's heading, so rivals behind or beside him shoot and one far ahead does not. Bursts of five rounds
(tracers) now and then a green rocket with a star trail; never more than two rivals firing at once and one rocket in the air every seven seconds, so a pack of seven is
dangerous but not unfair. Rival bullets take 1.4 armour, rival rockets 11 (police: 2 and 16). Rivals do not shoot each other. It only runs in the real races
(`rivalsShoot` in `RaceConfig`; the unit tests and plain races leave it off), and a rival's weapons are drawn only within 85 m of the player.

**Mounted police.** From two stars one mounted officer appears ahead (two at three stars), gallops down the road edge at the player, shoots, wheels round after the player has
passed and chases. A burst of the machine gun or a rocket stuns an officer (stars circle the helmet and the horse rears); running into one also knocks it over and slows the player.

## Controls and screens

The Grand Prix is the only mode (the free-roam mode was removed). The home screen is a showroom: one car at a time with arrows (or the left and right keys), five bars (top speed, pick-up, grip, turning, drift) from
`carStats`, a price tier, paints, and buy buttons. A car you own is chosen on arrival; a car you do not own is only previewed and the race always uses the chosen one.
The controls card sits in the bottom-right corner (hidden on touch devices) and RACE SETUP holds the route, time, weather and the other options. The chase camera sits further back for a longer car. The controls guide lists the rocket key.

## Rebuilding

    npm run assets:profiles        # trace Cars models/Blender images/*.png into tools/blender/car_profiles.json
    npm run assets:blender-cars    # build the 12 cars
    npm run assets:blender-mounted # build the mounted officer
    npm run assets:sync            # copy them to apps/game/public/models/{cars,police}

## Checks that were run

- 182 unit tests (cars, systems, save migration, inputs), typecheck and lint clean.
- Every garage car completes a lap of the real Paris Seine loop with the autopilot (`npx tsx tools/qa-lap.ts`), the widest included.
- `tools/qa-gp.ts` boots a Grand Prix with any car and screenshots the start, the police, the mounted officers, the guns and the rockets.

## Not verified / open

- Nobody has played it with a keyboard for balance: the numbers in `cars.ts` and the damage values in `systems.ts` are first guesses.
- Rivals shoot only at the player (not at each other).
- The sheets show real cars; the shapes are close to them. No badges or lettering are modelled and the in-game names are generic, but the legal position of using real-car shapes
  in a commercial game has not been checked.
- The wheelie is only a visual (the physics do not change); only the 1970 Charger has it, as requested. The off-road and Ice Charger models are Charger variants but do not rear up.
- Draw calls: a race now draws about 110-270 calls (the eight cars are separate models), more than the old instanced tuk-tuks; fine on a desktop GPU, to be measured on a phone.
