import { describe, expect, it } from "vitest";
import { txn } from "../test-helpers";
import { countsAsSpending, effectiveCategory, markInternalTransfers, markRefunds, spend } from "../money";
import { detectSubscriptions, merchantKey, upcomingRenewals } from "./subscriptions";
import { monthToDate } from "./spending";
import { detectTrips, tripSummary } from "./trips";
import { balances, buildDigest } from "./digest";
import { currentAim, toReview, weekLine, weeklyIncome } from "./accountability";
import { housing, housingBetween, leaseEnd, leaseForecast } from "./housing";
import { earned, itemName, paidToSchool, recentTerms, spentInTerm, termOf, travel } from "./semester";
import { outflow } from "./outflow";
import { food } from "./food";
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

describe("month so far", () => {
  it("computes month-to-date", () => {
    const list = Array.from({ length: 10 }, (_, i) => txn({ amount: 20, date: addDays("2026-11-01", i), category: "FOOD_AND_DRINK" }));
    const m = monthToDate(list, "2026-11-10");
    expect(m.spent).toBe(200);
    expect(m.projected).toBe(600);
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
  it("says the same three things as Home, in the same order", () => {
    const today = "2026-11-30"; // a Monday, so Home and the email report last week
    const list = [
      ...Array.from({ length: 70 }, (_, i) => txn({ amount: 20, date: addDays("2026-09-20", i), category: "FOOD_AND_DRINK" })),
      txn({ amount: 64, date: "2026-11-29", merchant: "Amazon", channel: "online" }),
      txn({ amount: 12, date: "2026-11-28", merchant: "Amazon", channel: "online" }),
    ];
    const accounts = [
      { id: "c", name: "Checking", mask: "0001", type: "depository", subtype: "checking", current: 80, available: 60, creditLimit: null, institution: "Sample Bank", hidden: false },
      { id: "cc", name: "Card", mask: "0002", type: "credit", subtype: "credit card", current: 250, available: null, creditLimit: 1000, institution: "Sample Bank", hidden: false },
      { id: "s", name: "Savings", mask: "0003", type: "depository", subtype: "savings", current: 3000, available: 3000, creditLimit: null, institution: "Sample Bank", hidden: false },
      { id: "h", name: "HYSA", mask: "0004", type: "depository", subtype: "savings", current: 1000, available: 1000, creditLimit: null, institution: "Other Bank", hidden: false, growing: true },
    ];
    const week = weekLine(list, today, null, "home");
    expect(week.label).toBe("Last week");
    expect(week.spent).toBe(196);
    expect(week.sentence).toBe("Last week: $196, usually about $140.");
    const move = { text: "Look over 3 new charges.", why: "One tap each.", href: "/transactions", cta: "Review" };
    const d = buildDigest({ today, txns: list, accounts, week, move });
    expect(d.data.yesterday.total).toBe(64);
    expect(d.data.lowCash).toBe(false);
    expect(d.data.balances).toMatchObject({ savings: 4000, idle: 3000, putAway: 1000 });
    expect(d.data.hero).toBe("You spent $64 yesterday, more than your usual $20.");
    expect(d.subject).toBe("$64 yesterday · $196 last week · $3,000 idle");
    const lines = d.text.split("\n");
    expect(lines.slice(0, 3)).toEqual([d.data.hero, week.sentence, "Savings: $4,000, $3,000 of it sitting idle."]);
    expect(d.text).toContain("Your next move: Look over 3 new charges.");
    expect(d.text).toContain("Anything unusual this week?");
    expect(d.text).toContain("Not counted: rent, utilities");
    expect(d.text).not.toContain("-$0");
    expect(d.text).not.toContain("to spend");
    // The HTML carries the same sentences as the text.
    for (const line of [d.data.hero, week.sentence, move.text]) expect(d.html).toContain(line.replace(/'/g, "'"));
    expect(balances(accounts).netWorth).toBe(3810);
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

describe("the week line", () => {
  const pay = (d: string, amount = 550) => txn({ amount: -amount, date: d, category: "INCOME", name: "SAMPLE PAYROLL" });
  const buy = (amount: number, date: string) => txn({ amount, date, category: "FOOD_AND_DRINK" });
  const pays = ["2026-10-09", "2026-10-23", "2026-11-06", "2026-11-20"].map((d) => pay(d));

  it("uses what comes in each week unless you set your own", () => {
    expect(weeklyIncome(pays, "2026-12-02")).toBe(275);
    const under = weekLine([...pays, buy(120, "2026-12-01")], "2026-12-02", null);
    expect(under.sentence).toBe("This week: $120. About $275 comes in a week.");
    const over = weekLine([...pays, buy(310, "2026-12-01")], "2026-12-02", null);
    expect(over.over).toBe(35);
    expect(over.sentence).toBe("This week: $310. That's $35 more than comes in, so it's from savings.");
    const aim = { weekStart: "2026-11-23", category: null, amount: 200, planIf: null, planThen: null };
    expect(weekLine([...pays, buy(120, "2026-12-01")], "2026-12-02", aim).sentence).toBe("This week: $120 of your $200 aim.");
  });

  it("weeks run Monday to Sunday, and Home reports last week on a Monday", () => {
    const list = [...pays, buy(50, "2026-11-29"), buy(10, "2026-11-30")];
    expect(weekLine(list, "2026-11-30", null, "current")).toMatchObject({ label: "This week", spent: 10, day: 1 });
    expect(weekLine(list, "2026-11-30", null, "home")).toMatchObject({ label: "Last week", start: "2026-11-23", end: "2026-11-29", spent: 50 });
  });

  it("an aim carries forward until changed", () => {
    const a = (weekStart: string, amount: number) => ({ weekStart, category: null, amount, planIf: null, planThen: null });
    expect(currentAim([a("2026-11-16", 150), a("2026-11-23", 200)], "2026-12-02")?.amount).toBe(200);
    expect(currentAim([a("2026-12-07", 300)], "2026-12-02")).toBeNull();
  });

  it("only asks you to review charges that count as spending", () => {
    const rent = txn({ amount: 740, date: "2026-11-29", category: "RENT_AND_UTILITIES", categoryDetailed: "RENT_AND_UTILITIES_RENT", name: "SAMPLE APTS RENT" });
    const lunch = buy(12, "2026-11-29");
    const old = buy(9, "2026-11-01");
    expect(toReview([rent, lunch, old, pay("2026-11-28")], "2026-11-30").map((t) => t.id)).toEqual([lunch.id]);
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
  const acct = (id: string, name: string, bal: number, growing = false) => ({ id, name, mask: null, type: "depository", subtype: "savings", current: bal, available: bal, creditLimit: null, institution: "Bank", hidden: false, growing });
  const base = { today: "2026-11-30", heldTotal: 0, bankErrors: [], lowCash: { low: false, amount: 500 }, subscriptions: [], toReview: 0, aimPast: null, trip: null };

  it("says how much idle cash to move, keeping rent, tuition and a month of spending", async () => {
    const { nextMove, movable } = await import("./nextMove");
    const accounts = [acct("a", "SAMPLE SAVINGS", 20000), acct("b", "HYSA", 1000, true)];
    const txns = [txn({ amount: 900, date: "2026-11-20", category: "GENERAL_MERCHANDISE" })];
    // 20,000 not earning − 12,000 held − 0 on cards − 900 month of spending = 7,100 ready.
    expect(movable(accounts, 12000, 900)).toMatchObject({ notPutAway: 20000, held: 12000, owed: 0, buffer: 900, amount: 7100 });
    const m = nextMove({ ...base, txns, accounts, heldTotal: 12000 });
    expect(m.text).toBe("Move $7,100 from Sample Savings to HYSA.");
    expect(m.why).toBe("It's sitting idle. Rent, tuition and a month of spending ($900) stay where they are.");
    expect(m.cta).toBe("See the math");
  });

  it("puts low cash first and says nothing when nothing needs you", async () => {
    const { nextMove } = await import("./nextMove");
    const low = nextMove({ ...base, txns: [], accounts: [], lowCash: { low: true, amount: 80 }, toReview: 5 });
    expect(low.text).toBe("Cash is low: $80 after rent, tuition and cards.");
    expect(nextMove({ ...base, txns: [], accounts: [], lowCash: { low: true, amount: -120 } }).text).toBe("Cash is short: rent, tuition and cards need $120 more than you have.");
    expect(nextMove({ ...base, txns: [], accounts: [], toReview: 5 }).text).toBe("Look over 5 new charges.");
    const past = nextMove({ ...base, txns: [], accounts: [], aimPast: { over: 35, planIf: "I'm about to order food", planThen: "I'll cook first" } });
    expect(past.text).toBe("You're $35 past your line this week.");
    expect(past.why).toContain("if I'm about to order food, then I'll cook first");
    expect(nextMove({ ...base, txns: [], accounts: [] })).toEqual({ text: "Nothing to do today." });
  });
});

describe("rent and utilities", () => {
  const pay = (amount: number, date: string, name = "SAMPLE APTS") => txn({ amount, date, name, merchant: name, category: "LOAN_PAYMENTS" });
  const bills = [
    { id: 1, name: "Utility bill", amount: 80.4, issuedOn: "2026-10-30", dueOn: "2026-10-30", split: 2 },
    { id: 2, name: "Utility bill", amount: 250.1, issuedOn: "2026-11-26", dueOn: "2026-11-30", split: 2, covers: 2 },
  ];
  const txns = [
    pay(712.5, "2026-09-08"), pay(2.49, "2026-09-08", "AppFolio"),
    pay(712.5, "2026-10-08"), pay(2.49, "2026-10-08", "AppFolio"),
    pay(83.2, "2026-11-01"),
    pay(712.5, "2026-11-09"), pay(2.49, "2026-11-09", "AppFolio"),
    pay(35, "2026-02-06"),
    txn({ amount: 12, date: "2026-11-10", category: "FOOD_AND_DRINK" }),
  ];

  it("splits each month into rent and utilities, and matches bills from email", () => {
    const r = housing(txns, bills, "2026-12-01", ["sample apts"]);
    expect(r.months.map((m) => [m.label, m.rent, m.utilities, m.other])).toEqual([
      ["Nov", 714.99, 83.2, 0],
      ["Oct", 714.99, 0, 0],
      ["Sep", 714.99, 0, 0],
      ["Feb", 0, 0, 35],
    ]);
    expect(r.paidTotal).toBe(2263.17);
    expect(r.unpaid.map((b) => [b.amount, b.share, b.daysLeft])).toEqual([[250.1, 125.05, -1]]);
  });

  it("counts typed-in payments and paybacks, and a split bill paid at your share", () => {
    const entries = [
      { id: 1, kind: "rent", name: "First month, through roommate", amount: 1200, date: "2026-08-07" },
      { id: 2, kind: "rent", name: "Roommate paid back utilities", amount: -40, date: "2026-11-16" },
    ];
    const dec = { id: 3, name: "December rent, internet and fees", amount: 1429.96, issuedOn: "2026-12-01", dueOn: "2026-12-01", split: 2, autopay: true };
    const r = housing([...txns, pay(712.5, "2026-12-03")], [...bills, dec], "2026-12-04", ["sample apts"], entries);
    const fall = housingBetween(r, "2026-08-01", "2026-12-31");
    expect(fall.months.map((m) => [m.label, m.total])).toEqual([["Dec", 712.5], ["Nov", 758.19], ["Oct", 714.99], ["Sep", 714.99], ["Aug", 1200]]);
    expect(r.bills.find((b) => b.id === 3)?.paid?.amount).toBe(712.5);
    expect(r.owed).toBe(125.05);
    expect(r.months[0].payments[0]).toMatchObject({ kind: "rent", label: "Rent" });
    expect(leaseForecast(r, "2026-12-04").utilitiesPerMonth).toBe(62.53);
  });

  it("counts roommate Zelle noted as utilities, and forecasts the rest of the lease", () => {
    const zelle = (amount: number, date: string, note: string) => txn({ amount, date, name: "Zelle payment", merchant: "Zelle", category: "TRANSFER_OUT", note });
    const entries = [{ id: 1, kind: "rent", name: "First month, through roommate", amount: 1200, date: "2026-08-07" }];
    const list = [...txns, zelle(70, "2026-10-07", "Paid Sam for utilities"), zelle(-40, "2026-11-16", "Sam paid back: utilities"), zelle(15, "2026-11-20", "Pizza")];
    const r = housing(list, bills, "2026-12-01", ["sample apts"], entries);
    expect(r.months.find((m) => m.month === "2026-10")?.utilities).toBe(70);
    expect(r.months.find((m) => m.month === "2026-11")?.utilities).toBe(43.2);
    expect(leaseEnd("2026-12-01")).toBe("2027-07-31");
    const f = leaseForecast(r, "2026-12-01");
    // 8 months (Dec-Jul) of 714.99 rent, utilities from the latest bill (125.05 share over the 2 months it covers), plus 125.05 owed.
    expect([f.monthsLeft, f.rentPerMonth, f.utilitiesPerMonth, f.owedNow, f.total]).toEqual([8, 714.99, 62.53, 125.05, 6345.21]);
  });

  it("puts a late bill first in the next move", async () => {
    const { nextMove } = await import("./nextMove");
    const r = housing(txns, bills, "2026-12-01", ["sample apts"]);
    const m = nextMove({ today: "2026-12-01", txns: [], accounts: [], heldTotal: 0, bankErrors: [], unpaidBills: r.unpaid, lowCash: { low: true, amount: 10 }, subscriptions: [], toReview: 9, aimPast: null, trip: null });
    expect(m.text).toBe("Pay the utility bill: $250.10.");
    expect(m.why).toBe("It's 1 day late. Your share is $125.05.");
  });
});

describe("semester totals", () => {
  it("knows which semester a date is in", () => {
    expect(termOf("2026-12-01", null)).toMatchObject({ label: "Fall 2026", start: "2026-08-01", end: "2026-12-20" });
    expect(termOf("2027-01-05", null).label).toBe("Winter break 2026–27");
    expect(recentTerms("2026-12-01", 3, null).map((t) => t.label)).toEqual(["Fall 2026", "Summer 2026", "Spring 2026"]);
    const school = [
      { key: "f", label: "Fall 2026", start: "2026-08-01", end: "2026-12-19", note: "Classes Aug 24, finals end Dec 19" },
      { key: "w", label: "Winter break", start: "2026-12-20", end: "2027-01-10" },
    ];
    expect(termOf("2026-12-20", school).label).toBe("Winter break");
    expect(recentTerms("2026-12-25", 2, school).map((t) => t.label)).toEqual(["Winter break", "Fall 2026"]);
  });

  it("adds up pay, the university and travel", () => {
    const fall = termOf("2026-10-01", null);
    const list = [
      txn({ amount: -550, date: "2026-09-04", category: "INCOME", name: "SAMPLE UNIV PAYROLL", merchant: "Sample Univ Payroll" }),
      txn({ amount: -550, date: "2026-09-18", category: "INCOME", name: "SAMPLE UNIV PAYROLL", merchant: "Sample Univ Payroll" }),
      txn({ amount: 900, date: "2026-08-20", category: "GENERAL_SERVICES", categoryDetailed: "GENERAL_SERVICES_EDUCATION", name: "UNIV BURSAR", merchant: "Univ Bursar" }),
      txn({ amount: 12, date: "2026-09-02", category: "FOOD_AND_DRINK", name: "SAMPLE U DINING", merchant: "Sample U Dining" }),
      txn({ amount: 180, date: "2026-11-20", category: "TRAVEL", name: "FRONTIER", merchant: "Frontier" }),
      txn({ amount: 25, date: "2026-11-23", category: "TRANSPORTATION", name: "UBER", merchant: "Uber" }),
      txn({ amount: 18, date: "2026-11-24", category: "TRANSPORTATION", name: "UBER", merchant: "Uber" }),
      txn({ amount: 99, date: "2026-07-01", category: "TRAVEL", name: "OLD TRIP", merchant: "Old Trip" }),
    ];
    const entries = [{ id: 1, kind: "earned", name: "Tutoring, cash", amount: 60, date: "2026-10-10" }];
    const pay = earned(list, entries, fall);
    expect(pay).toMatchObject({ total: 1160, lines: [{ name: "Sample Univ Payroll", total: 1100, count: 2 }, { name: "Tutoring, cash", total: 60, count: 1 }] });
    expect(pay.lines[0].items.map((i) => [i.date, i.amount])).toEqual([["2026-09-18", 550], ["2026-09-04", 550]]);
    // A paycheck on Aug 5 pays for July: summer, not fall.
    const augPay = txn({ amount: -300, date: "2026-08-05", category: "INCOME", name: "SAMPLE UNIV PAYROLL", merchant: "Sample Univ Payroll" });
    expect(earned([augPay], [], fall).total).toBe(0);
    expect(earned([augPay], [], termOf("2026-07-26", null)).total).toBe(300);
    expect(paidToSchool(list, [], fall, "Sample U").total).toBe(912);
    expect(paidToSchool(list, [], fall, "school").total).toBe(900);
    const cafe = txn({ amount: 6, date: "2026-09-03", category: "FOOD_AND_DRINK", name: "TEA SHOP SAMPLE U WEST", merchant: "Tea Shop" });
    const dining = txn({ amount: 50, date: "2026-09-03", category: "FOOD_AND_DRINK", name: "SAMPLE U DINING SVCS", merchant: "University Dining Services" });
    expect(paidToSchool([cafe, dining], [], fall, "Sample U").total).toBe(50);
    expect(itemName({ merchant: null, name: "SAMPLE UNIVERSIT PAYROLL PPD ID: 1234567890", note: null })).toBe("Sample University Payroll");
    expect(itemName({ merchant: "Zelle", name: "ZELLE", note: "Flight home (paid Sam)" })).toBe("Flight home (paid Sam)");
    const t = travel(list, [], fall, [{ id: 1, tripId: 1, name: "Hotel, cash", amount: 40, date: "2026-11-24" }], [{ id: 1, name: "Beach", startDate: "2026-11-23", endDate: "2026-11-27" }]);
    expect([t.total, t.flights.total, t.rides.total, t.rides.lines[0].count, t.elsewhere.items[0].name]).toEqual([263, 180, 43, 2, "Hotel, cash (Beach)"]);
    // Everyday spending leaves out pay, the school (tuition and its dining), and travel.
    const groceries = txn({ amount: 40, date: "2026-10-02", category: "FOOD_AND_DRINK", name: "GROCER", merchant: "Grocer" });
    expect(spentInTerm([...list, groceries], fall, "Sample U").withoutTravel).toBe(40);
  });
});

describe("everything out", () => {
  it("splits a month into school, rent and utilities, and everything else", () => {
    const rentPay = txn({ amount: 700, date: "2026-12-03", name: "SAMPLE APTS", merchant: "Sample Apts", category: "LOAN_PAYMENTS" });
    const list = [
      rentPay,
      txn({ amount: 50, date: "2026-12-02", category: "FOOD_AND_DRINK", name: "SAMPLE U DINING", merchant: "Sample U Dining" }),
      txn({ amount: 20, date: "2026-12-02", category: "FOOD_AND_DRINK", name: "CAFE", merchant: "Cafe" }),
      txn({ amount: 30, date: "2026-12-03", category: "TRANSPORTATION", name: "UBER", merchant: "Uber" }),
      txn({ amount: 25, date: "2026-12-04", category: "GENERAL_MERCHANDISE", name: "AMAZON", merchant: "Amazon" }),
      txn({ amount: 9, date: "2026-11-30", category: "FOOD_AND_DRINK", name: "CAFE", merchant: "Cafe" }),
    ];
    const prev = process.env.SCHOOL_NAME;
    process.env.SCHOOL_NAME = "Sample U";
    const o = outflow({ txns: list, housing: housing(list, [], "2026-12-05", ["sample apts"]) }, "2026-12-01", "2026-12-05");
    process.env.SCHOOL_NAME = prev;
    expect(o).toMatchObject({ total: 825, school: 50, rent: 700, other: 75, travel: 30, food: 20, misc: 25 });
    expect(o.miscByCategory.map((c) => [c.category, c.total, c.places[0].name])).toEqual([["Shopping", 25, "Amazon"]]);
  });
});

describe("food and categories you set", () => {
  it("adds up food by week and place, with paybacks for food taken off the place they paid for", () => {
    const fall = termOf("2026-10-01", null);
    const list = [
      txn({ amount: 250, date: "2026-10-11", category: "GENERAL_MERCHANDISE", categoryOverride: "FOOD_AND_DRINK", name: "WAREHOUSE CLUB", merchant: "Warehouse Club" }),
      txn({ amount: -200, date: "2026-10-12", category: "TRANSFER_IN", categoryOverride: "FOOD_AND_DRINK", name: "Zelle payment from SAM", merchant: "Zelle", note: "Sam paid back: Warehouse Club" }),
      txn({ amount: 12, date: "2026-10-13", category: "FOOD_AND_DRINK", name: "CAFE", merchant: "Cafe" }),
    ];
    const f = food(list, fall, "2026-10-14");
    expect(f.total).toBe(62);
    expect(f.places.map((p) => [p.name, p.total])).toEqual([["Warehouse Club", 50], ["Cafe", 12]]);
    expect(f.weeks.find((w) => w.start === "2026-10-05")?.total).toBe(50);
    expect(f.weeks.find((w) => w.current)?.total).toBe(12);
  });

  it("a charge you mark as a school cost leaves spending; a yearly bill gets its own line", () => {
    const insurance = txn({ amount: 1500, date: "2026-09-01", category: "GENERAL_SERVICES", categoryOverride: "SCHOOL", name: "STUDENT HEALTH PLAN", merchant: "Health Plan" });
    const phone = txn({ amount: 200, date: "2026-11-01", category: "RENT_AND_UTILITIES", categoryOverride: "YEARLY", name: "PHONE CO", merchant: "Phone Co" });
    const o = outflow({ txns: [insurance, phone], housing: housing([], [], "2026-12-01", []) }, "2026-08-01", "2026-12-01");
    expect([o.school, o.yearly, o.misc, o.total]).toEqual([1500, 200, 0, 1700]);
  });
});
