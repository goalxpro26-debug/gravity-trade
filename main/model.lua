-- Gravity Trade: pure game model. No GUI, no Defold APIs - the GUI
-- and the autoplay bot both drive through this module.
--
-- A gravity descent through a mall basement parking garage in
-- Sardinia. The car has no engine: it rolls downhill by gravity.
-- The only control is the TRADE: hold BRAKE to gain grip and steer
-- sharply, release to gain speed and risk the walls. One continuous
-- descent per floor: a single attempt, 3 scrapes end the run.
-- Each floor has one RUMOR ramp (a glowing side shortcut the rumor
-- says is open; sometimes the gate is shut and a barrier blocks it).
-- A burst water tank floods one stretch per floor: a slick zone
-- where steering is weak and braking does nothing.
--
-- Physics (mirrored in tools/gen_levels.py - keep them in sync):
-- car x in [-380, 380] px across the ramp, half-width 20. Speed
-- accelerates toward vmax at 70 u/s^2; braking drives v toward 80
-- at 350 u/s^2. Oil caps the target at 0.7*vmax. Turn rate =
-- 300 * (1 - 0.55*v/vmax) px/s, x2.2 while braking, x0.5 while
-- slick. Substepped at 1/60s on WALL time, so the game plays the
-- same at 60 FPS and at ~1 FPS headless (SwiftShader under-reports
-- Defold dt, so dt is never trusted for motion or the timer).
-- The bot re-decides every 3 substeps (0.05s of sim time).
--
-- Score = floor(distance) + 100 per coin + 250 lug nut - 50 per oil
-- zone + time_left*10 on a win + 200 no-scrape bonus on a win.
-- Stars: 3 at 92%, 2 at 75%, 1 at 55% of the bot sweep score
-- (thresholds baked into levels.lua). Missions rotate reach /
-- score target / no-scrape.
local levels = require("main.levels")

local M = {}

M.RAMP_HALF = levels.RAMP_HALF or 380
M.CAR_HW = levels.CAR_HW or 20
M.CAR_HALF_LEN = levels.CAR_HALF_LEN or 30
M.TURN_BASE = levels.TURN_BASE or 300
M.ACCEL = levels.ACCEL or 70
M.BRAKE_TARGET = levels.BRAKE_TARGET or 80
M.BRAKE_RATE = levels.BRAKE_RATE or 350
M.SCRAPES_MAX = levels.SCRAPES_MAX or 3
M.H = 1 / 60
M.LOOKAHEAD = 450
M.GATE_SEEN = 400

function M.score_for(s)
  local sc = math.floor(math.min(s.d or 0, s.def.length or 0))
    + 100 * (s.coins_got or 0) - 50 * (s.oils_hit or 0)
  if s.lug_taken then sc = sc + 250 end
  if s.over and s.won then
    sc = sc + math.floor((s.time_left or 0) * 10)
    if (s.scrapes or 0) == 0 then sc = sc + 200 end
  end
  return sc
end

function M.stars_for(s)
  local st = s.def.stars or {}
  local sc = M.score_for(s)
  if sc >= (st.s3 or 1e9) then return 3 end
  if sc >= (st.s2 or 1e9) then return 2 end
  return 1
end

local function mission_met(s)
  local m = s.def.mission
  if not m then return true end
  if m.type == "reach" then return true end
  if m.type == "score" then
    return M.score_for(s) >= (m.target or 0)
  end
  if m.type == "noscrape" then return (s.scrapes or 0) == 0 end
  return true
end

function M.new(def, wave)
  local coins = {}
  for i, c in ipairs(def.coins or {}) do
    coins[i] = { d = c.d, x = c.x }
  end
  local zones = {}
  for _, o in ipairs(def.oils or {}) do
    zones[#zones + 1] = { d0 = o.d, d1 = o.d + o.len, x = o.x,
      hw = o.hw, kind = "oil" }
  end
  for _, w in ipairs(def.waters or {}) do
    zones[#zones + 1] = { d0 = w.d, d1 = w.d + w.len, x = w.x,
      hw = w.hw, kind = "water" }
  end
  local s = {
    def = def,
    endless = def.endless or false,
    wave = wave or 0,
    d = 0, x = 0, v = 40, vmax = def.vmax or 230,
    coins = coins,
    lug = { d = def.lug.d, x = def.lug.x },
    lug_taken = false,
    zones = zones,
    gate = def.gate,
    coins_got = 0,
    oils_hit = 0,
    splashes = 0,
    oil_flags = {},
    scrapes = 0,
    hit_until = {},
    wall_armed = true,
    last_wall = -99,
    stun_until = 0,
    slick_until = 0,
    cautious_until = 0,
    on_ramp = false,
    rumor = "-",
    in_oil = false,
    in_water = false,
    slick = false,
    braking = false,
    steer = 0,
    t = 0,
    acc = 0,
    last_wall_elapsed = 0,
    time_left = def.timer or 35,
    elapsed = 0,
    over = false,
    won = false,
    reason = nil,
    mission_ok = false,
    stars = 0,
    events = {},
  }
  return s
end

local function do_scrape(s, t)
  s.scrapes = s.scrapes + 1
  s.stun_until = t + 0.5
  s.cautious_until = t + 1.5
  s.v = s.v * 0.55
  s.events[#s.events + 1] = "scrape"
  if s.scrapes >= M.SCRAPES_MAX then
    s.over = true
    s.won = false
    s.reason = "Three scrapes - the car is too battered to continue."
    s.events[#s.events + 1] = "lose"
  end
end

-- Greedy lookahead bot. Mirrors bot_inputs in tools/gen_levels.py.
-- The bot may read the gate state only when within 400 units, the
-- same distance a player can see it.
local function bot_inputs(s)
  local d, x = s.d, s.x
  local best, best_cost = 0, 1e18
  for cx = -360, 360, 30 do
    local cost = math.abs(cx - x) * 0.15
    if math.abs(cx) > 340 then cost = cost + (math.abs(cx) - 340) * 10 end
    for _, ob in ipairs(s.def.obstacles or {}) do
      local dd = ob.d - d
      if dd > 15 and dd < M.LOOKAHEAD then
        if math.abs(ob.x - cx) < ob.hw + M.CAR_HW + 22 then
          cost = cost + 400 * (1 - dd / M.LOOKAHEAD) + 200
        end
      end
    end
    local gd, gx, gopen = s.gate.d, s.gate.x, s.gate.open
    if not gopen then
      local dd = gd - d
      if dd > 15 and dd < M.GATE_SEEN then
        if math.abs(gx - cx) < 75 + M.CAR_HW + 22 then
          cost = cost + 600 * (1 - dd / M.GATE_SEEN) + 300
        end
      end
    end
    for _, z in ipairs(s.zones) do
      if z.d1 > d + 15 and z.d0 < d + M.LOOKAHEAD then
        if math.abs(z.x - cx) < z.hw + M.CAR_HW then
          cost = cost + (z.kind == "water" and 60 or 30)
        end
      end
    end
    for _, c in ipairs(s.coins) do
      local dd = c.d - d
      if dd > 0 and dd < M.LOOKAHEAD and math.abs(c.x - cx) < 42 then
        cost = cost - 50 * (1 - dd / M.LOOKAHEAD)
      end
    end
    if not s.lug_taken then
      local dd = s.lug.d - d
      if dd > 0 and dd < M.LOOKAHEAD and math.abs(s.lug.x - cx) < 50 then
        cost = cost - 120 * (1 - dd / M.LOOKAHEAD)
      end
    end
    if gopen then
      local dd = gd - d
      if dd > 0 and dd < M.GATE_SEEN and math.abs(gx - cx) < 75 then
        cost = cost - 250
      end
    end
    if cost < best_cost then
      best_cost, best = cost, cx
    end
  end
  local steer = 0
  if best > x + 8 then steer = 1
  elseif best < x - 8 then steer = -1 end
  local brake = false
  if math.abs(best - x) > 70 then
    local near = 1e9
    for _, ob in ipairs(s.def.obstacles or {}) do
      local dd = ob.d - d
      if dd > 0 and dd < 300 and math.abs(ob.x - x) < ob.hw + M.CAR_HW + 60 then
        if dd < near then near = dd end
      end
    end
    if not s.gate.open then
      local dd = s.gate.d - d
      if dd > 0 and dd < 300
          and math.abs(s.gate.x - x) < 75 + M.CAR_HW + 60 then
        if dd < near then near = dd end
      end
    end
    if near < 300 then brake = true end
  end
  return steer, brake
end

-- One 1/60s physics substep. Mirrors step() in tools/gen_levels.py.
local function step(s, steer, brake)
  local t = s.t
  local in_oil = false
  local in_water = false
  for _, z in ipairs(s.zones) do
    if z.d0 <= s.d and s.d <= z.d1
        and math.abs(s.x - z.x) < z.hw + M.CAR_HW then
      if z.kind == "oil" then
        in_oil = true
        local fk = z.d0 .. "," .. z.x
        if not s.oil_flags[fk] then
          s.oil_flags[fk] = true
          s.oils_hit = s.oils_hit + 1
          s.events[#s.events + 1] = "oil"
        end
      else
        in_water = true
      end
    end
  end
  if in_water and not s.in_water then
    s.splashes = (s.splashes or 0) + 1
    s.events[#s.events + 1] = "splash"
  end
  if in_water then s.slick_until = t + 0.8 end
  s.in_oil = in_oil
  s.in_water = in_water
  local slick = t < s.slick_until
  s.slick = slick
  local stunned = t < s.stun_until
  s.braking = brake and not slick and not stunned
  s.steer = steer
  -- Speed toward target.
  local target = s.vmax
  local rate = M.ACCEL
  if in_oil then target = math.min(target, s.vmax * 0.7) end
  if brake and not slick and not stunned then
    target = math.min(target, M.BRAKE_TARGET)
    rate = M.BRAKE_RATE
  end
  if s.v < target then
    s.v = math.min(target, s.v + rate * M.H)
  elseif s.v > target then
    s.v = math.max(target, s.v - rate * M.H)
  end
  -- Steering.
  if not stunned then
    local turn = M.TURN_BASE * (1 - 0.55 * s.v / s.vmax)
    if brake and not slick then turn = turn * 2.2 end
    if slick then turn = turn * 0.5 end
    s.x = s.x + steer * turn * M.H
  end
  -- Walls.
  if s.x > M.RAMP_HALF then
    s.x = M.RAMP_HALF
    if steer > 0 and s.wall_armed and t - s.last_wall > 1.2 then
      do_scrape(s, t)
      s.last_wall = t
      s.wall_armed = false
    end
  elseif s.x < -M.RAMP_HALF then
    s.x = -M.RAMP_HALF
    if steer < 0 and s.wall_armed and t - s.last_wall > 1.2 then
      do_scrape(s, t)
      s.last_wall = t
      s.wall_armed = false
    end
  end
  if math.abs(s.x) < 340 then s.wall_armed = true end
  s.d = s.d + s.v * M.H
  -- Obstacles.
  for i, ob in ipairs(s.def.obstacles or {}) do
    if math.abs(ob.d - s.d) < M.CAR_HALF_LEN
        and math.abs(ob.x - s.x) < ob.hw + M.CAR_HW then
      if t >= (s.hit_until[i] or -1) then
        s.hit_until[i] = t + 1.5
        do_scrape(s, t)
        local dir = s.x >= ob.x and 1 or -1
        s.x = ob.x + dir * (ob.hw + M.CAR_HW + 4)
        s.x = math.max(-M.RAMP_HALF, math.min(M.RAMP_HALF, s.x))
      end
    end
  end
  -- Closed rumor barrier.
  local gd, gx, gopen = s.gate.d, s.gate.x, s.gate.open
  if not gopen and math.abs(gd - s.d) < M.CAR_HALF_LEN
      and math.abs(gx - s.x) < 75 + M.CAR_HW then
    if t >= (s.hit_until.gate or -1) then
      s.hit_until.gate = t + 1.5
      s.rumor = "blocked"
      s.events[#s.events + 1] = "rumor_blocked"
      do_scrape(s, t)
      local dir = s.x >= gx and 1 or -1
      s.x = gx + dir * (75 + M.CAR_HW + 4)
      s.x = math.max(-M.RAMP_HALF, math.min(M.RAMP_HALF, s.x))
    end
  end
  -- Open rumor ramp: skip 15% of the floor at the ramp end.
  if gopen then
    if gd <= s.d and s.d <= gd + 150 and math.abs(s.x - gx) < 75 then
      s.on_ramp = true
    elseif s.d > gd + 150 and s.on_ramp then
      s.on_ramp = false
      s.d = s.d + 0.15 * s.def.length
      s.rumor = "skip"
      s.events[#s.events + 1] = "rumor_skip"
    elseif s.d > gd + 150 then
      s.on_ramp = false
    end
  end
  -- Coins and lug nut.
  local keep = {}
  for _, c in ipairs(s.coins) do
    if math.abs(c.d - s.d) < 28 and math.abs(c.x - s.x) < 50 then
      s.coins_got = s.coins_got + 1
      s.events[#s.events + 1] = "pickup"
    else
      keep[#keep + 1] = c
    end
  end
  s.coins = keep
  if not s.lug_taken and math.abs(s.lug.d - s.d) < 28
      and math.abs(s.lug.x - s.x) < 50 then
    s.lug_taken = true
    s.events[#s.events + 1] = "lug"
  end
  s.t = t + M.H
end

-- Advance the model. wall_elapsed is wall-clock seconds since level
-- start (socket.gettime precision, pauses excluded by the caller).
-- autoplay: the bot drives. inputs: { steer = -1/0/1, brake = bool }
-- for a human player. Physics substeps at 1/60s on wall time.
function M.update(s, wall_elapsed, autoplay, inputs)
  if s.over then return end
  s.elapsed = wall_elapsed or s.elapsed or 0
  s.time_left = (s.def.timer or 35) - s.elapsed
  if s.time_left <= 0 then
    s.time_left = 0
    s.over = true
    s.won = false
    s.reason = "Out of time - the garage doors closed at the bottom."
    s.events[#s.events + 1] = "lose"
    return
  end
  local wall_dt = s.elapsed - (s.last_wall_elapsed or 0)
  if wall_dt < 0 then wall_dt = 0 end
  if wall_dt > 10 then wall_dt = 10 end -- never burst after a long pause
  s.last_wall_elapsed = s.elapsed
  s.acc = (s.acc or 0) + wall_dt
  local steer = 0
  local brake = false
  if not autoplay then
    steer = (inputs and inputs.steer) or 0
    brake = (inputs and inputs.brake) or false
  end
  local nsteps = 0
  while s.acc >= M.H and nsteps < 600 do
    s.acc = s.acc - M.H
    nsteps = nsteps + 1
    if autoplay and nsteps % 3 == 1 then
      steer, brake = bot_inputs(s)
      if s.t < s.cautious_until and s.v > 150 then brake = true end
    end
    if s.over then break end
    step(s, steer, brake)
    if s.d >= s.def.length and not s.over then
      s.over = true
      s.won = true
      s.stars = M.stars_for(s)
      s.mission_ok = mission_met(s)
      s.events[#s.events + 1] = "win"
    end
  end
  if nsteps >= 600 then s.acc = 0 end -- drop backlog after a huge stall
end

-- Autoplay bot (verification aid): kept for API symmetry; the bot
-- runs inside M.update via the autoplay flag.
function M.bot_act(s)
  if s.over then return nil end
  local steer, brake = bot_inputs(s)
  return steer, brake
end

return M
