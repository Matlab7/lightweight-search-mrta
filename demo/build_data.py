"""Data behind the project page (demo/site) and its films (demo/film).

Usage: .venv/bin/python demo/build_data.py [missions] [search] [insertion] [results]   (default: all)

missions   demo/site/data/mission-{25,150}.json   every method's plan on one test instance, replayed in the
           benchmark's own simulator; the replayed makespan must equal the one the paper scored.
search     demo/film/data/search.json             one ALNS worker recorded iteration by iteration on mission-25.
insertion  demo/film/data/insertion.json          one task tried at every slot; each score checked against a full
           re-evaluation of the plan.
results    demo/site/data/results.json            paired ratios of the confirmatory test run (400 instances).

The two missions are the most typical ones, not the largest wins: the instance of the setting whose five ratios
ALNS / competitor lie closest to the setting's medians (log distance), among those whose RL rollout replays exactly.
"""
from __future__ import annotations

import contextlib
import csv
import io
import json
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]
import anytime

from mrta_search.bench import configs
from mrta_search.hetero import Plan, evaluate, load_instance
from mrta_search.hetero.replay import make_env

SITE, FILM = ROOT / "demo/site/data", ROOT / "demo/film/data"
MISSIONS = [("mission-25", "MA-AT-25-5-50", 14), ("mission-150", "MA-AT-150-5-500", 29)]
METHODS = [("ALNS2", "ALNS (ours)"), ("CPSAT", "CP-LNS"), ("PCPSAT", "Parallel CP-LNS"), ("CPFULL", "CP-SAT full model"),
           ("CONSTRUCT", "Greedy restarts"), ("RL", "RL policy")]
RIVALS = [k for k, _ in METHODS[1:]]
SETTINGS = [("SA-BT-25-5-50", 25, 50), ("SA-BT-50-5-50", 50, 50), ("SA-AT-50-5-50", 50, 50), ("MA-AT-25-5-50", 25, 50),
            ("MA-AT-50-5-50", 50, 50), ("MA-AT-50-5-200", 50, 200), ("MA-AT-150-10-500", 150, 500),
            ("MA-AT-150-5-500", 150, 500)]


def rows(setting: str) -> list[dict]:
    with (ROOT / "runs/anytime_test" / f"{setting}.jsonl").open() as f:
        return [r for r in map(json.loads, f) if r.get("split") == "test" and not anytime.disturbed(r)]


def b1_rows(setting: str) -> dict[int, dict[str, dict]]:
    out: dict[int, dict[str, dict]] = defaultdict(dict)
    for r in rows(setting):
        if r["cores"] == 8 and r["budget"] == "B1":
            out[r["instance"]][r["method"]] = r
    return out


def typicality(setting: str) -> list[tuple[float, int]]:
    """Instances by log distance of their ratios ALNS / rival to the setting's medians, most typical first."""
    d = b1_rows(setting)
    ok = [i for i in d if all(k in d[i] and d[i][k]["success"] and d[i][k].get("routes") for k in ("ALNS2", *RIVALS))]
    ratio = {i: {k: d[i]["ALNS2"]["makespan"] / d[i][k]["makespan"] for k in RIVALS} for i in ok}
    med = {k: statistics.median(ratio[i][k] for i in ok) for k in RIVALS}
    return sorted((math.sqrt(sum(math.log(ratio[i][k] / med[k]) ** 2 for k in RIVALS)), i) for i in ok)


def simulate(inst, routes) -> dict:
    """Replay 0-based routes in the simulator: per robot [task, arrival, start, finish] and the return time."""
    env = make_env(inst)
    for a, route in enumerate(routes):
        env.pre_set_route([t + 1 for t in route], a)
    with contextlib.redirect_stdout(io.StringIO()):
        env.execute_by_route()
    robots = []
    for a in range(inst.n_agents):
        ag, ev, ret = env.agent_dic[a], [], 0.0
        for tid, arr in zip(ag["route"][1:], ag["arrival_time"][1:]):
            if tid >= 0:
                t = env.task_dic[tid]
                ev.append([int(tid), *(round(float(v), 3) for v in (arr, t["time_start"], t["time_finish"]))])
            else:
                ret = round(float(arr), 3)
        robots.append({"e": ev, "r": ret})
    return {"makespan": float(env.current_time), "robots": robots}


def instance_json(inst) -> dict:
    first = [int(np.flatnonzero(inst.species == s)[0]) for s in range(inst.n_species)]
    return {"speed": inst.speed,
            "tasks": [[round(float(x), 4), round(float(y), 4), round(float(d), 3), [int(v) for v in r]]
                      for (x, y), d, r in zip(inst.loc, inst.dur, inst.req)],
            "species": [{"depot": [round(float(v), 4) for v in inst.depot[a]], "traits": [int(v) for v in inst.ab[a]]}
                        for a in first],
            "robots": [int(s) for s in inst.species]}


def redundant(inst, robots) -> int:
    """Tasks with a member whose removal keeps the task covered."""
    team = defaultdict(list)
    for a, r in enumerate(robots):
        for t, *_ in r["e"]:
            team[t].append(a)
    return sum(any((inst.ab[m].sum(0) - inst.ab[a] >= inst.req[t]).all() for a in m) for t, m in team.items())


def missions() -> None:
    for mid, setting, i in MISSIONS:
        for _, j in typicality(setting):  # the first that replays exactly
            jr = b1_rows(setting)[j]["RL"]
            ji = load_instance(configs.get(setting).instance_path("test", j))
            if abs(simulate(ji, jr["routes"])["makespan"] - jr["makespan"]) < 0.01:
                break
        if j != i:
            raise SystemExit(f"{mid}: most typical exact instance is {j}, not {i}")
        s = configs.get(setting)
        inst, by = load_instance(s.instance_path("test", i)), b1_rows(setting)[i]
        data = {"id": mid, "setting": setting, "instance": i, "budget_s": s.paper["RL(s.10)"].time_s,
                **instance_json(inst), "methods": []}
        for key, name in METHODS:
            sim = simulate(inst, by[key]["routes"])
            if abs(sim["makespan"] - by[key]["makespan"]) > 0.01:
                raise SystemExit(f"{mid} {key}: replay {sim['makespan']} vs scored {by[key]['makespan']}")
            wait = sum(e[2] - e[1] for r in sim["robots"] for e in r["e"])
            data["methods"].append({"key": key, "name": name, "makespan": round(by[key]["makespan"], 3),
                                    "wait": round(wait, 1), "extra": redundant(inst, sim["robots"]),
                                    "robots": sim["robots"]})
            print(f"{mid} {name:18s} {by[key]['makespan']:.3f}  wait {wait:6.1f}  "
                  f"tasks with a redundant robot {data['methods'][-1]['extra']}")
        data["alns"] = {"iterations": by["ALNS2"]["iterations"]}
        for r in rows(setting):
            if r["instance"] == i and r["method"] == "ALNS2" and r["cores"] == 1 and r["budget"] == "2":
                data["alns"]["one_core_2s"] = {"makespan": round(r["makespan"], 3), "iterations": r["iterations"]}
        (SITE / f"{mid}.json").write_text(json.dumps(data, separators=(",", ":")))


def plan_json(inst, plan: Plan) -> dict:
    sch = evaluate(inst, plan)
    free, pos = np.zeros(inst.n_agents), np.full(inst.n_agents, -1)
    ev: list[list] = [[] for _ in range(inst.n_agents)]
    for j in plan.order():
        for a in plan.members[j]:
            arr = free[a] + (inst.da[a, j] if pos[a] < 0 else inst.tt[pos[a], j])
            ev[a].append([int(j), round(float(arr), 3), round(float(sch.start[j]), 3), round(float(sch.finish[j]), 3)])
            free[a], pos[a] = sch.finish[j], j
    return {"m": round(float(sch.makespan), 3), "robots": [{"e": e, "r": round(float(r), 3)} for e, r in zip(ev, sch.ret)]}


def search() -> None:
    """One worker, as many iterations as the paper's one-core 2 s run did on this instance, stepped one at a time."""
    from mrta_search.solvers import _alns_kernels as K
    from mrta_search.solvers import alns

    _, setting, i = MISSIONS[0]
    inst = load_instance(configs.get(setting).instance_path("test", i))
    row = next(r for r in rows(setting) if r["instance"] == i and r["method"] == "ALNS2" and r["cores"] == 1
               and r["budget"] == "2")
    n = row["iterations"]
    alns._warmup()
    s = alns._Search(inst, alns.ALNSConfig(), row["seed"])
    s.construct(None, builds=alns.INIT_BUILDS)
    t0 = alns.t_start_rule(inst.n_tasks) * float(s.cur[10][2])

    def plan(sol):
        return plan_json(inst, Plan.from_arrays(sol[0][:sol[3][0]].copy(), sol[1].copy(), sol[2].copy(), inst.n_agents))

    out = {"iterations": n, "start": plan(s.cur), "first": [], "best": [], "current": [], "trace": []}
    for it in range(n):
        s.flag[:] = False
        ud = s.ud.copy()
        acc = int(s.stats[K.S_ACC])
        better = s.batch(1, t0 * 0.02 ** (it / n), t0 * 0.02 ** ((it + 1) / n))
        if it < 40:
            grew = np.flatnonzero(s.ud > ud)
            out["first"].append({"op": K.DESTROY[grew[0]] if len(grew) else None, "accepted": int(s.stats[K.S_ACC]) > acc,
                                 "removed": np.flatnonzero(s.flag).tolist(), "trial": plan(s.cand)})
        if better and s._new_best():
            out["best"].append({"it": it + 1, **plan(s.gbest)})
        if it % 10 == 0:
            out["trace"].append(round(float(s.cur[10][0]), 3))
        if it % 393 == 0:
            out["current"].append({"it": it + 1, **plan(s.cur)})
    print(f"search: {out['start']['m']} -> {out['best'][-1]['m']} in {n} iterations, {len(out['best'])} improvements "
          f"(paper's run: {row['makespan']:.3f})")
    (FILM / "search.json").write_text(json.dumps(out, separators=(",", ":")))


def insertion() -> None:
    """Take one task out of the ALNS plan and score it at every slot with the paper's Eq. (1)."""
    _, setting, i = MISSIONS[0]
    inst = load_instance(configs.get(setting).instance_path("test", i))
    full = Plan.from_routes(b1_rows(setting)[i]["ALNS2"]["routes"], inst.n_tasks)
    full = Plan(full.members, evaluate(inst, full).start, inst.n_agents)
    best = None
    for j in range(inst.n_tasks):
        rest = Plan([() if t == j else m for t, m in enumerate(full.members)], full.keys, inst.n_agents)
        got = sweep(inst, rest, j)
        ms = [s["m"] for s in got["slots"]]
        k = int(np.argmin(ms))
        # a clear example: a team of three or four, a best slot well inside the order, a wide range of scores
        if len(got["slots"][k]["team"]) >= 3 and 8 <= k <= 38:
            score = np.ptp(ms) - 4 * (min(ms) - got["base"])
            if best is None or score > best[0]:
                best = (score, got)
    got = best[1]
    ms = [s["m"] for s in got["slots"]]
    print(f"insertion: task {got['task']}, base {got['base']}, {len(ms)} slots, scores {min(ms)}..{max(ms)}, "
          f"best slot {int(np.argmin(ms))}")
    (FILM / "insertion.json").write_text(json.dumps(got, separators=(",", ":")))


def sweep(inst, rest: Plan, j: int) -> dict:
    order = [int(t) for t in rest.order() if rest.members[t]]
    sch = evaluate(inst, rest)
    routes = rest.routes()
    tail = {}
    for t in reversed(order):
        after = []
        for a in rest.members[t]:
            r = routes[a]
            k = r.index(t)
            after.append(inst.tt[t, r[k + 1]] + tail[r[k + 1]] if k + 1 < len(r) else inst.da[a, t])
        tail[t] = inst.dur[t] + max(after)
    slots = []
    for p in range(len(order) + 1):
        arr, nxt = {}, {}
        for a in range(inst.n_agents):
            done = [t for t in order[:p] if a in rest.members[t]]
            arr[a] = sch.finish[done[-1]] + inst.tt[done[-1], j] if done else inst.da[a, j]
            later = [t for t in routes[a] if t not in done]
            nxt[a] = later[0] if later else None
        need, team = inst.req[j].copy(), []
        for a in sorted(arr, key=lambda a: arr[a]):
            if (need <= 0).all():
                break
            if ((need > 0) & (inst.ab[a] > 0)).any():
                team.append(a)
                need = need - inst.ab[a]
        total = inst.ab[team].sum(0)
        for a in sorted(team, key=lambda a: -arr[a]):
            if (total - inst.ab[a] >= inst.req[j]).all():
                total = total - inst.ab[a]
                team = [b for b in team if b != a]
        start = max(arr[a] for a in team)
        after = [inst.tt[j, nxt[a]] + tail[nxt[a]] if nxt[a] is not None else inst.da[a, j] for a in team]
        m = max(sch.makespan, start + inst.dur[j] + max(after))
        keys = {t: float(k) for k, t in enumerate(order[:p] + [j] + order[p:])}
        check = evaluate(inst, Plan([tuple(team) if t == j else mm for t, mm in enumerate(rest.members)],
                                    [keys[t] for t in range(inst.n_tasks)], inst.n_agents)).makespan
        if abs(check - m) > 1e-9:
            raise AssertionError(f"slot {p}: Eq. (1) gives {m}, a full pass {check}")
        slots.append({"m": round(float(m), 3), "start": round(float(start), 3),
                      "team": [[int(a), round(float(arr[a]), 3), round(float(x), 3)] for a, x in zip(team, after)]})
    return {"task": j, "dur": round(float(inst.dur[j]), 3), "base": round(float(sch.makespan), 3), "order": order,
            "rest": plan_json(inst, rest)["robots"], "slots": slots}


def results() -> None:
    out = {"settings": [{"id": s, "robots": a, "tasks": t} for s, a, t in SETTINGS], "equal": {}, "onecore": {}, "ctas": {}}
    with (ROOT / "docs/results/test/anytime_ratios_test.csv").open() as f:
        for r in csv.DictReader(f):
            kind = {"C1 8 cores B1": "equal", "C2 1 core 2 s vs 8 cores B1": "onecore"}.get(r["comparison"])
            if kind:
                out[kind].setdefault(r["setting"], {})[r["other"].split("-")[0]] = {
                    "ratio": round(float(r["ratio"]), 4), "lo": round(float(r["lo"]), 4), "hi": round(float(r["hi"]), 4),
                    "wins": int(r["wins"]), "n": int(r["n"]), "sig": float(r["p_holm"]) < 0.05 and float(r["ratio"]) < 1}
    for s, _, t in SETTINGS:
        if t <= 200:
            by = b1_rows(s)
            out["ctas"][s] = "".join(str(int(by[i]["CTAS"]["success"])) for i in range(50))
    solved = "".join(out["ctas"].values())
    print("results:", {k: sum(v["sig"] for m in out[k].values() for v in m.values()) for k in ("equal", "onecore")},
          f"CTAS-D {solved.count('1')}/{len(solved)}")
    (SITE / "results.json").write_text(json.dumps(out, separators=(",", ":")))


if __name__ == "__main__":
    SITE.mkdir(parents=True, exist_ok=True)
    FILM.mkdir(parents=True, exist_ok=True)
    parts = {"missions": missions, "search": search, "insertion": insertion, "results": results}
    for name in sys.argv[1:] or parts:
        parts[name]()
