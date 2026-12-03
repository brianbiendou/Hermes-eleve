# Déréverbération WPE (Nakatani/Yoshioka) en numpy, sans dépendance : entrée stéréo, sortie mono.
import sys, numpy as np, soundfile as sf
from scipy.signal import stft, istft
src, dst = sys.argv[1], sys.argv[2]
TAPS = int(sys.argv[3]) if len(sys.argv) > 3 else 12
DELAI = 3; ITER = 3; N = 2048; H = 512
x, sr = sf.read(src, always_2d=True); x = x.T
_, _, Y = stft(x, sr, nperseg=N, noverlap=N-H)
D, F, T = Y.shape
X = Y.copy()
for f in range(1, F):
    Yf = Y[:, f, :]
    Ybar = np.zeros((D*TAPS, T), complex)
    for k in range(TAPS):
        Ybar[D*k:D*(k+1), DELAI+k:] = Yf[:, :T-DELAI-k]
    Xf = Yf.copy()
    for _ in range(ITER):
        lam = np.maximum((np.abs(Xf)**2).mean(0), 1e-10)
        W = Ybar/lam
        R = W @ Ybar.conj().T + 1e-6*np.eye(D*TAPS)*np.trace((W @ Ybar.conj().T).real)/(D*TAPS)
        P = W @ Yf.conj().T
        G = np.linalg.solve(R, P)
        Xf = Yf - G.conj().T @ Ybar
    X[:, f, :] = Xf
_, s = istft(X, sr, nperseg=N, noverlap=N-H)
m = s.mean(0); m = m/np.max(np.abs(m))*0.9
sf.write(dst, m, sr, subtype="FLOAT")
