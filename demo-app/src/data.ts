// Only made-up data. No real customers, people, contracts or passwords.
export const tenant = {
  company: 'Musterfirma GmbH',
  product: 'Wissensdatenbank',
  user: {initials: 'MM', name: 'Max Muster'},
  hosting: 'Lokal · Server in Deutschland',
  model: 'Offenes Sprachmodell',
};

export type SourceKind = 'mail' | 'contract' | 'manual' | 'sheet';

export const sources: ReadonlyArray<{kind: SourceKind; label: string; count: number; unit: string}> = [
  {kind: 'mail', label: 'E-Mails', count: 12480, unit: 'Nachrichten'},
  {kind: 'contract', label: 'Verträge', count: 316, unit: 'Dokumente'},
  {kind: 'manual', label: 'Handbücher', count: 87, unit: 'Dokumente'},
  {kind: 'sheet', label: 'Excel-Listen', count: 142, unit: 'Tabellen'},
];

export const recentDocs: ReadonlyArray<{kind: SourceKind; name: string; meta: string; date: string}> = [
  {kind: 'contract', name: 'Wartungsvertrag_Halle3_2024.pdf', meta: '12 Seiten', date: 'heute, 09:12'},
  {kind: 'manual', name: 'Bedienungsanleitung_Presse_P200.pdf', meta: '148 Seiten', date: 'gestern'},
  {kind: 'sheet', name: 'Ersatzteilliste_2025.xlsx', meta: '3 Tabellenblätter', date: 'gestern'},
  {kind: 'mail', name: 'Rückfrage Vertragslaufzeit', meta: 'Postfach Einkauf', date: '12.03.2025'},
];

export const question = 'Welche Kündigungsfrist hat der Wartungsvertrag Halle 3?';

export const suggestions = ['Wartungsintervall Presse P200', 'Ansprechpartner Ersatzteile', 'Garantie Förderband'];

export const answer = {
  headline: '3 Monate zum Quartalsende.',
  body: 'Die Kündigung muss schriftlich erfolgen. Beide Vertragsparteien können kündigen; eine Verlängerung erfolgt sonst automatisch um 12 Monate.',
};

export const citations: ReadonlyArray<{id: number; kind: SourceKind; doc: string; location: string; quote: string; mark: string}> = [
  {
    id: 1,
    kind: 'contract',
    doc: 'Wartungsvertrag_Halle3_2024.pdf',
    location: 'Seite 4 · § 7 Abs. 2',
    quote: 'Der Vertrag kann von beiden Parteien mit einer Frist von drei Monaten zum Ende eines Kalenderquartals schriftlich gekündigt werden.',
    mark: 'mit einer Frist von drei Monaten zum Ende eines Kalenderquartals',
  },
  {
    id: 2,
    kind: 'mail',
    doc: 'E-Mail „Rückfrage Vertragslaufzeit“',
    location: '12.03.2025 · Postfach Einkauf',
    quote: 'Wird nicht gekündigt, verlängert sich der Vertrag automatisch um weitere 12 Monate.',
    mark: 'verlängert sich der Vertrag automatisch um weitere 12 Monate',
  },
];

export const documentPreview = {
  title: 'Wartungsvertrag Halle 3',
  page: 'Seite 4 von 12',
  paragraphs: [
    {head: '§ 6 Leistungsumfang', text: 'Der Auftragnehmer führt die vereinbarten Wartungsarbeiten an den Anlagen in Halle 3 zweimal jährlich durch und dokumentiert diese im Wartungsprotokoll.'},
    {head: '§ 7 Laufzeit und Kündigung', text: '(1) Der Vertrag beginnt am 01.01.2024 und wird für eine Laufzeit von 12 Monaten geschlossen.'},
    {head: null, text: '(2) Der Vertrag kann von beiden Parteien mit einer Frist von drei Monaten zum Ende eines Kalenderquartals schriftlich gekündigt werden.', citation: 1},
    {head: null, text: '(3) Das Recht zur außerordentlichen Kündigung aus wichtigem Grund bleibt unberührt.'},
    {head: '§ 8 Vergütung', text: 'Die Vergütung richtet sich nach der Preisliste in Anlage 2 und wird quartalsweise im Voraus in Rechnung gestellt.'},
  ],
};
