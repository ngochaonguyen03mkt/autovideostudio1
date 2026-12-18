"""Tách giọng nói / tạp âm (offline, ffmpeg + numpy + scipy).

usage:
  python audio_separate.py <in audio/video> <out.wav> --mode voice|noise
    --mode voice : Giữ giọng nói, bỏ tạp âm (dùng chuỗi lọc giọng voice_clean.py)
    --mode noise : Giữ tạp âm / âm nền, bỏ giọng nói (STFT spectral masking trên dải tần giọng nói)
"""
import argparse
import os
import subprocess
import sys

import numpy as np
from scipy import signal
from scipy.io import wavfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import voice_clean


def read_audio_f32(src, sr=48000):
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', src, '-vn', '-ac', '2', '-ar', str(sr), '-f', 'f32le', '-'],
        capture_output=True, check=True,
    ).stdout
    if not raw:
        raise RuntimeError('File không có luồng âm thanh')
    x = np.frombuffer(raw, np.float32).reshape(-1, 2).copy()
    return x


def separate_noise(src, out, sr=48000):
    """Giữ tạp âm / nền, triệt tiêu thành phần giọng nói theo mặt nạ phổ STFT."""
    x = read_audio_f32(src, sr=sr)
    n_samples = x.shape[0]
    if n_samples < 512:
        os.makedirs(os.path.dirname(os.path.abspath(out)) or '.', exist_ok=True)
        wavfile.write(out, sr, np.clip(x, -1.0, 1.0).astype(np.float32))
        return out

    nperseg = 2048
    noverlap = 1536
    freqs = np.fft.rfftfreq(nperseg, 1.0 / sr)

    # Trọng số dải tần giọng nói: tập trung mạnh 90 Hz – 4.5 kHz, giảm dần tới 8 kHz
    w_voc = np.zeros_like(freqs)
    lo = (freqs >= 85) & (freqs < 180)
    mid = (freqs >= 180) & (freqs <= 4500)
    hi = (freqs > 4500) & (freqs <= 8000)
    w_voc[lo] = (freqs[lo] - 85.0) / (180.0 - 85.0)
    w_voc[mid] = 1.0
    w_voc[hi] = 1.0 - (freqs[hi] - 4500.0) / (8000.0 - 4500.0)
    core_mask = (freqs >= 200) & (freqs <= 3800)

    out_ch = np.zeros_like(x)
    for ch in range(2):
        sig = x[:, ch]
        _, _, Zxx = signal.stft(sig, fs=sr, window='hann', nperseg=nperseg, noverlap=noverlap, boundary='zeros', padded=True)
        mag = np.abs(Zxx)

        # Tìm các khung nền ít giọng nói nhất (loại bỏ im lặng tuyệt đối)
        e_core = np.mean(mag[core_mask, :] ** 2, axis=0)
        valid = e_core > 1e-12
        if np.sum(valid) >= 8:
            thresh = np.percentile(e_core[valid], 30)
            bg_idx = valid & (e_core <= thresh)
            noise_prof = np.percentile(mag[:, bg_idx], 70, axis=1) if np.any(bg_idx) else np.percentile(mag[:, valid], 20, axis=1)
        else:
            noise_prof = np.percentile(mag, 20, axis=1)

        # Làm mượt phổ nền theo tần số
        noise_prof = np.convolve(noise_prof, np.ones(5) / 5.0, mode='same')
        noise_prof = np.maximum(noise_prof, 1e-7)[:, None]

        # Làm mượt biên độ theo thời gian (3 khung) để giảm méo/musical noise
        kernel_t = np.ones((1, 3)) / 3.0
        mag_sm = signal.convolve2d(mag, kernel_t, mode='same', boundary='symm')

        ratio = mag_sm / noise_prof
        # Mức độ hiện diện của giọng trên từng khung
        frame_speech = np.clip((np.sqrt(e_core + 1e-12) / (np.sqrt(np.mean(noise_prof[core_mask] ** 2)) + 1e-12) - 1.15) / 1.5, 0.0, 1.0)[None, :]

        excess = np.maximum(0.0, ratio - 1.15)
        g_voice = (excess / (excess + 0.65)) * w_voc[:, None] * (0.35 + 0.65 * frame_speech)
        g_noise = np.clip(1.0 - 0.96 * g_voice, 0.03, 1.0)
        g_noise = signal.convolve2d(g_noise, kernel_t, mode='same', boundary='symm')

        _, rec = signal.istft(Zxx * g_noise, fs=sr, window='hann', nperseg=nperseg, noverlap=noverlap, input_onesided=True)
        if len(rec) >= n_samples:
            out_ch[:, ch] = rec[:n_samples]
        else:
            out_ch[:len(rec), ch] = rec

    peak = float(np.max(np.abs(out_ch)))
    if peak > 0.95:
        out_ch *= (0.95 / peak)

    os.makedirs(os.path.dirname(os.path.abspath(out)) or '.', exist_ok=True)
    wavfile.write(out, sr, (np.clip(out_ch, -1.0, 1.0) * 32767.0).astype(np.int16))
    return out


def separate_voice(src, out):
    """Giữ giọng nói, bỏ tạp âm."""
    s = dict(voice_clean.PRESETS['manh'])
    s.update({'denoise': 26.0, 'gate': 0.75, 'hp': 95.0, 'presence': 3.0})
    return voice_clean.clean(src, out, s)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('out')
    ap.add_argument('--mode', choices=['voice', 'noise'], required=True)
    a = ap.parse_args()
    if a.mode == 'voice':
        separate_voice(a.src, a.out)
    else:
        separate_noise(a.src, a.out)
    print(f'{a.mode} -> {a.out}')
