"""Soundtrack of the story on the project page: music, sound effects and a synthetic narrator, in one file.

Usage: python demo/film/sound.py [--stems DIR]   writes demo/site/audio/story.m4a

The films are silent and play one after the other; this file runs alongside them, so a chapter starts at the sum of the
lengths before it. Those lengths are whole seconds and the music has 120 beats a minute: every chapter begins on a beat.
Sound effects sit at the moments the films show (demo/film/scenes.js), taken from the same recorded data.

Needs, besides numpy and scipy: soundfile, tinysoundfont, pyloudnorm, kokoro-onnx, misaki[en], ffmpeg (FFMPEG), the
MuseScore General soundfont (SOUNDFONT, MIT licence) and a folder with kokoro-v1.0.onnx and voices-v1.0.bin (KOKORO,
Kokoro-82M, Apache 2.0).
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import types
from collections import defaultdict
from itertools import pairwise
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from scipy.ndimage import maximum_filter1d
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

DEMO = Path(__file__).resolve().parents[1]
SR, BEAT, VOICE = 48000, .5, "af_heart"
LENGTH = {"team": 15, "knot": 16, "others": 19, "order": 18, "slot": 18, "search": 22, "race25": 29, "race150": 23, "results": 18}
START = dict(zip(LENGTH, np.cumsum([0, *LENGTH.values()]).tolist()))
END = sum(LENGTH.values()) + 2.5  # the last chord rings on over the last picture
N = int(END * SR)
rng = np.random.default_rng(7)

# ---- narration: seconds into the chapter, text ---------------------------------------------------------------------
SCRIPT = {
    "team": [(.5, "Some jobs need a whole team. This one needs four robots."), (4.7, "The early ones can only wait."),
             (7.7, "Nobody starts until the last one arrives."), (11.7, "There we go!")],
    "knot": [(.5, "Now two jobs, and each needs both robots."), (3.9, "Each robot waits for the other."), (7.2, "Forever."),
             (10.9, "Now plan a hundred and fifty robots, and five hundred jobs.")],
    "others": [(.4, "A learned policy picks the next job for one robot at a time."), (4.5, "So teams gather late, and some robots turn out to be spare."),
               (11.1, "An exact solver looks for the best plan of all."), (14.6, "For three missions in four, it has no plan when time runs out.")],
    "order": [(.3, "A plan is a tangle of routes."), (2.8, "So we put every job in one shared order."),
              (6.6, "Every robot follows it from left to right, so no two can ever block each other."), (12.8, "And a team keeps only the robots it needs.")],
    "slot": [(.4, "Where should a new job go? We try every slot."), (5.3, "One short sum per robot tells us if the mission would end later."),
             (11.8, "No need to replay the mission, and the answer is exactly what the simulator would say.")],
    "search": [(.4, "Start from a quick plan."), (3.0, "Take a few jobs out, and put them back better."), (6.0, "Shorter? Keep it."), (8.6, "Longer? Undo it."),
               (10.8, "Then again, more than ten thousand times a second."), (15.1, "Two seconds on one core, and we are past every rival.")],
    "race25": [(1.7, "Same robots. Same jobs. Our plan is on the left, the learned policy on the right."), (9.3, "Over there, robots keep waiting for each other."),
               (18.7, "Ours are all home!"), (24.4, "Twenty-five percent sooner, with about a third of the waiting.")],
    "race150": [(.4, "Now the big one. A hundred and fifty robots, five hundred jobs."), (6.2, "Three plans for the same mission."),
                (13.6, "And ours is home first, again."), (18.7, "Eleven percent ahead of the solver, twenty-seven ahead of the policy.")],
    "results": [(.5, "How much shorter are our plans?"), (4.5, "Over four hundred missions, we beat every rival in all eight settings."),
                (11.2, "Even with one core and two seconds, we win seven of eight."), (15.5, "A little search goes a long way.")],
}

# ---- instruments: bank, program, loudness (LUFS of the whole part), place from left to right, share of reverb ---------
PARTS = {
    "box": (0, 10, -23, .1, .30), "glock": (0, 9, -27, .3, .35), "kalimba": (0, 108, -27, -.3, .22), "marimba": (0, 12, -27, -.35, .18),
    "pizz": (0, 45, -25, .25, .22), "guitar": (0, 24, -28, -.2, .14), "bass": (0, 32, -24, 0, .04), "tuba": (0, 58, -26, 0, .10),
    "bassoon": (0, 70, -26, .15, .18), "clarinet": (0, 71, -26, -.15, .2), "whistle": (0, 78, -30, .2, .3), "ooh": (0, 53, -32, 0, .35),
    "strings": (0, 49, -31, 0, .3), "harp": (0, 46, -28, .35, .3), "mute": (0, 59, -28, .1, .22),
    "drums": (128, 40, -27, 0, .08), "perc": (128, 0, -31, .2, .15),
}
score = defaultdict(list)  # part: [start, end, key, velocity, bend in semitones by the end of the note]
STEP = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
# the seventh of maj7 would rub against the root, which is left to the bass
KIND = {"": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10), "m7": (0, 3, 7, 10), "maj7": (4, 7, 11), "sus": (0, 5, 7, 10)}


def key(name):
    m = re.fullmatch(r"([A-G])([#b]?)(\d)", name)
    return 12 * (int(m[3]) + 1) + STEP[m[1]] + {"#": 1, "b": -1, "": 0}[m[2]]


def chord(name, low):
    """The notes of a chord, stacked from the first one at or above `low`; and its root in the bass, high enough for the speaker of a phone."""
    m = re.fullmatch(r"([A-G][#b]?)(.*)", name)
    root = key(m[1] + "0") % 12
    return sorted(low + (root + i - low) % 12 for i in KIND[m[2]]), 36 + root


def note(part, t, dur, k, v=.7, bend=0):
    off = round((t % BEAT) / (BEAT / 2), 3) == 1  # a light swing: the notes between the beats come a little late
    score[part].append((max(0, t + off * .022 + (rng.normal(0, .004) if t % 1 else 0)), dur, int(k), float(np.clip(v * rng.normal(1, .05), .05, 1)), bend))


def tune(part, t, line, v=.7, up=0, unit=BEAT / 2, hold=.95):
    """`line` is a row of notes, each one `unit` long or as many as follow the colon; a dash is a rest."""
    for word in line.split():
        name, _, n = word.partition(":")
        n = float(n or 1)
        if name != "-":
            note(part, t, n * unit * hold, key(name) + up, v)
        t += n * unit


def bar(t, name, parts, beats=4., v=1.):
    """Accompaniment for one bar, or for as many beats of it as there is room."""
    (ch, root), have = chord(name, 55), parts.split()
    fifth = root + 7
    def at(b, part, k, vel, dur=.4):
        if b < beats - .01:
            note(part, t + b * BEAT, min(dur, (beats - b) * BEAT), k, vel * v)
    if "tip" in have:  # on tiptoe
        for b, k in ((0, root), (2, fifth)):
            at(b, "bass", k, .7, .45)
        for b in (1, 3):
            for k in ch:
                at(b, "pizz", k + 12, .55, .3)
    if "hop" in have:  # an island strum and a bouncing bass
        for b, k in ((0, root), (1.5, root), (2, fifth), (3.5, root + 12)):
            at(b, "bass", k, .75, .32)
        for b, up in ((0, 0), (1, 0), (1.5, 1), (2.5, 1), (3, 0), (3.5, 1)):
            for i, k in enumerate(ch[::-1] if up else ch):
                at(b + i * .022, "guitar", k, .45 if up else .6, .28)
        for b in (1, 3):
            for k in ch:
                at(b, "pizz", k + 12, .5, .25)
    if "pah" in have:  # a small marching band
        for b, k in ((0, root), (2, fifth - 12 if fifth > 47 else fifth)):
            at(b, "tuba", k, .8, .3)
        for b in (1, 3):
            for k in ch:
                at(b, "marimba", k + 12, .5, .2)
    if "arp" in have:
        up = [*ch, ch[0] + 12]
        for i in range(8):
            at(i / 2, "kalimba", up[(0, 2, 1, 2, 3, 2, 1, 2)[i]] + 12, .6 if i % 4 else .75, .5)
    if "run" in have:
        up = [*ch, ch[0] + 12]
        for i in range(16):
            at(i / 4, "marimba", up[(0, 1, 2, 3)[i % 4] if i % 8 < 4 else (3, 2, 1, 2)[i % 4]] + 12, .75 if i % 4 == 0 else .5, .12)
        for i in range(8):
            at(i / 2, "bass", root + 12 * (i % 2), .7, .2)
    if "glow" in have:
        for k in ch:
            at(0, "strings", k, .5, beats * BEAT)
            at(0, "ooh", k + 12, .45, beats * BEAT)
        at(0, "bass", root, .6, beats * BEAT * .9)
    if "soft" in have or "full" in have:
        full = "full" in have
        for b in (0, 2) if not full else (0, 1.5, 2):
            at(b, "drums", 36, .7 if b != 1.5 else .45)
        for b in (1, 3):
            at(b, "drums", 38 if full else 37, .6)
            if full:
                at(b, "perc", 39, .5)
        for i in range(8):
            at(i / 2, "perc", 82, .55 if i % 2 else .35)
            if full:
                at(i / 2, "drums", 42, .3 if i % 2 == 0 else .5)
    if "tock" in have:
        for b in range(4):
            at(b, "perc", 76 + b % 2, .8)


THEME = [("C", "E5 G5 - E5 G5 A5 G5:2"), ("Am", "C6:2 A5 G5 E5:2 -:2"), ("F", "F5 A5 - F5 A5 C6 A5:2"), ("G7", "G5:2 F5 E5 D5:2 -:2"),
         ("C", "E5 G5 - E5 G5 A5 G5:2"), ("Am", "C6:2 B5 C6 E6:2 -:2"), ("F Fm", "C6 A5 F5 A5 Ab5 C6 Ab5 F5"), ("C", "G5 E5 D5 E5 C5:2 -:2")]


def theme(t, i, parts, lead="box", up=0, v=.75, beats=4., second=None):
    """Bar i of the main tune with its accompaniment."""
    chords, line = THEME[i]
    names = [transpose(c, up) for c in chords.split()]
    for j, name in enumerate(names):
        bar(t + j * beats / len(names) * BEAT, name, parts, beats / len(names))
    words, room = [], beats * 2
    for w in line.split():
        n = float(w.partition(":")[2] or 1)
        if room > 0:
            words.append(f"{w.partition(':')[0]}:{min(n, room)}")
        room -= n
    tune(lead, t, " ".join(words), v, up)
    if second:
        tune(second, t, " ".join(words), v * .6, up + (12 if second == "glock" else 0))


def transpose(name, up):
    m = re.fullmatch(r"([A-G][#b]?)(.*)", name)
    return ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"][(key(m[1] + "0") + up) % 12] + m[2]


def hit(t, name, v=.9):
    """Everybody together, with a run of bells on top."""
    ch, root = chord(name, 60)
    note("bass", t, .6, root, .9)
    note("drums", t, .5, 36, .9)
    note("perc", t, 1.5, 49, .35)
    for i, k in enumerate(ch):
        note("guitar", t + i * .012, .7, k, .8)
        note("pizz", t, .4, k + 12, .8)
    for i, k in enumerate([*ch[:3], ch[0] + 12, ch[1] + 12]):
        note("glock", t + i * .0625, .6, k + 24, v * (.6 + .1 * i))


def roll(t0, t1, k=38):
    for i, t in enumerate(np.arange(t0, t1 - .01, BEAT / 8)):
        note("drums", t, .05, k, .2 + .5 * (t - t0) / (t1 - t0))


PENTA = [0, 2, 4, 7, 9]


def penta(i, low, tonic=0):
    return low + tonic + 12 * (i // 5) + PENTA[i % 5]


# ---- sound effects ---------------------------------------------------------------------------------------------------
fx = np.zeros((N, 2))


def put(t, x, pan=0., gain=1.):
    a, n = int(t * SR), len(x)
    n = min(n, N - a)
    fx[a:a + n] += x[:n, None] * gain * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)])


def chirp(t, notes, pan=0., gain=.2, each=.09):
    """A robot says something: tones that glide into each other."""
    f = np.array([440 * 2 ** ((key(n) - 69) / 12) for n in notes.split()])
    n = int(each * SR * len(f))
    s = np.arange(n) / SR / each
    i = np.minimum(s.astype(int), len(f) - 1)
    u = np.clip((s - i) / .45, 0, 1)
    pitch = np.where(i > 0, f[np.maximum(i - 1, 0)] ** (1 - u) * f[i] ** u, f[0] * (.8 + .2 * np.minimum(u * 2, 1)))
    ph = 2 * np.pi * np.cumsum(pitch) / SR
    beat = .55 + .45 * np.sin(np.pi * np.clip(s - i, 0, 1)) ** .5
    env = np.minimum(1, np.arange(n) / (.006 * SR)) * np.minimum(1, (n - np.arange(n)) / (.03 * SR))
    put(t, (np.sin(ph) + .28 * np.sin(2 * ph) + .10 * np.sin(3 * ph)) * beat * env, pan, gain)


def pop(t, pan=0., gain=.2, f=500):
    s = np.arange(int(.09 * SR)) / SR
    put(t, np.sin(2 * np.pi * np.cumsum(f * (1 + 14 * s)) / SR) * np.exp(-s * 45) * np.minimum(1, s / .002), pan, gain)


def noise(dur, lo, hi):
    return sosfilt(butter(2, [lo, hi], "bandpass", fs=SR, output="sos"), rng.standard_normal(int(dur * SR)))


def whoosh(t, dur=.7, gain=.10):
    """Air rushing past, loudest at t: the camera moves on."""
    s = np.linspace(0, 1, int(dur * SR))
    put(max(0, t - dur * .6), noise(dur, 400, 2600) * np.where(s < .6, (s / .6) ** 2, ((1 - s) / .4) ** 1.5), 0, gain)


def firework(t, pan, gain=.16):
    s = np.arange(int(.4 * SR)) / SR  # a soft puff, then sparkles
    put(t, noise(.4, 90, 600) * np.exp(-s * 20) * np.minimum(1, s / .004), pan, gain * 2)
    for _ in range(7):
        q = t + .12 + rng.random() * .7
        note("glock", q, .3, penta(int(rng.integers(8, 16)), 72, 2 if q > START["race150"] else 0), .10 + .16 * rng.random())


def burst(t0, t1, n):  # the same times as show() in scenes.js
    return [(t0 + (t1 - t0) * (i + .35 * ((i * .71 + .37) % 1)) / n, ((i * .618 + .37) % 1 - .5) * 1.4) for i in range(n)]


def data(name):
    return json.loads((DEMO / name).read_text())


def ease(u):
    return 4 * u ** 3 if u < .5 else 1 - (2 - 2 * u) ** 3 / 2


# ---- the nine chapters -------------------------------------------------------------------------------------------------
def team(o):
    theme(o, 0, "tip")
    theme(o + 2, 1, "tip")
    for t, c, line in ((4, "Dm7", "F5:2 A5:2 -:4"), (6, "G7", "D5:2 F5:2 -:4"), (8, "G7", "B4:2 D5:2 F5:2 G5:2")):
        bar(o + t, c, "tock")
        tune("box", o + t, line, .6)
        tune("marimba", o + t, " ".join(["D4", "A4"] * 4 if c == "Dm7" else ["D4", "G4"] * 4), .45)
    tune("box", o + 10, "B5 G5 B5 D6", .7)
    for k in chord("G7", 55)[0]:
        note("strings", o + 8, 2.9, k, .5)
    for i in range(4):
        note("perc", o + 10 + i / 4, .1, 76 + i % 2, .8)
    roll(o + 10, o + 11)
    for t, n, pan in ((1.7, "C5 E5", -.5), (3.0, "E5 G5", -.3), (4.2, "G5 E5", .5), (10.75, "C5 G5 C6", .2)):
        chirp(o + t, n, pan)
    chirp(o + 6.9, "G5 F5 E5", -.4, .12, .13)  # a sigh
    hit(o + 11, "C")
    theme(o + 11, 4, "hop soft")
    for i in range(7):
        note("perc", o + 11.25 + i / 4, .1, 76 if i % 3 else 77, .6)  # hammering
    theme(o + 13, 7, "hop")
    tune("glock", o + 13, "G6 C7 E7:2", .6, unit=.125)
    whoosh(o + 4.3)


def knot(o):
    for t, c, line in ((0, "Am", "A3 - C4 - E4 - D#4 -"), (2, "Am", "E4 - C4 - A3 - -:2"), (4, "E7", "G#3 - B3 - D4 - C4 -")):
        bar(o + t, c, "tip")
        tune("bassoon", o + t, line, .75, hold=.55)
    bar(o + 6, "E7", "tip", 2)
    tune("bassoon", o + 6, "B3 - G#3 - E3", .75, hold=.55)
    for t, n, pan in ((1.6, "A4 C5", -.6), (1.9, "E5 C5", .6), (2.75, "C5 E5", -.6), (3.25, "E5 B4", .6), (5.9, "C5 E5", -.6), (6.4, "E5 B4", .6)):
        chirp(o + t, n, pan, .16)
    hit_ = chord("Am", 57)[0]
    for k in hit_:
        note("pizz", o + 7.25, .4, k, .8)
        note("strings", o + 7.25, 2.4, k, .5)
    tune("marimba", o + 8.25, "E5 D#5 D5 C#5 C5 B4 A#4 A4", .55)
    chirp(o + 8.4, "E5 D5 B4 G4", -.6, .13, .16)
    chirp(o + 9.2, "C5 B4 A4 E4", .6, .13, .16)
    t, gap = 3.5, .5  # the clock runs faster and faster
    i = 0
    while t < 10.1:
        note("perc", o + t, .1, 76 + i % 2, .75)
        t, gap, i = t + gap, max(.0625, gap * .93), i + 1
    tune("harp", o + 9.875, "C4 D4 E4 G4 A4 C5 D5 E5 G5 A5", .6, unit=.0625, hold=6)
    whoosh(o + 10.4)
    for t, c, n, line in ((10.5, "Fmaj7", 4, "A5:3 G5 E5:4"), (12.5, "G", 4, "D5:3 E5 G5:4"), (14.5, "C7", 3, "C6:3 Bb5 G5:2")):
        bar(o + t, c, "glow arp", n)
        tune("box", o + t, line, .7)
    for _ in range(16):  # a crowd of robots
        k = penta(int(rng.integers(3, 9)), 60, 0)
        a = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
        chirp(o + 11 + 4.2 * rng.random(), f"{a[k % 12]}{k // 12 - 1} {a[(k + 7) % 12]}{(k + 7) // 12 - 1}", rng.uniform(-.9, .9), .035, .06)


def others(o):
    for t, c, line in ((0, "F", "C5 - F5 F5 A5 - F5 -"), (2, "Gm7", "Bb5 - A5 G5 F5:2 D5:2"), (4, "C7", "E5 - G5 G5 Bb5 - G5 -"), (6, "F", "A5 - F5 - C5:2 -:2")):
        bar(o + t, c, "pah tock")
        tune("clarinet", o + t, line, .6, hold=.6)
    bar(o + 8, "F", "pah", 1)
    for t, k, d in ((8.75, "A4", .42), (9.25, "Ab4", .42), (9.75, "G4", .85)):  # not needed after all
        note("mute", o + t, d, key(k), .85, -.4 if d < .5 else -1.6)
    chirp(o + 8.5, "F5 C5", .1, .16)
    whoosh(o + 10.6)
    for t, c, line in ((10.5, "Bbmaj7", ""), (12.5, "Csus", ""), (14.5, "Dm", "A4:3 G4 F4:4"), (16.5, "Gm7", "D5:2 Bb4:2 G4:4")):
        bar(o + t, c, "glow" if t < 14 else "glow arp")
        tune("clarinet", o + t, line, .55)
    bar(o + 18.5, "G7", "tip", 1)
    lamps, n = data("site/data/results.json")["ctas"], 0
    for b, bits in enumerate(lamps.values()):
        for i, on in enumerate(bits):
            if on == "1":
                t = 11.25 + ((i * 37 + b * 11) % 50) / 50 * 3.2
                note("kalimba" if n % 2 else "glock", o + t, .4, penta(3 + int((t - 11.2) * 2.4) + int(rng.integers(0, 4)), 65), .35 + .2 * rng.random())
                n += 1
    for i in range(16):
        note("perc", o + 10.5 + i / 4, .1, 76 + i % 2, .5)
    for i in range(6):
        note("glock", o + 14.4 + i * .06, .1, 88, .4)  # time is up
    chirp(o + 15.0, "D5 C5 A4 F4", 0, .10, .15)


def order(o):
    k = 69
    for i in range(16):  # the tangle
        k = int(np.clip(k + rng.choice([-5, -3, -1, 1, 4, 6]), 60, 82))
        note(("marimba", "pizz")[i % 2], o + i / 8, .12, k, .6)
    bar(o + 2, "G7", "glow")
    bar(o + 4, "C", "glow", 3)
    bar(o + 5.5, "G7", "tip", 1)
    for i in range(18):  # fifty jobs fall into line
        note("kalimba", o + 3.8 + i * 1.5 / 18, .5, penta(i, 60), .4 + .02 * i)
        if i % 2:
            note("glock", o + 3.8 + i * 1.5 / 18, .4, penta(i, 72) if i < 15 else 96, .35)
    whoosh(o + 3.2, 1.6, .07)
    for j, i in enumerate(range(4)):
        theme(o + 6 + 2 * j, i, "hop soft", second="glock" if j > 1 else None)
    theme(o + 14, 6, "tip soft")
    theme(o + 16, 7, "hop soft")
    for i in range(20):  # arcs from left to right
        pop(o + 5.1 + i / 4, -.9 + i * .095, .05, 420 + 22 * i)
    for t, n, pan in ((13.2, "C5 E5", -.3), (13.6, "E5 G5", .3), (15.9, "G5 C6", -.2)):
        chirp(o + t, n, pan, .14)
    chirp(o + 14.5, "G5 E5 G5 D5", .6, .15, .1)  # bye
    note("glock", o + 16, .8, key("C7"), .6)
    whoosh(o + 12.6)


def slot(o):
    for t, c, n in ((0, "G", 4), (2, "Em", 4), (4, "C", 4), (6, "D7", 4), (8, "Am7", 4), (10, "D7", 3)):
        bar(o + t, c, "arp tip" if t < 4 else "arp tip soft", n)
    tune("box", o, "B5 D6 - B5 D6:2 -:2 G5:2 E5:2 B5:2 -:2", .55)
    line = data("film/data/insertion.json")
    keys = [(0, 0), (3.1, 0), (3.7, 3), (4.4, 3), (5.0, 9), (6.0, 9), (6.4, 14), (9.6, 49), (10.2, 49), (11.4, 36)]
    last = 0
    for t in np.arange(0, 11.4, .01):  # one note for every slot the new job passes: the earlier the mission ends, the higher
        a, b = next((p, q) for p, q in pairwise(keys) if t < q[0])
        i = round(a[1] + (b[1] - a[1]) * ease((t - a[0]) / (b[0] - a[0])))
        if i != last:
            note("marimba", o + t, .15, penta(round((12 - line["slots"][i]["m"] + line["base"]) * .8) + 4, 55), .5)
            last = i
    roll(o + 10.5, o + 11.5, 37)
    hit(o + 11.5, "G")
    for t, c, n, line in ((11.5, "G", 4, "B5 D6 - B5 D6 E6 D6:2"), (13.5, "Em", 4, "G6:2 E6 D6 B5:2 -:2"), (15.5, "C", 4, "C6 E6 - C6 E6 G6 E6:2"), (17.5, "D7", 1, "D6 A5")):
        bar(o + t, c, "hop soft", n)
        tune("box", o + t, line, .7)
    chirp(o + 11.9, "D5 G5 B5", 0, .12)


def search(o):
    for i in range(25):  # lanes grow
        pop(o + .3 + i * .045, -.8 + i * .065, .07, 300 + 25 * i)
    for t, c, line in ((0, "Am", "A5:2 C6:2 E6:2 -:2"), (2, "F", "C6:2 A5:2 F5:2 -:2"), (4, "C", "G5:2 E5:2 -:4"), (6, "Am", "A5:2 C6:2 -:4"), (8, "E7", "B5:2 G#5:2 -:4")):
        bar(o + t, c, "tip soft" if t else "tip")
        tune("box", o + t, line, .6)
    for a, n in ((3.0, 3), (6.6, 4)):  # out they come, and in again
        for i in range(n):
            pop(o + a + .1 + i * .1, -.3 + .2 * i, .2, 420 + 90 * i)
            note("pizz", o + a + 1.5 + i * .12, .2, key("G5") - 3 * i, .7)
    tune("glock", o + 5.25, "E6 G6 C7:2", .7, unit=.125)
    chirp(o + 8.5, "E4 Eb4", 0, .17, .2)
    tune("harp", o + 9.4, "E5 D5 B4 A4 G4 E4 D4 B3", .6, unit=.08, hold=3)
    roll(o + 10, o + 10.5)
    bar(o + 10.5, "Am", "run soft")
    bar(o + 12.5, "F", "run soft", 1.5)
    bar(o + 13.25, "G7", "run soft", 2)
    roll(o + 13.25, o + 14.25)
    run, best = data("film/data/search.json"), 1e9
    n = 0
    for s in run["best"]:  # a note for every better plan
        if s["m"] < best - 1e-9:
            best, t = s["m"], 10.4 + 7 * (s["it"] / run["iterations"]) ** (1 / 1.6)
            note("glock", o + t, .3, penta(min(4 + n // 3, 19), 60), .3)
            n += 1
    hit(o + 14.25, "C")
    for j, i in enumerate((0, 1, 2)):
        theme(o + 14.25 + 2 * j, i, "hop run full" if o + 14.25 + 2 * j < o + 17.4 else "hop full", second="glock")
    theme(o + 20.25, 3, "hop full", beats=3.5, second="glock")


def race25(o):
    for t, n in ((.5, "G5"), (1.0, "G5"), (1.5, "G6")):  # ready, steady, go
        chirp(o + t, f"{n} {n}", 0, .16, .1 if t < 1.5 else .2)
        note("marimba", o + t, .3, key(n) - 12, .8)
    for i in range(8):
        theme(o + 1.5 + 2 * i, i, "hop full", second="glock" if i in (2, 3) else "whistle" if i > 3 else None)
    whoosh(o + 6)
    for t, n in ((9.0, "E5 D5 B4"), (12.1, "D5 C5 A4")):
        chirp(o + t, n, .6, .13, .16)
    for i in range(9):  # they wait
        note("perc", o + 9.5 + i / 4, .1, 76 + i % 2, .7)
    bar(o + 17.5, "G7", "tip", 1.5)
    roll(o + 17.5, o + 18.25)
    hit(o + 18.25, "C")
    chirp(o + 18.35, "C5 E5 G5 C6", -.5, .16, .08)
    theme(o + 18.25, 0, "hop full", second="glock")
    theme(o + 20.25, 1, "hop full", second="glock")
    bar(o + 22.25, "F", "hop full", 2)
    bar(o + 23.25, "G7", "hop full", 1)
    tune("box", o + 22.25, "F5 A5 C6 A5 G5 B5", .75)
    hit(o + 23.75, "F")
    theme(o + 23.75, 6, "hop soft", second="whistle")
    theme(o + 25.75, 7, "hop soft", second="whistle")
    bar(o + 27.75, "C", "tip", 1)
    bar(o + 28.25, "A7", "hop", 1.5)
    tune("box", o + 28.25, "E5 G5 A5 C#6 E6 G6", .6, unit=.125)
    for t, x in burst(18.17 + .5, 23.6 - .4, 13):
        firework(o + t, x * .4 - .5)
    for t, x in burst(23.6 + .8, 28.4, 18):
        firework(o + t, x * .6 - .1, .12)


def race150(o):
    up = 2
    for i in range(6):
        theme(o + 2 * i, i, "hop run full" if i > 1 else "hop full", up=up, second="glock" if i in (2, 3) else "whistle" if i > 3 else None)
    bar(o + 12, "A7", "run full", 2.5)
    tune("box", o + 12, "A5 C#6 E6 C#6 G6", .7)
    roll(o + 12.25, o + 13.25)
    whoosh(o + 6, 1.6)
    hit(o + 13.25, "D")
    chirp(o + 13.35, "D5 F#5 A5 D6", -.6, .16, .08)
    bar(o + 13.25, "D", "hop full", 3)
    tune("box", o + 13.25, "F#5 A5 - F#5 A5 B5", .75)
    hit(o + 14.75, "Bm", v=.6)
    bar(o + 14.75, "Bm", "hop full")
    tune("box", o + 14.75, "D6:2 B5 A5 F#5:2 -:2", .75)
    bar(o + 16.75, "A7", "hop full", 2.5)
    tune("box", o + 16.75, "E5 G5 A5 C#6 E6", .75)
    roll(o + 17.25, o + 18)
    hit(o + 18, "G")
    theme(o + 18, 6, "hop soft", up=up, second="whistle")
    theme(o + 20, 7, "hop soft", up=up, second="whistle")
    bar(o + 22, "A7", "tip", 2)
    for t, x in burst(13.23 + .4, 18 - .2, 12):
        firework(o + t, x * .3 - .6)
    for t, x in burst(18 + .7, 22.6, 17):
        firework(o + t, x * .6 - .3, .12)


def results(o):
    res = data("site/data/results.json")
    bar(o, "D", "glow")
    bar(o + 2, "Bm", "glow tip")
    for i, s in enumerate(res["settings"]):  # forty columns rise
        for r, name in enumerate(("CPSAT", "PCPSAT", "CPFULL", "CONSTRUCT", "RL")):
            gain = (1 - res["equal"][s["id"]][name]["ratio"]) * 100
            note(("marimba", "kalimba", "marimba", "harp", "glock")[r], o + .65 + i * .28 + r * .34, .3, penta(3 + round(gain / 3), 62), .5)
    for j, i in enumerate((0, 1, 2, 3)):
        theme(o + 4 + 2 * j, i, "hop full" if j < 3 else "tip soft", up=2, second="glock" if j < 3 else None)
    for i in range(14):  # and shrink a little
        note("kalimba", o + 10.9 + i * .1, .3, penta(15 - i, 62), .4)
    theme(o + 12, 5, "tip arp", up=2)
    theme(o + 14, 6, "tip soft", up=2)
    bar(o + 16, "A7", "tip arp", 3)
    tune("box", o + 16, "E5:2 G5:2 A5 C#6", .6)
    hit(o + 17.5, "D")
    for k in chord("D", 50)[0]:
        note("strings", o + 17.5, 1.6, k, .5)
    note("box", o + 17.5, 1.5, key("D6"), .8)
    chirp(o + 18.35, "A5 D6", .2, .13, .13)
    for t, x in burst(4.9, 10.4, 17):
        firework(o + t, x * .6 + .2, .12)


# ---- rendering -----------------------------------------------------------------------------------------------------------
def play(part):
    sys.modules.setdefault("pyaudio", types.ModuleType("pyaudio"))  # only needed to play to a sound card
    import tinysoundfont
    synth = tinysoundfont.Synth(samplerate=SR, gain=-6)
    bank, program, lufs, pan, _ = PARTS[part]
    synth.program_select(0, synth.sfload(os.environ["SOUNDFONT"]), bank, program)
    synth.pitchbend_range(0, 2)
    events = []
    for t, d, k, v, bend in score[part]:
        events += [(t, 1, k, v), (t + d, 0, k, 0)]
        if bend:
            events += [(t + d * u, 2, 8192 + int(bend / 2 * 8191 * u ** 2), 0) for u in np.linspace(.3, 1, 12)] + [(t + d + .12, 2, 8192, 0)]
    out, at = [], 0
    for t, what, a, v in sorted(events):
        n = min(int(t * SR), N) - at
        if n > 0:
            out.append(np.frombuffer(synth.generate(n), np.float32).copy())
            at += n
        if what == 1:
            synth.noteon(0, a, int(v * 127))
        elif what == 0:
            synth.noteoff(0, a)
        else:
            synth.pitchbend(0, a)
    out.append(np.frombuffer(synth.generate(N - at), np.float32).copy())
    return place(loud(np.concatenate(out).reshape(-1, 2), lufs), pan).astype(np.float32)


def place(x, pan):
    return x * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]) * 2 ** .5


def room(x, seconds=1.3):
    """A small bright hall."""
    n = int(seconds * SR)
    tail = np.random.default_rng(1).standard_normal((n, 2)) * np.exp(-np.arange(n) / SR * 6.9 / seconds)[:, None]
    tail = sosfilt(butter(1, [300, 6500], "bandpass", fs=SR, output="sos"), tail, axis=0)
    tail = np.vstack([np.zeros((int(.014 * SR), 2)), tail / np.sqrt((tail ** 2).sum(0))])
    return fftconvolve(x, tail, axes=0)[:len(x)]


def blur(x, seconds):
    s = np.arange(-int(4 * seconds * SR), int(4 * seconds * SR) + 1) / SR / seconds
    g = np.exp(-s * s / 2)
    return np.maximum(fftconvolve(x, g / g.sum(), "same"), 0)


def loud(x, target):
    import pyloudnorm
    now = pyloudnorm.Meter(SR).integrated_loudness(x)
    return x * 10 ** ((target - now) / 20)


def narrate():
    import onnxruntime
    from kokoro_onnx import Kokoro
    from misaki import en
    folder, opt = Path(os.environ["KOKORO"]), onnxruntime.SessionOptions()
    opt.intra_op_num_threads = 4
    voice = Kokoro.from_session(onnxruntime.InferenceSession(str(folder / "kokoro-v1.0.onnx"), opt), str(folder / "voices-v1.0.bin"))
    speak, out, cues = en.G2P(trf=False, british=False, fallback=None), np.zeros(N), []
    for film, lines in SCRIPT.items():
        for i, (t, text) in enumerate(lines):
            room_ = (lines[i + 1][0] if i + 1 < len(lines) else LENGTH[film] - .15) - t - .15
            sound = speak(text)[0]
            if "❓" in sound:
                raise ValueError(f"no pronunciation for a word in: {text}")
            speed = .92
            while True:
                x = voice.create(sound, voice=VOICE, speed=speed, is_phonemes=True)[0].astype(float)
                there = np.flatnonzero(np.abs(x) > .012)
                x = x[max(0, there[0] - 480):there[-1] + 2400]
                if len(x) / 24000 <= room_:
                    break
                speed += .02
                if speed > 1.1:
                    raise ValueError(f"{film} {t}: {len(x) / 24000:.2f} s of speech for {room_:.2f} s: {text}")
            x = resample_poly(x, 2, 1) * np.minimum(1, np.minimum(np.arange(2 * len(x)), 2 * len(x) - np.arange(2 * len(x))) / 480)
            a = int((START[film] + t) * SR)
            out[a:a + len(x)] += loud(np.pad(x, (0, max(0, SR // 2 - len(x)))), -18)[:len(x)]
            cues.append((START[film] + t, START[film] + t + len(x) / SR, text))
            print(f"{film:8s} {t:5.1f}–{t + len(x) / SR:5.2f}  x{speed:.2f}  {text}")
    out = sosfilt(butter(2, 85, "highpass", fs=SR, output="sos"), out)
    level = np.sqrt(blur(out ** 2, .02)) + 1e-9  # even out loud and soft syllables
    out *= np.minimum(1, (level / .12) ** -.35)
    return np.repeat(out[:, None], 2, 1), cues


def main():
    import soundfile
    for film, make in zip(LENGTH, (team, knot, others, order, slot, search, race25, race150, results)):
        make(START[film])
    with Pool(8) as pool:
        told = pool.apply_async(narrate)
        stems = dict(zip(PARTS, pool.map(play, PARTS, 1)))
        voice, cues = told.get()
    music = sum(stems.values()).astype(float)
    wet = sum(x * PARTS[part][4] for part, x in stems.items()).astype(float)
    effects = loud(fx, -27)
    wet += effects * .25
    voice = loud(voice, -17)
    talk = np.zeros(N)
    for a, b, _ in cues:
        talk[int(max(0, a - .12) * SR):int((b + .1) * SR)] = 1
    talk = blur(talk, .09)[:, None]
    music = loud(sosfilt(butter(2, 40, "highpass", fs=SR, output="sos"), music + room(wet), axis=0), -19)
    music *= 1 - .68 * talk  # make way for the voice: 10 dB, the effects 7 dB
    effects *= 1 - .55 * talk
    mix = music + effects + voice + room(voice) * .035
    mix = loud(mix, -16)
    peak = maximum_filter1d(np.abs(resample_poly(mix, 4, 1, axis=0)).max(1).reshape(-1, 4).max(1), int(.006 * SR))  # between the samples, too
    mix *= blur(np.minimum(1, 10 ** (-2 / 20) / np.maximum(peak, 1e-9)), .0015)[:, None]
    mix *= np.clip((END - np.arange(N) / SR) / .8, 0, 1)[:, None]
    if "--stems" in sys.argv:
        folder = Path(sys.argv[sys.argv.index("--stems") + 1])
        folder.mkdir(parents=True, exist_ok=True)
        for name, x in {**stems, "music": music, "effects": effects, "voice": voice, "mix": mix}.items():
            soundfile.write(folder / f"{name}.wav", x, SR, subtype="FLOAT")
        (folder / "cues.json").write_text(json.dumps(cues))
        (folder / "score.json").write_text(json.dumps(score))
    out = DEMO / "site/audio/story.m4a"
    out.parent.mkdir(exist_ok=True)
    subprocess.run([os.environ.get("FFMPEG", "ffmpeg"), "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(out)], input=mix.astype(np.float32).tobytes(), check=True)
    print(f"{out.name}: {END:.1f} s, {out.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
