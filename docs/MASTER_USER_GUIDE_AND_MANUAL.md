# Mini-DIOS Plastics — User Guide & Operations Manual

> **What this document is:** A plain-language guide explaining what **Mini-DIOS Plastics** does, why it protects factory profit, and how to use every screen step by step.
> **Who it is for:** Factory owners, operations directors, production planners, shift supervisors, and finance leaders running injection molding, blow molding, or extrusion plants in Egypt and Saudi Arabia.
> **What it helps you do:** Turn your weekly list of presses, molds, resins, customer orders, and floor staff into a conflict-free production schedule, shift roster, and weekly profit plan in seconds.

---

## 1. Why Mini-DIOS Plastics Exists

Most plastics factories still plan their weekly production on spreadsheets or whiteboards, scheduling jobs simply by whichever order is due first. That feels logical on paper, yet it quietly drains profit every week through six everyday factory-floor realities:

1. **Costly Dark-to-Light Color Purges:** Moving a press from a light color (like Natural or White) to a darker color (like Blue, Red, or Black) takes a quick flush—about **25 minutes and 4 kg** of resin. Going backward from a dark color to a light color requires a deep barrel cleanout—roughly **2 hours 15 minutes and 32 kg** of virgin resin thrown away as purge scrap. Switching between incompatible plastics (such as moving between polyolefins like PP/HDPE/LDPE and PET, ABS, or PVC) wastes even more—around **3 hours and 48 kg**.
2. **Avoidable Mold Changeovers:** Hanging and stabilizing a different physical mold takes **80 to 155 minutes** of press downtime, creates **4 to 10 kg** of startup scrap, and keeps barrel heaters burning electricity while making zero sellable parts.
3. **Press and Mold Mismatches:** Assigning a hot-runner mold to a cold-runner press—or accidentally scheduling the same physical mold on two presses at once—causes floor delays and emergency reshuffling.
4. **Surprise Mold Maintenance Stops:** Running a mold past its safe shot-count limit risks expensive cavity damage and multi-day unscheduled downtime.
5. **Resin Pre-Drying Delays:** Moisture-sensitive resins like **PET** and **ABS** must be dried for hours (typically **6 hours**) before molding starts. Forgetting drying time leads to rejected batches and missed shipments.
6. **Peak Electricity Bills & Unmatched Shift Overtime:** Running heavy 500T–650T presses blindly through peak afternoon electricity hours (**13:00–17:00**, when power costs **40% more**) and keeping a rigid 6-day staff rotation regardless of how many presses or mold changes are actually running inflates both utility and payroll bills.

### Why Exact Mathematical Scheduling Beats Spreadsheets and Generic AI
- **Compared to spreadsheets:** Instead of sorting orders only by due date, Mini-DIOS tests thousands of combinations in seconds to group compatible molds, run colors cleanly from light to dark, protect export deadlines, and match floor technicians to actual changeover peaks.
- **Compared to generic AI chatbots:** Chatbots guess words—they cannot reliably solve factory schedules and often make arithmetic mistakes. In Mini-DIOS, **100% of schedules, shift rosters, and profit numbers are calculated by exact mathematical rules**—never guesswork—and you need **zero years of historical data** to start on Day 1.
- **Clear Cause-and-Effect Decision Rules:** Every floor policy (from light-to-dark color purging and food-grade zero-regrind rules to mold maintenance thresholds and shift staffing ratios) is organized into clear, auditable business rule tables, and every management priority slider traces directly through intermediate shop-floor metrics (purge scrap, changeover hours, container waiting time, and overtime hours) straight to weekly net operating profit.
- **Built for total privacy:** Your factory can run Mini-DIOS privately on its own local server (even with zero internet connection), keeping customer names, selling prices, and production volumes strictly inside your building.

---

## 2. Getting Started: Two Ways In

When you sign in, Mini-DIOS sends you to one of two clearly separated places, so sample numbers are never mistaken for your own plant.

### 2.1 Demo Factory Walkthrough (See the Results First)
The built-in sample plant (**Delta & Riyadh Polymer Packaging Plant**: 6 presses, 10 molds, 5 resin grades, 24 weekly orders, and 28 floor workers) now opens as a clearly marked **System Walkthrough**. An amber banner across the top reads *"Sample Factory Walkthrough"* so everyone in the room knows these are example figures, not your factory.

- Explore every screen, try any what-if, and watch the results change. Nothing you do here is saved, and the sample plant always returns to its original state. Press **`Reset walkthrough`** to start fresh at any time.
- The short guided tour runs only inside the walkthrough, so new visitors learn the screens on sample data.
- When you are ready, press **`Create My Own Plant Project`** on the banner to move to your own empty project.

### 2.2 Brand-New Project (Your Own Plant)
Prospects and pilot plants start on a clean **Brand-New Project** page. It shows no sample savings or sample orders. From here you have three choices:

- **`Start Guided Pilot Setup`** opens the 6-step Pilot Setup described below.
- **`Upload Plant CSV`** lets you bring in your presses, molds, resins, and orders from ready-made spreadsheet templates in one go.
- **`Explore Demo Factory Walkthrough`** takes you to the sample plant instead.

If you started a setup earlier, the page offers to **`Continue`** from the step where you stopped (for example *"step 3 of 6"*) or to discard that draft. Returning users who already saved a plant go straight to their most recent plant. If your saved plants cannot be reached for a moment, the page says so, keeps your work on this device safe, and offers **`Retry`**.

### 2.3 The 6-Step Pilot Setup
A plain-language form that walks you through your real plant, one topic at a time. A progress bar shows *"Step n of 6"*:

1. **Plant, shifts & tariffs:** plant name, currency (SAR or EGP), plan start date, shifts, weekly day off, electricity price, and the peak electricity window.
2. **Presses:** every press with its clamping force, hourly running cost, energy use, hot-runner support, and any planned maintenance window.
3. **Molds, resins & masterbatch:** each mold's required clamping force, cavities, cycle time, changeover time, maintenance interval, which presses can run it, plus your resin stock and color codes.
4. **Changeover & purge:** how long and how many kilograms it takes to clean between colors (light to dark, dark to light) and between resin types. Sensible defaults are filled in.
5. **Orders & export deadlines:** your work orders with quantities, due dates, and any port cut-off buffer for export orders.
6. **Review & Optimize My Plant:** Mini-DIOS checks everything, lists anything that needs fixing, then saves your plant and builds its first schedule.

What makes it safe to use on a real factory floor:
- **Checks as you type:** each step flags physically impossible or unusual values right away, in English or Arabic. Examples include a mold that needs more clamping force than any press can give, an unrealistic cycle time, a resin stock too small for the orders, or an electricity price that looks like it was typed in the wrong currency. Red items must be fixed before you continue; amber items are warnings.
- **Your answers are never lost:** the form saves itself on this device as you type. Closing the tab, reloading the page, or being signed out after a timeout does not lose your work. When you return, you continue exactly where you left off.
- **One click to try it:** **`Fill sample plant`** fills in a small example plant (2 presses, 3 molds, 4 orders) so you can see the full flow before typing your own data.
- **Spreadsheet shortcut:** at any step you can download the templates and import a spreadsheet instead.
- **No duplicates:** if the first schedule fails to finish (for example on a weak connection), pressing retry finishes the same plant rather than creating a second copy.

The older guided setup interview has been retired; the 6-step Pilot Setup replaces it.

---

## 3. The Simplified Workspace

The workspace has been redesigned so a plant manager can run the week from four screens and a handful of buttons. On the **Today** screen the number of buttons and controls dropped from **86 to 27**, and on the **People** screen from **366 to 44**. Nothing was taken away; less-used detail is folded away until you open it.

### 3.1 The Top Bar (Desktop) and Bottom Bar (Phone)
On a computer, everything sits on **one row** across the top:

- **Plant menu:** switch between your saved plants, start a **`+ New Plant Project`**, open the **Demo Factory Walkthrough**, open **`Plant data`** (your full editor for presses, molds, resins, orders, and plant rules), and open **`Decision checkpoints`** to roll back to any earlier version of the plant.
- **`Today`**, **`Schedule`**, **`People`**, **`Money`**: the four main screens. The **Today** button shows a small amber count of items that need your attention.
- **`Ask`**: one place for every question and what-if (see section 4).
- **`Share`**: one menu for sending results (see section 3.6).
- **`?`**: replays the quick tour.
- **`⚙` Plant settings:** the operating switches, currency, and session options (see section 3.2).
- **`Update plan`**: recalculates the press schedule, shift roster, profit report, and attention list in a few seconds. A small status pill next to it tells you, in plain words, whether the plan is up to date.
- **Language switch** (`ع` / `EN`) and **`Sign Out`**.

On a phone, the same four screens plus **Ask** sit in a **five-button bottom bar**. In Arabic the buttons read **اليوم** (Today), **الجدول** (Schedule), **الورديات** (Shifts), **الأرباح** (Profit), and **اسأل** (Ask). Every screen fits a phone without sideways scrolling, in both English and Arabic.

### 3.2 Plant Settings (`⚙`)
The four operating switches now live together in one panel. When a switch is on, a small chip appears under the top bar so you always know which modes are active.

- **Peak Tariff Avoid (`ON` / `OFF`):** Steers energy-heavy runs away from expensive afternoon peak electricity hours (default **13:00–17:00**, when power costs **40% more**) and shades those hours on the schedule.
- **Ramadan Shift (`ON` / `OFF`):** Pauses mold changeovers during the daily **18:00–20:00** Iftar window, switches floor staffing to **four 6-hour shifts** per day, caps weekly hours at **36 hours** (30 standard hours), and adjusts shift labor costs.
- **Auto PM (`ON` / `OFF`):** Lets the scheduler pick the cheapest, least disruptive window for required mold maintenance before a mold reaches its shot-count limit.
- **Container & WIP Sync (`ON` / `OFF`):** Coordinates multi-item export shipments that share a container, so one product does not finish days early and sit in the warehouse tying up cash.
- **Currency (`SAR` / `EGP`):** Converts every cost, price, wage, and profit figure instantly (default **13.0 EGP per SAR**).
- **Session options:** reset the plant to its starting state, and (for authorized administrators) open the **Admin** panel.

### 3.3 Today — Savings and What Needs You
A calm daily starting screen with three parts:

- **One headline savings number:** this week's plan compared with the traditional first-come-first-served (due-date) plan. In the sample plant it reads **SAR 16,528 per week** (exactly **16,527.84 SAR**), about **4.4%** of the weekly operating cost, or roughly **826,392 SAR per year** over 50 operating weeks. This is now the **same figure on every screen**, in the Executive Brief, in the printed PDF, and in the IE Engineer's answers. Tap **See breakdown** to see where it comes from: in the sample plant, **Labour 10,568**, **Energy 4,921**, and **Scrap 1,667** savings, with small offsets for **Resin (−0.84)** and **Work-in-progress holding (−628)**. Positive numbers are always savings, and negative numbers are always extra cost.
- **Needs your attention:** the red *"100/100 CRITICAL"* risk alarm has been replaced by a short list of the top three issues, each labeled **Today**, **This week**, or **Keep an eye**, and each with one clear action button such as **`Open People`**, **`See on Schedule`**, **`Ask for a fix`**, **`Check molds`**, or **`Open plant data`**. Press **`Show all`** to see the full list. When nothing needs you, it says so plainly.
- **This week on each press:** one bar per press showing hours running, hours lost to changeovers, and hours stopped, with the number of jobs. Tap **`Open Schedule`** to see the detail.

Below these, the **plant checks** are folded away until you open them: resin stock against this week's demand (including drying times such as 6 hours for PET and ABS), mold shot-count health (any mold at **95% or higher** is flagged for mandatory maintenance, such as Mold `M-04` in the sample plant, with a **`PM`** button to reset its counter after maintenance), and a data readiness check that names any blocking mistake before you update the plan.

### 3.4 Schedule — Every Job on Every Press
The visual 7-day (`Sun–Sat`) floor schedule:

- **`+ Add order`** and **`Edit orders`** sit right above the timeline, so a new or changed customer order is one tap away.
- **Optimized vs. Traditional Toggle:** switch between the optimized plan and the traditional due-date plan (both show total purge scrap kg) to see chaotic dark-to-light purges turn into smooth **Light → Dark** runs (`Natural → White → Yellow → Blue → Red → Black`) with batched molds.
- **Easy visual reading:** production blocks match the actual plastic color. Hatched amber blocks mark changeovers and purges, hatched red blocks mark breakdowns or maintenance, and hatched purple blocks mark mold maintenance windows. Peak electricity hours and Ramadan Iftar pauses are shaded when those modes are on.
- **Floor details:** each job shows a swatch of its color masterbatch and a badge with the clamping force its mold needs. Mold changes and color purges have different markers. Each press row shows how much better (or worse) it runs than the traditional plan, and follow-on jobs created after a breakdown carry a **REM** tag.
- **Zoom & hover:** toggle **`Fit Horizon`** vs. **`Detailed Zoom`** and tap any job for its start and end times, mold, resin, changeover time, and purge scrap.
- **Early warnings:** a compact risk summary flags export orders at risk, warehouse congestion, trapped export containers, and any resin silo projected to run low.
- **Order sequence (folded):** the full job-by-job execution table and the purge-scrap-by-resin charts are folded under **`Show order sequence`** until you need them.

### 3.5 People — Shifts and Crew
Automatically matches your floor crew to the solved press schedule:

- **Automatic press-to-people matching:** for every shift, Mini-DIOS calculates staffing directly from the schedule. Press operators scale with active presses (default 1 operator per 2 presses) and must be certified for the machines. There is 1 shift supervisor per active shift. QC inspectors and material handlers are 1 per active shift, plus 1 extra at heavy load (4+ presses) or when running moisture-sensitive PET/ABS. Mold technicians are scheduled whenever mold changes or maintenance happen (2 during heavy changeover peaks).
- **Workforce summary:** active vs. sick headcount, **Weekly Labor & Overtime Saved** (against a fixed 6-day rotation), overtime hours reduced, shift coverage %, and **100% rest-rule and labor-law compliance**.
- **Sick-callout rehearsal:** tap any worker to mark them sick, then press **`Re-Optimize Shifts`** to rebuild the roster and update the labor cost on the Money screen.
- **Roster and coverage chart:** every worker's 7-day schedule (`Morning`, `Afternoon`, `Evening` during Ramadan, `Night`, `OFF`, `LEAVE`, `SICK`) and a chart that spots any understaffed shift.
- **Worker directory (folded):** the full 28-worker directory, with leave days and machine certifications, now sits behind **`Edit workers`** so the screen stays short.

### 3.6 Money — Revenue, Savings and Profit
Your CFO-ready weekly financial statement:

- **1-Month Historical Backtest (Proof Engine):** upload 2–4 weeks of your actual press logs (or run the sample 30-day replay) and compare *Actual Factory History* against *Mini-DIOS Replay*.
- **Working-capital strip:** trapped container working capital, finished-goods warehouse peak load, work-in-progress holding volume, and its weekly holding cost.
- **Executive financial cards:** weekly recognized revenue (with any revenue at risk), optimized net profit and margin, **Total Weekly Savings** (the same headline number shown on Today), annualized savings, and the value of press hours freed by cutting changeovers.
- **Inline assumptions:** adjust weekly fixed overhead, scrap regrind recovery %, or annual operating weeks and watch every figure update.
- **Side-by-side weekly profit & loss:** recognized revenue minus direct resin, net purge scrap, energy and press operating cost, late penalties, inventory holding, direct floor labor and overtime (linked live to People), and fixed overhead, down to **Net Operating Profit** with no double-counting.
- **Per-order profitability:** search any customer or product and edit its selling price to see its true margin. When a breakdown split an order, its **REM** part counts inside the original order's profit, and the order is judged on time or late by when its final part ships.
- **Plan comparison:** pinned plans (A, B, C) appear side by side with their profit, scrap, delivery, overtime, and risk differences.

### 3.7 Share — One Menu for Every Output
Every way of sending results now lives in one **`Share`** menu:

- **Executive brief:** a one-screen boardroom summary with an **Owner / Chairman** view (institutional memory, cash and working capital unlocked, backtest results) and a **Plant / Production Manager** view (a *Decision Shield* that justifies overtime, relief staff, protected maintenance windows, and the true cost of rush orders). It now ends with a **Proof** section confirming every press, mold, resin, and maintenance rule was respected.
- **Print / PDF:** a clean, ink-friendly 1–2 page report in English or Arabic, including the same Proof section.
- **WhatsApp shift dispatch:** copy or share each shift's press run list, purge alerts, and assigned crew with floor supervisors.
- **Excel, CSV, and ERP file** exports of the full schedule and shift roster (ERP format suits Odoo or SAP Business One).

Every plan carries a short plan code and the time it was made, in both local factory time and universal time, so a supervisor holding a printout or a WhatsApp message always knows which version of the plan it is.

### 3.8 Quick Tour, Timeouts and Administrator Tools
- **Quick tour (`?`):** three short steps covering **Today** (savings and what needs you), **Schedule** (every job on every press), and **Ask** (quotes, what-ifs, and answers). The tour card never covers the button it is pointing to. Press **`Skip`** or the Escape key to close it.
- **Safe return after a timeout:** if your sign-in expires, Mini-DIOS returns you to the sign-in screen with a clear message in English or Arabic. Unsaved drafts, including a half-finished Pilot Setup, are restored as soon as you sign back in with the same access code.
- **For administrators only:** the **Admin** panel holds the live engine switcher, the planning depth choice (**Deep Optimal**, up to about 25 seconds, or **Fast Demo**, about 5 seconds), and the **Visual Decision Blueprint** (the cause-and-effect diagram, business rule tables, process flow, and readiness gates). The detailed constraint proof and audit trail also moved here, so day-to-day users see a simpler screen while the proof stays one click away in the Brief and PDF.

---

## 4. Using Ask: Copilot, IE Engineer and What-if (English & Arabic)

Press **`Ask`** in the top bar (or **اسأل** on a phone, or **`Ask for a fix`** on any *Needs your attention* card). One drawer holds three tabs: **Copilot**, **IE Engineer**, and **What-if**. Ask replaces the separate Copilot and Ask IE buttons of earlier versions.

### 4.1 Copilot: "What if?" in Plain Language
Examples you can type, or tap as starter chips:
- *"Press 500T breaks down for 18 hours on Tuesday."*
- *"HDPE supply is cut by 35%—boost non-food regrind to cover it."*
- *"Add an urgent 40,000-piece White Cap export order due Thursday."*
- *"Compare Lowest Purge Scrap vs. Zero Late Exports."*
- *"Why is Mold M-04 a bottleneck?"*
- *"What happens to shift coverage and profit if 2 Mold Technicians and 3 Press Operators call out sick on Tuesday?"*

Every answer is calculated by the exact same deterministic scheduling engine—never guessed by an AI chatbot. At the top of every simulation card, a highlighted **Commander-Grade Financial Trade-Off Analysis** box summarizes the exact **Cost Paid** versus **Value Protected** and the **Net Financial Gain** in `EGP` or `SAR`. From any Copilot response, you can press **`Pin for Comparison`** to add it to your side-by-side comparison, or **`Apply This Scenario to Dashboard`** to push the complete updated plant (relief workers, replenished resin, priority settings, press schedule, shift roster, weekly profit & loss, and attention list) live across all four screens. Four ready-made **Shop-Floor Shock** buttons, in English and Arabic, let you rehearse the most common bad days in one tap:
- **Press Breakdown 8h:** the 350-ton press stops for 8 hours on Tuesday.
- **Resin Shortage: PP −30%:** polypropylene supply drops by 30% and its price rises by 15%.
- **Ramadan Shift (6h):** switches the week to Ramadan working hours.
- **Peak Tariff +25%:** afternoon peak electricity becomes 25% more expensive.

As soon as you apply a scenario, a **Before → After Summary Banner** shows how exports at risk, shift coverage, and understaffed slots changed, and clearly explains if any physical floor limit (such as available headcount or virgin resin stock) still needs attention.

### 4.2 IE Engineer: "Why Does the Plan Look Like This?"
Ask *why* the plan looks the way it does. For example: *"Why is order 9 on the 350-ton press?"* or *"Why did we purge on Tuesday?"*. The answer is written in plain English or Arabic and quotes the real numbers from your current plan, such as the order and press names, clamping force, purge kilograms, changeover hours, the purge rule that applied, and the savings in SAR or EGP (always the same headline savings number shown on Today). Questions are limited to 500 characters, and asking one never slows down or interrupts a schedule being calculated.

### 4.3 What-if: Trade-Offs, Scenarios and Rush-Order Quotes
On a computer, the What-if tab opens as a wide panel (about 1,100 pixels) so the full scenario tools fit comfortably:

- **Quote Rush Order bar:** at the top, price an urgent customer inquiry and see its delivery date **without changing the live schedule**. Mini-DIOS answers *"Can we take this 40,000-piece rush order, when will it finish, what is our true break-even unit price, and whose order gets delayed?"* The break-even price counts every real cost of the job: resin, color masterbatch, packaging, startup scrap, the electricity for the exact hours it would run (including the afternoon peak surcharge), color purges, overtime, and the cost of delaying anyone else. If the offered price falls below that floor, the quote is flagged so sales never accepts a loss-making job by accident. You get a color-coded verdict (`Green: Ships On Time`, `Amber: Ships Late / Cut-Off Impact`, `Red: Exceeds Capacity / Resin Deficit`), itemized extra costs, and the exact list of **Bumped Confirmed Orders**, then choose **`Discard Quote`** or **`Accept & Add to Live Schedule`** (which also saves a Decision Checkpoint).
- **Savings cards:** total cash saved, purge resin scrap cut (kg), changeover hours saved, and on-time in-full delivery (`OTIF %`) against the traditional due-date plan.
- **4 Priority Sliders:** **Purge & Changeover**, **Export OTIF**, **Energy Cost**, and **Working Capital**, or one of four presets (`Balanced Plant`, `Min Purge Scrap`, `Zero Late Exports`, `Min Electricity`).
- **Custom Scenario Composer:** combine as many disruptions as you want:
  - **Press Breakdown:** take any press offline at any hour for any duration. When a breakdown happens partway through the week, finished work stays as it was and unaffected presses keep their runs. Only the interrupted job is split: the part already made is kept, and the remainder becomes a follow-on job marked **REM** that the scheduler places wherever it fits best. An unknown press name is reported clearly instead of guessed.
  - **Locked jobs that could not be kept:** if a change forces Mini-DIOS to release a job you had locked, an amber banner lists exactly which jobs moved and why.
  - **Resin Shock:** cut virgin stock by a percentage, simulate a price spike, or raise the **Non-Food Regrind Cap** (up to 40% for industrial orders while food and pharma orders stay strictly at 0%).
  - **Rush Order** and **Mold PM Lock.**
- **Pin & Compare (A vs. B vs. C):** press **`Pin Scenario`** to freeze the current plan as **Plan A**, run an alternative, pin it as **Plan B** (or **C**), and compare profit, scrap, delivery, overtime, and risk side by side. The best option is marked automatically and can be promoted with one click.
- **Container & warehouse sync:** peak warehouse use, trapped container working capital, work-in-progress staging, and container staging spread across multi-item export shipments.

---

## 5. Common Questions & Quick Fixes

- **I am looking at the Demo Factory. Is that my plant?** No. The amber *Sample Factory Walkthrough* banner means you are viewing example data. Nothing you change there is saved. Press **`Create My Own Plant Project`** to start your own.
- **I closed the browser halfway through Pilot Setup. Is my work gone?** No. Your answers are saved on your device as you type. Open Mini-DIOS again and press **`Continue`** on the Brand-New Project page to resume at the same step.
- **Why can't I go to the next Pilot Setup step?** Something on the current step is marked red, such as a mold heavier than any press can clamp or a missing due date. Fix the red items and the **`Next`** button becomes available. Amber items are only warnings.
- **Why is the "Update plan" button disabled?** A blocking data error was found (for example, an order assigned to a press that is marked down). Open the plant checks on **Today**, or **`Plant data`** from the plant menu, to see which item needs fixing.
- **Where did the six numbered tabs go?** They were merged into four screens: **Today**, **Schedule**, **People**, and **Money**. Plant data moved to the plant menu, and the trade-off and scenario tools moved into **Ask → What-if**.
- **Why does an order appear as "Unscheduled (Resin Cap)"?** The virgin resin needed for production and purging exceeds the stock on hand for that grade. Increase virgin stock in **`Plant data`**, or raise the **Non-Food Regrind Cap** in **Ask → What-if** to free virgin resin for food and export orders.
- **Why does Mold M-04 have a purple maintenance block at the start of the week?** In the sample plant, `M-04` is at **96.4%** of its rated shot life (above the 95% safety limit). Turn **`Auto PM`** on in **`⚙` Plant settings** to let the scheduler place that maintenance in the cheapest gap, or press **`PM`** in the mold checks on **Today** once maintenance is done.
- **Why does the savings figure look the same everywhere?** By design. Today, Money, the Executive Brief, the PDF, and the IE Engineer all report one headline savings number, so owners and managers never argue over which figure is right.
- **Can a planner accidentally allow recycled regrind in a food or pharma order?** No. Any order set to **0% maximum regrind** is strictly protected—even during a plant-wide regrind boost.
- **How does a supervisor know the WhatsApp message is the latest plan?** Every dispatch message carries a short plan code and the time the plan was made. If a shift has no runs, the message says so plainly instead of showing the whole day.
- **What does the "REM" tag mean?** It marks the remaining quantity of an order interrupted by a mid-week press breakdown. It is the same customer order, finished later on whichever press suits it best.
- **Does Mini-DIOS still work if our factory has no internet connection?** Yes. All scheduling, shift rostering, financial math, attention alerts, and Copilot simulations run 100% locally inside your factory server with zero internet required.


---

*For developers and IT teams: see the separate Technical Reference document.*
