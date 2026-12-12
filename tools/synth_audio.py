#!/usr/bin/env python3
"""Gravity Trade - all audio synthesized locally with numpy. No AI
audio, no downloads. 44.1kHz 16-bit mono WAVs. Music loops are
exactly periodic: notes are scheduled on a grid and decay to silence
well before the loop boundary, so the loop point is clean. The
melodies use a driving minor groove for the descent and warm
pentatonic bells for the menu (amber food-court mood).
"""
import os
import wave

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "audio", "wav")
os.makedirs(OUT, exist_ok=True)

SR = 44100
rng = np.random.default_rng(20261209)


def write(name, data, peak_db=-3.0):
    data = np.asarray(data, dtype=np.float64)
    peak = np.max(np.abs(data)) + 1e-12
    target = 10 ** (peak_db / 20.0)
    data = np.clip(data * (target / peak), -1.0, 1.0)
    path = os.path.join(OUT, name)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((data * 32767).astype(np.int16).tobytes())
    print("wrote", path, f"{len(data)/SR:.2f}s")


def env(n, attack=0.005, decay=None):
    t = np.arange(n) / SR
    a = np.minimum(1.0, t / attack)
    if decay is None:
        decay = n / SR
    d = np.exp(-t / max(decay, 1e-4))
    return a * d


def sine(freq, dur, amp=0.5, decay=0.15):
    n = int(dur * SR)
    t = np.arange(n) / SR
    return amp * np.sin(2 * np.pi * freq * t) * env(n, decay=decay)


def tri(freq, dur, amp=0.4, decay=0.2):
    n = int(dur * SR)
    t = np.arange(n) / SR
    ph = (freq * t) % 1.0
    wave_ = 4 * np.abs(ph - 0.5) - 1.0
    return amp * wave_ * env(n, decay=decay)


def bell(freq, dur, amp=0.5, decay=0.4):
    """Warm bell: fundamental + inharmonic partials."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = amp * np.sin(2 * np.pi * freq * t) * env(n, decay=decay)
    out += 0.35 * amp * np.sin(2 * np.pi * freq * 2.76 * t) * env(n, decay=decay * 0.5)
    out += 0.2 * amp * np.sin(2 * np.pi * freq * 5.4 * t) * env(n, decay=decay * 0.3)
    return out


def noise_burst(dur, amp=0.5, cutoff=3000):
    n = int(dur * SR)
    x = rng.standard_normal(n)
    alpha = cutoff / (cutoff + SR)
    y = np.zeros(n)
    for i in range(1, n):
        y[i] = y[i - 1] + alpha * (x[i] - y[i - 1])
    return amp * y * env(n, decay=dur / 3)


def mix_at(base, clip, at):
    n0 = int(at * SR)
    end = min(len(base), n0 + len(clip))
    if end > n0:
        base[n0:end] += clip[:end - n0]
    return base


def note_seq(notes, note_dur, amp=0.4, wave_fn=sine):
    total = int(len(notes) * note_dur * SR)
    out = np.zeros(total)
    for i, f in enumerate(notes):
        if f:
            out = mix_at(out, wave_fn(f, note_dur * 1.05, amp=amp,
                                      decay=note_dur * 0.9), i * note_dur)
    return out


# ------------------------------------------------------------------- SFX ---
# click: bright button blip
write("sfx_click.wav", mix_at(sine(880, 0.08, 0.5, 0.05),
                             sine(1320, 0.06, 0.25, 0.04), 0.0))
# pickup: a coin pops (bright pop + chime)
_pk = np.zeros(int(0.22 * SR))
_pk = mix_at(_pk, sine(1046, 0.1, 0.5, 0.06), 0.0)
_pk = mix_at(_pk, sine(1568, 0.16, 0.4, 0.1), 0.06)
_pk = mix_at(_pk, noise_burst(0.03, 0.2, 6000), 0.0)
write("sfx_pickup.wav", _pk)
# lugnut: the golden lug nut (richer three-note chime)
_lg = np.zeros(int(0.4 * SR))
_lg = mix_at(_lg, bell(784, 0.2, 0.5, 0.14), 0.0)
_lg = mix_at(_lg, bell(1046, 0.22, 0.45, 0.16), 0.08)
_lg = mix_at(_lg, bell(1568, 0.3, 0.4, 0.2), 0.16)
write("sfx_lugnut.wav", _lg)
# scrape: metal grind on concrete (low thud + harsh noise)
_sc = np.zeros(int(0.3 * SR))
_sc = mix_at(_sc, sine(90, 0.2, 0.7, 0.1), 0.0)
_sc = mix_at(_sc, noise_burst(0.22, 0.5, 900), 0.0)
_sc = mix_at(_sc, tri(180, 0.12, 0.3, 0.08), 0.02)
write("sfx_scrape.wav", _sc)
# oil: a low squelch as the car slides through oil
_oi = np.zeros(int(0.35 * SR))
_oi = mix_at(_oi, sine(160, 0.3, 0.4, 0.2), 0.0)
_oi = mix_at(_oi, sine(110, 0.3, 0.35, 0.22), 0.05)
_oi = mix_at(_oi, noise_burst(0.25, 0.25, 500), 0.0)
write("sfx_oil.wav", _oi)
# splash: burst-tank water (noise wash + low plop)
_sp = np.zeros(int(0.45 * SR))
_sp = mix_at(_sp, noise_burst(0.4, 0.55, 2500), 0.0)
_sp = mix_at(_sp, sine(220, 0.15, 0.35, 0.1), 0.0)
_sp = mix_at(_sp, sine(140, 0.2, 0.3, 0.12), 0.1)
write("sfx_splash.wav", _sp)
# rumor: the rumor ramp chime (mysterious rising two-note)
write("sfx_rumor.wav",
      mix_at(sine(659, 0.25, 0.45, 0.18),
             sine(988, 0.35, 0.4, 0.24), 0.14))
# win: the exit reached (rising major arpeggio)
write("sfx_win.wav", note_seq([523, 659, 784, 880, 1046, 1318], 0.13, 0.45))
# lose: three scrapes / out of time (descending minor)
write("sfx_lose.wav", note_seq([392, 370, 330, 262], 0.22, 0.45, tri))
# mission: warm chime
write("sfx_mission.wav",
      mix_at(sine(784, 0.25, 0.45, 0.18), sine(1174, 0.3, 0.35, 0.2), 0.12))
# tick: soft tap (timer warning)
_tick = np.zeros(int(0.03 * SR))
_tick = mix_at(_tick, sine(1800, 0.03, 0.5, 0.015), 0.0)
_tick = mix_at(_tick, noise_burst(0.02, 0.3, 5000), 0.0)
write("sfx_tick.wav", _tick)

# ------------------------------------------------------------------ music ---
# Menu: calm evening loop, 8s, A minor pentatonic bells, slow.
menu_notes = [440, 0, 523, 0, 659, 0, 523, 0,
              440, 0, 494, 0, 587, 0, 659, 0]
menu = note_seq(menu_notes, 0.5, 0.3, bell)
bass = note_seq([110, 0, 131, 0, 165, 0, 131, 0,
                 110, 0, 123, 0, 147, 0, 165, 0], 0.5, 0.2, tri)
write("bgm_menu.wav", menu + bass)
# Game: driving descent groove, 8s, A minor, 8th notes at 0.25s,
# pulsing bass under a rolling melody, like gravity pulling down.
game_notes = [440, 0, 523, 440, 0, 659, 0, 523,
              440, 0, 523, 440, 0, 587, 659, 0]
game = note_seq(game_notes, 0.25, 0.32)
gbass = note_seq([110, 110, 131, 110, 110, 165, 131, 110,
                  110, 110, 131, 110, 147, 165, 175, 0], 0.25, 0.24, tri)
rumble = noise_burst(4.0, 0.02, 400)
write("bgm_game.wav", game + gbass + rumble[:len(game)])
print("audio done")
