"""Generate camera-ready vector PDF figures and LaTeX tables from archived test & rebuttal logs.

Outputs:
  paper/figures/seed_variability.pdf   (vector PDF, 2-panel per-instance boxplots, 5 seeds, 1 core 2 s)
  paper/figures/budget_curves.pdf      (vector PDF, 2-panel anytime quality vs budget, 8 cores)
  paper/tables/rl_diag.tex             (compact main-paper RL vs greedy mechanistic breakdown)
  paper/tables/supp_rl_breakdown.tex   (full 8-setting RL vs greedy mechanistic breakdown)
  paper/tables/supp_short_seeds.tex    (1-core matched-wall-time 1-2 RL rollouts & 2 s seed variability)
  paper/tables/supp_gpu.tex            (50-task dev GPU 10 vs 256 rollouts vs 1-core 2 s CPU ALNS)
  paper/tables/supp_operators.tex      (leave-one-out destroy/exchange, repair rules, constant sensitivity)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.patches import Patch
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
import anytime as at
from mrta_search.bench import configs
from mrta_search.hetero import Instance, Plan, evaluate
from mrta_search.solvers import greedy

REBUTTAL = ROOT / "runs" / "rebuttal-1116"
FIG_OUT = ROOT / "paper" / "figures"
TAB_OUT = ROOT / "paper" / "tables"

SETTINGS_ALL = [
    "SA-BT-25-5-50",
    "SA-BT-50-5-50",
    "SA-AT-50-5-50",
    "MA-AT-25-5-50",
    "MA-AT-50-5-50",
    "MA-AT-50-5-200",
    "MA-AT-150-10-500",
    "MA-AT-150-5-500",
]

SHORT_LABEL = {
    "SA-BT-25-5-50": "SA-BT, 25r, 50t",
    "SA-BT-50-5-50": "SA-BT, 50r, 50t",
    "SA-AT-50-5-50": "SA-AT, 50r, 50t",
    "MA-AT-25-5-50": "MA-AT, 25r, 50t",
    "MA-AT-50-5-50": "MA-AT, 50r, 50t",
    "MA-AT-50-5-200": "MA-AT, 50r, 200t",
    "MA-AT-150-10-500": "MA-AT, 150r (10s), 500t",
    "MA-AT-150-5-500": "MA-AT, 150r (5s), 500t",
}

# Okabe-Ito palette matching paper/tools/make_figures.py
COL = {
    "ALNS": "#0072B2",
    "CP-LNS": "#D55E00",
    "Greedy restarts": "#009E73",
    "RL policy": "#CC79A7",
}

plt.rcParams.update({
    "font.size": 7,
    "axes.titlesize": 7.5,
    "axes.labelsize": 7,
    "legend.fontsize": 6.5,
    "xtick.labelsize": 6.2,
    "ytick.labelsize": 6.2,
    "pdf.fonttype": 42,
    "ps.fonttype": 42,
    "axes.spines.top": False,
    "axes.spines.right": False,
})


def load_jsonl(pattern: str) -> list[dict]:
    return [json.loads(line) for p in sorted(REBUTTAL.glob(pattern)) for line in p.open()]


def make_seed_variability_pdf() -> None:
    rows = load_jsonl("fixed-*.jsonl")
    assert len(rows) == 100
    settings = ["SA-BT-25-5-50", "MA-AT-25-5-50"]
    titles = [
        "(a) Single-skill, binary needs (25 robots, 50 tasks)",
        "(b) Multi-skill, additive needs (25 robots, 50 tasks)",
    ]
    fig, axes = plt.subplots(1, 2, figsize=(7.0, 2.35))
    for ax, s, title in zip(axes, settings, titles):
        rr = [v for v in rows if v["setting"] == s]
        for n, (key, label) in enumerate([("alns", "ALNS"), ("greedy", "Greedy restarts"), ("rl", "RL policy")]):
            vals = [np.array([v[key] for v in rr if v["i"] == i]) for i in range(10)]
            pos = np.arange(10) + (n - 1) * 0.26
            c = COL[label]
            ax.boxplot(
                vals, positions=pos, widths=0.20, manage_ticks=False,
                patch_artist=True, showfliers=False,
                boxprops={"facecolor": c, "alpha": 0.30, "edgecolor": c, "linewidth": 0.8},
                medianprops={"color": c, "linewidth": 1.3},
                whiskerprops={"color": c, "linewidth": 0.7},
                capprops={"color": c, "linewidth": 0.7},
            )
            for x, v in zip(pos, vals):
                ax.scatter(x + np.linspace(-0.04, 0.04, len(v)), v, s=5.5, alpha=0.8, color=c, zorder=3, linewidths=0)
        ax.set_xticks(range(10))
        ax.set_xlim(-0.6, 9.6)
        ax.set_title(title, loc="left", fontweight="bold", pad=4)
        ax.set_xlabel("validation instance ID")
        ax.grid(axis="y", alpha=0.28, lw=0.45)
        ax.set_axisbelow(True)
    axes[0].set_ylabel("makespan (1 core, 2 s)")
    handles = [Patch(facecolor=COL[k], edgecolor=COL[k], alpha=0.45, label=k)
               for k in ("ALNS", "Greedy restarts", "RL policy")]
    fig.legend(handles=handles, loc="lower center", ncol=3, frameon=False, bbox_to_anchor=(0.5, -0.02))
    fig.tight_layout(rect=(0, 0.08, 1, 1), w_pad=1.2)
    out = FIG_OUT / "seed_variability.pdf"
    fig.savefig(out)
    plt.close(fig)
    print(f"wrote {out}")


def make_budget_curves_pdf() -> None:
    rr = json.loads((REBUTTAL / "curves.json").read_text())
    settings = ["SA-BT-25-5-50", "MA-AT-25-5-50"]
    titles = [
        "(a) Single-skill, binary (25r, 50t)",
        "(b) Multi-skill, additive (25r, 50t)",
    ]
    markers = {"RL policy": "D", "CP-LNS": "^", "Greedy restarts": "s", "ALNS": "o"}
    fig, axes = plt.subplots(1, 2, figsize=(7.0, 2.25))
    for ax, s, title in zip(axes, settings, titles):
        sub = [r for r in rr if r["setting"] == s and r["wall"] >= 2]
        xs = sorted(set(r["wall"] for r in sub))
        for m, label in [("RL", "RL policy"), ("CPSAT", "CP-LNS"), ("CONSTRUCT", "Greedy restarts"), ("ALNS2", "ALNS")]:
            pts = []
            for x in xs:
                zs = [r for r in sub if r["method"] == m and r["wall"] == x]
                if not zs:
                    continue
                if m == "RL" and x == 2:
                    assert all(v["ms"] == 200 for v in zs)
                    continue
                pts.append((x, float(np.mean([v["ms"] for v in zs]))))
            ax.plot(*zip(*pts), color=COL[label], marker=markers[label], lw=1.35, ms=3.8, label=label)
        # Mark the 2 s point where all 5 RL runs incur the 200 deadline penalty
        ymin, ymax = ax.get_ylim()
        ax.set_ylim(ymin, ymax + 0.14 * (ymax - ymin))
        top = ax.get_ylim()[1]
        ax.annotate(
            "RL: 200\n(5/5 late)", xy=(2.0, top * 0.995), xytext=(2.45, top * 0.89),
            fontsize=5.8, color=COL["RL policy"], ha="left", va="center",
            arrowprops=dict(arrowstyle="->", color=COL["RL policy"], lw=0.8),
        )
        ax.set_xscale("log")
        ax.set_xticks(xs)
        ax.set_xticklabels([f"{x:g}" for x in xs])
        ax.minorticks_off()
        ax.set_title(title, loc="left", fontweight="bold", pad=4)
        ax.set_xlabel("wall-clock budget on 8 cores (s)")
        ax.grid(axis="y", alpha=0.28, lw=0.45)
        ax.set_axisbelow(True)
    axes[0].set_ylabel("mean makespan (5 val inst.)")
    handles = [Line2D([], [], color=COL[k], marker=markers[k], lw=1.35, ms=3.8, label=k)
               for k in ("ALNS", "Greedy restarts", "CP-LNS", "RL policy")]
    fig.legend(handles=handles, loc="lower center", ncol=4, frameon=False, bbox_to_anchor=(0.5, -0.02))
    fig.tight_layout(rect=(0, 0.09, 1, 1), w_pad=1.2)
    out = FIG_OUT / "budget_curves.pdf"
    fig.savefig(out)
    plt.close(fig)
    print(f"wrote {out}")


def earliest_cover_plan(inst: Instance, order: list[int]) -> Plan:
    free = np.zeros(inst.n_agents)
    prev = np.full(inst.n_agents, -1)
    member_buf = np.empty(inst.n_agents, dtype=np.int64)
    arrival = np.empty(inst.n_agents)
    groups = [[] for _ in inst.dur]
    keys = np.empty(inst.n_tasks, dtype=np.float64)
    for pos, j in enumerate(order):
        greedy._arrivals(j, free, prev, inst.tt, inst.da, arrival)
        n = greedy._cover(j, arrival, inst.req, inst.ab, member_buf)
        team = member_buf[:n]
        s = arrival[team].max()
        free[team] = s + inst.dur[j]
        prev[team] = j
        groups[j] = team.tolist()
        keys[j] = float(pos)
    return Plan(groups, keys, inst.n_agents)


def analyze_plan(inst: Instance, plan: Plan, routes: list[list[int]]) -> dict:
    sch = evaluate(inst, plan)
    orig_order = list(plan.order())
    pos_map = {j: p for p, j in enumerate(orig_order)}
    start_order = sorted(range(inst.n_tasks), key=lambda j: (float(sch.start[j]), pos_map[j]))
    travels = np.zeros(inst.n_agents)
    services = np.zeros(inst.n_agents)
    for a, visits in enumerate(routes):
        if visits:
            travels[a] = inst.da[a, visits[0]] + sum(inst.tt[x, y] for x, y in zip(visits, visits[1:])) + inst.da[a, visits[-1]]
            services[a] = float(inst.dur[visits].sum())
    waits = sch.wait
    crit = int(sch.ret.argmax())
    free = np.zeros(inst.n_agents)
    prev = np.full(inst.n_agents, -1)
    spreads = []
    redundant_tasks = 0
    coal_sizes = []
    for j in start_order:
        m = list(plan.members[j])
        coal_sizes.append(len(m))
        arrs = [free[a] + (inst.da[a, j] if prev[a] < 0 else inst.tt[prev[a], j]) for a in m]
        s = max(arrs)
        spreads.append(s - min(arrs))
        tot = inst.ab[m].sum(axis=0)
        if any(np.all(tot - inst.ab[a] >= inst.req[j]) for a in m):
            redundant_tasks += 1
        for a in m:
            free[a] = s + inst.dur[j]
            prev[a] = j
    pruned = plan.prune_to_minimal(inst)
    rebuilt = earliest_cover_plan(inst, start_order)
    return dict(
        ms=float(sch.makespan),
        pruned_ms=float(evaluate(inst, pruned).makespan),
        rebuilt_ms=float(evaluate(inst, rebuilt).makespan),
        crit_wait=float(waits[crit]),
        crit_travel=float(travels[crit]),
        crit_service=float(services[crit]),
        tot_wait=float(waits.sum()),
        tot_travel=float(travels.sum()),
        tot_service=float(services.sum()),
        mean_coal=float(np.mean(coal_sizes)),
        pruned_coal=float(np.mean([len(g) for g in pruned.members])),
        mean_spread=float(np.mean(spreads)),
        frac_redundant=float(redundant_tasks / inst.n_tasks),
    )


def make_rl_tables() -> None:
    at.OUT = at.RUNS_DIR / "anytime_test"
    at.SPLIT = "test"
    at.GRID = at.grid_test
    per_setting = {}
    all_50, all_ma, all_8 = [], [], []
    for name in SETTINGS_ALL:
        cells = at.load_rows(name)
        cfg = configs.get(name)
        rows = []
        for i in range(50):
            r_rl = cells["RL", 8, "B1"][i]
            r_gr = cells["CONSTRUCT", 8, "B1"][i]
            if at.late(r_rl) or not r_rl["success"] or at.late(r_gr) or not r_gr["success"]:
                continue
            inst = Instance.from_pickle(cfg.instance_path("test", i))
            p_rl = Plan.from_routes(r_rl["routes"], inst.n_tasks, one_based=bool(r_rl["routes_base"]))
            p_gr = Plan.from_routes(r_gr["routes"], inst.n_tasks, one_based=bool(r_gr["routes_base"]))
            st_rl = analyze_plan(inst, p_rl, r_rl["routes"])
            st_gr = analyze_plan(inst, p_gr, r_gr["routes"])
            assert abs(st_rl["ms"] - r_rl["makespan"]) < 1e-6
            assert abs(st_gr["ms"] - r_gr["makespan"]) < 1e-6
            g1 = float(evaluate(inst, greedy.dispatch(inst)).makespan)
            rec = dict(rl=st_rl, gr=st_gr, g1=g1)
            rows.append(rec)
            all_8.append(rec)
            if name.endswith("-50"):
                all_50.append(rec)
            if name.startswith("MA-"):
                all_ma.append(rec)
        per_setting[name] = rows

    def avg(grp, fn):
        return float(np.mean([fn(x) for x in grp]))

    # 1) Compact main-paper table (1 column)
    lines = [
        r"\begin{table}[t]",
        r"\centering",
        r"\footnotesize",
        r"\setlength{\tabcolsep}{3.0pt}",
        r"\caption{Why the RL policy trails greedy restarts on archived 8-core $B_1$ test plans (pairs where both finished on time). Crit.\ $\Delta$W / $\Delta$T: extra waiting and travel on the last-returning robot (RL minus greedy). Red.: share of RL tasks with redundant coalition members (greedy: 0\%). Spread: intra-coalition arrival spread (RL / greedy). Rebuilt: RL task start order with earliest-arrival minimal covers. 1-pass: single deterministic list-scheduling pass (0 restarts).}",
        r"\label{tab:rl-diag}",
        r"\begin{tabular}{@{}lrrrrrrr@{}}",
        r"\toprule",
        r"Subset ($n$) & RL & Reb. & 1-pass & Grd. & $\Delta$W / $\Delta$T & Red. & Spread \\",
        r"\midrule",
    ]
    for label, grp in [
        ("50-task (249)", all_50),
        ("Multi-skill (244)", all_ma),
        ("All 8 settings (393)", all_8),
    ]:
        dw = avg(grp, lambda x: x["rl"]["crit_wait"] - x["gr"]["crit_wait"])
        dt = avg(grp, lambda x: x["rl"]["crit_travel"] - x["gr"]["crit_travel"])
        lines.append(
            f"{label} & {avg(grp, lambda x: x['rl']['ms']):.2f} & {avg(grp, lambda x: x['rl']['rebuilt_ms']):.2f} & "
            f"{avg(grp, lambda x: x['g1']):.2f} & {avg(grp, lambda x: x['gr']['ms']):.2f} & "
            f"+{dw:.2f}/+{dt:.2f} & {100*avg(grp, lambda x: x['rl']['frac_redundant']):.1f}\\% & "
            f"{avg(grp, lambda x: x['rl']['mean_spread']):.2f}/{avg(grp, lambda x: x['gr']['mean_spread']):.2f} \\\\"
        )
    lines += [r"\bottomrule", r"\end{tabular}", r"\end{table}"]
    (TAB_OUT / "rl_diag.tex").write_text("\n".join(lines) + "\n")
    print(f"wrote {TAB_OUT / 'rl_diag.tex'}")

    # 2) Full 8-setting supplement table
    slines = [
        r"\begin{table}[h]",
        r"\centering",
        r"\small",
        r"\caption{Full route-level decomposition of RL vs.\ greedy restarts on the archived 8-core $B_1$ test runs (all pairs where both returned an on-time plan). Columns show mean makespan for RL, RL after pruning redundant coalition members (Prun.), RL's task start order with earliest-arrival minimal covers (Reb.), one deterministic pass of list scheduling with zero restarts (1-pass) and 8-core greedy restarts (Grd.); critical-robot wait and travel (RL / greedy); mean coalition size (RL / greedy); share of RL tasks with redundant members (Red.); mean intra-coalition arrival spread (RL / greedy); and fleet total wait and travel ratios (RL / greedy).}",
        r"\label{tab:supp-rl-breakdown}",
        r"\begin{adjustbox}{max width=\textwidth}\begin{tabular}{lrrrrrrrrrrrr}",
        r"\toprule",
        r"Setting & $n$ & RL & Prun. & Reb. & 1-pass & Grd. & Crit.\ wait & Crit.\ trav. & Coal.\ size & Red.\ (\%) & Spread & Wait/Trav $\times$ \\",
        r"\midrule",
    ]
    for name in SETTINGS_ALL:
        grp = per_setting[name]
        slines.append(
            f"{SHORT_LABEL[name]} & {len(grp)} & "
            f"{avg(grp, lambda x: x['rl']['ms']):.2f} & {avg(grp, lambda x: x['rl']['pruned_ms']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['rebuilt_ms']):.2f} & {avg(grp, lambda x: x['g1']):.2f} & "
            f"{avg(grp, lambda x: x['gr']['ms']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['crit_wait']):.2f}/{avg(grp, lambda x: x['gr']['crit_wait']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['crit_travel']):.2f}/{avg(grp, lambda x: x['gr']['crit_travel']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['mean_coal']):.2f}/{avg(grp, lambda x: x['gr']['mean_coal']):.2f} & "
            f"{100*avg(grp, lambda x: x['rl']['frac_redundant']):.1f} & "
            f"{avg(grp, lambda x: x['rl']['mean_spread']):.2f}/{avg(grp, lambda x: x['gr']['mean_spread']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['tot_wait']/x['gr']['tot_wait']):.2f}/{avg(grp, lambda x: x['rl']['tot_travel']/x['gr']['tot_travel']):.2f} \\\\"
        )
    slines.append(r"\midrule")
    for label, grp in [("All 50-task", all_50), ("All multi-skill (MA-AT)", all_ma), ("All 8 settings", all_8)]:
        slines.append(
            f"\\emph{{{label}}} & {len(grp)} & "
            f"{avg(grp, lambda x: x['rl']['ms']):.2f} & {avg(grp, lambda x: x['rl']['pruned_ms']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['rebuilt_ms']):.2f} & {avg(grp, lambda x: x['g1']):.2f} & "
            f"{avg(grp, lambda x: x['gr']['ms']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['crit_wait']):.2f}/{avg(grp, lambda x: x['gr']['crit_wait']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['crit_travel']):.2f}/{avg(grp, lambda x: x['gr']['crit_travel']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['mean_coal']):.2f}/{avg(grp, lambda x: x['gr']['mean_coal']):.2f} & "
            f"{100*avg(grp, lambda x: x['rl']['frac_redundant']):.1f} & "
            f"{avg(grp, lambda x: x['rl']['mean_spread']):.2f}/{avg(grp, lambda x: x['gr']['mean_spread']):.2f} & "
            f"{avg(grp, lambda x: x['rl']['tot_wait']/x['gr']['tot_wait']):.2f}/{avg(grp, lambda x: x['rl']['tot_travel']/x['gr']['tot_travel']):.2f} \\\\"
        )
    slines += [r"\bottomrule", r"\end{tabular}\end{adjustbox}", r"\end{table}"]
    (TAB_OUT / "supp_rl_breakdown.tex").write_text("\n".join(slines) + "\n")
    print(f"wrote {TAB_OUT / 'supp_rl_breakdown.tex'}")


def make_supp_short_seeds_table() -> None:
    short = load_jsonl("seeds-*.jsonl")
    fixed = load_jsonl("fixed-*.jsonl")
    lines = [
        r"\begin{table}[h]",
        r"\centering",
        r"\small",
        r"\caption{Exploratory 1-core checks on the first ten validation instances (five seeds each; 50 runs per row) of two 25-robot, 50-task settings. Top: ALNS matched to the exact wall time of 1 or 2 sequential stochastic RL rollouts on the same pinned core. Bottom: fixed 2\,s per method on one core (mean makespan / median within-instance SD across the five seeds). $\text{ALNS} < \text{greedy} < \text{RL}$ held in all 100/100 instance--seed pairs.}",
        r"\label{tab:supp-short-seeds}",
        r"\begin{tabular}{lcccc}",
        r"\toprule",
        r"\multicolumn{5}{l}{\emph{(a) Matched wall-clock time of 1 or 2 RL rollouts (1 core)}} \\",
        r"Setting & RL rollouts & Mean wall time (s) & RL makespan & ALNS makespan \\",
        r"\midrule",
    ]
    for s, label in [("SA-BT-25-5-50", "Single-skill, binary"), ("MA-AT-25-5-50", "Multi-skill, additive")]:
        q = [v for v in short if v["setting"] == s]
        for k in (1, 2):
            lines.append(
                f"{label} & {k} & {np.mean([v[f't{k}'] for v in q]):.2f} & "
                f"{np.mean([v[f'rl{k}'] for v in q]):.2f} & {np.mean([v[f'alns{k}'] for v in q]):.2f} \\\\"
            )
    lines += [
        r"\midrule",
        r"\multicolumn{5}{l}{\emph{(b) Fixed 2\,s on one core: mean makespan / median within-instance seed SD (5 seeds)}} \\",
        r"Setting & RL rollouts in 2\,s & ALNS & Greedy restarts & RL policy \\",
        r"\midrule",
    ]
    for s, label in [("SA-BT-25-5-50", "Single-skill, binary"), ("MA-AT-25-5-50", "Multi-skill, additive")]:
        r = [v for v in fixed if v["setting"] == s]
        comps = sorted(set(v["completed"] for v in r))
        comp_str = str(comps[0]) if len(comps) == 1 else f"{comps[0]}--{comps[-1]}"
        cells = []
        for m in ("alns", "greedy", "rl"):
            mean_v = np.mean([v[m] for v in r])
            med_sd = np.median([np.std([v[m] for v in r if v["i"] == i], ddof=1) for i in range(10)])
            cells.append(f"{mean_v:.2f} / {med_sd:.2f}")
        lines.append(f"{label} & {comp_str} & {cells[0]} & {cells[1]} & {cells[2]} \\\\")
    lines += [r"\bottomrule", r"\end{tabular}", r"\end{table}"]
    (TAB_OUT / "supp_short_seeds.tex").write_text("\n".join(lines) + "\n")
    print(f"wrote {TAB_OUT / 'supp_short_seeds.tex'}")


def make_supp_gpu_table() -> None:
    gpu = json.loads((REBUTTAL / "gpu.json").read_text())
    order = ["SA-BT-25-5-50", "SA-BT-50-5-50", "SA-AT-50-5-50", "MA-AT-25-5-50", "MA-AT-50-5-50"]
    lines = [
        r"\begin{table}[h]",
        r"\centering",
        r"\small",
        r"\caption{Exploratory GPU rollout comparison across all five 50-task development settings (20 instances each, 100 total). GPU RL takes the best of the first 10 or all 256 CUDA rollouts from the same batch; CPU ALNS is the per-instance mean of three seeds at 2\,s on one CPU core. Reductions are averaged across paired instances.}",
        r"\label{tab:supp-gpu}",
        r"\begin{tabular}{lccccc}",
        r"\toprule",
        r"50-task development setting & GPU RL (10) & GPU RL (256) & 256 vs.\ 10 & CPU ALNS (1c, 2\,s) & ALNS vs.\ GPU 256 \\",
        r"\midrule",
    ]
    for s in order:
        sub = [r for r in gpu if r["setting"] == s and r["n"] == 256 and r["cpu2"] is not None]
        assert len(sub) == 20
        g10 = np.mean([r["gpu10"] for r in sub])
        g256 = np.mean([r["gpu_ms"] for r in sub])
        c2 = np.mean([r["cpu2"] for r in sub])
        r_gpu = np.mean([100 * (1 - r["gpu_ms"] / r["gpu10"]) for r in sub])
        r_alns = np.mean([100 * (1 - r["cpu2"] / r["gpu_ms"]) for r in sub])
        lines.append(
            f"{SHORT_LABEL[s]} & {g10:.2f} & {g256:.2f} & $-{r_gpu:.1f}\\%$ & {c2:.2f} & $-{r_alns:.1f}\\%$ \\\\"
        )
    lines += [r"\bottomrule", r"\end{tabular}", r"\end{table}"]
    (TAB_OUT / "supp_gpu.tex").write_text("\n".join(lines) + "\n")
    print(f"wrote {TAB_OUT / 'supp_gpu.tex'}")


def make_supp_operators_table() -> None:
    ops = load_jsonl("operators-*.jsonl")
    rep = load_jsonl("repair-*.jsonl")

    def pct(rows, key_field, val_name, setting):
        sub = [r for r in rows if r["setting"] == setting]
        base = {r["i"]: r["ms"] for r in sub if r[key_field] == "full"}
        vals = [100 * (r["ms"] / base[r["i"]] - 1) for r in sub if r[key_field] == val_name]
        assert len(vals) == 10
        v = float(np.mean(vals))
        return f"{v:+.2f}\\%".replace("-", "$-$")

    items = [
        (r"\multicolumn{3}{l}{\emph{Destroy / exchange operators (leave-one-out)}} \\", None, None),
        ("Disable random removal", ops, ("op", "random")),
        ("Disable related (Shaw) removal", ops, ("op", "shaw")),
        ("Disable worst-wait removal", ops, ("op", "worst_wait")),
        ("Disable critical-path removal", ops, ("op", "critical")),
        ("Disable route-segment removal", ops, ("op", "route_segment")),
        ("Disable equal-trait tail exchange", ops, ("op", "tail_swap")),
        (r"\midrule \multicolumn{3}{l}{\emph{Repair rules (leave-one-out)}} \\", None, None),
        ("Disable random-order repair", rep, ("variant", "random")),
        ("Disable noisy-arrival repair", rep, ("variant", "random_noisy")),
        ("Disable largest-requirement-first repair", rep, ("variant", "largest_first")),
        ("Disable regret-2 repair", rep, ("variant", "regret2")),
        (r"\midrule \multicolumn{3}{l}{\emph{Development constants (single-factor perturbation)}} \\", None, None),
        ("Insertion position cap $64 \\to 32$", rep, ("variant", "max_slots32")),
        ("Maximum removal size $q_{\\max} \\to 2 q_{\\max}$", rep, ("variant", "double_qmax")),
        ("Arrival noise perturbation $20\\% \\to 10\\%$", rep, ("variant", "noise10")),
    ]
    lines = [
        r"\begin{table}[h]",
        r"\centering",
        r"\small",
        r"\caption{Exploratory operator and parameter sensitivity on validation instances 0--9 of MA-AT (25 robots, 50 tasks; 50 robots, 200 tasks), 1 core, 2\,s, paired seeds in randomised order. Values are mean paired percentage change in makespan relative to the full configuration (positive = worse).}",
        r"\label{tab:supp-operators}",
        r"\begin{tabular}{lrr}",
        r"\toprule",
        r"Modification & MA-AT (25r, 50t) & MA-AT (50r, 200t) \\",
        r"\midrule",
    ]
    for label, src, spec in items:
        if src is None:
            lines.append(label)
        else:
            kf, vn = spec
            p50 = pct(src, kf, vn, "MA-AT-25-5-50")
            p200 = pct(src, kf, vn, "MA-AT-50-5-200")
            lines.append(f"{label} & {p50} & {p200} \\\\")
    lines += [r"\bottomrule", r"\end{tabular}", r"\end{table}"]
    (TAB_OUT / "supp_operators.tex").write_text("\n".join(lines) + "\n")
    print(f"wrote {TAB_OUT / 'supp_operators.tex'}")


def main() -> None:
    FIG_OUT.mkdir(parents=True, exist_ok=True)
    TAB_OUT.mkdir(parents=True, exist_ok=True)
    make_seed_variability_pdf()
    make_budget_curves_pdf()
    make_rl_tables()
    make_supp_short_seeds_table()
    make_supp_gpu_table()
    make_supp_operators_table()


if __name__ == "__main__":
    main()
