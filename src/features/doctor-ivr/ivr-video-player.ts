type VideoLabels = {
  language: string;
  play: string;
  pause: string;
  unmute: string;
  seek: string;
  speed: string;
  loading: string;
  unavailable: string;
  retry: string;
};

const htmlEntities: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => htmlEntities[char]);

export const IVR_VIDEO_RETRY = "asinu:ivr-video:retry";

export function ivrVideoPlayerHtml(url: string, labels: VideoLabels) {
  return `<!doctype html>
<html lang="${escapeHtml(labels.language)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 100%; height: 100%; }
    body { background: #111d1c; color: #f0fcf8; font: 15px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
    main { display: flex; flex-direction: column; height: 100%; max-width: 980px; margin: auto; }
    .stage { position: relative; flex: 1; min-height: 0; display: grid; place-items: center; }
    video { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
    .status { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center;
      gap: 14px; padding: 24px; text-align: center; background: #111d1c; }
    [hidden] { display: none !important; }
    .controls { padding: 8px 18px 16px; border-top: 1px solid #334844; background: #1c2e2b; }
    .timeline, .actions { display: flex; align-items: center; gap: 12px; }
    .timeline { min-height: 44px; }
    .actions { justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .clock { font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; color: #c3d7d1; }
    input[type=range] { flex: 1; min-width: 0; height: 44px; margin: 0; accent-color: #81ddc0; }
    button, select { min-height: 44px; padding: 0 13px; border: 1px solid #4b6660; border-radius: 10px;
      color: inherit; background: #243b37; font: inherit; }
    button { cursor: pointer; }
    button:disabled, input:disabled, select:disabled { opacity: .55; }
    button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid #afeedb; outline-offset: 3px; }
    #play { color: #102d25; background: #81ddc0; border-color: #81ddc0;
      font-weight: 700; display: inline-flex; align-items: center; gap: 8px; }
    #play i { width: 11px; height: 13px; border-left: 11px solid currentColor;
      border-block: 6px solid transparent; }
    #play[data-playing=true] i { width: 11px; border-block: 0; border-inline: 3px solid currentColor; }
    .speed { display: inline-flex; align-items: center; gap: 8px; color: #c3d7d1; font-size: 13px; }
    select { color: #f0fcf8; }
    @media (max-width: 340px) { .controls { padding-inline: 10px; } .timeline { gap: 6px; } }
  </style>
</head>
<body>
  <main>
    <div class="stage">
      <video id="video" src="${escapeHtml(url)}" autoplay playsinline preload="auto"></video>
      <div class="status" id="loading" role="status">${escapeHtml(labels.loading)}</div>
      <div class="status" id="error" hidden>
        <span role="alert">${escapeHtml(labels.unavailable)}</span>
        <button id="retry" type="button">${escapeHtml(labels.retry)}</button>
      </div>
    </div>
    <div class="controls">
      <div class="timeline">
        <span class="clock" id="elapsed">0:00</span>
        <input id="seek" type="range" min="0" max="0" step="0.1" value="0" aria-label="${escapeHtml(labels.seek)}" disabled>
        <span class="clock" id="duration">0:00</span>
      </div>
      <div class="actions">
        <button id="play" type="button" data-play="${escapeHtml(labels.play)}" data-pause="${escapeHtml(labels.pause)}">
          <i aria-hidden="true"></i><span id="playLabel">${escapeHtml(labels.play)}</span>
        </button>
        <button id="unmute" type="button" hidden>${escapeHtml(labels.unmute)}</button>
        <label class="speed">
          <span>${escapeHtml(labels.speed)}</span>
          <select id="speed" disabled>
            <option value="0.5">0.5×</option><option value="0.75">0.75×</option>
            <option value="1" selected>1×</option><option value="1.25">1.25×</option>
            <option value="1.5">1.5×</option><option value="2">2×</option>
          </select>
        </label>
      </div>
    </div>
  </main>
  <script>
    const video = document.getElementById('video');
    const play = document.getElementById('play');
    const playLabel = document.getElementById('playLabel');
    const unmute = document.getElementById('unmute');
    const seek = document.getElementById('seek');
    const speed = document.getElementById('speed');
    const elapsed = document.getElementById('elapsed');
    const duration = document.getElementById('duration');
    const loading = document.getElementById('loading');
    const error = document.getElementById('error');
    const time = (seconds) => {
      const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
      return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
    };
    const syncPosition = () => {
      const seekable = Number.isFinite(video.duration) && video.duration > 0;
      seek.disabled = !seekable || Boolean(video.error);
      seek.max = seekable ? String(video.duration) : '0';
      seek.value = String(video.currentTime);
      elapsed.textContent = time(video.currentTime);
      duration.textContent = time(video.duration);
      seek.setAttribute('aria-valuetext', elapsed.textContent + ' / ' + duration.textContent);
    };
    const syncPlaying = () => {
      const playing = !video.paused && !video.ended;
      play.dataset.playing = String(playing);
      playLabel.textContent = playing ? play.dataset.pause : play.dataset.play;
    };
    const showError = () => {
      loading.hidden = true;
      error.hidden = false;
      play.disabled = seek.disabled = speed.disabled = true;
    };
    const ready = () => {
      loading.hidden = true;
      error.hidden = true;
      play.disabled = speed.disabled = false;
      syncPosition();
    };
    for (const event of ['timeupdate', 'durationchange', 'seeked']) video.addEventListener(event, syncPosition);
    for (const event of ['play', 'pause', 'ended']) video.addEventListener(event, syncPlaying);
    video.addEventListener('loadedmetadata', ready);
    video.addEventListener('error', showError);
    const playError = (error) => {
      if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') showError();
    };
    play.addEventListener('click', () => {
      if (!video.paused && !video.ended) video.pause();
      else video.play().catch(playError);
    });
    unmute.addEventListener('click', () => {
      video.muted = false;
      unmute.hidden = true;
      if (video.paused && !video.ended) video.play().catch(playError);
    });
    seek.addEventListener('input', () => { video.currentTime = Number(seek.value); });
    speed.addEventListener('change', () => { video.playbackRate = Number(speed.value); });
    document.getElementById('retry').addEventListener('click', () => {
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage('${IVR_VIDEO_RETRY}');
      else window.parent.postMessage('${IVR_VIDEO_RETRY}', '*');
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });
    if (video.error) showError();
    else {
      if (video.readyState >= 1) ready();
      video.play().catch((error) => {
        if (error.name !== 'NotAllowedError') return playError(error);
        if (document.hidden) return;
        video.muted = true;
        return video.play().then(() => {
          unmute.hidden = false;
        }, (mutedError) => {
          video.muted = false;
          playError(mutedError);
        });
      });
    }
  </script>
</body>
</html>`;
}
