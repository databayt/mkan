# Pricing: the rent study and the fair-price model

> Source of truth for `scripts/pricing/`, `src/lib/pricing/` and the `price-model:v1` JSON. Every number
> below was produced from prod on **2026-11-29** (read-only), 1,198 clean ads from
> 2026-10-17 to 2026-11-29. Re-run `pnpm pricing:dataset && pnpm pricing:train` and
> `pnpm pricing:report` to refresh them; the tables here are regenerated from those files.

## In one page

- We have 1,354 monthly broker ads with a price. After cleaning, **1,198** remain. They span **1.4 months**, so nothing here is a long-run trend.
- **The same word "rent" hides very different homes.** A single room, an apartment and a villa do not belong in one median. The unit type is read from the ad's words, not from the `propertyType` column. That column is wrong for homes like K6972.
- The model predicts **ln(rent)** from unit type, beds, baths, furnishing, source and a shrunk effect for the district, sector and neighbourhood. It returns a **fair range** (80%), not a point.
- On the newest 20% of ads (never seen in training) the winner (**Hedonic ridge (area model)**) has a **median error of 30.7%**, and **86.7%** of those homes fall inside the 80% range. The range is the honest part. The point estimate is only a rough guide: **it misses the 25% target** (sections 5 and 11).
- **K6972** (70k, "1-room house with bathroom in Gikondo") is a **room**, not a villa. Its fair range is 64,667–277,043 RWF around 133,849, z = -1.14: **fair**. Price alone does not make it a scam. (Section 9.)

## 1. The data and how it was cleaned

Source: `Listing` joined to `Location`, `rentPeriod = MONTHLY` with a price. Nightly Airbnb homes (4,687) are out. All prices were already in RWF (no USD rows survived; the converter is in the code at 1450 RWF per USD and fires 0 times). Each ad is dated by `postedDate`, else `createdAt` (`postedDate` is empty on every row, so this is the day the ad entered our database).

Rules run in this order; a row is counted against the first rule that drops it (`src/lib/pricing/clean-pure.ts`, tested):

| rule | what it removes | rows dropped |
|---|---|---|
| `no-price` | no monthly price, or zero | 0 |
| `no-place` | no usable latitude/longitude | 0 |
| `nightly-ad` | the ad is a nightly / Airbnb-style stay filed as monthly | 7 |
| `non-residential` | a shop, office, store, hall or plot of land, not a home | 6 |
| `price-range-ad` | a price band for several units ("rooms from 20k to 120k") | 5 |
| `for-sale` | price above 15,000,000 RWF a month: a sale price read as rent | 17 |
| `too-low` | price below 15,000 RWF a month: a daily rate, a deposit or a typo | 0 |
| `duplicate` | the same home re-posted (same beds, type, district, place, price within ~5%): newest kept | 121 |
| **kept** | | **1,198** of 1,354 |

Two more things happen to the rows that stay:

- **Missing beds** (36 homes) are read from the title ("3BR", "4-bedroom") and otherwise set to the median for the unit type. Missing baths use the type's median. **Missing furnishing is its own level** ("not stated"), never a guess. It matters: 390 homes do not say.
- **Outliers are flagged, not deleted.** Inside each (unit type x beds) cell, the robust z of ln(price) is (ln p - median) / (1.4826 x MAD), with MAD floored at 0.25. A home with |z| > 2.5 gets `outlier = 1` (61 homes). The scam lane reads the flag. The model is still fitted on them, and a test shows trimming them did not help.

### Unit type from the words

`propertyType` is unreliable (K6972 is stored as `Villa`). `src/lib/pricing/unit-type-pure.ts` is a rule table over the title and description in English, Kinyarwanda and French (first match wins; tests use real titles):

| type | words that fire it |
|---|---|
| room_salon | "icyumba na salon", "chambre salon", "room and sitting room / parlour" |
| studio | "studio" |
| room | "single room", "self-contained room", "icyumba", "chambre", "bedsit", "1-room house" (but **"4-room house" is a 4-bedroom house**) |
| villa | "villa" / "mansion", with 3+ bedrooms or unknown |
| apartment | "apartment", "appartement", "flat", "penthouse" |
| house | "house", "home", "inzu", "maison", "duplex", "bungalow", "own gate / compound" |

The title decides. The description is read only for the strong phrases, because every description says "living room" and "bedroom". If both are silent the `propertyType` and then the bedroom count decide. Rules fired on the kept homes: title 1285, propertyType 33, description 1. Result: apartment 408, house 566, villa 143, room 60, studio 20, room_salon 1. **room_salon is almost empty** (one home): there is no "icyumba na salon" in this market's ads, so it is pooled with `room` in every model.

## 2. The study: what homes cost

All numbers are asking rents in RWF a month. "k" is thousand.

### By unit type (whole city)

| unit type | homes | median | IQR (p25 - p75) | p10 - p90 |
|---|---|---|---|---|
| room (incl. 1 room_salon) | 61 | 200k | 130k – 400k | 100k – 500k |
| studio | 20 | 340k | 188k – 462k | 145k – 582k |
| apartment | 408 | 728k | 500k – 1.16M | 328k – 1.82M |
| house | 566 | 800k | 400k – 2.17M | 250k – 3.19M |
| villa | 143 | 800k | 450k – 2.17M | 350k – 4.35M |

The spread inside one type is already wide (a house runs 250k to 3.19M from p10 to p90). That is what bedrooms, furnishing and area explain in section 4. Across all types the clean p10 - p90 is 250k - 2.9M, and the median 700k; there is no single "Kigali rent".

### The 20 busiest sectors

Median, IQR and p10 - p90 are over all unit types. The right-hand columns are the median per type, with homes in brackets. A median with 3 homes is a guess, which is exactly why section 3 shrinks it. 188 homes have no sector (district only) and are not in this table.

| sector | homes | median | IQR | p10 - p90 | apartment | house | villa | room |
|---|---|---|---|---|---|---|---|---|
| gasabo/kimironko | 160 | 1.00M | 595k – 2.05M | 300k – 3.02M | 800k (53) | 1.50M (86) | 1.00M (19) | 110k (2) |
| kicukiro/kanombe | 117 | 600k | 350k – 800k | 250k – 1.36M | 750k (27) | 500k (61) | 475k (24) | 350k (5) |
| gasabo/remera | 105 | 1.40M | 600k – 2.80M | 350k – 3.90M | 900k (57) | 2.20M (36) | 2.72M (10) | 800k (1) |
| gasabo/kinyinya | 99 | 1.62M | 800k – 2.90M | 440k – 3.80M | 1.02M (36) | 2.23M (48) | 2.54M (12) | – |
| kicukiro/kagarama | 69 | 900k | 600k – 1.45M | 390k – 2.22M | 900k (19) | 900k (43) | 2.00M (3) | 500k (4) |
| kicukiro/kigarama | 65 | 700k | 435k – 2.61M | 238k – 4.35M | 500k (23) | 1.16M (25) | 3.00M (11) | 500k (3) |
| gasabo/gisozi | 56 | 600k | 400k – 1.00M | 290k – 1.32M | 788k (24) | 475k (22) | 785k (6) | 20k (1) |
| gasabo/kacyiru | 55 | 800k | 350k – 2.22M | 200k – 4.18M | 800k (21) | 1.73M (24) | 6.22M (4) | 250k (5) |
| nyarugenge/nyamirambo | 43 | 300k | 200k – 475k | 130k – 780k | 400k (15) | 250k (17) | 525k (6) | 120k (3) |
| kicukiro/niboye | 43 | 800k | 600k – 1.40M | 400k – 1.79M | 725k (19) | 900k (21) | 1.74M (3) | – |
| kicukiro/gikondo | 39 | 350k | 210k – 600k | 150k – 720k | 475k (12) | 300k (17) | 500k (4) | 160k (6) |
| gasabo/kimihurura | 37 | 1.20M | 700k – 2.20M | 500k – 2.74M | 1.05M (18) | 1.77M (17) | 1.00M (2) | – |
| nyarugenge/kigali | 26 | 500k | 362k – 600k | 275k – 800k | 450k (6) | 600k (7) | 525k (8) | 500k (3) |
| kicukiro/masaka | 22 | 325k | 180k – 500k | 121k – 690k | 250k (3) | 500k (9) | 300k (2) | 215k (8) |
| nyarugenge/nyarugenge | 21 | 2.25M | 1.00M – 3.00M | 550k – 3.70M | 1.50M (6) | 2.48M (12) | 8.90M (1) | 200k (1) |
| gasabo/rusororo | 17 | 1.16M | 800k – 1.30M | 420k – 1.75M | 1.16M (5) | 1.20M (11) | 870k (1) | – |
| gasabo/bumbogo | 9 | 450k | 400k – 500k | 340k – 520k | 500k (1) | 350k (3) | 475k (4) | 500k (1) |
| kicukiro/gahanga | 9 | 500k | 400k – 700k | 390k – 710k | 700k (2) | 475k (6) | 400k (1) | – |
| kicukiro/kicukiro | 8 | 300k | 288k – 375k | 229k – 465k | 400k (4) | 275k (4) | – | – |
| kicukiro/nyarugunga | 2 | 750k | 525k – 975k | 390k – 1.11M | – | 750k (2) | – | – |

Read the table with care: sectors are not equal in mix. A sector with more apartments has a higher all-type median than one with more houses.

## 3. The maths, step by step

Symbols: **p** is a monthly rent in RWF; **y = ln p**; **i** is a home; **c** a cell; **n_c** the number of homes in the cell; **ȳ_c** their mean y.

### 3.1 Work in log rent

Rents are right-skewed (a few huge ones) and effects multiply: "furnished adds about 50%", not "adds 300k". The natural log turns multiplication into addition, so a straight-line model is the right shape. An effect β on y reads as a percentage with **e^β - 1**.

### 3.2 Area statistics with partial pooling (empirical Bayes)

A cell is (sector, unit type). With 3 homes its mean is noisy, with 160 it is solid. We blend it with its parent (the district's mean for that type, which is itself blended toward the city's):

```
mu_hat_c = ( n_c * ybar_c + k * mu_parent ) / ( n_c + k )        k = sigma2_within / tau2_between
```

- sigma2_within is how much homes differ inside a cell; tau2_between is how much the cell means differ from each other. Both come from the data (method of moments, pooled over unit types after taking out each type's mean): sigma2_within = 0.622, tau2_between = 0.344, so **k = 1.81**.
- Meaning: a cell counts for itself in proportion to n and leans on its parent with the weight of **k = 1.8 homes**. A cell of 3 homes keeps 3/(3+1.8) = 62% of its own mean. A cell of 160 keeps 99%.

Hand-computed (the test suite pins this): n = 4, ȳ = 12.0, parent 11.0, k = 4 gives (4 x 12 + 4 x 11) / 8 = **11.5**.

Real examples (the six cells where shrinkage moved the number most; sector x type, at most 6 homes):

| sector | type | homes | raw median | shrunk estimate (a geometric mean, so it is not exactly comparable with a median) |
|---|---|---|---|---|
| gasabo/ndera | house | 1 | 400,000 | 806,225 |
| kicukiro/gatenga | house | 1 | 250,000 | 476,930 |
| gasabo/bumbogo | house | 3 | 350,000 | 551,896 |
| gasabo/nduba | house | 1 | 600,000 | 931,369 |
| gasabo/rusororo | apartment | 5 | 1,160,000 | 778,687 |
| kicukiro/masaka | apartment | 3 | 250,000 | 366,988 |

K6972's cell: sector `kicukiro/gikondo`, rooms. 6 rooms there with mean ln p = 12.099 (179,756 RWF geometric mean). The Kicukiro parent (36 rooms) is shrunk toward the city's rooms (61 homes, 206,762 RWF): mu_district = (36 x 12.427 + 1.81 x 12.239) / (36 + 1.81) = 12.418. Then mu_cell = (6 x 12.099 + 1.81 x 12.418) / (6 + 1.81) = **12.173**, i.e. **193,526 RWF**. The full per-area table is in `model.json -> stats` with median, p25, p75, p10, p90, n and the shrunk value.

### 3.3 Comparables (the "nearest homes" idea)

Take the **k = 10 nearest homes of the same unit type with beds within +-1** (found with the haversine distance d in km, in one SQL query). Each gets a weight

```
w_i = 1 / (d_i + 0.3 km)^2  *  exp( - age_i / 90 days )
```

The 0.3 km offset stops a neighbour at distance 0 from getting an infinite weight. A home 0.2 km away today weighs 4; at 1.7 km it weighs 0.25; a 90-day-old ad weighs 37% of a fresh one. The estimate is the **weighted median** of their ln(rent): sort by value and take the point where cumulative weight reaches half. It is explainable: "7 similar homes within 1.4 km rent for 90 - 130k".

Two facts about our data make plain comparables weak (measured, section 5):

1. **Most locations are sector or district centres, not exact pins** (the dataset has only 314 homes with a neighbourhood). Most neighbours therefore sit at distance 0, and distance cannot separate them.
2. **Plain comparables ignore furnishing, baths and source**, which move rent by 50 - 70% (section 4).

So the deployed version uses **adjusted comparables**: each neighbour's ln(rent) is moved to the query home's beds, baths, furnishing, gate and source with the fitted coefficients before the median is taken: y_i* = y_i + f(this home) - f(neighbour i). It improved the calibration error from 45.0% to 38.0%. With fewer than 3 usable comparables, the comparables step is skipped and the area model answers alone.

### 3.4 The hedonic regression (the area model)

```
y = b0 + b_type + b_beds*beds + b_baths*baths + b_furn + b_gate + b_source + u_district + u_sector + u_neighbourhood + b_t*t + e
```

fitted by **ridge** least squares. The area effects u are *random effects*, shrunk toward 0 by an extra penalty per level, set from the same formula as 3.2: the penalty on a level is its **k = sigma2/tau2**:

| level | k (penalty) | what it says |
|---|---|---|
| district (3) | 84 | the three districts barely differ once type, beds and furnishing are in: the effect is almost fully shrunk |
| sector | 3.1 | sectors do differ: a sector counts as 3.1 homes' worth of prior |
| neighbourhood | 8.2 | neighbourhood adds a little on top |

The fixed terms get a tiny penalty (0.01) for numerical stability only. The ad-age term b_t is fitted to take composition drift out of the other coefficients, and is **not extrapolated**: predictions are as of the newest ad date.

### 3.5 Blend and choose by evidence

Candidates: plain kNN, adjusted kNN, the hedonic model alone, a 50/50 blend in log space (0.5 x hedonic + 0.5 x adjusted kNN), and gradient boosting. The data is split **by time**, never at random, because the job is to price *new* ads:

| slice | homes | ads from |
|---|---|---|
| fit (oldest 65%) | 779 | 2026-10-17 |
| calibration / selection (next 15%) | 179 | after the fit slice |
| **test (newest 20%)** | 240 | latest two weeks |

The model is chosen on the **calibration slice**, so the test slice stays clean for the report. Gradient boosting would only be kept if it beat the winner on both slices. It cannot ship to the Worker (it is not a few coefficients), so it is a yardstick.

Metrics: **MdAPE** (median of |estimate - price| / price), **MAE** in RWF, the **share within +-20%**, and the **coverage** of the 80% range.

### 3.6 A range, not a point: split conformal prediction

On the calibration slice take the residuals r_j = |y_j - y_hat_j| (in log). With n of them, **q = the ceil((n + 1) x 0.8)-th smallest**. The fair range for a new home is

```
low = exp( y_hat - q )        high = exp( y_hat + q )
```

No assumption about the shape of the errors is needed; about 80% of new homes land inside. A synthetic test (normal errors, 600 calibration points, 20,000 new points) lands between 77% and 83%. For the shipped model **q = 0.727** (from 419 out-of-sample residuals: the calibration and test slices of the time split), so the range runs from **x0.48 to x2.07** around the estimate. That width, a factor of about 4.3 from low to high, is the real uncertainty of pricing a home from its words alone.

### 3.7 The z-score and the verdict

```
z = ( ln(price) - ln(estimate) ) / sigma_hat          sigma_hat = q / 1.2816     (1.2816 is the 90th normal percentile)
```

so **|z| < 1.2816 is exactly "inside the 80% range"**. Thresholds (`src/lib/pricing/predict-pure.ts`):

| z | verdict | meaning |
|---|---|---|
| z <= -1.2816 | `good_deal` | below the fair range |
| -1.2816 < z < +1.2816 | `fair` | inside it |
| z >= +1.2816 | `above` | above it |
| z <= -2.5 | also `tooGood = true` | so far under the area that it is a question for the broker, not a bargain. The scam lane reads it. **Price alone never calls a scam.** |

### 3.8 The area index and "next month"

See section 8: with 1.4 months of data there is no forecast to make.

## 4. What the model learned

Fitted on all 1,198 homes (coefficients are on ln rent; the last column is e^b - 1). Baseline: an apartment, 0 bedrooms, no baths, furnishing not stated, from TikTok, in an unlisted area; intercept 11.913.

| term | coefficient b | effect on rent |
|---|---|---|
| room (vs apartment) | -0.554 | -42.6% |
| studio (vs apartment) | -0.113 | -10.7% |
| house (vs apartment) | -0.200 | -18.1% |
| villa (vs apartment) | -0.113 | -10.7% |
| one more bedroom | +0.253 | +28.8% |
| one more bathroom | +0.226 | +25.4% |
| furnished (vs not stated) | +0.512 | +66.9% |
| stated unfurnished (vs not stated) | +0.096 | +10.1% |
| own gate / compound in the ad | -0.013 | -1.3% |
| ad came from the web, not TikTok | +0.391 | +47.8% |
| per 30 days of ad age (older to newer) | -0.042 | -4.1% |

How to read it:

- **Furnished is worth about +67%** over "not stated", and "stated unfurnished" about +10% ("not stated" is mostly an unfurnished home that did not bother to say so).
- **The web source is +48%.** Web ads ask more for the same home on paper. It is a selection effect (who advertises where), not something a landlord can charge for.
- A bedroom adds **29%**, a bathroom **25%**. A room is **43% below** an apartment with the same other terms.
- Houses and villas read *below* apartments here (-18%, -11%) once beds, baths and furnishing are held fixed: the beds term already pays for the size, and a Kigali house with the same beds rents for less than an apartment in the centre.
- The ad-age term is -4.1% per 30 days, but see section 8: it is within noise.
- Area effects (sector, after everything else): highest nyarugenge +50%, kacyiru +48%, kimihurura +32%, kinyinya +31%, remera +26%; lowest bumbogo -21%, nduba -24%, jabana -28%, nyamirambo -30%, gahanga -33%. All are shrunk (section 3.4).

## 5. How good is it? (the time holdout)

Fit on 779 older ads, select on 179, **test on the newest 240**.

| model | MdAPE (calibration) | **MdAPE (test)** | MAE test (RWF) | within +-20% (test) | 80% range coverage (test) | q |
|---|---|---|---|---|---|---|
| kNN, plain weighted median | 45.0% | 50.0% | 709,308 | 18.8% | 77.1% | 0.956 |
| kNN, adjusted comparables | 38.0% | 39.7% | 591,271 | 27.1% | 81.7% | 0.833 |
| Hedonic ridge (area model) **(winner)** | 34.1% | 30.7% | 454,371 | 32.5% | 86.7% | 0.805 |
| 50/50 blend (hedonic + adjusted kNN) | 35.4% | 32.6% | 484,406 | 32.1% | 86.2% | 0.833 |
| Gradient boosting (sklearn HistGB) | 35.4% | 33.2% | 484,565 | 31.2% | 83.3% | 0.792 |

The winner on the calibration slice is **Hedonic ridge (area model)**. The hedonic model and the blend are within noise of each other (the gap is 2.0 points on the test slice). Gradient boosting did **not** beat the winner on both slices, so it is not kept. kNN found 3 or more comparables for 100% of test homes.

Calibration of the winner on the test slice, by district and by type (groups under 5 homes are left out; Nyarugenge and rooms are tiny):

| district | homes | MdAPE | median bias (est - price) / price | 80% coverage |
|---|---|---|---|---|
| gasabo | 102 | 33.9% | 12.3% | 85.3% |
| kicukiro | 117 | 29.3% | 9.7% | 87.2% |
| nyarugenge | 17 | 11.4% | -2.3% | 100.0% |

| unit type | homes | MdAPE | median bias | 80% coverage |
|---|---|---|---|---|
| apartment | 94 | 32.5% | 4.8% | 91.5% |
| house | 94 | 28.9% | 16.5% | 84.0% |
| room | 8 | 17.1% | -5.5% | 100.0% |
| villa | 40 | 39.9% | 7.2% | 77.5% |

Out-of-fold over all 1,198 homes (5-fold, every home scored by a model that did not see it; this is what the z-scores below use): MdAPE **33.0%**, within +-20% **30.2%**, 80%-range coverage **83.0%**.

What this says, in plain words:

1. **The range is trustworthy; the point is not precise.** Coverage is at or a little above the promised 80% (test 86.7%, out-of-fold 83.0%). A typical estimate is 31% off. Cause: no floor area in the data, area known only to sector, and quality (finish, road, view) that the ad text does not carry.
2. **On the newest ads the estimate runs about 9% above the asking price at the median.** Newer ads ask less than the model expected (see the trend in section 8). Not significant yet, but one to watch.
3. Everything above is *asking* prices, not agreed rents.

## 6. How to read the fair range

- "Fair range 90 - 190k" means: if you drew a new, similar ad from this market, **about 4 in 5 would ask a price inside it**. One in 5 would fall outside, half of those above and half below.
- The range is a **ratio** (x0.48 to x2.07), so it widens for dearer homes in RWF. It is the same width in every area (one q for the whole city). The per-district table shows that is about right.
- **Below the range** means "worth a question", not "a scam". A scam asks about the money later, and the room-vs-villa mistake (K6972) shows a price can look far off for a benign reason.
- **Inside the range with comparables n >= 5** is the strongest "fair" the tool can say. With no comparables the answer rests on the area model only and the tenant-facing line should say so.

## 7. The API for the other lanes

All pure functions are in `src/lib/pricing/predict-pure.ts` (Worker-safe, no imports beyond types). The model JSON is stored once at WaState `price-model:v1` by `pnpm pricing:train -- --save`.

```ts
import { priceCheck, loadPriceModel } from "@/lib/pricing/price-check";

const model = await loadPriceModel(db);              // WaState price-model:v1, cached 10 min; null before the first --save
const c = await priceCheck(db, model, { listingId: 6972 });
// or: priceCheck(db, model, { features: { unitType: "apartment", bedrooms: 1, furnished: true,
//        district: "kicukiro", sector: "kicukiro/niboye", lat, lng }, price: 150_000 })
```

```ts
interface PriceCheck {
  estimate: number; low: number; high: number;        // RWF a month, the 80% fair range
  n: number;                                          // comparables found (shown or used)
  method: "hedonic" | "blend" | "knn_adj";            // what the estimate came from (model.winner)
  hedonic: number; comparablesMedian: number | null;  // the two parts
  areaLevel: "neighbourhood" | "sector" | "district" | "city";
  price: number | null;                               // the asking price judged
  verdict: "good_deal" | "fair" | "above" | null;     // null when no price was given
  z: number | null; tooGood: boolean;                 // z <= -2.5
  unitType: UnitType; comparables: Comparable[];      // each: id, code, title, price, km, ageDays, ...
  modelVersion: number;
}
```

Lower-level: `predictPrice(model, features, comps?) -> PriceEstimate`, `judgePrice(model, price, estimate) -> { z, verdict, tooGood }`, `fetchComparables(db, { lat, lng, unitType, bedrooms, excludeId }, model) -> { comparables, weightedMedian }`, `inferUnitType({ title, description, propertyType, bedrooms }) -> { type, rule }`. Parity check, TypeScript vs Python hedonic over all homes: max relative gap TS vs Python hedonic over 1198 homes = 0.0011%.

## 8. The monthly area index and "next month"

The index is the mean log-residual of the hedonic fit *without* its month term, by calendar month, rebased to the sample mean = 100. Needs **at least 6 months** of history before a forecast is honest. We have **1.4**, so `forecast_ready = false`:

| month | homes | city index |
|---|---|---|
| 2026-10 | 476 | 101.4 |
| 2026-11 | 722 | 99.1 |

Fitting a straight trend gives **-4.1% a month** for the city, with a 95% interval of **-11.8% to +4.3%**: the interval contains zero, so there is **no evidence of any change**. By district:

| district | homes | trend a month | 95% interval |
|---|---|---|---|
| gasabo | 570 | -0.8% | -13.0% to +13.0% |
| kicukiro | 459 | -8.7% | -19.1% to +3.0% |
| nyarugenge | 123 | -11.0% | -27.2% to +9.0% |

Do not quote a next-month price. Re-check once the data covers a full season; one more month of scraping is not enough and a seasonal swing needs a year to separate from noise.

## 9. Worked example: K6972

K6972: "1-room house with bathroom in Gikondo", 70,000 RWF a month, stored as `Villa`, 5,475 views, 127 likes; the broker quoted 80k, said "Yes" on 11-23, then "Taken" on 11-26.

1. **Unit type.** Title rule `1-room` fires before any house or villa word: **room**. (`propertyType` said `Villa`; a "4-room house" would still be a house.) Beds 1, baths 1, furnishing not stated, source TikTok, sector `kicukiro/gikondo`.
2. **Against the wrong group.** Gikondo's all-type median is 350,000 RWF over 39 homes: 70k looks **80% under**. That is the comparison that made it look like a scam.
3. **Against the right group.** The hedonic model for a room in that sector is **133,849 RWF**. The ten nearest comparables (same type, beds +-1, de-duplicated, weighted by 1/(d+0.3)^2 x e^(-age/90)):

| ref | title | km | age (d) | beds | price |
|---|---|---|---|---|---|
| #6450 | 1-bedroom self-contained unit in Gikondo-Kimisange | 0.00 | 26 | 1 | 170,000 |
| #6779 | Single room with bathroom in Gikondo | 0.00 | 15 | 1 | 120,000 |
| #6587 | 1-bedroom unit for rent in Gikondo | 0.00 | 22 | 1 | 150,000 |
| #6800 | 1-bedroom home with living room in Rebero/Bisambu | 2.22 | 15 | 1 | 100,000 |
| #6928 | Single self-contained room in Masaka town | 3.24 | 11 | 0 | 200,000 |
| #5896 | Furnished room in Kigali | 3.73 | 41 | 1 | 20,000 |
| #5794 | 1-bedroom room with parking in Kigali | 3.73 | 42 | 1 | 180,000 |
| #6512 | Room in murugarama | 3.73 | 24 | - | 20,000 |
| #6345 | Room for rent in Chapel for 150,000 RWF | 3.73 | 28 | - | 150,000 |
| #6181 | 1-bedroom room in Nyamirambo | 3.93 | 32 | 1 | 130,000 |

   Several of these sit at distance 0.00: they are in the same sector and have the sector's centre as their pin (limit 1, section 10). Their weighted median is **150,000 RWF**. The three same-sector comparables ask 120 - 170k; the 20k rows further out are the stray low prices the outlier flag exists for.
4. **Estimate and range.** The shipped model is **Hedonic ridge (area model)**, so the estimate is **133,849 RWF** (the blend would give 141,695). The 80% fair range is **64,667 - 277,043 RWF** (x0.48 to x2.07). Area level known: sector.
5. **z-score.** z = ln(70,000 / 133,849) / 0.5676 = **-1.14**. Against the comparables median alone, z = -1.34; against the blend, z = -1.24. Verdict: **fair**. 70k sits at the lower edge of what a single room in Gikondo asks. It is cheap, not impossible: the low z does **not** by itself make it a scam.
6. **What the model cannot see.** The price is in range, so the signal that K6972 was a bait is not the price. It is the behaviour around it (the broker's "Yes" then "Taken" while five tenants were asking; 127 likes against 21 for the next best). That is the scam lane's job, with this z as one input.

### The 10 lowest z-scores (out-of-fold, all 1,198 homes)

z is a signal, not a verdict. Most of the table is explained by a stray price in the ad text. Order is lowest first:

| ref | title | type | price | estimate | z |
|---|---|---|---|---|---|
| #6980 | Furnished apartment in Kimironko | apartment | 20,000 | 677,074 | -6.205 |
| #6524 | House for rent in Murugarama, 20,000 RWF per month | house | 20,000 | 599,806 | -5.991 |
| #6682 | Kimironko house for rent | house | 100,000 | 1,570,906 | -4.852 |
| #5896 | Furnished room in Kigali | room | 20,000 | 245,807 | -4.42 |
| #6041 | 2-bedroom apartment in Kimironko | apartment | 40,000 | 389,124 | -4.008 |
| #6788 | Room for rent in Gisozi, Kigali | room | 20,000 | 175,371 | -3.825 |
| #6992 | 4-bedroom villa in Masaka, Kicukiro | villa | 100,000 | 747,097 | -3.543 |
| #6482 | 3-bedroom house in Nzove | house | 70,000 | 514,203 | -3.513 |
| #6512 | Room in murugarama | room | 20,000 | 143,946 | -3.477 |
| #6734 | Rooms for rent in Kimironko, Kigali | room | 20,000 | 138,379 | -3.408 |

My reading of the three most suspicious (ordered by how likely a person is being baited, not by z):

1. **#6682, "Kimironko house for rent", 100,000 RWF** (est. 1,570,906): an unnamed house in Kimironko (the busiest sector in the data) at 6% of the estimate, with no bedroom count in the title. The classic bait: a number that is too good, with no detail.
2. **#6041, "2-bedroom apartment in Kimironko", 40,000 RWF**: roughly a tenth of what comparable 2-bedroom apartments ask in the same sector, with every detail in the title. Looks like a hosting typo (4,000 RWF? 400,000?) or bait.
3. **#6482, "3-bedroom house in Nzove", 70,000 RWF**, and **#6992, "4-bedroom villa in Masaka, Kicukiro", 100,000 RWF**: far from the centre, where houses are cheaper, but still a fraction of the estimate for that many bedrooms.

Six of the ten rows ask exactly **20,000** (#6980, #6524, #5896, #6788, #6512, #6734) and share the same mark: the price is 20k whatever the home is. That reads as a placeholder or a "from 20k" teaser, not a rent. The dataset's `price-range-ad` rule catches "from 20k" in the title, but not these.

## 10. Limits

1. **No floor area, no finish, no road or view.** These are the biggest drivers of rent in a given sector and none is in the ad data. This is the main reason MdAPE is 31% and not 15%.
2. **Locations are mostly sector or district centres**, so "nearest" is often "same sector". Real pins would sharpen the comparables a lot.
3. **1.4 months of ads.** No seasonality, no trend, no forecast. The test slice is the newest 12 days.
4. **Asking, not agreed.** Brokers ask above what they get, and the gap is unknown.
5. **Selection by source.** The web source effect (+48%) is who advertises where, not a price. Do not tell a tenant that "web homes cost more".
6. **Small groups.** Rooms (61), studios (20) and several sectors have a few dozen homes at most. Their test numbers are anecdotes; the shrinkage keeps their estimates sane but wide.
7. **Duplicates are matched by a ~5% price bin**, so two reposts at 299k and 301k can land in different bins and both stay.
8. **Ads that are rented stay in the data** (a rent paid is still a rent asked). 25 homes carry a `lostReason`.

## 11. Keep or kill

Review after three more months of data (a full quarter), by rerunning the pipeline:

| number | target | now (31% test) | call |
|---|---|---|---|
| MdAPE on the newest 20% | **<= 25%** | 30.7% (out-of-fold 33.0%) | **missed**: do not show a point estimate to tenants; show the range |
| 80% range coverage on the test slice | **75% - 85%** | 86.7% (out-of-fold 83.0%) | **hit at the edge**: keep; the range is slightly wide on the test slice |
| within +-20% | >= 40% | 32.5% | missed |
| months of history | >= 6 for the index | 1.4 | too young: no index |
| comparables found | >= 3 for 90% of homes | 100% | hit |

- **Keep** the fair range, the verdict and the comparables list (they are honest and explainable).
- **Kill the point estimate as a headline** until MdAPE <= 25%. Say "similar homes in Gikondo ask 90 - 190k (10 homes)", not "this home is worth 134k".
- **Kill the whole tool** if after three months coverage leaves 70% - 90% or MdAPE exceeds 35%.
- What would fix it: floor area or a photo-based size estimate; true pins; one more quarter of ads.

## 12. Files and commands

| path | what |
|---|---|
| `scripts/pricing/dataset.ts` | read-only export of the clean rows to `scripts/crm/.data/pricing/listings.csv` (+ `report.json`) (`pnpm pricing:dataset`) |
| `src/lib/pricing/unit-type-pure.ts`, `clean-pure.ts` | the rule table and the cleaning rules (tested) |
| `scripts/pricing/train.py` | fits, scores, writes `model.json` and `scored.csv` (`pnpm pricing:train`; `-- --save` writes WaState `price-model:v1`, a prod write: not run by the build) |
| `scripts/pricing/save-model.ts` | the `--save` helper (an upsert of one WaState row, no migration) |
| `src/lib/pricing/predict-pure.ts` | the model at run time (hedonic, adjusted comparables, blend, range, verdict, shrinkage, conformal quantile) |
| `src/lib/pricing/comparables.ts`, `price-check.ts` | the SQL query and `priceCheck` |
| `scripts/pricing/report.ts` | the K6972 report, the parity check and the lowest-z table (`pnpm pricing:report`) |
| `tests/pricing/` | rules, cleaning, hand-computed shrinkage, conformal coverage on synthetic data, verdicts |

Training needs `uv` and no global installs: `uv run --with scikit-learn --with numpy --with pandas python scripts/pricing/train.py`.
