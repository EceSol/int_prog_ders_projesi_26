import type { CriterionView } from './selection';

type Status = 'draft' | 'submitted';
type Game = { gameId: string; title: string; teamName: string };
type Results = { announced: boolean; announcesAt: string | null };
type VotingWindow = {
  startsAt: string | null;
  endsAt: string | null;
  state: 'unset' | 'not_open' | 'open' | 'closed';
};

export interface JuryOverview {
  criteriaSet: { version: number } | null;
  results: Results;
  counts: { assigned: number; submitted: number; notReady: number };
  games: (Game & {
    versionNumber: number;
    assigned: number;
    submitted: number;
    rank: number | null;
    score: number | null;
    tied: boolean;
  })[];
  jurors: { id: string; name: string; assigned: number; submitted: number }[];
  evaluations: {
    id: string;
    gameId: string;
    jurorId: string;
    jurorName: string;
    status: Status;
    hasFeedback: boolean;
  }[];
}
export interface MyEvaluation {
  id: string;
  status: Status;
  current: boolean;
  criteriaVersion: number;
  submittedAt: string | null;
  game: { title: string; teamName: string };
}
export interface EvaluationDetail extends MyEvaluation {
  criteria: CriterionView[];
  scores: Record<string, number>;
  feedback: string;
  announced: boolean;
  game: MyEvaluation['game'] & {
    description: string;
    instructions: string;
    sourceUrl: string | null;
    videoUrl: string | null;
    slug: string;
    published: boolean;
  };
  version: { number: number; notes: string; downloadUrl: string | null; isPlayableInBrowser: boolean };
}
type Category = { name: string; description: string; kind: 'jury' | 'public' };
type Winner = { title: string; teamName: string; rank: number; note: string };
export interface AwardCategory extends Category {
  id: string;
  position: number;
  missing: number;
  locked: boolean;
  candidates: (Game & { rank: number | null; score?: number | null; votes?: number; tied: boolean })[];
  winners: (Winner & { gameId: string })[];
}
export interface AwardsOverview {
  results: Results;
  voting: VotingWindow;
  categories: AwardCategory[];
}
export interface PublicAwards extends Results {
  categories: (Category & { winners: (Winner & { slug: string })[] })[];
}
export interface Ballot {
  window: VotingWindow;
  categories: { id: string; name: string; description: string; myVote: string | null }[];
  games: { id: string; title: string; teamName: string; own: boolean }[];
}
export const votingLabels = {
  unset: 'Oylama takvimi belirlenmedi',
  not_open: 'Oylama henüz başlamadı',
  open: 'Oylama açık',
  closed: 'Oylama sona erdi',
};
