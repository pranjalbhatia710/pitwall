import { describe, expect, it } from "vitest";
import { txn } from "../test-helpers";
import { countsAsSpending, effectiveCategory, markInternalTransfers, markRefunds, spend } from "../money";
import { detectSubscriptions, merchantKey, upcomingRenewals } from "./subscriptions";
import { budgetStatuses, monthToDate } from "./spending";
import { detectTrips, tripSummary } from "./trips";
import { balances, buildDigest } from "./digest";
import { addDays, addMonths } from "../dates";
import { buildReport, periodRange } from "./report";

describe("spending rules", () => {
  it("ignores card payments, own transfers and paychecks but counts refunds", () => {
    const list = [
      txn({ amount: 50, date: "2026-11-01", category: "FOOD_AND_DRINK" }),
      txn({ amount: -10, date: "2026-11-02", category: "FOOD_AND_DRINK" }), // refund
      txn({ amount: 300, date: "2026-11-03", category: "LOAN_PAYMENTS", name: "BANK CREDIT CRD AUTOPAY" }),
      txn({ amount: -900, date: "2026-11-04", category: "INCOME", name: "ACME CORP PAYROLL" }),
      txn({ amount: 200, date: "2026-11-05", category: "TRANSFER_OUT", name: "Online Transfer to SAV" }),
    ];
    expect(spend(list)).toBe(40);
  });

  it("treats Venmo/Zelle with friends as spending, and being paid back as an offset", () => {
    const paid = txn({ amount: 17, date: "2026-11-24", category: "TRANSFER_OUT", name: "Zelle payment to ALEX SAMPLE" });
    const back = txn({ amount: -60, date: "2026-11-23", category: "TRANSFER_IN", name: "Zelle payment from ALEX SAMPLE" });
    const cashout = txn({ amount: -100, date: "2026-11-23", category: "TRANSFER_IN", name: "VENMO CASHOUT" });
    expect(effectiveCategory(paid)).toBe("P2P");
    expect(effectiveCategory(back)).toBe("P2P");
    expect(countsAsSpending(cashout)).toBe(false);
    expect(spend([paid, back, cashout])).toBe(-43);
  });

  it("respects user overrides and exclusions", () => {
    const t = txn({ amount: 25, date: "2026-11-01", category: "TRANSFER_OUT", categoryOverride: "ENTERTAINMENT" });
    expect(countsAsSpending(t)).toBe(true);
    expect(countsAsSpending({ ...t, excluded: true })).toBe(false);
  });
});

describe("subscriptions", () => {
  const monthly = (name: string, amounts: number[], start = "2026-06-03") =>
    amounts.map((a, i) => txn({ amount: a, date: addMonths(start, i), merchant: name, category: "ENTERTAINMENT" }));

  it("normalizes messy merchant strings", () => {
    expect(merchantKey({ merchant: null, name: "SPOTIFY USA 877-778-1161" })).toBe(merchantKey({ merchant: "Spotify USA", name: "x" }));
  });

  it("finds a monthly subscription and flags a price increase", () => {
    const subs = detectSubscriptions(monthly("Spotify", [11.99, 11.99, 11.99, 11.99, 12.99]), "2026-11-10");
    expect(subs).toHaveLength(1);
    expect(subs[0].cadence).toBe("monthly");
    expect(subs[0].priceChange).toEqual({ from: 11.99, to: 12.99, date: "2026-10-03" });
    expect(subs[0].nextDate).toBe("2026-11-03");
    expect(subs[0].yearlyCost).toBeGreaterThan(140);
  });

  it("does not call random repeat shopping a subscription", () => {
    const tacoBell = ["2026-10-01", "2026-10-09", "2026-10-30", "2026-11-02", "2026-11-20"].map((d, i) =>
      txn({ amount: [8.4, 12.1, 6.5, 15.2, 9.9][i], date: d, merchant: "Taco Bell", category: "FOOD_AND_DRINK" }),
    );
    const amazon = ["2026-09-12", "2026-10-02", "2026-10-29", "2026-11-14"].map((d, i) => txn({ amount: [23, 71, 14, 40][i], date: d, merchant: "Amazon" }));
    expect(detectSubscriptions([...tacoBell, ...amazon], "2026-11-28")).toHaveLength(0);
  });

  it("drops stale subscriptions and hides ignored ones", () => {
    const old = monthly("Hulu", [7.99, 7.99, 7.99], "2026-01-05");
    expect(detectSubscriptions(old, "2026-11-28")).toHaveLength(0);
    const live = monthly("Netflix", [15.49, 15.49, 15.49]);
    expect(detectSubscriptions(live, "2026-08-20", [{ merchantKey: "netflix", status: "ignored" }])).toHaveLength(0);
  });

  it("lists renewals in the next few days", () => {
    const subs = detectSubscriptions(monthly("Notion", [10, 10, 10]), "2026-08-31");
    expect(upcomingRenewals(subs, "2026-08-31", 3).map((s) => s.name)).toEqual(["Notion"]);
  });
});

describe("budgets and pace", () => {
  it("computes month-to-date, pace and budget state", () => {
    const list = Array.from({ length: 10 }, (_, i) => txn({ amount: 20, date: addDays("2026-11-01", i), category: "FOOD_AND_DRINK" }));
    const m = monthToDate(list, "2026-11-10");
    expect(m.spent).toBe(200);
    expect(m.projected).toBe(600);
    const [b] = budgetStatuses(list, [{ category: "FOOD_AND_DRINK", monthlyLimit: 300 }], "2026-11-10");
    expect(b.state).toBe("warn"); // 67% spent but on pace for 600
    const [b2] = budgetStatuses(list, [{ category: "FOOD_AND_DRINK", monthlyLimit: 150 }], "2026-11-10");
    expect(b2.state).toBe("over");
  });
});

describe("trips", () => {
  const home = Array.from({ length: 40 }, (_, i) => txn({ amount: 15, date: addDays("2026-10-25", i), region: "IN", category: "FOOD_AND_DRINK" }))
    .filter((t) => t.date < "2026-11-23" || t.date > "2026-11-27");
  const awayTrip = [
    txn({ amount: 32, date: "2026-11-24", region: "FL", city: "Sample City", category: "FOOD_AND_DRINK" }),
    txn({ amount: 53, date: "2026-11-25", region: "FL", city: "Sample City", category: "ENTERTAINMENT" }),
    txn({ amount: 18, date: "2026-11-26", region: "FL", city: "Sample Town", category: "TRANSPORTATION" }),
  ];
  const flight = txn({ amount: 120, date: "2026-11-22", merchant: "Sample Airlines", category: "TRAVEL", channel: "online" });

  it("detects a run of out-of-state charges", () => {
    const found = detectTrips([...home, ...awayTrip], "IN");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ startDate: "2026-11-24", endDate: "2026-11-26", regions: ["FL"], total: 103 });
  });

  it("totals a trip, suggests the flight, and compares before vs after", () => {
    const trip = { id: 1, name: "Beach trip", startDate: "2026-11-23", endDate: "2026-11-27" };
    const s = tripSummary(trip, [...home, ...awayTrip, flight], "2026-12-15");
    expect(s.duringTotal).toBe(103);
    expect(s.suggestions.map((t) => t.merchant)).toEqual(["Sample Airlines"]);
    expect(s.before.perDay).toBeGreaterThan(14);

    const tagged = tripSummary(trip, [...home, ...awayTrip, { ...flight, tripId: 1 }], "2026-12-15");
    expect(tagged.total).toBe(223);
    expect(tagged.taggedTotal).toBe(120);
    expect(tagged.suggestions).toHaveLength(0);
  });
});

describe("digest", () => {
  it("builds a short, benchmarked summary", () => {
    const today = "2026-11-30"; // a Monday
    const list = [
      ...Array.from({ length: 70 }, (_, i) => txn({ amount: 20, date: addDays("2026-09-20", i), category: "FOOD_AND_DRINK" })),
      txn({ amount: 64, date: "2026-11-29", merchant: "Amazon", channel: "online" }),
      txn({ amount: 12, date: "2026-11-28", merchant: "Amazon", channel: "online" }),
    ];
    const accounts = [
      { id: "c", name: "Checking", mask: "0001", type: "depository", subtype: "checking", current: 80, available: 60, creditLimit: null, institution: "Sample Bank", hidden: false },
      { id: "cc", name: "Card", mask: "0002", type: "credit", subtype: "credit card", current: 250, available: null, creditLimit: 1000, institution: "Sample Bank", hidden: false },
    ];
    const d = buildDigest({ today, txns: list, accounts, budgets: [{ category: "FOOD_AND_DRINK", monthlyLimit: 300 }], subscriptions: [] });
    expect(d.data.yesterday.total).toBe(64);
    expect(d.data.online).toMatchObject({ count: 2, total: 76, topMerchant: "Amazon", topCount: 2 });
    expect(d.data.lowCash).toBe(true);
    expect(d.text).toContain("Anything unusual this week?");
    expect(d.text).toContain("(your usual: $140)");
    expect(d.text).toContain("Not counted: rent, tuition");
    expect(d.subject).toMatch(/^\$64 yesterday · \$\d+ last 7 days/);
    expect(d.data.hero).toBe("You spent $64 yesterday, more than your usual $20.");
    expect(d.data.worth[0].text).toBe("Cash after set-asides is under $100.");
    expect(d.text).not.toContain("to spend");
    expect(balances(accounts).netWorth).toBe(-190);
  });
});

describe("rent, tuition and set-asides", () => {
  it("never counts rent or tuition as spending", () => {
    const rent = txn({ amount: 740, date: "2026-11-01", category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT", name: "SAMPLE APTS RENT" });
    const tuition = txn({ amount: 12000, date: "2026-11-02", category: "OTHER", name: "UNIVERSITY BURSAR PAYMENT" });
    const phone = txn({ amount: 40, date: "2026-11-03", category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_TELEPHONE" });
    expect(spend([rent, tuition, phone])).toBe(40);
  });

  it("subtracts set-aside money and card balances from spending money", () => {
    const accounts = [
      { id: "c", name: "Checking", mask: "0001", type: "depository", subtype: "checking", current: 2000, available: 2000, creditLimit: null, institution: "Sample Bank", hidden: false },
      { id: "s", name: "Savings", mask: "0002", type: "depository", subtype: "savings", current: 20000, available: 20000, creditLimit: null, institution: "Sample Bank", hidden: false },
      { id: "cc", name: "Card", mask: "0003", type: "credit", subtype: "credit card", current: 300, available: null, creditLimit: 1000, institution: "Sample Bank", hidden: false },
    ];
    const b = balances(accounts, 12000 + 880);
    expect(b.spendable).toBe(22000 - 12880 - 300);
    expect(b.setAside).toBe(12880);
  });
});

describe("spending report", () => {
  it("compares with last month and writes plain insights", async () => {

    const list = [
      ...Array.from({ length: 6 }, (_, i) => txn({ amount: 14, date: addDays("2026-10-02", i * 3), merchant: "Burrito Place", category: "FOOD_AND_DRINK", categoryDetailed: "FOOD_AND_DRINK_FAST_FOOD" })),
      ...Array.from({ length: 9 }, (_, i) => txn({ amount: 13, date: addDays("2026-11-01", i), merchant: "Burrito Place", category: "FOOD_AND_DRINK", categoryDetailed: "FOOD_AND_DRINK_FAST_FOOD" })),
      txn({ amount: 30, date: "2026-11-04", merchant: "Grocer", category: "FOOD_AND_DRINK", categoryDetailed: "FOOD_AND_DRINK_GROCERIES" }),
      txn({ amount: 880, date: "2026-11-01", category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT" }),
    ];
    const r = buildReport(list, periodRange("month", "2026-11-20"));
    expect(r.total).toBe(147);
    expect(r.prevTotal).toBe(84);
    expect(r.categories[0]).toMatchObject({ category: "FOOD_AND_DRINK", total: 147, prev: 84 });
    expect(r.merchants[0]).toMatchObject({ name: "Burrito Place", count: 9 });
    const text = r.insights.map((i) => `${i.stat} ${i.text}`).join(" | ");
    expect(text).toContain("9 meals out");
    expect(text).toContain("Burrito Place: 9 times this month");
  });
});

describe("internal transfers", () => {
  it("pairs money moving between your own accounts and ignores it", () => {
    const outT = txn({ amount: 500, date: "2026-11-10", accountId: "chase", category: "TRANSFER_OUT", name: "Online Transfer to SoFi" });
    const inT = txn({ amount: -500, date: "2026-11-11", accountId: "sofi", category: "TRANSFER_IN", name: "Deposit from Chase" });
    const self = txn({ amount: 200, date: "2026-11-12", accountId: "chase", category: "TRANSFER_OUT", name: "Zelle payment to ALEX OWNER" });
    const friend = txn({ amount: 20, date: "2026-11-12", accountId: "chase", category: "TRANSFER_OUT", name: "Zelle payment to SAM FRIEND" });
    const marked = markInternalTransfers([outT, inT, self, friend], { ownerName: "Alex Owner", ownBanks: ["Chase", "SoFi"] });
    expect(marked.map((t) => t.internal)).toEqual([true, true, true, false]);
    expect(spend(marked)).toBe(20);
  });
});

describe("refunds and trip costs", () => {
  it("pairs a purchase with its full refund and keeps it out of top places", () => {
    const buy = txn({ amount: 900, date: "2026-10-04", category: "TRAVEL", merchant: "Sample Air", name: "SAMPLE AIR" });
    const back = txn({ amount: -900, date: "2026-10-30", category: "TRAVEL", merchant: "Sample Air", name: "SAMPLE AIR" });
    const other = txn({ amount: 120, date: "2026-10-10", category: "TRAVEL", merchant: "Sample Hotel", name: "SAMPLE HOTEL" });
    const marked = markRefunds([buy, back, other]);
    expect(marked.map((t) => !!t.refunded)).toEqual([true, true, false]);
    const r = buildReport(marked, periodRange("month", "2026-10-31"));
    expect(r.merchants.map((m) => m.name)).toEqual(["Sample Hotel"]);
    expect(r.insights.some((i) => i.text.includes("Sample Air"))).toBe(false);
  });

  it("adds costs paid outside your banks to the trip total", () => {
    const trip = { id: 7, name: "Beach", startDate: "2026-11-23", endDate: "2026-11-27" };
    const meal = txn({ amount: 20, date: "2026-11-24", category: "FOOD_AND_DRINK" });
    const s = tripSummary(trip, [meal], "2026-11-30", [{ id: 1, tripId: 7, name: "Flight there", amount: 114, date: "2026-11-23" }]);
    expect(s.total).toBe(134);
    expect(s.costsTotal).toBe(114);
    expect(s.categories[0]).toMatchObject({ category: "TRAVEL", total: 114 });
  });
});

describe("accountability", () => {
  it("counts days at or under your usual, and the run ending yesterday", async () => {
    const { weekDots, runLength } = await import("./accountability");
    const days = [30, 5, 40, 10, 12, 0, 8].map((total, i) => ({ date: `2026-11-${String(23 + i).padStart(2, "0")}`, total }));
    const marks = weekDots(days, 16);
    expect(marks.filter((m) => m.under).length).toBe(5);
    expect(runLength(marks)).toBe(4);
    expect(weekDots(days, 0)).toEqual([]);
  });

  it("tracks a weekly aim by pace, never as money left", async () => {
    const { aimStatus, suggestAim } = await import("./accountability");
    const { startOfWeek } = await import("../dates");
    expect(startOfWeek("2026-11-30")).toBe("2026-11-30");
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30");
    const food = (amount: number, date: string) => txn({ amount, date, category: "FOOD_AND_DRINK" });
    const list = [food(20, "2026-12-01"), food(25, "2026-12-02"), txn({ amount: 100, date: "2026-12-02", category: "GENERAL_MERCHANDISE" })];
    const s = aimStatus(list, { weekStart: "2026-11-30", category: "FOOD_AND_DRINK", amount: 60, planIf: null, planThen: null }, "2026-12-02");
    expect(s.spent).toBe(45);
    expect(s.dayOfWeek).toBe(3);
    expect(s.state).toBe("ahead");
    const past = Array.from({ length: 8 }, (_, i) => food(52, addDays("2026-11-23", -7 * i)));
    expect(suggestAim(past, "2026-12-02", "FOOD_AND_DRINK")).toBe(50);
  });
});

describe("refunds skip friends", () => {
  it("doesn't call a friend paying you back a refund", () => {
    const paid = txn({ amount: 5.67, date: "2026-11-29", name: "Zelle payment to Sam", merchant: "Zelle", category: "TRANSFER_OUT" });
    const back = txn({ amount: -5.67, date: "2026-11-29", name: "Zelle payment from Alex", merchant: "Zelle", category: "TRANSFER_IN" });
    expect(markRefunds([paid, back]).some((t) => t.refunded)).toBe(false);
  });
});

describe("next move", () => {
  it("says how much to move toward the goal, keeping set-asides and a month of spending", async () => {
    const { nextMove } = await import("./nextMove");
    const acct = (id: string, name: string, bal: number, growing = false) => ({ id, name, mask: null, type: "depository", subtype: "savings", current: bal, available: bal, creditLimit: null, institution: "Bank", hidden: false, growing });
    const accounts = [acct("a", "Main Savings", 20000), acct("b", "HYSA", 1000, true)];
    const txns = [txn({ amount: 900, date: "2026-11-20", category: "GENERAL_MERCHANDISE" })];
    const m = nextMove({ txns, today: "2026-11-30", accounts, setAsideTotal: 12000, goal: 8000, putAway: 1000, bankErrors: [], toReview: 0, aimSet: false, aimState: null, plan: null });
    // movable = 20000 - 12000 - 0 owed - 900 buffer = 7100; gap = 7000 → move 7000
    expect(m?.text).toBe("Move $7,000 from Main Savings to HYSA.");
    expect(m?.why).toContain("That hits your $8,000 goal");
  });

  it("falls back to setting a weekly aim based on what comes in", async () => {
    const { nextMove } = await import("./nextMove");
    const pay = (d: string) => txn({ amount: -250, date: d, category: "INCOME" });
    const m = nextMove({ txns: [pay("2026-11-10"), pay("2026-11-24")], today: "2026-11-30", accounts: [], setAsideTotal: 0, goal: null, putAway: 0, bankErrors: [], toReview: 0, aimSet: false, aimState: null, plan: null });
    expect(m?.text).toBe("Set this week's aim.");
    expect(m?.why).toContain("About $65 a week");
  });
});
