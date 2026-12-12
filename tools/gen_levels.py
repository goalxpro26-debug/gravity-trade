#!/usr/bin/env python3
"""Gravity Trade - level definitions + bot simulator.

The levels are defined here and this script generates main/levels.lua
from them, so the simulator and the game can never disagree about a
layout. The simulator mirrors the Lua model in main/model.lua EXACTLY
(same constants, same substep physics, same greedy bot) and proves
the bot wins every level with margin before the Defold build is run.

Physics (shared with model.lua):
  car x in [-380, 380] px across the ramp, car half-width 20.
  speed v: accelerates toward vmax at 70 u/s^2; braking drives v
  toward 80 at 350 u/s^2. Oil caps the target at 0.7*vmax.
  turn rate = 300 * (1 - 0.55*v/vmax) px/s, x2.2 while braking,
  x0.5 while slick (water). Substepped at 1/60s on wall time.
  scrape: wall / pillar / parked car / closed rumor barrier = 1
  scrape; 3 scrapes lose the level. Coins +100, lug nut +250,
  oil -50 once per zone. Win at d >= length; score = floor(d) +
  100*coins + 250*lugs - 50*oils + time_left*10 + 200 no-scrape.

Run: python3 tools/gen_levels.py            (generate + simulate)
     python3 tools/gen_levels.py --sim-only (simulate only)
"""
import argparse
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.dirname(HERE)

# --- shared constants (must match main/model.lua) ---
RAMP_HALF = 380
CAR_HW = 20
CAR_HALF_LEN = 30
TURN_BASE = 300.0
ACCEL = 70.0
BRAKE_TARGET = 80.0
BRAKE_RATE = 350.0
H = 1.0 / 60.0
LOOKAHEAD = 450.0
GATE_SEEN = 400.0
SCRAPES_MAX = 3

NAMES = [
    "Food Court Level", "Cinema Level", "Fashion Row", "Toy Kingdom",
    "Electro World", "Book Nook", "Sports Arena", "Home and Living",
    "Garden Centre", "Music Hall", "Jewellery Quarter", "Rooftop Terrace",
]
MISSIONS = ["reach", "score", "noscrape"]


def mission_for(n, bot_score):
    t = MISSIONS[(n - 1) % 3]
    if t == "reach":
        return {"type": "reach", "target": 0,
                "text": "Reach the exit at the bottom of the floor"}
    if t == "score":
        tgt = int(bot_score * 0.55)
        return {"type": "score", "target": tgt,
                "text": "Score %d or more" % tgt}
    return {"type": "noscrape", "target": 0,
            "text": "Finish with no scrapes"}


def gen_level(n, seed):
    """Deterministic level: obstacle rows every 140 units with a
    guaranteed free corridor, coins along the corridor (some on
    risky lines near obstacles), one lug nut, oil/water zones,
    one rumor ramp (open on odd floors, closed on even)."""
    rng = random.Random(seed)
    length = 2200 + 150 * (n - 1)
    vmax = 230 + 14 * (n - 1)
    obstacles = []  # (d, x, hw, kind)
    coins = []      # (d, x)
    oils = []       # (d, x, hw, len)
    waters = []     # (d, x, hw, len)
    gc = 0.0
    row_ds = list(range(350, length - 300, 160))
    for i, d in enumerate(row_ds):
        gc = max(-240.0, min(240.0, gc + rng.uniform(-60, 60)))
        n_obs = 1 if n <= 3 else (2 if (n >= 9 or rng.random() < 0.5) else 1)
        placed = []
        sides = ["L", "R"] if n_obs == 2 else [rng.choice(["L", "R"])]
        for side in sides:
            kind = "car" if rng.random() < 0.45 else "pillar"
            hw = 34 if kind == "car" else 26
            if side == "L":
                lo, hi = -360, gc - 110 - hw - 6
            else:
                lo, hi = gc + 110 + hw + 6, 360
            if hi <= lo:
                continue
            ox = rng.uniform(lo, hi)
            obstacles.append((d, round(ox), hw, kind))
            placed.append((ox, hw))
        # Coins: along the corridor, sometimes on a risky line
        # hugging an obstacle.
        if rng.random() < 0.55:
            if placed and rng.random() < 0.4:
                ox, ohw = rng.choice(placed)
                cx = ox + rng.choice([-1, 1]) * (ohw + 52)
                cx = max(-360, min(360, cx))
            else:
                cx = gc + rng.uniform(-40, 40)
            coins.append((d + rng.choice([-40, 0, 40]), round(cx)))
    # Lug nut: one per level, on a risky line near an obstacle.
    mid = obstacles[len(obstacles) // 2]
    lug = (mid[0] + 70, max(-360, min(360, mid[1] + (mid[2] + 80)
                                       * rng.choice([-1, 1]))))
    # Oil: 2 zones; water: 1-2 zones.
    # Zones are long (260/280 units ~ 1.3s of travel) so a headless
    # frame (~1 FPS) still observes the car inside one.
    for _ in range(2):
        oils.append((rng.choice(row_ds[2:-2]),
                     rng.randint(-300, 300), 70, 260))
    waters.append((rng.choice(row_ds[2:-2]), 0, 380, 280))
    for _ in range(0 if n <= 4 else 1):
        waters.append((rng.choice(row_ds[2:-2]),
                       rng.randint(-300, 300), 80, 280))
    gate_d = int(length * 0.45)
    gate_x = rng.choice([-280, 280])
    gate_open = (n % 2 == 1)
    # Keep the rumor approach clear: no obstacle inside the gate
    # lane (or its shoulders) for 200 units before the gate or
    # 300 after it, or the bot gets pulled into a pillar on its
    # way to an open ramp (L1 scrape, sim run 2).
    obstacles = [o for o in obstacles
                 if not (gate_d - 450 < o[0] < gate_d + 300
                         and abs(o[1] - gate_x) < 140)]
    return {
        "number": n, "name": NAMES[n - 1], "length": length,
        "vmax": vmax, "gate": (gate_d, gate_x, gate_open),
        "obstacles": obstacles, "coins": coins, "lug": lug,
        "oils": oils, "waters": waters,
    }


# ------------------------------------------------------------------ bot ---

def bot_inputs(s):
    """Greedy lookahead bot. Mirrors model.bot_inputs in Lua."""
    d, x, v = s["d"], s["x"], s["v"]
    vmax = s["vmax"]
    best, best_cost = 0, 1e18
    for cx in range(-360, 361, 30):
        cost = abs(cx - x) * 0.15
        if abs(cx) > 340:
            cost += (abs(cx) - 340) * 10.0
        for (od, ox, ohw, _k) in s["obstacles"]:
            dd = od - d
            if 15 < dd < LOOKAHEAD:
                if abs(ox - cx) < ohw + CAR_HW + 22:
                    cost += 400.0 * (1.0 - dd / LOOKAHEAD) + 200.0
        gd, gx, gopen = s["gate"]
        if not gopen:
            dd = gd - d
            if 15 < dd < GATE_SEEN:
                if abs(gx - cx) < 75 + CAR_HW + 22:
                    cost += 600.0 * (1.0 - dd / GATE_SEEN) + 300.0
        for (z0, z1, zx, zhw, kind) in s["zones"]:
            if z1 > d + 15 and z0 < d + LOOKAHEAD:
                if abs(zx - cx) < zhw + CAR_HW:
                    cost += 60.0 if kind == "water" else 30.0
        for (cd, cx0) in s["coins"]:
            dd = cd - d
            if 0 < dd < LOOKAHEAD and abs(cx0 - cx) < 42:
                cost -= 50.0 * (1.0 - dd / LOOKAHEAD)
        if not s.get("lug_taken"):
            ld, lx = s["lug"]
            dd = ld - d
            if 0 < dd < LOOKAHEAD and abs(lx - cx) < 50:
                cost -= 120.0 * (1.0 - dd / LOOKAHEAD)
        if gopen:
            dd = gd - d
            if 0 < dd < GATE_SEEN and abs(gx - cx) < 75:
                cost -= 250.0
        if cost < best_cost:
            best_cost, best = cost, cx
    steer = 0
    if best > x + 8:
        steer = 1
    elif best < x - 8:
        steer = -1
    brake = False
    if abs(best - x) > 70:
        near = 1e9
        for (od, ox, ohw, _k) in s["obstacles"]:
            dd = od - d
            if 0 < dd < 300 and abs(ox - x) < ohw + CAR_HW + 60:
                near = min(near, dd)
        gd, gx, gopen = s["gate"]
        if not gopen:
            dd = gd - d
            if 0 < dd < 300 and abs(gx - x) < 75 + CAR_HW + 60:
                near = min(near, dd)
        if near < 300:
            brake = True
    return steer, brake


# -------------------------------------------------------------- simulate ---

def simulate(lv, timer, verbose=False):
    """One bot playthrough at 1/60s substeps. Returns outcome dict."""
    s = {
        "d": 0.0, "x": 0.0, "v": 40.0, "vmax": lv["vmax"],
        "obstacles": list(lv["obstacles"]),
        "coins": list(lv["coins"]),
        "gate": lv["gate"],
        "zones": [(d, d + ln, x, hw, "oil") for (d, x, hw, ln) in lv["oils"]]
        + [(d, d + ln, x, hw, "water") for (d, x, hw, ln) in lv["waters"]],
        "lug": lv["lug"], "lug_taken": False,
        "scrapes": 0, "coins_got": 0, "oils_hit": 0,
        "oil_flags": set(), "hit_until": {}, "wall_armed": True,
        "last_wall": -99.0, "stun_until": 0.0, "slick_until": 0.0,
        "cautious_until": 0.0,
        "on_ramp": False, "rumor": "-", "t": 0.0,
    }
    # Sort obstacles by d for the sweep.
    s["obstacles"].sort(key=lambda o: o[0])
    timer_left = timer
    steps = 0
    steer, brake = 0, False
    while True:
        t = s["t"]
        timer_left = timer - t
        if timer_left <= 0:
            return {"won": False, "reason": "time", "score": score_of(s, lv, 0),
                    "coins": s["coins_got"], "scrapes": s["scrapes"],
                    "time_left": 0.0, "dist": s["d"], "rumor": s["rumor"],
                    "lug": s["lug_taken"], "oils": s["oils_hit"]}
        if s["d"] >= lv["length"]:
            tl = max(0.0, timer - t)
            return {"won": True, "reason": "exit", "score": score_of(s, lv, tl),
                    "coins": s["coins_got"], "scrapes": s["scrapes"],
                    "time_left": tl, "dist": s["d"], "rumor": s["rumor"],
                    "lug": s["lug_taken"], "oils": s["oils_hit"]}
        if s["scrapes"] >= SCRAPES_MAX:
            return {"won": False, "reason": "scrapes",
                    "score": score_of(s, lv, 0), "coins": s["coins_got"],
                    "scrapes": s["scrapes"], "time_left": timer_left,
                    "dist": s["d"], "rumor": s["rumor"],
                    "lug": s["lug_taken"], "oils": s["oils_hit"]}
        # The bot re-decides every 3 substeps (0.05s of sim time):
        # the Lua model does the same inside its substep loop, so
        # the bot behaves identically at 60 FPS and at 1 FPS headless.
        if steps % 3 == 0:
            steer, brake = bot_inputs(s)
            if t < s["cautious_until"] and s["v"] > 150:
                brake = True
        step(s, lv, steer, brake)
        s["t"] += H
        steps += 1
        if steps > 60 * 180:
            return {"won": False, "reason": "timeout",
                    "score": score_of(s, lv, 0), "coins": s["coins_got"],
                    "scrapes": s["scrapes"], "time_left": timer_left,
                    "dist": s["d"], "rumor": s["rumor"],
                    "lug": s["lug_taken"], "oils": s["oils_hit"]}
    # (unreachable: the loop always returns above)


def score_of(s, lv, time_left):
    sc = math.floor(min(s["d"], lv["length"])) + 100 * s["coins_got"]
    if s["lug_taken"]:
        sc += 250
    sc -= 50 * s["oils_hit"]
    if time_left and time_left > 0:
        sc += int(time_left * 10)
        if s["scrapes"] == 0:
            sc += 200
    return sc


def step(s, lv, steer, brake):
    """One 1/60s physics substep. Mirrors model.step in Lua."""
    t = s["t"]
    in_oil = False
    in_water = False
    for (z0, z1, zx, zhw, kind) in s["zones"]:
        if z0 <= s["d"] <= z1 and abs(s["x"] - zx) < zhw + CAR_HW:
            if kind == "oil":
                in_oil = True
                if (z0, zx) not in s["oil_flags"]:
                    s["oil_flags"].add((z0, zx))
                    s["oils_hit"] += 1
            else:
                in_water = True
    if in_water:
        s["slick_until"] = t + 0.8
    slick = t < s["slick_until"]
    stunned = t < s["stun_until"]
    # Speed toward target.
    target = s["vmax"]
    rate = ACCEL
    if in_oil:
        target = min(target, s["vmax"] * 0.7)
    if brake and not slick and not stunned:
        target = min(target, BRAKE_TARGET)
        rate = BRAKE_RATE
    if s["v"] < target:
        s["v"] = min(target, s["v"] + rate * H)
    elif s["v"] > target:
        s["v"] = max(target, s["v"] - rate * H)
    # Steering.
    if not stunned:
        turn = TURN_BASE * (1.0 - 0.55 * s["v"] / s["vmax"])
        if brake and not slick:
            turn *= 2.2
        if slick:
            turn *= 0.5
        s["x"] += steer * turn * H
    # Walls.
    if s["x"] > RAMP_HALF:
        s["x"] = RAMP_HALF
        if steer > 0 and s["wall_armed"] and t - s["last_wall"] > 1.2:
            do_scrape(s, t)
            s["last_wall"] = t
            s["wall_armed"] = False
    elif s["x"] < -RAMP_HALF:
        s["x"] = -RAMP_HALF
        if steer < 0 and s["wall_armed"] and t - s["last_wall"] > 1.2:
            do_scrape(s, t)
            s["last_wall"] = t
            s["wall_armed"] = False
    if abs(s["x"]) < 340:
        s["wall_armed"] = True
    s["d"] += s["v"] * H
    # Obstacles.
    for i, (od, ox, ohw, _k) in enumerate(s["obstacles"]):
        if abs(od - s["d"]) < CAR_HALF_LEN and \
                abs(ox - s["x"]) < ohw + CAR_HW:
            if t >= s["hit_until"].get(i, -1):
                s["hit_until"][i] = t + 1.5
                do_scrape(s, t)
                s["x"] = ox + (1 if s["x"] >= ox else -1) * (ohw + CAR_HW + 4)
                s["x"] = max(-RAMP_HALF, min(RAMP_HALF, s["x"]))
    # Closed rumor barrier.
    gd, gx, gopen = s["gate"]
    if not gopen and abs(gd - s["d"]) < CAR_HALF_LEN and \
            abs(gx - s["x"]) < 75 + CAR_HW:
        if t >= s["hit_until"].get("gate", -1):
            s["hit_until"]["gate"] = t + 1.5
            s["rumor"] = "blocked"
            do_scrape(s, t)
            s["x"] = gx + (1 if s["x"] >= gx else -1) * (75 + CAR_HW + 4)
            s["x"] = max(-RAMP_HALF, min(RAMP_HALF, s["x"]))
    # Open rumor ramp: skip 15% of the floor at the ramp end.
    if gopen:
        if gd <= s["d"] <= gd + 150 and abs(s["x"] - gx) < 75:
            s["on_ramp"] = True
        elif s["d"] > gd + 150 and s["on_ramp"]:
            s["on_ramp"] = False
            s["d"] += 0.15 * lv["length"]
            s["rumor"] = "skip"
        elif s["d"] > gd + 150:
            s["on_ramp"] = False
    # Coins and lug nut.
    keep = []
    for (cd, cx0) in s["coins"]:
        if abs(cd - s["d"]) < 28 and abs(cx0 - s["x"]) < 50:
            s["coins_got"] += 1
        else:
            keep.append((cd, cx0))
    s["coins"] = keep
    ld, lx = s["lug"]
    if not s["lug_taken"] and abs(ld - s["d"]) < 28 and \
            abs(lx - s["x"]) < 50:
        s["lug_taken"] = True


def do_scrape(s, t):
    s["scrapes"] += 1
    s["stun_until"] = t + 0.5
    s["cautious_until"] = t + 1.5
    s["v"] *= 0.55


# ------------------------------------------------------------------ emit ---

def lua_str(s):
    return '"' + s.replace('"', '\\"') + '"'


def generate_lua(levels, results):
    out = []
    out.append("-- Gravity Trade: level definitions. GENERATED by")
    out.append("-- tools/gen_levels.py - do not hand-edit; edit the")
    out.append("-- generator and re-run it. Top-down descent down a")
    out.append("-- mall basement parking garage in Sardinia. The car")
    out.append("-- has no engine: it rolls downhill by gravity. Hold")
    out.append("-- BRAKE to gain grip and steer sharply, release to")
    out.append("-- gain speed and risk the walls. One continuous")
    out.append("-- descent per floor, 3 scrapes end the run. Each")
    out.append("-- floor has one RUMOR ramp (open on odd floors,")
    out.append("-- closed on even floors): open skips 15 percent of")
    out.append("-- the floor, closed blocks it with a barrier.")
    out.append("-- Score = distance + 100 per coin + 250 lug nut -")
    out.append("-- 50 per oil zone + time bonus + 200 no-scrape.")
    out.append("-- Stars: 3 at 92%, 2 at 75%, 1 at 55% of the bot")
    out.append("-- sweep score. Missions rotate reach / score /")
    out.append("-- no-scrape.")
    out.append("local M = {}")
    out.append("")
    out.append("M.RAMP_HALF = 380")
    out.append("M.CAR_HW = 20")
    out.append("M.CAR_HALF_LEN = 30")
    out.append("M.TURN_BASE = 300")
    out.append("M.ACCEL = 70")
    out.append("M.BRAKE_TARGET = 80")
    out.append("M.BRAKE_RATE = 350")
    out.append("M.SCRAPES_MAX = 3")
    out.append("")
    for lv, r in zip(levels, results):
        n = lv["number"]
        m = mission_for(n, r["score"])
        out.append("M.LEVELS_%d = {" % n)
        out.append("  number = %d, name = %s," % (n, lua_str(lv["name"])))
        out.append("  length = %d, vmax = %d, timer = %d," % (
            lv["length"], lv["vmax"], r["timer"]))
        out.append("  mission = { type = %s, text = %s, target = %d }," % (
            lua_str(m["type"]), lua_str(m["text"]), m["target"]))
        out.append("  stars = { s1 = %d, s2 = %d, s3 = %d }," % (
            int(r["score"] * 0.55), int(r["score"] * 0.75),
            int(r["score"] * 0.92)))
        out.append("  bot_score = %d," % r["score"])
        gd, gx, gopen = lv["gate"]
        out.append("  gate = { d = %d, x = %d, open = %s }," % (
            gd, gx, "true" if gopen else "false"))
        obs = ", ".join("{ d = %d, x = %d, hw = %d, kind = %s }" % (
            d, x, hw, lua_str(k)) for (d, x, hw, k) in lv["obstacles"])
        out.append("  obstacles = { %s }," % obs)
        coins = ", ".join("{ d = %d, x = %d }" % c for c in lv["coins"])
        out.append("  coins = { %s }," % coins)
        out.append("  lug = { d = %d, x = %d }," % lv["lug"])
        oils = ", ".join("{ d = %d, x = %d, hw = %d, len = %d }" % o
                        for o in lv["oils"])
        out.append("  oils = { %s }," % oils)
        waters = ", ".join("{ d = %d, x = %d, hw = %d, len = %d }" % w
                          for w in lv["waters"])
        out.append("  waters = { %s }," % waters)
        out.append("}")
        out.append("")
    out.append("M.LEVELS = {")
    for i in range(len(levels)):
        out.append("  M.LEVELS_%d," % (i + 1))
    out.append("}")
    out.append("")
    out.append("function M.level_def(n)")
    out.append("  local d = M.LEVELS[n]")
    out.append("  return {")
    out.append("    number = d.number, name = d.name,")
    out.append("    length = d.length, vmax = d.vmax, timer = d.timer,")
    out.append("    mission = d.mission, stars = d.stars,")
    out.append("    bot_score = d.bot_score, gate = d.gate,")
    out.append("    obstacles = d.obstacles, coins = d.coins, lug = d.lug,")
    out.append("    oils = d.oils, waters = d.waters,")
    out.append("  }")
    out.append("end")
    out.append("")
    out.append("-- Endless: wave k reuses the level template")
    out.append("-- ((k-1) % 12) + 1, so every wave is a proven-feasible")
    out.append("-- floor. The timer is 45s; 3 failed waves end the run.")
    out.append("function M.endless_def(wave)")
    out.append("  local t = M.level_def(((wave - 1) % 12) + 1)")
    out.append("  t.number = wave")
    out.append("  t.timer = 45")
    out.append("  t.endless = true")
    out.append("  return t")
    out.append("end")
    out.append("")
    out.append("return M")
    out.append("")
    path = os.path.join(PROJ, "main", "levels.lua")
    with open(path, "w") as f:
        f.write("\n".join(out))
    print("wrote", path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sim-only", action="store_true")
    args = ap.parse_args()
    levels = [gen_level(n, 1000 + n * 7919) for n in range(1, 13)]
    print("simulating bot on all 12 levels...")
    all_ok = True
    results = []
    for lv in levels:
        n = lv["number"]
        # First pass with a generous timer to measure the bot's time,
        # then set the real timer to 2.5x that (clamped 35..60).
        r0 = simulate(lv, 180)
        if not r0["won"]:
            print("  L%-2d %-16s FAIL (generous timer): %s dist %.0f "
                  "scrapes %d coins %d" % (n, lv["name"], r0["reason"],
                  r0["dist"], r0["scrapes"], r0["coins"]))
            all_ok = False
            results.append({"score": 0, "timer": 45})
            continue
        used = 180 - r0["time_left"]
        timer = max(35, min(60, int(math.ceil(used * 2.5))))
        r = simulate(lv, timer)
        r["timer"] = timer
        results.append(r)
        status = "OK " if r["won"] else "FAIL"
        if not r["won"]:
            all_ok = False
        print("  L%-2d %-16s %s timer %2ds used %4.1fs score %5d "
              "(dist %4d coins %2d lug %s rumor %-7s scrapes %d oils %d) "
              "stars %d/%d/%d" % (
            n, lv["name"], status, timer, used, r["score"], r["dist"],
            r["coins"], "yes" if r.get("lug") else "no",
            r["rumor"], r["scrapes"], r.get("oils", 0),
            int(r["score"] * 0.55), int(r["score"] * 0.75),
            int(r["score"] * 0.92)))
    if not args.sim_only:
        generate_lua(levels, results)
    print("SIM:", "ALL LEVELS WINNABLE" if all_ok else "FAILURES - TUNE LEVELS")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
