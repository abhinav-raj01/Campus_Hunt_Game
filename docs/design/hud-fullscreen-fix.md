# HUD full-screen fix (Account A -> Account D), v1.1
Problem seen on a real phone (20:9, Chrome tab): the HUD was a fixed 844x390 box scaled to fit, so it sat off-centre with empty bars and
the browser UI still showed. This replaces the "scale one stage" rule in hud-style-guide.md.

## Do this in apps/client
1. Layout: put every HUD part inside `.hud-root` with the classes in `docs/design/reskin/hud-layout.css` (copy the file). Parts are anchored
   to edges or the centre and sized with `--u` (screen height / 390). Remove the transform-scale wrapper. Sizes inside parts use `calc(N*var(--u))`.
2. Camera or demo backdrop: a `<video>` (or the gradient) as a direct child of `.hud-root`, `object-fit: cover`, full screen.
3. index.html: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">`,
   `<meta name="theme-color" content="#02060E">`, `<html>` and `<body>` background `#02060E` (no white or beige anywhere).
4. manifest.webmanifest: `"display": "fullscreen"`, `"display_override": ["fullscreen","standalone"]`, `"orientation": "landscape"`, `"background_color": "#02060E"`, `"theme_color": "#02060E"`.
5. On the first tap of START: request fullscreen (`document.documentElement.requestFullscreen()` where supported, ignore errors), then
   `screen.orientation.lock('landscape')` (Android; ignore failure), then the Screen Wake Lock. iPhone Safari cannot fullscreen a tab: show a
   one-time hint "Add to Home Screen for full screen".
6. Add `<div class="rotate-hint">Rotate your phone</div>` for portrait.
7. Test on three shapes: 20:9 phone, 16:9 phone, and a notch phone in landscape (safe-area insets). Nothing may touch the notch or the rounded corners.
Acceptance: HUD touches no black or beige bars; the camera fills the screen; parts do not overlap at aspect 1.7:1 to 2.4:1; works from the home-screen icon.
