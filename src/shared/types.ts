export type Site = 'Indeed' | 'LinkedIn' | 'Greenhouse' | 'Company site';

export interface Job {
  id: string;
  title: string;
  company: string;
  place: string;
  pay: string;
  site: Site;
  url: string;
  foundAt: number;
  postedAt: number | null;
  description: string;
  summary: string;
  why: string;
  fits: string[];
  gaps: string[];
  strong: boolean;
  origin: 'auto' | 'manual' | 'link';
  status: 'found' | 'inbox' | 'skipped' | 'approved';
}

export type FieldType =
  | 'text' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'checkboxes' | 'combobox' | 'file' | 'date' | 'number';

/** One field as it stands on the page. `key` is stable between two visits to the same form. */
export interface FormField {
  key: string;
  handle: string;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[];
  current: string;
  /** Text around the field; used to show agreements in full. */
  context: string;
}

export type AnswerSource = 'resume' | 'saved' | 'ai_written' | 'user' | 'site' | 'blank';
export type Sensitivity = 'none' | 'salary' | 'personal' | 'legal';

export interface Answer {
  key: string;
  step: number;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[];
  value: string;
  source: AnswerSource;
  sure: boolean;
  sensitivity: Sensitivity;
  /** Agreements are only ever set by the person, for this application, and are never saved. */
  agreement: boolean;
  text: string;
  suggestions: string[];
  /** True while the form cannot be finished without the person answering this. */
  open: boolean;
}

export type ApplicationState =
  | 'approved' | 'filling' | 'needs_answer' | 'ready' | 'submitting' | 'submitted'
  | 'interview' | 'closed' | 'skipped' | 'needs_human' | 'failed';

export type HumanReason = 'sign_in' | 'human_check' | 'stuck' | 'no_form';

export interface Application {
  id: string;
  job: Job;
  state: ApplicationState;
  answers: Answer[];
  resumeName: string;
  progress: { filled: number; total: number };
  queuedAt: number;
  updatedAt: number;
  startedAt: number | null;
  sentAt: number | null;
  nextStep: string;
  error: string;
  humanReason: HumanReason | null;
  /** The person had already clicked Submit when the site asked for them. */
  duringSubmit: boolean;
  /** Submit has been pressed on the site for this application. Written down before the press. */
  pressed: boolean;
  /** Which resume the person reviewed, by when it was added. */
  resumeAt: number;
  /** Submit was pressed on the site but no confirmation was seen. Never retried automatically. */
  maybeSent: boolean;
  formChanged: boolean;
  /** Resuming a form that was already counted towards today's limit. */
  resumed: boolean;
}

export interface SavedAnswer {
  id: string;
  group: 'basics' | 'work' | 'personal';
  question: string;
  value: string;
  alwaysAsk: boolean;
}

export interface Settings {
  setupDone: boolean;
  kind: string;
  place: string;
  lowestPay: string;
  want: string;
  dailyLimit: number;
  checksOn: boolean;
  sites: { indeed: boolean; linkedin: boolean; greenhouse: boolean };
  riskAccepted: boolean;
  /** The person said yes to sending error reports. */
  sendReports: boolean;
  greenhouseBoards: string[];
  coverLetterStyle: string;
}

/** What Claude found in the resume, shown to the person so they can put it right. */
export interface ResumeFacts { jobs: string[]; schools: string[]; skills: string[]; kind: string; place: string }

export interface Resume { name: string; path: string; text: string; addedAt: number; summary: string; facts: ResumeFacts | null;
  /** What the person added to or took out of the lists read from it. */
  corrections?: { added: string[]; removed: string[] };
}

/** Reading a resume, as it happens. `error` stays until the next try. */
export interface ResumeReading { startedAt: number | null; error: string }

/** Sites that need the person's own account to apply. */
export type AccountSite = 'linkedin' | 'indeed';
export interface AccountView { state: 'out' | 'waiting' | 'in'; error: string }

export interface AiStatus {
  /** missing: no Claude Code here. outdated: too old to use. broken: here, but it does not start or answer. */
  state: 'ready' | 'sign_in' | 'signing_in' | 'missing' | 'installing' | 'outdated' | 'broken' | 'limit' | 'checking';
  detail: string;
  checkedAt: number | null;
}

export interface SiteNotice { site: Site; text: string; open: AccountSite | null }

export interface JobsView {
  jobs: Job[];
  checking: boolean;
  searching: boolean;
  searched: boolean;
  lastQuery: string;
  lastCheckAt: number | null;
  lastCheckFound: number;
  nextCheckAt: number | null;
  /** The hours of the day when automatic checks run. */
  checkHours: number[];
  notices: SiteNotice[];
  accounts: Record<AccountSite, AccountView>;
  error: string;
}

export interface LiveView {
  applicationId: string | null;
  url: string;
  mode: 'idle' | 'run' | 'paused' | 'you';
  opened: boolean;
  resumeAdded: boolean;
  startedToday: number;
  nextStartAt: number | null;
}

/** Phones the person connected, and the code on the screen while they connect one. */
export interface PhonesView {
  /** Whether this build can connect phones at all. */
  possible: boolean;
  /** `picture` is the code to scan as an SVG path, `size` squares wide. */
  connecting: { link: string; picture: string; size: number; until: number; ready: boolean } | null;
  phones: { id: string; name: string; addedAt: number; seenAt: number | null; here: boolean; notifies: boolean }[];
}

export interface AppView {
  settings: Settings;
  ai: AiStatus;
  chromeFound: boolean;
  /** A newer version that is downloaded and waiting for a restart. */
  update: string | null;
  /** Whether this build can send error reports, so whether to ask. */
  canReport: boolean;
  resume: Omit<Resume, 'text' | 'path'> | null;
  reading: ResumeReading;
  savedAnswers: SavedAnswer[];
  jobs: JobsView;
  applications: Application[];
  live: LiveView;
  phones: PhonesView;
}
