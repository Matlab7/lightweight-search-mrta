# Lightweight Search Beats Exact Solvers and Learned Policies in Heterogeneous Multi-Robot Task Allocation

**Proceedings of AAMAS 2027 (Research Paper Track)**

**Authors:** Doohyun Cho ([ORCID](https://orcid.org/0000-0001-6237-0072)), Woo-Cheol Lee ([ORCID](https://orcid.org/0000-0003-1308-2319)) — *Dnotitia, Inc., Seoul, Republic of Korea*

- **Paper (Camera-Ready PDF):** [`paper/main.pdf`](paper/main.pdf)
- **Project Page (Films, Interactive Mission Replay, Results):** [https://matlab7.github.io/lightweight-search-mrta/](https://matlab7.github.io/lightweight-search-mrta/)
- **Archival Supplementary Material (PDF):** [`paper/supplement.pdf`](paper/supplement.pdf)
- **Frozen Pre-Registration:** [`docs/prereg-phase1.md`](docs/prereg-phase1.md)
- **OpenReview:** [https://openreview.net/forum?id=zB00lNwMGG](https://openreview.net/forum?id=zB00lNwMGG)

---

## Overview

Heterogeneous multi-robot task allocation (MRTA) with synchronised coalitions couples coalition formation, routing, and scheduling: every task requires a team whose combined capabilities cover its demands and whose members must arrive together before execution can begin.

We study centralised offline planning on the static **HeteroMRTA** benchmark (up to 150 robots and 500 tasks) under matched compute budgets, presenting an **Adaptive Large Neighbourhood Search (ALNS)** over a deadlock-free canonical plan representation (a global task order with a minimal covering coalition per task) whose incremental evaluator reproduces the benchmark simulator exactly and scores an insertion move in $O(|C_j|)$ time.

### Key Results (Pre-Registered Confirmatory Test Split, 400 Instances)

- **Fraction of compute (1 core, 2 s; $\le 1.9\%$ of competitor CPU time):** Significantly outperforms every competitor (parallel CP-SAT LNS, CP-SAT LNS, CP-SAT full model, exact MILP CTAS-D, greedy restarts, and Dai et al.'s published RL policy evaluated offline) on **7 of 8 settings**, and beats the published RL policy on **all 8 settings**.
- **Matched compute (8 pinned cores, benchmark budget $B_1$):** Significantly outperforms every competitor on **all 8 settings**, yielding plans **3.6–13.9% shorter** than CP-SAT-based methods and greedy restarts, and **21.4–32.8% shorter** than the published RL policy.
- **Exact MILP scaling:** CTAS-D (ported to an open MILP solver) finds a feasible plan within $B_1$ on only **72 of 300** instances up to 200 tasks.

---

## Repository Layout

| Path | Description |
| --- | --- |
| `src/mrta_search/` | ALNS solver, exact incremental evaluator, CP-SAT / MILP / greedy / RL benchmark wrappers |
| `scripts/` | Instance generation, pre-registered campaign runners, ablation and analysis scripts |
| `tests/` | Unit and integration tests against the benchmark simulator |
| `docs/prereg-phase1.md` | Frozen pre-registration written prior to the confirmatory test run |
| `docs/results/` | Aggregated campaign summaries, statistical reports, and best-known plans |
| `paper/` | Camera-ready LaTeX sources (`main.tex`, `supplement.tex`), figures, tables, `main.pdf`, and `supplement.pdf` |
| `demo/` | Project page served by GitHub Pages (`demo/site/`), builder of its data (`demo/build_data.py`), and the source of its films and their soundtrack (`demo/film/`) |
| `third_party/heteromrta_numpy2.patch` | Compatibility patch for running the public HeteroMRTA simulator on NumPy 2 |

---

## Setup & Reproduction

Requires Python 3.12+.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
```

### Benchmark Simulator (HeteroMRTA)

The third-party HeteroMRTA benchmark (Apache-2.0, Dai et al.) is not vendored in this repository. To run simulator-backed experiments or tests that invoke the benchmark environment, clone HeteroMRTA into `third_party/HeteroMRTA` and apply `third_party/heteromrta_numpy2.patch`.

### Running Tests

```bash
pytest
```

### Building the Paper & Archival Supplement

```bash
bash paper/build.sh
```

---

## Citation

```bibtex
@inproceedings{cho2027lightweight,
  title     = {Lightweight Search Beats Exact Solvers and Learned Policies in Heterogeneous Multi-Robot Task Allocation},
  author    = {Cho, Doohyun and Lee, Woo-Cheol},
  booktitle = {Proceedings of the 26th International Conference on Autonomous Agents and Multiagent Systems (AAMAS 2027)},
  year      = {2027},
  address   = {Hanoi, Vietnam},
  publisher = {IFAAMAS}
}
```

*(Assigned IFAAMAS DOI will be added upon receipt from the publisher.)*

---

## License

Code and documentation in this repository are released under the [MIT License](LICENSE). Third-party benchmark dependencies (e.g., HeteroMRTA under Apache-2.0) and Tabler icons (MIT, see `paper/figures/icons/tabler/LICENSE`) retain their respective licenses, as do the two dependencies bundled with the project page: three.js (MIT, see `demo/site/vendor/three.LICENSE`) and the Jost typeface (SIL Open Font License 1.1, see `demo/site/fonts/jost.OFL.txt`). The soundtrack of its films was rendered with the MuseScore General soundfont (MIT; FluidR3 by Frank Wen, adapted by Michael Cowgill and S. Christian Collins) and the synthetic voice Kokoro-82M (Apache-2.0).
