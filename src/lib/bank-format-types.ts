export type BankDateOrder = "auto" | "dmy" | "mdy" | "ymd";

export interface BankFormatInput {
  name: string;
  sender: string;
  pattern: string;
  direction: "expense" | "income";
  currency?: string | null;
  dateOrder: BankDateOrder;
}

export interface BankFormatView extends BankFormatInput {
  id: string;
  currency: string | null;
  createdAt: string;
  updatedAt: string;
}
