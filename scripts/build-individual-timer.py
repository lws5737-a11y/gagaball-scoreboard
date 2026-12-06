"""Build individual match cues. Requires numpy, imageio-ffmpeg and the shared starting-light sounds."""
import argparse
import runpy
import subprocess
from pathlib import Path

import numpy as np
import imageio_ffmpeg

root = Path(__file__).resolve().parents[1]
lib = runpy.run_path(str(root / "scripts/build-colosseum-clash-preview.py"))
rate = lib["RATE"]
place = lib["place"]
def read_source(path):
    raw = subprocess.check_output([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(path),
                                   "-ar", str(rate), "-ac", "2", "-f", "f32le", "-"])
    return np.frombuffer(raw, dtype="<f4").reshape(-1, 2)


def build(seconds, source):
    # The supplied track has three isolated start beeps before the music.
    music_start = round(3.95 * rate)
    cheer_start = round(103.95 * rate)
    end = 3 + seconds
    track = np.zeros((end * rate + len(source) - cheer_start, 2), np.float32)
    for start in (0, .78, 1.56):
        place(track, lib["race_light_signal"](), start, .82)
    place(track, lib["race_go_signal"](), 2.30, .92)

    # Anchor the original final five calls and crowd tail to game zero.
    bed = source[cheer_start - seconds * rate:].copy()
    if seconds == 60:
        # Retain the recognizable opening, then cut 40 seconds mid-song.
        # Choose the best matching 100ms overlap while preserving the end time.
        overlap = round(.10 * rate)
        candidates = range(12 * rate, 25 * rate, 480)
        def similarity(pos):
            left = source[music_start+pos:music_start+pos+overlap:8, 0]
            right = bed[pos:pos+overlap:8, 0]
            return np.dot(left, right) / (np.linalg.norm(left)*np.linalg.norm(right)+1e-9)
        join = max(candidates, key=similarity)
        fade = np.linspace(1, 0, overlap)[:, None]
        bed[:join] = source[music_start:music_start+join]
        bed[join:join+overlap] += fade*(source[music_start+join:music_start+join+overlap]-bed[join:join+overlap])
    bed[:480] *= np.linspace(0, 1, 480)[:, None]
    place(track, bed, 3, .85)
    pcm=(track*(.94/max(.94,np.abs(track).max()))*32767).astype("<i2")
    output=root/"sound"/f"countdown-individual-{seconds}s.mp3"
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),"-y","-loglevel","error","-f","s16le","-ar",str(rate),"-ac","2","-i","pipe:0","-c:a","libmp3lame","-b:a","160k",str(output)],input=pcm.tobytes(),check=True)


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    source = read_source(parser.parse_args().source)
    for duration in (60,100):
        build(duration, source)
