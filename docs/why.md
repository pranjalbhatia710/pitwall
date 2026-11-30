# Why pitwall works the way it does

Each design choice maps to research on why people lose track of money. Evidence strength is noted, since several popular ideas are weaker than they sound.

## The problem

- **People guess their spending low.** In a study of credit-union members, people underestimated their weekly spending by roughly $100, and follow-up experiments with thousands of people found the same bias ([Howard et al., 2022](https://research-repository.st-andrews.ac.uk/bitstream/10023/24931/1/Howard_2022_JMR_ExpensePredictionBias_CC.pdf)). Wanting to save makes the guess lower without changing the spending ([Peetz & Buehler, 2009](https://read.qxmd.com/read/19713568/is-there-a-budget-fallacy-the-role-of-savings-goals-in-the-prediction-of-personal-spending)).
- **Cards and one-click checkout hide the cost.** Paying by card loosens the link between buying and paying ([Prelec & Loewenstein, 1998](https://ideas.repec.org/a/inm/ormksc/v17y1998i1p4-28.html)); a 2024 meta-analysis finds the effect is real but small ([Schomburgk et al.](https://ideas.repec.org/a/eee/jouret/v100y2024i3p382-403.html)). Turning on one-click checkout raised spending and order frequency at a large retailer ([Unal & Park, 2023](https://news.cornell.edu/node/325992)).
- **Subscriptions profit from inattention** ([Einav, Klopack & Mahoney](https://www.nber.org/digest/202310/consumer-inattention-and-subscription-renewals)).
- **One-off costs feel like exceptions**, so people leave them out of plans and overspend on them ([Sussman & Alter, 2012](https://stern.nyu.edu/experience-stern/faculty-research/adam-alter-exceptional-expense)).
- **People avoid looking when it feels bad**, and shame makes it worse ([Olafsson & Pagel](https://www.nber.org/papers/w23945); [Gladstone et al., 2021](https://www.colorado.edu/business/faculty-research/2021/11/03/financial-shame-spirals-how-shame-intensifies-financial-hardship)).

## What pitwall does about it

| Choice | Why | Evidence |
|---|---|---|
| Every number sits next to **your usual** (day, week) | Spending shown against a benchmark cut discretionary spending ~15% in an in-app trial; neither piece worked alone ([Levi, 2026](https://www.cambridge.org/core/journals/journal-of-financial-and-quantitative-analysis/article/personal-financial-information-presentation-and-consumer-spending/FB3B05430DC8FFCEC2707C4161E83086)) | Moderate |
| **One morning email**, not a stream of alerts | Batched notifications beat constant ones ([Fitz et al., 2019](https://communities.springernature.com/posts/batching-notifications-can-improve-attention-well-being-and-productivity)); more alerts get fewer actions ([Ancker et al., 2017](https://link.springer.com/10.1186/s12911-017-0430-8)) | Moderate |
| **Pace as a range**, no "money left" number | An exact remaining figure led to more late-period spending in a budgeting app ([Ghosh & Huang, working paper](https://cepr.org/system/files/2022-08/Dynamic%20Budget%20Monitoring%20-%20When%20Access%20to%20Budget%20Feedback%20Leads%20to%20Increase%20in%20Spending%20-%20Anastasiya%20Pocheptsova%20Ghosh%20&%20Liang%20Huang.pdf)) | Weak-moderate |
| **Online orders rolled into one weekly number** | Small frictionless purchases are the ones that disappear | Design inference |
| **Subscriptions in yearly dollars**, price-hike and new-charge flags | Counters inattention and "pennies-a-day" framing ([Gourville, 1998](https://ideas.repec.org/a/oup/jconrs/v24y1998i4p395-408.html)) | Moderate |
| **Monday check-in** about unusual costs coming up | Prompting for one-offs reduced underestimates (Howard et al., 2022) | Moderate |
| **Low-cash warning** | Timely low-balance alerts cut overdraft charges 17-19% ([Grubb et al.](https://ideas.repec.org/p/boc/bocoec/1073.html)) | Strong |
| **Neutral tone**, no red "failed" states | Shame drives avoidance | Moderate |
| "Hours of work" framing is **opt-in and rare** | Opportunity-cost reminders have a small effect with signs of publication bias ([Maguire et al., 2023](https://ideas.repec.org/a/spr/jesaex/v9y2023i2d10.1007_s40881-023-00134-6.html)) | Weak |

## What works best, and isn't an app feature

Automation and commitment have the strongest evidence of anything here: moving money to savings or investments automatically on payday ([Thaler & Benartzi, 2004](https://econpapers.repec.org/RePEc:ucp:jpolec:v:112:y:2004:i:s1:p:s164-s187); [Ashraf et al., 2006](https://isps.yale.edu/research/publications/isps06-009)). Set that up at your bank; pitwall shows whether it's working.

## The Spending page, after looking at the best banking apps (Nov 2026)

| What works elsewhere | Where | What pitwall does |
|---|---|---|
| Income side by side with spending | Chase Spending Summary | "Came in / Went out" under the chart, in one sentence |
| This month as a running line against last month | Copilot | The pace chart: one glance says ahead or behind |
| A short review queue for new charges | Copilot "To review" | "To review": one tap per new charge, never a backlog |
| Every charge visible again (card and phone payments hurt less) | Monzo instant notifications | The review queue and the daily email bring each charge back into view |
| Yearly cost of a habit | Monzo | "Worth knowing": habit priced per year |
| What makes people quit: upkeep, piles of uncategorized charges, guilt | YNAB / Spendalyst reviews | No required categorizing, three insights at most, neutral tone |
