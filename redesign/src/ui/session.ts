import { useCallback, useEffect, useRef, useState } from 'react';
import type { CreateSessionRequest, DispatchResult, KernelAction, Snapshot, TrainingKernel } from '../kernel/index.ts';

export type Act = (action: KernelAction) => DispatchResult | null;

/**
 * 界面与内核之间唯一的通道：发动作、取快照。
 * key 变化就换一个全新的会话，所以试做永远不会碰到题目本身。
 */
export function useSession(kernel: TrainingKernel | null, key: string, request: () => CreateSessionRequest): [Snapshot | null, Act] {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const current = useRef<{ id: string; version: number } | null>(null);
  const make = useRef(request);
  make.current = request;

  useEffect(() => {
    if (!kernel || !key) return;
    const id = kernel.createSession(make.current());
    const first = kernel.getSnapshot(id);
    current.current = { id, version: first.version };
    setSnapshot(first);
    return () => {
      current.current = null;
      setSnapshot(null);
      kernel.dispose(id);
    };
  }, [kernel, key]);

  const act = useCallback<Act>(
    (action) => {
      const s = current.current;
      if (!kernel || !s) return null;
      const result = kernel.dispatch(s.id, action);
      if (result.version !== s.version) {
        s.version = result.version;
        setSnapshot(kernel.getSnapshot(s.id));
      }
      return result;
    },
    [kernel],
  );
  return [snapshot, act];
}

/** 现场时间按真实秒数走；页面不可见时停下，回来不补 */
export function useClock(act: Act, running: boolean) {
  useEffect(() => {
    if (!running) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(now - last, 1500);
      last = now;
      if (!document.hidden) act({ type: 'tick', ms: Math.round(elapsed) });
    }, 500);
    return () => clearInterval(timer);
  }, [act, running]);
}
