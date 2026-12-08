export type BankDateOrder = "auto" | "dmy" | "mdy" | "ymd";

export interface BankFormatInput {
  name: string;
  sender: string;
  pattern: string;
  direction: "expense" | "income";
  currency?: string | null;
  defaultCategory?: string | null;
  dateOrder: BankDateOrder;
}

export interface BankFormatView extends BankFormatInput {
  id: string;
  currency: string | null;
  defaultCategory: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BankFormatPreset {
  id: string;
  bankEn: string;
  bankAr: string;
  labelEn: string;
  labelAr: string;
  sampleMessage: string;
  format: BankFormatInput;
}
