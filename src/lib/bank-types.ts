export type BankDirection = "expense" | "income";
export type BankAlertStatus = "pending" | "approved" | "denied" | "reversed";

export interface BankAlertCandidate {
  direction: BankDirection | null;
  amount: number | null;
  currency: string | null;
  postedOn: string | null;
  description: string | null;
  reference?: string | null;
}

export interface BankAlertView extends BankAlertCandidate {
  id: string;
  status: BankAlertStatus;
  source: "manual" | "device";
  reference: string | null;
  sender: string | null;
  createdAt: string;
  receivedAt: string | null;
  decidedAt: string | null;
  transactionId: string | null;
  possibleDuplicate: boolean;
}

export interface BankReview {
  direction: BankDirection;
  amount: number;
  currency: string;
  postedOn: string;
  description: string;
  category?: string;
  confirmedSettlement?: boolean;
  commitment?: {
    kind: "installment" | "recurring" | "gameya";
    id: string;
    dueDate: string;
  };
}

export interface BankDelivery {
  source: "manual" | "device";
  sender?: string | null;
  eventKey?: string;
  receivedAt?: string;
  contentSignature?: string;
}

export interface BankIntake extends BankDelivery {
  candidate: BankAlertCandidate;
  legacyCandidate?: BankAlertCandidate;
}

export interface BankQueueQuery {
  cursor?: string;
  search?: string;
  limit?: number;
}
