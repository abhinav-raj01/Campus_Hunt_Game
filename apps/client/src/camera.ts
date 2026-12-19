let stream: MediaStream | null = null;
export const getStream = () => stream;
/** Ask for the rear camera. Called from the Start button so iPhone Safari shows its prompt. */
export async function acquireCamera(): Promise<boolean> {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
      audio: false,
    });
    return true;
  } catch {
    return false;
  }
}
