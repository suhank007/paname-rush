import type { ShoutCategory } from '@paname/shared';

/**
 * What pedestrians, police and rivals shout. The shouts are always French (it is a Paris game); the English line is
 * shown underneath when the interface is in English. `family` lines are the default; `strong` lines are opt-in French
 * swearing (merde, putain, connard, crétin...). No slurs, nothing about anyone's origin, religion, body or identity, and
 * no threats: every line is the kind of thing a grumpy Parisian actually yells at a bad driver.
 * Each category has exactly SHOUT_LINES (6) entries; the sim picks the index.
 */
interface Lines {
  fr: readonly string[];
  en: readonly string[];
}

export interface ShoutSet {
  family: Lines;
  strong: Lines;
}

export const SHOUTS: Record<ShoutCategory, ShoutSet> = {
  bystander: {
    family: {
      fr: ['Aïe ! Mais ça va pas la tête ?!', 'Non mais oh ! Doucement !', 'Au secours ! Un fou du volant !', 'Mon Dieu, mes lunettes !', 'Quel malotru !', 'Je vais appeler la police !'],
      en: ['Ouch! Are you out of your mind?!', 'Hey! Easy there!', 'Help! A maniac at the wheel!', 'Oh my, my glasses!', 'What a boor!', "I'm calling the police!"],
    },
    strong: {
      fr: ['Putain, t’es malade, toi !', 'Connard ! Regarde où tu vas !', 'Bordel de merde !', 'T’as perdu la tête, espèce de crétin ?!', 'Mais fous le camp d’ici !', 'Quel abruti, ce chauffeur !'],
      en: ["Damn, you're sick in the head!", 'Jerk! Watch where you go!', 'Bloody hell!', 'Lost your mind, you idiot?!', 'Get out of here!', 'What a moron of a driver!'],
    },
  },
  near: {
    family: {
      fr: ['Doucement, bon sang !', 'Ce n’est pas une piste de course !', 'Vous êtes fou !', 'Attention aux piétons !', 'Ralentissez un peu !', 'Quel chauffard !'],
      en: ['Slow down, for heaven’s sake!', 'This is not a racetrack!', 'You’re mad!', 'Mind the pedestrians!', 'Slow down a bit!', 'What a reckless driver!'],
    },
    strong: {
      fr: ['Putain, ralentis !', 'Tu veux me tuer, connard ?!', 'Dégage de la route, crétin !', 'Merde, tu conduis comme un pied !', 'Va te faire voir !', 'Ferme-la et conduis !'],
      en: ['Damn, slow down!', 'Trying to kill me, jerk?!', 'Get off the road, idiot!', 'Hell, you drive like a clown!', 'Get lost!', 'Shut up and drive!'],
    },
  },
  police: {
    family: {
      fr: ['Police ! Arrêtez-vous immédiatement !', 'Rangez-vous sur le côté !', 'Vous êtes en état d’arrestation !', 'Stop ! Contrôle de police !', 'Coupez le moteur !', 'Vous ne m’échapperez pas !'],
      en: ['Police! Stop immediately!', 'Pull over!', 'You are under arrest!', 'Stop! Police check!', 'Cut the engine!', 'You won’t get away from me!'],
    },
    strong: {
      fr: ['Arrête-toi, petit con !', 'Range-toi, abruti !', 'Putain, arrête-toi !', 'Stop, bordel !', 'Coupe le moteur, crétin !', 'Tu ne m’échapperas pas, connard !'],
      en: ['Stop, you little jerk!', 'Pull over, idiot!', 'Damn it, stop!', 'Stop, for crying out loud!', 'Cut the engine, fool!', "You won't escape me, jerk!"],
    },
  },
  rival: {
    family: {
      fr: ['Hé ! C’est pas du jeu !', 'T’es dingue ou quoi ?!', 'Je t’ai vu, tricheur !', 'Espèce de brigand !', 'On se retrouve à l’arrivée !', 'Mes roues !'],
      en: ["Hey! That's not fair!", 'Are you crazy?!', 'I saw that, cheater!', 'You rascal!', "See you at the finish!", 'My wheels!'],
    },
    strong: {
      fr: ['Putain, mais t’es con !', 'Connard, je te le rendrai !', 'Merde, mes roues !', 'Espèce de crétin !', 'Bordel, tu m’as eu !', 'T’es qu’un tricheur de merde !'],
      en: ['Damn, you’re an idiot!', "Jerk, I'll pay you back!", 'Crap, my wheels!', 'You fool!', 'Hell, you got me!', "You're a rotten cheater!"],
    },
  },
  busted: {
    family: {
      fr: ['Haut les mains !', 'Je vous tiens !', 'Vous avez le droit de rouler en silence !', 'Pris la main dans le sac !', 'Cette fois, c’est fini !', 'Contravention maximale !'],
      en: ['Hands up!', 'Got you!', 'You have the right to drive in silence!', 'Caught red-handed!', 'This time it’s over!', 'Maximum fine!'],
    },
    strong: {
      fr: ['Tu fais moins le malin, hein, abruti ?', 'Je t’ai eu, petit con !', 'Fini de rigoler, crétin !', 'Pris, bordel !', 'Cette fois, tu n’y coupes pas, connard !', 'Contravention maximale, merde !'],
      en: ["Not so smart now, idiot?", 'Got you, you little jerk!', 'No more laughing, fool!', 'Caught, damn it!', "This time you're not getting out of it, jerk!", 'Maximum fine, damn it!'],
    },
  },
  wrongWay: {
    family: {
      fr: ['Mais c’est à contresens, malheureux !', 'Sens interdit ! Vous êtes fou ?!', 'Demi-tour, vite !', 'Vous allez dans le mauvais sens !', 'Klaxon ! Klaxon !', 'Attention, ça vient en face !'],
      en: ["You're going the wrong way, you fool!", 'No entry! Are you mad?!', 'Turn around, quick!', "You're going the wrong way!", 'Horn! Horn!', 'Look out, they’re coming head-on!'],
    },
    strong: {
      fr: ['Putain, mais tu roules à l’envers !', 'T’es complètement con, c’est le sens inverse !', 'Demi-tour, crétin !', 'Merde, ça arrive en face !', 'Bordel, t’as vu les panneaux ?!', 'Mais t’es aveugle, connard ?!'],
      en: ["Damn, you're driving backwards!", "You're completely daft, it's the other way!", 'Turn around, idiot!', "Crap, they're coming head-on!", 'Hell, did you see the signs?!', "Are you blind, jerk?!"],
    },
  },
};

export interface ShoutText {
  fr: string;
  en: string;
}

export function shoutText(cat: ShoutCategory, line: number, strong: boolean): ShoutText {
  const set = strong ? SHOUTS[cat].strong : SHOUTS[cat].family;
  const i = ((line % set.fr.length) + set.fr.length) % set.fr.length;
  return { fr: set.fr[i]!, en: set.en[i]! };
}
