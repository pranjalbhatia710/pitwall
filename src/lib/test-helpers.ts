import type { Txn } from "./types";

let n = 0;
export function txn(p: Partial<Txn> & { amount: number; date: string }): Txn {
  return {
    id: `t${n++}`,
    accountId: "a1",
    name: p.merchant ?? "Thing",
    merchant: null,
    category: "GENERAL_MERCHANDISE",
    categoryDetailed: null,
    categoryOverride: null,
    pending: false,
    region: null,
    city: null,
    channel: "in store",
    excluded: false,
    tripId: null,
    logoUrl: null,
    ...p,
  };
}
