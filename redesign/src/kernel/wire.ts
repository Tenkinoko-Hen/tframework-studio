import type { TrainingKernel } from './contract.ts';

/**
 * 字符串边界。.NET WASM 的 [JSExport] 只方便传字符串和数字，C# 内核会以这个形状出现。
 */
export interface WireKernel {
  Info(): string;
  CreateSession(requestJson: string): string;
  Dispatch(sessionId: string, actionJson: string): string;
  GetSnapshot(sessionId: string): string;
  Dispose(sessionId: string): void;
}

/** 把字符串内核接成界面要的样子。C# 编译出的 WASM 导出对象直接传进来就能用。 */
export function fromWire(wire: WireKernel): TrainingKernel {
  return {
    info: JSON.parse(wire.Info()),
    createSession: (request) => wire.CreateSession(JSON.stringify(request)),
    dispatch: (id, action) => JSON.parse(wire.Dispatch(id, JSON.stringify(action))),
    getSnapshot: (id) => JSON.parse(wire.GetSnapshot(id)),
    dispose: (id) => wire.Dispose(id),
  };
}

/** 反过来把一个 JS 内核套上字符串边界，用来证明界面没有偷偷依赖对象引用 */
export function toWire(kernel: TrainingKernel): WireKernel {
  return {
    Info: () => JSON.stringify(kernel.info),
    CreateSession: (json) => kernel.createSession(JSON.parse(json)),
    Dispatch: (id, json) => JSON.stringify(kernel.dispatch(id, JSON.parse(json))),
    GetSnapshot: (id) => JSON.stringify(kernel.getSnapshot(id)),
    Dispose: (id) => kernel.dispose(id),
  };
}
