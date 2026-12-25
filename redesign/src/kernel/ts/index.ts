import { CONTRACT_VERSION, type TrainingKernel } from '../contract.ts';
import { Session } from './session.ts';

/** TypeScript 参考内核。换成 C# 之后，本目录整个可以删掉。 */
export function createTsKernel(): TrainingKernel {
  const sessions = new Map<string, Session>();
  let serial = 0;
  const get = (id: string): Session => {
    const s = sessions.get(id);
    if (!s) throw new Error(`会话 ${id} 不存在或已释放。`);
    return s;
  };
  return {
    info: { name: 'TypeScript 参考内核', version: '3.0.0', contract: CONTRACT_VERSION },
    createSession(request) {
      const id = `S${++serial}`;
      sessions.set(id, new Session(id, structuredClone(request)));
      return id;
    },
    dispatch: (id, action) => get(id).dispatch(action),
    getSnapshot: (id) => get(id).snapshot(),
    dispose: (id) => void sessions.delete(id),
  };
}
