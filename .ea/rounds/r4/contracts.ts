type Tab = 'example' | 'cli' | 'skill';
type Intent = 'section' | 'launch-atlas';

export function destination(current: URL, active: Tab, intent: Intent) {
  const url = new URL(current);
  const tab = intent === 'launch-atlas' ? 'example' : active;
  url.searchParams.set('qs', tab);
  url.hash = 'quickstart';
  return { tab, url };
}

type Frame = { id: string; scene: string; image: string; viewport: string; problem: boolean };
type Capture = { status: number; decoded: boolean; width: number; height: number };
export function evidence(frame: Frame, previews: ReadonlyMap<string, string>, capture?: Capture) {
  return /^screens\/[\w-]+\.png$/.test(frame.image) && previews.get(frame.scene) === frame.image &&
    capture?.status === 200 && capture.decoded && capture.width > 0 && capture.height > 0 &&
    `${capture.width}x${capture.height}` === frame.viewport;
}

export function replay(frames: readonly Frame[], onlyProblems: boolean, current: string | null) {
  const visible = frames.filter(frame => !onlyProblems || frame.problem);
  const selected = visible.find(frame => frame.id === current) ?? visible[0] ?? null;
  return { visible, selected };
}

export function revealed(percent: number, collisionCenter: number) {
  return percent >= collisionCenter;
}
