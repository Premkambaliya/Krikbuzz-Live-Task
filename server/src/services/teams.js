export const TEAMS = [
  {
    name: 'India Legends',
    shortName: 'IND',
    color: '#2563eb',
    venue: 'Wankhede Stadium, Mumbai',
    players: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
  },
  {
    name: 'Australia Strikers',
    shortName: 'AUS',
    color: '#eab308',
    venue: 'Melbourne Cricket Ground, Melbourne',
    players: [
      'Travis Head',
      'Mitchell Marsh',
      'Steve Smith',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Josh Inglis',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
  },
  {
    name: 'England Lions',
    shortName: 'ENG',
    color: '#dc2626',
    venue: "Lord's Cricket Ground, London",
    players: [
      'Phil Salt',
      'Jos Buttler',
      'Will Jacks',
      'Harry Brook',
      'Jonny Bairstow',
      'Liam Livingstone',
      'Moeen Ali',
      'Sam Curran',
      'Jofra Archer',
      'Adil Rashid',
      'Mark Wood',
    ],
  },
  {
    name: 'South Africa Proteas',
    shortName: 'SA',
    color: '#16a34a',
    venue: 'Newlands Cricket Ground, Cape Town',
    players: [
      'Quinton de Kock',
      'Reeza Hendricks',
      'Aiden Markram',
      'Heinrich Klaasen',
      'David Miller',
      'Tristan Stubbs',
      'Marco Jansen',
      'Keshav Maharaj',
      'Kagiso Rabada',
      'Anrich Nortje',
      'Tabraiz Shamsi',
    ],
  },
  {
    name: 'New Zealand BlackCaps',
    shortName: 'NZ',
    color: '#64748b',
    venue: 'Eden Park, Auckland',
    players: [
      'Finn Allen',
      'Devon Conway',
      'Kane Williamson',
      'Daryl Mitchell',
      'Glenn Phillips',
      'Mark Chapman',
      'Mitchell Santner',
      'Ish Sodhi',
      'Matt Henry',
      'Lockie Ferguson',
      'Trent Boult',
    ],
  },
  {
    name: 'Pakistan Shaheens',
    shortName: 'PAK',
    color: '#059669',
    venue: 'Gaddafi Stadium, Lahore',
    players: [
      'Saim Ayub',
      'Mohammad Rizwan',
      'Babar Azam',
      'Fakhar Zaman',
      'Iftikhar Ahmed',
      'Shadab Khan',
      'Imad Wasim',
      'Shaheen Afridi',
      'Naseem Shah',
      'Haris Rauf',
      'Abrar Ahmed',
    ],
  },
  {
    name: 'Sri Lanka Royals',
    shortName: 'SL',
    color: '#1d4ed8',
    venue: 'R. Premadasa Stadium, Colombo',
    players: [
      'Pathum Nissanka',
      'Kusal Mendis',
      'Charith Asalanka',
      'Sadeera Samarawickrama',
      'Angelo Mathews',
      'Dasun Shanaka',
      'Wanindu Hasaranga',
      'Maheesh Theekshana',
      'Dushmantha Chameera',
      'Matheesha Pathirana',
      'Dilshan Madushanka',
    ],
  },
  {
    name: 'West Indies Titans',
    shortName: 'WI',
    color: '#9333ea',
    venue: 'Kensington Oval, Barbados',
    players: [
      'Brandon King',
      'Johnson Charles',
      'Nicholas Pooran',
      'Shai Hope',
      'Rovman Powell',
      'Andre Russell',
      'Sherfane Rutherford',
      'Romario Shepherd',
      'Akeal Hosein',
      'Alzarri Joseph',
      'Gudakesh Motie',
    ],
  },
];

/**
 * Generates a fixed single round-robin schedule for all N teams using the circle method.
 * For 8 teams: 7 rounds * 4 matches = 28 unique fixtures, with no team ever facing itself.
 */
function buildRoundRobinSchedule(teams) {
  if (teams.length < 2) {
    throw new Error('At least 2 teams are required to build a schedule');
  }

  const list = [...teams];
  const n = list.length;
  const fixed = list[0];
  const rotating = list.slice(1);
  const fixtures = [];

  for (let round = 0; round < n - 1; round += 1) {
    const roundOrder = [fixed, ...rotating];
    for (let i = 0; i < n / 2; i += 1) {
      const home = roundOrder[i];
      const away = roundOrder[n - 1 - i];
      if (!home || !away || home.shortName === away.shortName) {
        throw new Error('Invalid fixture: a team cannot play against itself');
      }
      // Match #1 starts as IND vs AUS
      const orderedHome = round === 0 && i === 0 ? fixed : round % 2 === 0 ? home : away;
      const orderedAway = round === 0 && i === 0 ? away : round % 2 === 0 ? away : home;

      fixtures.push({
        fixtureNumber: fixtures.length + 1,
        round: round + 1,
        home: orderedHome,
        away: orderedAway,
        title: `${orderedHome.name} vs ${orderedAway.name}`,
        venue: orderedHome.venue,
      });
    }
    rotating.unshift(rotating.pop());
  }

  return fixtures;
}

export const TOURNAMENT_SCHEDULE = buildRoundRobinSchedule(TEAMS);

export function getFixtureForEdition(edition = 1) {
  const safeEdition = Math.max(1, Number(edition || 1));
  const idx = (safeEdition - 1) % TOURNAMENT_SCHEDULE.length;
  const fixture = TOURNAMENT_SCHEDULE[idx];
  return {
    ...fixture,
    fixtureIndex: idx,
    totalFixtures: TOURNAMENT_SCHEDULE.length,
  };
}
