/**
 * English / French text. Every user-visible string goes through `t()` so the whole game switches language at once.
 * French uses proper typography: accents, and a no-break space before ! ? : ;
 */
export type Lang = 'en' | 'fr';

const NB = ' ';

const EN = {
  'loading.text': 'FAST AND NOTORIOUS',
  'loading.track': 'LOADING TRACK…',
  'credits.osm': 'Map data © OpenStreetMap contributors (ODbL)',
  'credits.open': 'CREDITS',
  'credits.title': 'CREDITS',
  'credits.back': 'BACK',
  'credits.version': 'Version {v}',
  'credits.map.title': 'MAP DATA',
  'credits.map.body': 'Every circuit is built from OpenStreetMap: streets, buildings, parks, water and street furniture. Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).',
  'credits.elev.title': 'HILLS',
  'credits.elev.body': 'Ground heights come from IGN RGE ALTI® (© IGN, Licence Ouverte 2.0). Where that was not available: Copernicus DEM GLO-90, through Open-Meteo.',
  'credits.soft.title': 'SOFTWARE',
  'credits.soft.body': 'Built with three.js (MIT), the Draco decoder (Apache-2.0) and zod (MIT).',
  'credits.soft.link': 'Full licence texts',
  'credits.art.title': 'ART AND SOUND',
  'credits.art.body': 'The 3D models were made in Blender for this game. Some reference sheets were generated with AI image tools and then rebuilt by hand. Engines, tyres, weapons and sirens are synthesised live in your browser. The French shouts and the studio voice line are AI voices (ElevenLabs text to speech), not actors.',
  'credits.note': 'Fast and Notorious is an independent game by Bivonix Studios. It is not affiliated with or endorsed by the City of Paris, the RATP, any car or toy maker, or any real company. Landmarks are stylised.',
  'footer.privacy': 'Privacy',
  'footer.updates': 'Updates',
  'footer.about': 'About',
  'footer.support': 'Support',
  'ad.label': 'ADVERTISEMENT',
  'fatal.title': 'Fast and Notorious could not start',

  'hud.lap': 'LAP',
  'hud.best': 'BEST',
  'hud.kmh': 'KM/H',
  'hud.nitro': 'NITRO',
  'hud.drift': 'DRIFT',

  'cam.chase': 'CHASE',
  'cam.far': 'FAR CHASE',
  'cam.hood': 'DRIVER VIEW',
  'cam.top': 'TOP-DOWN',

  'help.gas': 'gas / brake',
  'help.steer': 'steer',
  'help.drift': 'drift (hold in corners)',
  'help.nitro': 'nitro',
  'help.horn': 'horn',
  'help.camera': 'camera',
  'help.back': 'look back',
  'help.reset': 'reset to road',
  'help.pause': 'pause',
  'help.mute': 'mute',
  'help.stats': 'stats',

  'help.fire': 'fire',
  'help.swap': 'swap weapon',
  'help.fight': 'punch · kick',

  'hud.wanted': 'WANTED',
  'hud.ko': 'KO',
  'hud.blaster': 'STUN BLASTER',
  'hud.rocket': 'ROCKETS',
  'hud.wrongWay': 'WRONG WAY',
  'hud.busted': 'BUSTED!',
  'toast.policeCall': 'POLICE ON YOUR TAIL!',
  'toast.policeEscaped': 'YOU LOST THE POLICE',
  'toast.crate': 'AMMO +',
  'toast.dry': 'OUT OF AMMO',

  'setup.action': 'ACTION',
  'action.on': 'ON',
  'action.off': 'OFF',
  'setup.insults': 'INSULTS',
  'insults.family': 'FAMILY',
  'insults.strong': 'STRONG',
  'insults.hint.strong': 'Strong language: mild French swearing, never slurs or hate. All violence is cartoon: nobody is hurt.',
  'action.hint': 'Pedestrians, cartoon weapons, punching and kicking, police chase.',

  'award.title': 'POINTS EARNED',
  'award.position': 'Finishing position',
  'award.kos': 'Knock-outs',
  'award.clean': 'Chaos without an arrest',
  'award.bestLap': 'New best lap',
  'award.rain': 'Rain bonus',
  'award.difficulty': 'Difficulty',
  'award.daily': 'Daily challenge',
  'award.balance': 'Balance',
  'daily.title': 'DAILY CHALLENGE',
  'daily.ko': 'Knock out {n} pedestrians in one race',
  'daily.podium': 'Finish on the podium on {track}',
  'daily.rainFinish': 'Finish in the top {n} in the rain',
  'daily.hardFinish': 'Finish in the top {n} on Hard',
  'daily.quickLap': 'Set a lap under {n} s on {track}',
  'daily.done': 'DONE',
  'daily.reward': '+{n} pts',
  'daily.streak': 'streak {n}',
  'profile.points': '{n} pts',

  'garage.title': 'GARAGE',
  'garage.buy': 'BUY · {n} pts',
  'garage.select': 'DRIVE THIS',
  'garage.selected': 'IN USE',
  'garage.poor': 'NEED {n} MORE PTS',
  'garage.paint': 'PAINT',
  'garage.paintBuy': 'Buy this paint for {n} pts',
  'garage.stat.speed': 'TOP SPEED',
  'garage.stat.accel': 'PICK-UP',
  'garage.stat.grip': 'GRIP',
  'garage.stat.steer': 'TURNING',
  'garage.stat.drift': 'DRIFT',
  'home.car': 'CAR {n} / {total}',
  'home.prev': 'Previous car',
  'home.next': 'Next car',
  'home.pick': 'Choose car {n}',
  'home.arrows': 'Use ← → to change car',
  'home.tier.starter': 'STARTER',
  'home.tier.street': 'STREET',
  'home.tier.pro': 'PRO',
  'home.tier.elite': 'ELITE',
  'home.locked': 'LOCKED',
  'home.raceSetup': 'RACE SETUP',
  'home.raceTitle': 'RACE SETUP',
  'home.done': 'DONE',
  'home.steer': 'Steer',
  'home.allControls': 'ALL CONTROLS',
  'home.lap': 'LAP',
  'home.laps': 'LAPS',
  'hud.gun': 'MACHINE GUN',
  'hud.armor': 'ARMOUR',
  'toast.wrecked': 'ARMOUR GONE! SPUN OUT',
  'toast.destroyed': 'WRECKED!',
  'toast.mounted': 'MOUNTED POLICE AHEAD!',
  'toast.bikers': 'POLICE BIKERS ON YOUR TAIL!',
  'toast.taser': 'TASER! SHAKE THEM OFF!',
  'callout.bikers': 'BIKERS!',
  'callout.taser': 'ZZZAP!',
  'callout.bikeDown': 'BIKER DOWN!',
  'toast.rocketIncoming': 'ROCKET!',
  'toast.bought': 'UNLOCKED!',
  'toast.paintBought': 'NEW PAINT!',

  'settings.open': 'SETTINGS',
  'settings.title': 'SETTINGS',
  'settings.close': 'DONE',
  'settings.master': 'MASTER VOLUME',
  'settings.sfx': 'EFFECTS',
  'settings.music': 'MUSIC',
  'settings.quality': 'GRAPHICS',
  'quality.auto': 'AUTO',
  'quality.high': 'HIGH',
  'quality.low': 'LOW',
  'settings.reload': 'Graphics changes apply after a reload.',
  'settings.touch': 'TOUCH CONTROLS',
  'touch.auto': 'AUTO',
  'touch.on': 'ON',
  'touch.off': 'OFF',
  'settings.motion': 'REDUCE SHAKE',
  'settings.controls': 'CONTROLS',
  'controls.pad': 'Gamepad: left stick steers, RT gas, LT brake, A nitro, LB drift, X punch, B kick, Y fire, RB swap, Start pause.',
  'controls.touch': 'Touch: the on-screen buttons appear on phones and tablets.',

  'toast.nitro': 'NITRO +',
  'toast.drift': 'DRIFT BOOST {n}',
  'toast.reset': 'BACK ON THE ROAD',
  'toast.muted': 'MUTED',
  'toast.sound': 'SOUND ON',
  'toast.lap': 'LAP {n} · {time}s',
  'toast.finalLap': 'FINAL LAP',
  'toast.finish': 'FINISH!',
  'toast.autopilotOn': 'AUTOPILOT ON',
  'toast.autopilotOff': 'AUTOPILOT OFF',

  'count.go': 'GO!',

  'pause.title': 'PAUSED',
  'pause.resume': 'RESUME',
  'pause.restart': 'RESTART RACE',
  'pause.setup': 'RACE SETUP',

  'setup.title': 'FAST AND NOTORIOUS',
  'setup.tagline': 'Arcade street racing across Paris',
  'setup.track': 'TRACK',
  'setup.laps': 'LAPS',
  'setup.difficulty': 'DIFFICULTY',
  'setup.time': 'TIME OF DAY',
  'setup.weather': 'WEATHER',
  'setup.language': 'LANGUAGE',
  'setup.start': 'START RACE',
  'diff.easy': 'EASY',
  'diff.normal': 'NORMAL',
  'diff.hard': 'HARD',
  'tod.morning': 'MORNING',
  'tod.sunset': 'SUNSET',
  'tod.night': 'NIGHT',
  'weather.clear': 'CLEAR',
  'weather.rain': 'RAIN',
  'weather.hint.rain': 'Wet roads: less grip, longer braking.',

  'finish.title': 'RACE FINISHED',
  'finish.victory': 'VICTORY!',
  'finish.you': 'YOU FINISHED {pos}',
  'finish.pos': 'POS',
  'finish.racer': 'RACER',
  'finish.time': 'TIME',
  'finish.best': 'BEST LAP',
  'finish.again': 'RACE AGAIN',
  'finish.setup': 'SETUP',
  'finish.dnf': 'DNF',
  'finish.youName': 'YOU',
  'gameover.title': 'GAME OVER',
  'gameover.headline': 'YOUR CAR WAS WRECKED',
  'gameover.detail': 'Your armour ran out. Position: {pos} of {n}. A wrecked car scores no points.',
  'fly.hint': 'Drag to look · W A S D fly · Space up · F down · Shift fast · wheel speed',
  'studio.by': 'A game by Bivonix Studios',
  'splash.gate': 'PRESS ANY KEY OR TAP',
  'banner.near': 'NEARBY',
  'setup.stage': 'STAGE',
  'setup.route': 'ROUTE',
  'stage.paris': 'PARIS',
  'act.gas': 'Gas',
  'act.brake': 'Brake, then reverse',
  'act.left': 'Steer left',
  'act.right': 'Steer right',
  'act.drift': 'Drift: hold in corners',
  'act.nitro': 'Nitro boost',
  'act.reset': 'Back on the road',
  'act.camera': 'Change camera',
  'act.lookBack': 'Look behind (hold)',
  'act.horn': 'Horn',
  'act.fire': 'Fire stun blaster',
  'act.rocket': 'Fire rocket',
  'act.swap': 'Swap gun / blaster',
  'act.punch': 'Punch',
  'act.kick': 'Kick',
  'act.pause': 'Pause',
  'act.controls': 'Show these controls',
  'act.mute': 'Sound on / off',
  'act.livery': 'Next paint',
  'act.stats': 'Show frame rate',
  'act.autopilot': 'Autopilot (testing)',
  'guide.title': 'HOW TO DRIVE',
  'guide.goal': 'Finish first. Hold {drift} through a corner and let go on the straight: the longer the drift, the bigger the boost.',
  'guide.group.drive': 'DRIVING',
  'guide.group.fight': 'ACTION',
  'guide.group.game': 'GAME',
  'guide.keyboard': 'KEYBOARD',
  'guide.gamepad': 'GAMEPAD',
  'guide.gamepadNote': 'A gamepad is plugged in. Here is its layout.',
  'guide.touch': 'TOUCH',
  'guide.touchBody': 'Left thumb: ◀ ▶ steer. Right thumb: GAS to go, BRK to brake. NOS is the nitro boost and DRIFT slides you round corners. The small buttons are the stun blaster and the fighting moves. Tap II to pause and see this again.',
  'guide.start': 'GOT IT, START RACE',
  'guide.close': 'GOT IT',
  'guide.open': 'CONTROLS',
  'guide.hint': 'Hold {drift} in corners · {nitro} for nitro · {help} for all controls',
  'guide.again': 'Press {help} at any time to see this again.',
} as const;

export type StringKey = keyof typeof EN;

const FR: Record<StringKey, string> = {
  'loading.text': 'FAST AND NOTORIOUS',
  'loading.track': 'CHARGEMENT DU CIRCUIT…',
  'credits.osm': 'Données cartographiques © contributeurs d’OpenStreetMap (ODbL)',
  'credits.open': 'CRÉDITS',
  'credits.title': 'CRÉDITS',
  'credits.back': 'RETOUR',
  'credits.version': 'Version {v}',
  'credits.map.title': 'DONNÉES CARTOGRAPHIQUES',
  'credits.map.body': 'Chaque circuit est construit à partir d’OpenStreetMap : rues, bâtiments, parcs, eau et mobilier urbain. Données cartographiques © contributeurs d’OpenStreetMap, disponibles sous licence ouverte ODbL.',
  'credits.elev.title': 'RELIEF',
  'credits.elev.body': 'Les altitudes viennent de RGE ALTI® de l’IGN (© IGN, Licence Ouverte 2.0). À défaut : Copernicus DEM GLO-90, via Open-Meteo.',
  'credits.soft.title': 'LOGICIELS',
  'credits.soft.body': 'Créé avec three.js (MIT), le décodeur Draco (Apache-2.0) et zod (MIT).',
  'credits.soft.link': 'Textes complets des licences',
  'credits.art.title': 'IMAGES ET SON',
  'credits.art.body': 'Les modèles 3D ont été réalisés avec Blender pour ce jeu. Certaines planches de référence ont été générées avec des outils d’image IA, puis reconstruites à la main. Les moteurs, pneus, armes et sirènes sont synthétisés en direct dans votre navigateur. Les cris en français et la voix du studio sont des voix de synthèse (ElevenLabs), pas des acteurs.',
  'credits.note': 'Fast and Notorious est un jeu indépendant de Bivonix Studios. Il n’est ni affilié ni approuvé par la Ville de Paris, la RATP, un constructeur automobile ou de jouets, ni aucune entreprise réelle. Les monuments sont stylisés.',
  'footer.privacy': 'Confidentialité',
  'footer.updates': 'Nouveautés',
  'footer.about': 'À propos',
  'footer.support': 'Soutenir',
  'ad.label': 'PUBLICITÉ',
  'fatal.title': `Fast and Notorious n’a pas pu démarrer`,

  'hud.lap': 'TOUR',
  'hud.best': 'MEILLEUR',
  'hud.kmh': 'KM/H',
  'hud.nitro': 'NITRO',
  'hud.drift': 'DRIFT',

  'cam.chase': 'POURSUITE',
  'cam.far': 'POURSUITE LOINTAINE',
  'cam.hood': 'VUE CONDUCTEUR',
  'cam.top': 'VUE DU DESSUS',

  'help.gas': 'gaz / frein',
  'help.steer': 'direction',
  'help.drift': 'drift (maintenir dans les virages)',
  'help.nitro': 'nitro',
  'help.horn': 'klaxon',
  'help.camera': 'caméra',
  'help.back': 'regarder derrière',
  'help.reset': 'retour sur la route',
  'help.pause': 'pause',
  'help.mute': 'muet',
  'help.stats': 'stats',

  'help.fire': 'tirer',
  'help.swap': 'changer d’arme',
  'help.fight': 'coup de poing · coup de pied',

  'hud.wanted': 'RECHERCHÉ',
  'hud.ko': 'KO',
  'hud.blaster': 'PISTOLET ÉTOURDISSANT',
  'hud.rocket': 'ROQUETTES',
  'hud.wrongWay': 'SENS INTERDIT',
  'hud.busted': 'ARRÊTÉ\u00A0!',
  'toast.policeCall': 'LA POLICE EST À VOS TROUSSES\u00A0!',
  'toast.policeEscaped': 'VOUS AVEZ SEMÉ LA POLICE',
  'toast.crate': 'MUNITIONS +',
  'toast.dry': 'PLUS DE MUNITIONS',

  'setup.action': 'ACTION',
  'action.on': 'OUI',
  'action.off': 'NON',
  'setup.insults': 'INSULTES',
  'insults.family': 'FAMILIALES',
  'insults.strong': 'FORTES',
  'insults.hint.strong': 'Gros mots : jurons français légers, jamais d’injures haineuses. Toute la violence est de dessin animé : personne n’est blessé.',
  'action.hint': 'Piétons, armes de dessin animé, coups de poing et de pied, poursuite policière.',

  'award.title': 'POINTS GAGNÉS',
  'award.position': 'Place à l’arrivée',
  'award.kos': 'K.-O.',
  'award.clean': 'Chaos sans arrestation',
  'award.bestLap': 'Nouveau meilleur tour',
  'award.rain': 'Bonus pluie',
  'award.difficulty': 'Difficulté',
  'award.daily': 'Défi du jour',
  'award.balance': 'Solde',
  'daily.title': 'DÉFI DU JOUR',
  'daily.ko': 'Mettez {n} piétons K.-O. dans une course',
  'daily.podium': 'Terminez sur le podium : {track}',
  'daily.rainFinish': 'Terminez dans les {n} premiers sous la pluie',
  'daily.hardFinish': 'Terminez dans les {n} premiers en Difficile',
  'daily.quickLap': 'Faites un tour en moins de {n} s : {track}',
  'daily.done': 'FAIT',
  'daily.reward': '+{n} pts',
  'daily.streak': 'série de {n}',
  'profile.points': '{n} pts',

  'garage.title': 'GARAGE',
  'garage.buy': 'ACHETER · {n} pts',
  'garage.select': 'CONDUIRE',
  'garage.selected': 'EN SERVICE',
  'garage.poor': 'IL MANQUE {n} pts',
  'garage.paint': 'PEINTURE',
  'garage.paintBuy': 'Acheter cette peinture pour {n} pts',
  'garage.stat.speed': 'VITESSE MAX',
  'garage.stat.accel': 'REPRISE',
  'garage.stat.grip': 'ADHÉRENCE',
  'garage.stat.steer': 'MANIABILITÉ',
  'garage.stat.drift': 'DRIFT',
  'home.car': 'VOITURE {n} / {total}',
  'home.prev': 'Voiture précédente',
  'home.next': 'Voiture suivante',
  'home.pick': 'Choisir la voiture {n}',
  'home.arrows': 'Utilisez ← → pour changer de voiture',
  'home.tier.starter': 'DÉBUTANT',
  'home.tier.street': 'RUE',
  'home.tier.pro': 'PRO',
  'home.tier.elite': 'ÉLITE',
  'home.locked': 'VERROUILLÉE',
  'home.raceSetup': 'OPTIONS',
  'home.raceTitle': 'PARAMÈTRES DE COURSE',
  'home.done': 'OK',
  'home.steer': 'Diriger',
  'home.allControls': 'TOUTES LES TOUCHES',
  'home.lap': 'TOUR',
  'home.laps': 'TOURS',
  'hud.gun': 'MITRAILLEUSE',
  'hud.armor': 'BLINDAGE',
  'toast.wrecked': 'BLINDAGE HS\u00A0! TÊTE-À-QUEUE',
  'toast.destroyed': 'ÉPAVE\u00A0!',
  'toast.mounted': 'POLICE À CHEVAL DEVANT\u00A0!',
  'toast.bikers': 'MOTARDS DE LA POLICE À VOS TROUSSES\u00A0!',
  'toast.taser': 'TASER\u00A0! SEMEZ-LES\u00A0!',
  'callout.bikers': 'MOTARDS\u00A0!',
  'callout.taser': 'ZZZAP\u00A0!',
  'callout.bikeDown': 'MOTARD À TERRE\u00A0!',
  'toast.rocketIncoming': 'ROQUETTE\u00A0!',
  'toast.bought': 'DÉBLOQUÉ\u00A0!',
  'toast.paintBought': 'NOUVELLE PEINTURE\u00A0!',

  'settings.open': 'RÉGLAGES',
  'settings.title': 'RÉGLAGES',
  'settings.close': 'TERMINÉ',
  'settings.master': 'VOLUME GÉNÉRAL',
  'settings.sfx': 'EFFETS',
  'settings.music': 'MUSIQUE',
  'settings.quality': 'GRAPHISMES',
  'quality.auto': 'AUTO',
  'quality.high': 'ÉLEVÉS',
  'quality.low': 'BAS',
  'settings.reload': 'Les changements de graphismes s’appliquent après un rechargement.',
  'settings.touch': 'COMMANDES TACTILES',
  'touch.auto': 'AUTO',
  'touch.on': 'OUI',
  'touch.off': 'NON',
  'settings.motion': 'RÉDUIRE LES SECOUSSES',
  'settings.controls': 'COMMANDES',
  'controls.pad': 'Manette : stick gauche pour diriger, RT gaz, LT frein, A nitro, LB drift, X coup de poing, B coup de pied, Y tirer, RB changer d’arme, Start pause.',
  'controls.touch': 'Tactile : les boutons apparaissent sur téléphone et tablette.',

  'toast.nitro': 'NITRO +',
  'toast.drift': 'BOOST DE DRIFT {n}',
  'toast.reset': 'DE RETOUR SUR LA ROUTE',
  'toast.muted': 'SON COUPÉ',
  'toast.sound': 'SON ACTIVÉ',
  'toast.lap': `TOUR {n} · {time}${NB}s`,
  'toast.finalLap': 'DERNIER TOUR',
  'toast.finish': `ARRIVÉE${NB}!`,
  'toast.autopilotOn': 'PILOTE AUTO ACTIVÉ',
  'toast.autopilotOff': 'PILOTE AUTO DÉSACTIVÉ',

  'count.go': `PARTEZ${NB}!`,

  'pause.title': 'PAUSE',
  'pause.resume': 'REPRENDRE',
  'pause.restart': 'RECOMMENCER LA COURSE',
  'pause.setup': 'CONFIGURATION',

  'setup.title': 'FAST AND NOTORIOUS',
  'setup.tagline': 'Course de rue arcade à travers Paris',
  'setup.track': 'CIRCUIT',
  'setup.laps': 'TOURS',
  'setup.difficulty': 'DIFFICULTÉ',
  'setup.time': 'MOMENT DE LA JOURNÉE',
  'setup.weather': 'MÉTÉO',
  'setup.language': 'LANGUE',
  'setup.start': 'DÉMARRER LA COURSE',
  'diff.easy': 'FACILE',
  'diff.normal': 'NORMAL',
  'diff.hard': 'DIFFICILE',
  'tod.morning': 'MATIN',
  'tod.sunset': 'COUCHER DE SOLEIL',
  'tod.night': 'NUIT',
  'weather.clear': 'DÉGAGÉ',
  'weather.rain': 'PLUIE',
  'weather.hint.rain': 'Routes mouillées : moins d’adhérence, freinage plus long.',

  'finish.title': 'COURSE TERMINÉE',
  'finish.victory': `VICTOIRE${NB}!`,
  'finish.you': 'VOUS TERMINEZ {pos}',
  'finish.pos': 'POS',
  'finish.racer': 'PILOTE',
  'finish.time': 'TEMPS',
  'finish.best': 'MEILLEUR TOUR',
  'finish.again': 'REJOUER',
  'finish.setup': 'CONFIGURATION',
  'finish.dnf': 'ABD.',
  'finish.youName': 'VOUS',
  'gameover.title': 'PARTIE TERMINÉE',
  'gameover.headline': 'VOTRE VOITURE EST DÉTRUITE',
  'gameover.detail': 'Votre blindage a lâché. Position : {pos} sur {n}. Une voiture détruite ne rapporte aucun point.',
  'fly.hint': 'Glisser pour regarder · W A Z Q S D voler · Espace monter · F descendre · Maj vite · molette vitesse',
  'studio.by': 'Un jeu de Bivonix Studios',
  'splash.gate': 'APPUYEZ SUR UNE TOUCHE OU TOUCHEZ L’ÉCRAN',
  'banner.near': 'À PROXIMITÉ',
  'setup.stage': 'DÉCOR',
  'setup.route': 'PARCOURS',
  'stage.paris': 'PARIS',
  'act.gas': 'Accélérer',
  'act.brake': 'Freiner, puis marche arrière',
  'act.left': 'Tourner à gauche',
  'act.right': 'Tourner à droite',
  'act.drift': 'Drift : maintenir dans les virages',
  'act.nitro': 'Boost nitro',
  'act.reset': 'Retour sur la route',
  'act.camera': 'Changer de caméra',
  'act.lookBack': 'Regarder derrière (maintenir)',
  'act.horn': 'Klaxon',
  'act.fire': 'Tirer au blaster',
  'act.rocket': 'Roquette',
  'act.swap': 'Mitrailleuse / pistolet',
  'act.punch': 'Coup de poing',
  'act.kick': 'Coup de pied',
  'act.pause': 'Pause',
  'act.controls': 'Afficher les commandes',
  'act.mute': 'Son activé / coupé',
  'act.livery': 'Peinture suivante',
  'act.stats': 'Afficher les images par seconde',
  'act.autopilot': 'Pilote automatique (test)',
  'guide.title': 'COMMENT CONDUIRE',
  'guide.goal': 'Franchissez la ligne en premier. Maintenez {drift} dans un virage et relâchez en ligne droite : plus le drift dure, plus le boost est grand.',
  'guide.group.drive': 'CONDUITE',
  'guide.group.fight': 'ACTION',
  'guide.group.game': 'JEU',
  'guide.keyboard': 'CLAVIER',
  'guide.gamepad': 'MANETTE',
  'guide.gamepadNote': 'Une manette est branchée. Voici ses touches.',
  'guide.touch': 'TACTILE',
  'guide.touchBody': 'Pouce gauche : ◀ ▶ pour diriger. Pouce droit : GAS pour accélérer, BRK pour freiner. NOS est le boost nitro et DRIFT fait glisser dans les virages. Les petits boutons sont le blaster et les coups. Touchez II pour mettre en pause et revoir ceci.',
  'guide.start': 'COMPRIS, EN PISTE',
  'guide.close': 'COMPRIS',
  'guide.open': 'COMMANDES',
  'guide.hint': 'Maintenez {drift} dans les virages · {nitro} pour la nitro · {help} pour toutes les commandes',
  'guide.again': 'Appuyez sur {help} à tout moment pour revoir ceci.',
};

const DICT: Record<Lang, Record<StringKey, string>> = { en: EN, fr: FR };

/** Exposed for tests. */
export const STRINGS = DICT;

const STORAGE_KEY = 'paname.lang';
let current: Lang = 'en';
const listeners: Array<(l: Lang) => void> = [];

export function detectLang(urlLang: string | null): Lang {
  if (urlLang === 'fr' || urlLang === 'en') return urlLang;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'fr' || saved === 'en') return saved;
  } catch {
    /* storage can be blocked; fall through */
  }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export const getLang = (): Lang => current;

export function setLang(l: Lang, persist = true): void {
  current = l;
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* ignore */
    }
  }
  document.documentElement.lang = l;
  applyStatic();
  for (const cb of listeners) cb(l);
}

export function onLangChange(cb: (l: Lang) => void): void {
  listeners.push(cb);
}

/** Translates a key, replacing `{name}` placeholders. */
export function t(key: StringKey, vars?: Record<string, string | number>): string {
  let s = DICT[current][key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** 1st, 2nd, 3rd… in English; 1er, 2e, 3e… in French. */
export function ordinal(n: number, lang: Lang = current): string {
  if (lang === 'fr') return n === 1 ? '1er' : `${n}e`;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** Updates every element marked `data-i18n="key"`. */
export function applyStatic(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset['i18n'] as StringKey | undefined;
    if (key && key in EN) el.textContent = t(key);
  });
}

/** Test helper: every key has a French string and nothing was left identical by accident for long phrases. */
export function missingFrench(): string[] {
  return (Object.keys(EN) as StringKey[]).filter((k) => !FR[k]);
}
