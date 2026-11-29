"""
Rent price model for Kigali homes — trains on scripts/crm/.data/pricing/listings.csv.

  pnpm pricing:train            (uv run --with scikit-learn --with numpy --with pandas python scripts/pricing/train.py)
  ... --save                    also writes the JSON to WaState `price-model:v1` (helper: save-model.ts; NOT run by the build)

Everything is in log rent y = ln(price).  Models compared on a TIME holdout (oldest 65% fit, next 15%
calibration/selection, newest 20% test):
  knn      weighted median of the nearest same-type homes (w = 1/(d+0.3km)^2 * exp(-age/90d))
  hedonic  ridge on log rent with hierarchical shrunk area effects (district, sector, neighbourhood)
  blend    50/50 in log space (knn falls back to hedonic when < 3 comparables)
  gbm      sklearn HistGradientBoosting (kept only if it beats the blend; not exportable to the Worker)
Output: model.json (coefficients, area effects, conformal q, metrics, stats) — see docs/pricing.md.
"""
import json, math, sys, os, datetime as dt
from pathlib import Path
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "scripts/crm/.data/pricing"
SEED = 7
KNN_K, KNN_OFFSET_KM, KNN_TAU_DAYS, KNN_MIN = 10, 0.3, 90.0, 3
COVER = 0.80
Z80 = 1.2815515655446004
FIXED_PEN = 0.01
POOL = {"room_salon": "room"}
TYPES = ["room", "studio", "apartment", "house", "villa"]  # baseline apartment


# ---------------------------------------------------------------- data
def load():
    df = pd.read_csv(DATA / "listings.csv", keep_default_na=False, na_values=[""])
    for c in ["district", "sector", "neighbourhood", "title", "code", "lostReason"]:
        df[c] = df[c].fillna("").astype(str)
    df["ptype"] = df["unitType"].replace(POOL)
    df["t"] = (pd.to_datetime(df["at"], utc=True) - pd.Timestamp("1970-01-01", tz="UTC")).dt.total_seconds() / 86400.0
    df = df.sort_values(["t", "id"]).reset_index(drop=True)
    return df


def haversine_km(lat1, lng1, lat2, lng2):
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(lng2 - lng1) / 2) ** 2
    return 2 * 6371.0 * np.arcsin(np.minimum(1, np.sqrt(a)))


# ---------------------------------------------------------------- kNN comparables
def weighted_median(v, w):
    o = np.argsort(v)
    v, w = np.asarray(v)[o], np.asarray(w)[o]
    c = np.cumsum(w)
    return float(v[np.searchsorted(c, c[-1] / 2.0)])


ADJ_FEATURES = ["beds", "baths", "furnished_yes", "furnished_no", "own_gate", "source_web"]


def adj_vec(d, coef):
    """The part of the hedonic fit a comparable can be adjusted for (same type + place): beds, baths, furnishing, gate, source."""
    return (coef["beds"] * np.minimum(d["beds"].values, 6) + coef["baths"] * np.minimum(d["baths"].values, 4)
            + coef["furnished_yes"] * (d["furnished"].values == 1) + coef["furnished_no"] * (d["furnished"].values == 0)
            + coef["own_gate"] * d["ownGate"].values + coef["source_web"] * (d["source"].values == "WEB"))


def knn_predict(pool, q, exclude_id=None, coef=None):
    """pool: DataFrame of known homes; q: a row. Returns (log estimate, n) or (None, 0)."""
    m = (pool["ptype"].values == q["ptype"]) & (np.abs(pool["beds"].values - q["beds"]) <= 1)
    if exclude_id is not None:
        m &= pool["id"].values != exclude_id
    if m.sum() < KNN_MIN:
        return None, int(m.sum())
    sub = pool[m]
    d = haversine_km(q["lat"], q["lng"], sub["lat"].values, sub["lng"].values)
    o = np.argsort(d)[:KNN_K]
    d = d[o]
    age = np.maximum(0.0, q["t"] - sub["t"].values[o])
    w = 1.0 / (d + KNN_OFFSET_KM) ** 2 * np.exp(-age / KNN_TAU_DAYS)
    ys = sub["logPrice"].values[o]
    if coef is not None:  # adjusted comparables: move each neighbour to the query home's beds / baths / furnishing / source
        qa = adj_vec(pd.DataFrame([q]), coef)[0]
        ys = ys + qa - adj_vec(sub.iloc[o], coef)
    return weighted_median(ys, w), len(o)


def knn_all(pool, qs, loo=False, coef=None):
    out, ns = [], []
    for _, q in qs.iterrows():
        y, n = knn_predict(pool, q, q["id"] if loo else None, coef)
        out.append(np.nan if y is None else y)
        ns.append(n)
    return np.array(out), np.array(ns)


# ---------------------------------------------------------------- hedonic ridge with shrunk area effects
FIXED_NAMES = ["intercept"] + [f"type_{t}" for t in TYPES if t != "apartment"] + ["beds", "baths", "furnished_yes", "furnished_no", "own_gate", "source_web", "month"]


def fixed_X(df, t_ref):
    cols = [np.ones(len(df))]
    for t in TYPES:
        if t != "apartment":
            cols.append((df["ptype"].values == t).astype(float))
    cols.append(np.minimum(df["beds"].values, 6).astype(float))
    cols.append(np.minimum(df["baths"].values, 4).astype(float))
    cols.append((df["furnished"].values == 1).astype(float))
    cols.append((df["furnished"].values == 0).astype(float))
    cols.append(df["ownGate"].values.astype(float))
    cols.append((df["source"].values == "WEB").astype(float))
    cols.append((df["t"].values - t_ref) / 30.0)
    return np.column_stack(cols)


LEVELS = [("district", "district"), ("sector", "sector"), ("neighbourhood", "neighbourhood")]


def level_keys(df, lvl):
    return df[lvl].values


def estimate_k(y_res, keys):
    """Method-of-moments k = sigma2_within / tau2_between for one grouping (rows with key == '' are skipped)."""
    s = pd.DataFrame({"r": y_res, "g": keys})
    s = s[s["g"] != ""]
    g = s.groupby("g")["r"]
    n, mean = g.size(), g.mean()
    within = ((s["r"] - s["g"].map(mean)) ** 2).sum()
    dfw = max(1, len(s) - len(n))
    sigma2 = within / dfw
    multi = n[n >= 1]
    tau2 = float(np.var(mean[multi.index], ddof=1) - sigma2 * np.mean(1.0 / multi.values)) if len(multi) > 2 else 0.0
    tau2 = max(tau2, 1e-4)
    return float(min(max(sigma2 / tau2, 0.5), 400.0)), float(sigma2), tau2


def fit_hedonic(df, t_ref, robust=False):
    if robust:  # fit on homes that are not price outliers inside their own (type x beds) cell; outliers are still scored
        df = df[df["outlier"] == 0]
    X = fixed_X(df, t_ref)
    y = df["logPrice"].values
    pen0 = np.diag([0.0] + [FIXED_PEN] * (X.shape[1] - 1))
    beta0 = np.linalg.solve(X.T @ X + pen0, X.T @ y)
    res = y - X @ beta0
    ks, taus, sigmas, names, blocks = {}, {}, {}, [], []
    cats = {}
    for lvl, col in LEVELS:
        keys = level_keys(df, col)
        k, s2, t2 = estimate_k(res, keys)
        ks[lvl], sigmas[lvl], taus[lvl] = k, s2, t2
        levels = sorted(set(keys) - {""})
        cats[lvl] = levels
        idx = {v: i for i, v in enumerate(levels)}
        B = np.zeros((len(df), len(levels)))
        for r, kk in enumerate(keys):
            if kk != "":
                B[r, idx[kk]] = 1.0
        blocks.append((lvl, B))
        # sequential: take this level's shrunk effect out of the residual before the next level
        eff = {v: 0.0 for v in levels}
        for v in levels:
            m = keys == v
            eff[v] = res[m].sum() / (m.sum() + k)
        res = res - np.array([eff.get(kk, 0.0) if kk != "" else 0.0 for kk in keys])
    A = np.hstack([X] + [B for _, B in blocks])
    pen = [0.0] + [FIXED_PEN] * (X.shape[1] - 1)
    for lvl, B in blocks:
        pen += [ks[lvl]] * B.shape[1]
    beta = np.linalg.solve(A.T @ A + np.diag(pen), A.T @ y)
    p = X.shape[1]
    coef = dict(zip(FIXED_NAMES, beta[:p].tolist()))
    area, o = {}, p
    for lvl, B in blocks:
        area[lvl] = {v: float(beta[o + i]) for i, v in enumerate(cats[lvl])}
        o += B.shape[1]
    return {"coef": coef, "area": area, "k": ks, "tau2": taus, "sigma2": sigmas, "tRef": t_ref}


def predict_hedonic(m, df):
    X = fixed_X(df, m["tRef"])
    X[:, -1] = 0.0  # predict at the model's reference date: no extrapolation of the trend
    beta = np.array([m["coef"][n] for n in FIXED_NAMES])
    out = X @ beta
    for lvl, col in LEVELS:
        a = m["area"][lvl]
        out = out + np.array([a.get(k, 0.0) if k != "" else 0.0 for k in df[col].values])
    return out


# ---------------------------------------------------------------- metrics + conformal
def metrics(price, est_log, lo_log=None, hi_log=None):
    est = np.exp(est_log)
    ape = np.abs(est - price) / price
    out = {
        "n": int(len(price)),
        "mdape": float(np.median(ape)),
        "mape": float(np.mean(ape)),
        "mae_rwf": float(np.mean(np.abs(est - price))),
        "within20": float(np.mean(ape <= 0.20)),
        "median_bias": float(np.median((est - price) / price)),
    }
    if lo_log is not None:
        out["coverage80"] = float(np.mean((np.log(price) >= lo_log) & (np.log(price) <= hi_log)))
        out["median_range_ratio"] = float(np.median(np.exp(hi_log - lo_log)))
    return out


def conformal_q(resid, level=COVER):
    r = np.sort(np.abs(resid))
    n = len(r)
    k = min(n, math.ceil((n + 1) * level))
    return float(r[k - 1])


def blend(h, kn):
    return np.where(np.isnan(kn), h, 0.5 * h + 0.5 * kn)


def gbm_fit_predict(train, test):
    from sklearn.ensemble import HistGradientBoostingRegressor
    def feats(d, ref):
        dist = pd.Categorical(d["district"], categories=["", "gasabo", "kicukiro", "nyarugenge"]).codes
        return np.column_stack([
            pd.Categorical(d["ptype"], categories=TYPES).codes, d["beds"], d["baths"], d["furnished"], d["ownGate"],
            (d["source"] == "WEB").astype(int), d["lat"], d["lng"], np.zeros(len(d)), dist])
    g = HistGradientBoostingRegressor(max_depth=3, learning_rate=0.06, max_iter=250, l2_regularization=1.0,
                                      min_samples_leaf=12, random_state=SEED)
    g.fit(feats(train, 0), train["logPrice"].values)
    return g.predict(feats(test, 0))


# ---------------------------------------------------------------- stats (empirical Bayes)
def shrink_cells(df, group_cols, parent_cols, k):
    """mu_hat = (n*ybar + k*mu_parent) / (n + k) per cell; parent from a coarser grouping (recursively shrunk)."""
    g = df.groupby(group_cols)["logPrice"].agg(["mean", "size"]).reset_index()
    if parent_cols is None:
        return g.assign(shrunk=g["mean"], parent=np.nan)
    par = df.groupby(parent_cols)["logPrice"].agg(["mean", "size"]).reset_index().rename(columns={"mean": "pmean", "size": "pn"})
    g = g.merge(par, on=parent_cols, how="left")
    g["shrunk"] = (g["size"] * g["mean"] + k * g["pmean"]) / (g["size"] + k)
    return g


def pooled_k(df, cell_cols):
    """k = within-cell variance / between-cell variance of cell means, pooled over unit types (type mean removed)."""
    d = df.copy()
    d["r"] = d["logPrice"] - d.groupby("ptype")["logPrice"].transform("mean")
    keys = d[cell_cols].astype(str).agg("|".join, axis=1).values
    return estimate_k(d["r"].values, keys)


def area_stats(df, k_sector):
    rows = []
    city = df.groupby("ptype")["logPrice"].mean().to_dict()
    dist = df.groupby(["district", "ptype"])["logPrice"].agg(["mean", "size"])
    for ptype in TYPES:
        for dname in sorted(set(df["district"]) - {""}):
            sub = df[(df["district"] == dname) & (df["ptype"] == ptype)]
            if len(sub):
                n = len(sub)
                mu = (n * sub["logPrice"].mean() + k_sector * city[ptype]) / (n + k_sector)
                rows.append(("district", dname, ptype, sub["logPrice"].values, mu))
    for (sec, ptype), sub in df[df["sector"] != ""].groupby(["sector", "ptype"]):
        d = sub["district"].iloc[0]
        dsub = df[(df["district"] == d) & (df["ptype"] == ptype)]
        n_d = len(dsub)
        mu_d = (n_d * dsub["logPrice"].mean() + k_sector * city[ptype]) / (n_d + k_sector)
        n = len(sub)
        rows.append(("sector", sec, ptype, sub["logPrice"].values, (n * sub["logPrice"].mean() + k_sector * mu_d) / (n + k_sector)))
    out = []
    for lvl, name, ptype, lp, mu in rows:
        p = np.exp(lp)
        out.append({
            "level": lvl, "area": name, "type": ptype, "n": int(len(p)),
            "median": float(np.median(p)), "p25": float(np.percentile(p, 25)), "p75": float(np.percentile(p, 75)),
            "p10": float(np.percentile(p, 10)), "p90": float(np.percentile(p, 90)), "shrunk": float(math.exp(mu)),
        })
    return out


def index_block(df, hed):
    """Area price index: trend of the hedonic residual (everything but month) by month and per district."""
    X = fixed_X(df, hed["tRef"])
    beta = np.array([hed["coef"][n] for n in FIXED_NAMES])
    base = X[:, :-1] @ beta[:-1]
    for lvl, col in LEVELS:
        a = hed["area"][lvl]
        base = base + np.array([a.get(k, 0.0) if k != "" else 0.0 for k in df[col].values])
    r = df["logPrice"].values - base
    months = sorted(set(df["at"].str[:7]))
    span_days = float(df["t"].max() - df["t"].min())

    def trend(mask):
        t = (df["t"].values[mask] - df["t"].max()) / 30.0
        y = r[mask]
        if mask.sum() < 20 or np.std(t) < 1e-6:
            return None
        A = np.column_stack([np.ones(len(t)), t])
        b = np.linalg.lstsq(A, y, rcond=None)[0]
        e = y - A @ b
        s2 = (e @ e) / (len(t) - 2)
        se = math.sqrt(s2 / (np.sum((t - t.mean()) ** 2)))
        return {"n": int(mask.sum()), "pct_per_month": float(math.exp(b[1]) - 1), "se_pct": float(se * math.exp(b[1])),
                "lo": float(math.exp(b[1] - 1.96 * se) - 1), "hi": float(math.exp(b[1] + 1.96 * se) - 1)}
    by_month = []
    for m in months:
        mk = (df["at"].str[:7] == m).values
        by_month.append({"month": m, "n": int(mk.sum()), "index": float(math.exp(r[mk].mean() - r.mean())) * 100})
    return {
        "months_of_history": round(span_days / 30.0, 2),
        "min_months_for_forecast": 6,
        "forecast_ready": span_days / 30.0 >= 6,
        "city_trend": trend(np.ones(len(df), bool)),
        "by_district": {d: trend((df["district"] == d).values) for d in sorted(set(df["district"]) - {""})},
        "by_month_city": by_month,
        "note": "Index = mean log-residual of the hedonic fit without its month term, by calendar month, rebased to the sample mean = 100.",
    }


# ---------------------------------------------------------------- main
def main():
    save = "--save" in sys.argv
    df = load()
    n = len(df)
    i_tr, i_cal = int(round(0.65 * n)), int(round(0.80 * n))
    tr, cal, te = df.iloc[:i_tr].copy(), df.iloc[i_tr:i_cal].copy(), df.iloc[i_cal:].copy()
    t_ref = float(tr["t"].max())
    print(f"rows {n}: train {len(tr)} ({tr['at'].iloc[0][:10]}..{tr['at'].iloc[-1][:10]}), cal {len(cal)}, test {len(te)} ({te['at'].iloc[0][:10]}..{te['at'].iloc[-1][:10]})")

    hed = fit_hedonic(tr, t_ref)
    res = {}
    preds = {}
    for name, part in (("cal", cal), ("test", te)):
        h = predict_hedonic(hed, part)
        kn0, _ = knn_all(tr, part)
        kn, kn_n = knn_all(tr, part, coef=hed["coef"])
        preds[name] = {"hedonic": h, "knn": np.where(np.isnan(kn0), h, kn0), "knn_adj": np.where(np.isnan(kn), h, kn), "blend": blend(h, kn),
                       "gbm": gbm_fit_predict(tr, part), "knn_n": kn_n, "knn_cov": float(np.mean(~np.isnan(kn)))}
    models = ["knn", "knn_adj", "hedonic", "blend", "gbm"]
    # conformal q per model from the calibration slice, coverage measured on the test slice
    for mname in models:
        q = conformal_q(cal["logPrice"].values - preds["cal"][mname])
        c = metrics(cal["price"].values, preds["cal"][mname], preds["cal"][mname] - q, preds["cal"][mname] + q)
        t_ = metrics(te["price"].values, preds["test"][mname], preds["test"][mname] - q, preds["test"][mname] + q)
        res[mname] = {"q80": q, "cal": c, "test": t_}
    winner_pool = {m: res[m]["cal"]["mdape"] for m in ["knn_adj", "hedonic", "blend"]}
    winner = min(winner_pool, key=winner_pool.get)
    gbm_beats = res["gbm"]["cal"]["mdape"] < res[winner]["cal"]["mdape"] and res["gbm"]["test"]["mdape"] < res[winner]["test"]["mdape"]
    print("\nmodel      cal MdAPE  test MdAPE  test MAE(RWF)  within20  cov80   q80")
    for m in models:
        r = res[m]
        print(f"{m:9s}  {r['cal']['mdape']*100:7.1f}%  {r['test']['mdape']*100:8.1f}%  {r['test']['mae_rwf']:12,.0f}  {r['test']['within20']*100:7.1f}%  {r['test']['coverage80']*100:5.1f}%  {r['q80']:.3f}")
    print(f"kNN comparables available for {preds['test']['knn_cov']*100:.0f}% of test homes; winner (calibration slice): {winner}; gbm beats the winner on both slices: {gbm_beats}")

    # per-district calibration of the winner on the test slice
    wq = res[winner]["q80"]
    wt = preds["test"][winner]
    percal = {}
    for d in sorted(set(te["district"])):
        mk = (te["district"] == d).values
        if mk.sum() >= 5:
            percal[d or "unplaced"] = {"n": int(mk.sum()), **{k: v for k, v in metrics(te["price"].values[mk], wt[mk], wt[mk] - wq, wt[mk] + wq).items() if k in ("mdape", "coverage80", "median_bias")}}
    print("per-district (test):", json.dumps(percal))
    by_type = {}
    for t in sorted(set(te["ptype"])):
        mk = (te["ptype"] == t).values
        if mk.sum() >= 5:
            by_type[t] = {"n": int(mk.sum()), **{k: v for k, v in metrics(te["price"].values[mk], wt[mk], wt[mk] - wq, wt[mk] + wq).items() if k in ("mdape", "coverage80", "median_bias")}}

    # ---- final model: refit on everything
    hed_all = fit_hedonic(df, float(df["t"].max()))
    # out-of-sample residuals for the final conformal q: calibration + test residuals of the winner
    resid_oos = np.concatenate([cal["logPrice"].values - preds["cal"][winner], te["logPrice"].values - preds["test"][winner]])
    q_final = conformal_q(resid_oos)
    sigma_hat = q_final / Z80

    # ---- cross-fitted (5-fold, out-of-fold) predictions for every home -> z-scores
    rng = np.random.default_rng(SEED)
    fold = rng.integers(0, 5, size=n)
    oof_h = np.zeros(n)
    for f in range(5):
        trn = df[fold != f]
        m = fit_hedonic(trn, float(trn["t"].max()))
        oof_h[fold == f] = predict_hedonic(m, df[fold == f])
    kn_loo, kn_n = knn_all(df, df, loo=True, coef=hed_all["coef"])
    oof = {"hedonic": oof_h, "knn_adj": np.where(np.isnan(kn_loo), oof_h, kn_loo), "blend": blend(oof_h, kn_loo)}
    est = oof[winner]
    oof_metrics = metrics(df["price"].values, est, est - q_final, est + q_final)
    print(f"\nout-of-fold ({winner}) all homes: MdAPE {oof_metrics['mdape']*100:.1f}%, within20 {oof_metrics['within20']*100:.1f}%, cov80 {oof_metrics['coverage80']*100:.1f}%")
    scored = df[["id", "code", "title", "price", "unitType", "beds", "district", "sector", "source", "lostReason", "at", "outlier", "cellZ"]].copy()
    scored["est"] = np.exp(est).round(0)
    scored["low"] = np.exp(est - q_final).round(0)
    scored["high"] = np.exp(est + q_final).round(0)
    scored["z"] = ((df["logPrice"].values - est) / sigma_hat).round(3)
    scored["nComps"] = kn_n
    scored["hedFinal"] = np.exp(predict_hedonic(hed_all, df)).round(2)  # parity check against predict-pure.ts
    scored.to_csv(DATA / "scored.csv", index=False)

    # ---- tables
    pct = {k: float(math.exp(v) - 1) for k, v in hed_all["coef"].items() if k != "intercept"}
    k_sec, sig_sec, tau_sec = pooled_k(df[df["sector"] != ""], ["sector", "ptype"])
    stats = area_stats(df, k_sec)
    top = df[df["sector"] != ""].groupby("sector").size().sort_values(ascending=False).head(20)
    index = index_block(df, hed_all)
    print("index:", json.dumps(index["city_trend"]), "months", index["months_of_history"])

    model = {
        "version": 1,
        "name": "price-model:v1",
        "createdAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "currency": "RWF",
        "rows": n,
        "dataFrom": df["at"].iloc[0], "dataTo": df["at"].iloc[-1],
        "winner": winner,
        "unitTypes": ["room", "room_salon", "studio", "apartment", "house", "villa"],
        "typePool": POOL,
        "knn": {"adjusted": True, "adjustFeatures": ADJ_FEATURES, "k": KNN_K, "offsetKm": KNN_OFFSET_KM, "tauDays": KNN_TAU_DAYS, "minComps": KNN_MIN, "bedsWindow": 1},
        "blend": {"wHedonic": 0.5, "wKnn": 0.5},
        "hedonic": {"intercept": hed_all["coef"]["intercept"], "coef": {k: v for k, v in hed_all["coef"].items() if k != "intercept"},
                    "area": {lvl: {k: round(v, 5) for k, v in a.items()} for lvl, a in hed_all["area"].items()},
                    "k": hed_all["k"], "tau2": hed_all["tau2"], "sigma2": hed_all["sigma2"], "tRefDays": hed_all["tRef"],
                    "caps": {"beds": 6, "baths": 4}},
        "conformal": {"level": COVER, "q80": q_final, "sigmaHat": sigma_hat, "z80": Z80, "n": int(len(resid_oos)), "scale": "log"},
        "verdict": {"goodDealZ": -Z80, "aboveZ": Z80, "tooGoodZ": -2.5},
        "metrics": {"split": {"train": len(tr), "cal": len(cal), "test": len(te)}, "models": res, "knnCoverageTest": preds["test"]["knn_cov"],
                    "gbmBeatsBlend": bool(gbm_beats), "perDistrictTest": percal, "perTypeTest": by_type, "outOfFold": oof_metrics},
        "coefPct": pct,
        "statsK": {"k": k_sec, "sigma2": sig_sec, "tau2": tau_sec},
        "stats": stats,
        "topAreas": [{"sector": s, "n": int(c)} for s, c in top.items()],
        "index": index,
    }
    (DATA / "model.json").write_text(json.dumps(model, indent=1, ensure_ascii=False))
    print(f"\nwrote {DATA/'model.json'} ({(DATA/'model.json').stat().st_size/1024:.0f} KB) and scored.csv")
    print("lowest z:")
    print(scored.sort_values("z").head(10)[["id", "title", "price", "est", "z"]].to_string(index=False))
    if save:
        os.system(f"cd {ROOT} && pnpm tsx scripts/pricing/save-model.ts")


if __name__ == "__main__":
    main()
