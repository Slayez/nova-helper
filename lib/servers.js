/* Профили проектов/серверов. Один источник правды для main, парсера и UI. */

const SERVERS = {
  'nova-sa': {
    id: 'nova-sa',
    project: 'Nova RP',
    name: 'Horizon',
    label: 'Nova RP · Horizon',
    short: 'Horizon',
    dataDir: 'data',
    bundlePath: 'bundle.json',
    rawPrefix: '',
    icon: 'assets/project-icons/icon-nova-horizon.svg',
    iconWide: 'assets/project-icons/nova-brand.svg',
    starKind: 'ban',
    termMode: 'sa',
    termYearMin: 30,
    termMonthMin: 3,
    currency: '$',
    wiki: 'https://wiki.nova-rp.com',
    welcomeTitle: 'Поиск по законам Horizon',
    searchPlaceholder: 'Поиск по законодательству Horizon — обыск, статья 6.2, задержание…',
    lawsLabel: 'Законы Horizon',
    rulesLabel: 'Правила проекта Nova RP',
  },
  'nova-mirage': {
    id: 'nova-mirage',
    project: 'Nova RP',
    name: 'Mirage',
    label: 'Nova RP · Mirage',
    short: 'Mirage',
    dataDir: 'data/nova-mirage',
    bundlePath: 'nova-mirage/bundle.json',
    rawPrefix: 'nova-mirage/',
    icon: 'assets/project-icons/icon-nova-mirage.svg',
    iconWide: '',
    starKind: 'wanted',
    termMode: 'explicit',
    termYearMin: 0,
    termMonthMin: 0,
    currency: '$',
    wiki: 'https://wiki.nova-rp.com',
    welcomeTitle: 'Поиск по законам Mirage',
    searchPlaceholder: 'Поиск по законодательству Mirage — обыск, статья 6.2, задержание…',
    lawsLabel: 'Законы Mirage',
    rulesLabel: 'Правила проекта Nova RP',
  },
  'nova-newera': {
    id: 'nova-newera',
    project: 'Nova RP',
    name: 'New Era',
    label: 'Nova RP · New Era',
    short: 'New Era',
    dataDir: 'data/nova-newera',
    bundlePath: 'nova-newera/bundle.json',
    rawPrefix: 'nova-newera/',
    icon: 'assets/project-icons/icon-nova-newera.svg',
    iconWide: '',
    starKind: 'wanted',
    termMode: 'explicit',
    termYearMin: 0,
    termMonthMin: 0,
    currency: '$',
    wiki: 'https://wiki.nova-rp.com',
    welcomeTitle: 'Поиск по законам New Era',
    searchPlaceholder: 'Поиск по законодательству New Era — обыск, статья 6.2, задержание…',
    lawsLabel: 'Законы New Era',
    rulesLabel: 'Правила проекта Nova RP',
  },
  rmrp: {
    id: 'rmrp',
    project: 'RMRP',
    name: 'RMRP',
    label: 'RMRP',
    short: 'RMRP',
    dataDir: 'data/rmrp',
    bundlePath: 'rmrp/bundle.json',
    rawPrefix: 'rmrp/',
    icon: 'assets/project-icons/rmrp-favicon.png',
    iconWide: '',
    starKind: 'sprp',
    termMode: 'rmrp',
    termYearMin: 0,
    termMonthMin: 0,
    currency: '₽',
    wiki: '',
    welcomeTitle: 'Поиск по законодательству RMRP',
    searchPlaceholder: 'Поиск по законам и правилам RMRP — статья 38, обыск, задержание…',
    lawsLabel: 'Законы RMRP',
    rulesLabel: 'Правила RMRP',
  },
};

const SERVER_ORDER = ['nova-sa', 'nova-mirage', 'nova-newera', 'rmrp'];

function getServer(id) {
  return SERVERS[id] || SERVERS['nova-sa'];
}

function normalizeServerId(id) {
  return SERVERS[id] ? id : 'nova-sa';
}

function publicServers() {
  return SERVER_ORDER.map((id) => {
    const s = SERVERS[id];
    return {
      id: s.id,
      project: s.project,
      name: s.name,
      label: s.label,
      short: s.short,
      icon: s.icon,
      wiki: s.wiki,
      starKind: s.starKind,
      currency: s.currency,
    };
  });
}

module.exports = { SERVERS, SERVER_ORDER, getServer, normalizeServerId, publicServers };
