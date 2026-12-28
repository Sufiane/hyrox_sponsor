export interface StaffBibItem {
  raceEntryId: string;
  athleteId: string;
  athleteName: string;
  raceId: string;
  raceName: string;
  raceDate: string;
  division: string;
  bibNumber: string | null;
  documentKey: string;
  submittedAt: string;
}

export interface AwaitingBibResult {
  items: StaffBibItem[];
  pendingTotal: number;
}

export interface BibDocumentAccess {
  url: string;
  expiresAt: string;
  documentKey: string;
}
