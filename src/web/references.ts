/** External publisher resources, kept separate from the original simulation rules. */

export const STUDY_REFERENCES = [
  {
    id: 'base',
    name: 'CATAN base game',
    description: 'Core play and the edition-specific official rulebook.',
    url: 'https://www.catan.com/catan',
  },
  {
    id: 'seafarers',
    name: 'Seafarers',
    description: 'Maritime expansion, island scenarios and navigation.',
    url: 'https://www.catan.com/seafarers',
  },
  {
    id: 'cities-knights',
    name: 'Cities & Knights',
    description: 'Development, defensive coordination and an expanded tactical layer.',
    url: 'https://www.catan.com/cities-knights',
  },
  {
    id: 'traders-barbarians',
    name: 'Traders & Barbarians',
    description: 'Alternative scenarios, economic variants and modular challenges.',
    url: 'https://www.catan.com/traders-barbarians',
  },
  {
    id: 'explorers-pirates',
    name: 'Explorers & Pirates',
    description: 'Exploration and mission-oriented maritime scenarios.',
    url: 'https://www.catan.com/explorers-pirates',
  },
  {
    id: 'treasures',
    name: 'Treasures, Dragons & Adventurers',
    description: 'Additional scenarios for players using the specified expansions.',
    url: 'https://www.catan.com/treasures-dragons-adventurers',
  },
  {
    id: 'five-six',
    name: '5–6 player expansions',
    description: 'Edition-specific larger-group rules and compatible expansion extensions.',
    url: 'https://www.catan.com/explore-catan/catan-basegame-expansions/play-catan-5-6-players',
  },
] as const;

export const COMPATIBILITY_URL = 'https://www.catan.com/explore-catan/catan-core-family-games';
