import { useEffect, useRef, useState } from 'react';
import type { Side, Snapshot } from '../kernel/index.ts';
import type { StationScene } from '../scene/index.ts';
import { CABINETS } from '../station/station.ts';
import { Segmented } from './parts.tsx';

type Face = '正面' | '背面';
export interface Focus {
  cabinet: string;
  deviceId: string | null;
}

interface SiteProps {
  snapshot: Snapshot;
  feeds: Record<string, Side | null | undefined>;
  focus: Focus;
  faults: string[];
  onFocus(cabinet: string, deviceId?: string | null): void;
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 三维现场和柜名条。三维只负责找柜、看灯；读数和操作在下面的柜面上做。 */
export function Site({ snapshot, feeds, focus, faults, onFocus }: SiteProps) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<StationScene | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'none'>('loading');
  const pick = useRef(onFocus);
  pick.current = onFocus;
  const face: Face = CABINETS.find((c) => c.id === focus.cabinet)!.face;
  const [overview, setOverview] = useState(true);

  useEffect(() => {
    let gone = false;
    let resize: ResizeObserver | undefined;
    import('../scene/index.ts')
      .then(({ createStationScene }) => {
        if (gone) return;
        scene.current = createStationScene(host.current!, {
          onPick: (p) => {
            setOverview(false);
            pick.current(p.cabinet, p.deviceId);
          },
          reducedMotion: reducedMotion(),
        });
        resize = new ResizeObserver(() => scene.current?.resize());
        resize.observe(host.current!);
        setState('ready');
      })
      .catch((error: unknown) => {
        console.info('三维现场没有启动，改用柜面图。', error);
        if (!gone) setState('none');
      });
    return () => {
      gone = true;
      resize?.disconnect();
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => scene.current?.update({ devices: snapshot.devices, doors: snapshot.doors, feeds }), [snapshot, feeds, state]);
  useEffect(() => scene.current?.highlight(faults), [faults.join(), state]);
  useEffect(() => {
    if (overview) scene.current?.overview(face);
    else scene.current?.select(focus.cabinet, focus.deviceId);
  }, [overview, face, focus.cabinet, focus.deviceId, state]);

  const go = (id: string) => {
    setOverview(false);
    onFocus(id);
  };
  return (
    <div className="site">
      <div className="scene" data-state={state}>
        <div ref={host} className="scene-host" aria-hidden="true" />
        {state === 'none' && <p>这台设备打不开三维画面。用下面的柜名选柜，操作不受影响。</p>}
        <div className="scene-bar">
          <Segmented
            label="箱变正面或背面"
            value={face}
            options={[['正面', '正面'], ['背面', '背面']]}
            onChange={(f) => {
              onFocus(CABINETS.find((c) => c.face === f)!.id);
              setOverview(true);
            }}
          />
          {state === 'ready' && !overview && (
            <button type="button" className="small" onClick={() => setOverview(true)}>看全景</button>
          )}
        </div>
      </div>
      <nav className="cabinets" aria-label="选择柜子">
        <ul>
          {CABINETS.filter((c) => c.face === face).map((c) => (
            <li key={c.id}>
              <button type="button" aria-label={c.name} aria-pressed={c.id === focus.cabinet} onClick={() => go(c.id)}>
                {c.name.replace(/柜$/, '')}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
