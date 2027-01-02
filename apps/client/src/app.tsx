import { connect, demo, phase } from "./game/state";
import { keepFullscreen, startDemoSensors, startSensors } from "./sensors";
import { CameraView } from "./ui/CameraView";
import { Hud } from "./ui/Hud";
import { Overlays } from "./ui/Overlays";
import { WeaponViewLayer } from "./ui/WeaponViewLayer";
import { EchoPage } from "./ui/EchoPage";
import { StartGate } from "./ui/StartGate";

function begin(isDemo: boolean, name: string) {
  demo.value = isDemo;
  // Demo on a dev machine fakes the compass; in a production build the real sensors run so FIRE can get a GPS fix.
  if (isDemo && import.meta.env.DEV) startDemoSensors();
  else startSensors();
  keepFullscreen();
  connect(name);
  phase.value = "play";
}

export function App() {
  if (new URLSearchParams(location.search).has("echo")) return <EchoPage />;
  if (phase.value === "gate") return <StartGate onStart={begin} />;
  return (
    <div class="stage">
      <CameraView />
      <WeaponViewLayer />
      <Hud />
      <Overlays />
      <div class="rotate" role="alert">
        Rotate your phone to landscape
      </div>
    </div>
  );
}
