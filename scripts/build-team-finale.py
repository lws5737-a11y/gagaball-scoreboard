"""Restore the team soundtrack and overlay isolated final-five voice cues.

Uses the pre-splice team master from Git and only the post-zero crowd tail of
the individual timer. No individual music/countdown section enters this mix.
Requires numpy and imageio-ffmpeg. Run from a full repository checkout.
"""
from pathlib import Path
import subprocess
import runpy
import tempfile
import numpy as np
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[1]
RATE = 48000
MASTER = '487111f'
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
LIB = runpy.run_path(str(ROOT / 'scripts/build-colosseum-clash-preview.py'))

def decode(path):
    raw = subprocess.check_output([FFMPEG, '-v', 'error', '-i', str(path), '-ar', str(RATE), '-ac', '2', '-f', 'f32le', '-'])
    return np.frombuffer(raw, dtype='<f4').reshape(-1, 2).copy()

def encode(audio, path):
    subprocess.run([FFMPEG, '-y', '-v', 'error', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '192k', str(path)], input=audio.astype('<f4').tobytes(), check=True)

def build(seconds):
    original = subprocess.check_output(['git', 'show', f'{MASTER}:sound/countdown-{seconds}s.mp3'], cwd=ROOT)
    with tempfile.TemporaryDirectory() as temp:
        master = Path(temp) / 'master.mp3'
        master.write_bytes(original)
        team = decode(master)
    individual = decode(ROOT / 'sound' / f'countdown-individual-{seconds}s.mp3')
    zero = (3 + seconds) * RATE
    start = zero - 5 * RATE
    # prepare_music repeats source 23.5..33.5 at the end. Its final five
    # seconds are also present, without speech, at timer time 20..25.
    bed = team[20 * RATE:25 * RATE].copy()
    cues = np.zeros_like(bed)
    for index, word in enumerate(('five', 'four', 'three', 'two', 'one')):
        LIB['place'](cues, LIB['voice'](word), index)
    cues = np.tanh(cues * 1.08) * .92
    # Recover the original master gain; never normalize or duck the music.
    residual = team[start:zero] - bed
    gain = float(np.sum(residual.astype('float64') * cues) / np.sum(cues.astype('float64') ** 2))
    assert 0 < gain <= 1, gain
    final = bed + cues * gain
    error = float(np.sqrt(np.mean((final - team[start:zero]) ** 2)))
    assert error < .025, f'Master no longer matches the documented source: {error}'
    # Only the crowd AFTER zero is taken from the individual recording.
    cheer = individual[zero:].copy()
    assert len(cheer) > RATE, 'Missing crowd tail'
    cheer[:480] *= np.linspace(0, 1, 480)[:, None]
    track = np.concatenate([team[:start], final, cheer])
    assert np.array_equal(track[:start], team[:start])
    assert np.max(np.abs(track)) < 1, 'Clipping: adjust cue gain, not the original music'
    output = ROOT / 'sound' / f'countdown-{seconds}s.mp3'
    encode(track, output)
    print(f'{seconds}s: unchanged before {seconds-2}s; final-five RMS error {error:.6f}; cue gain {gain:.4f}; peak {np.max(np.abs(track)):.4f}')

if __name__ == '__main__':
    for seconds in (60, 100):
        build(seconds)
