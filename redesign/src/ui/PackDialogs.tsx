import { useEffect, useRef, useState } from 'react';
import type { Analysis, TrainingKernel } from '../kernel/index.ts';
import type { Project } from '../station/project.ts';
import { sessionRequest, type Question } from '../station/question.ts';
import { Dialog } from './parts.tsx';

export const nameOf = (q: Question): string => q.title.trim() || '（未命名）';

/** 导出前就能发现的问题。带着这些问题导出去，对方也打不开或没法判分。 */
export function problemsOf(q: Question): string[] {
  const total = q.scoring.reduce((n, s) => n + s.score, 0);
  return [
    ...(!q.title.trim() ? ['没有标题'] : []),
    ...(!q.fault ? ['没有设故障'] : []),
    ...(!q.ticket.trim() ? ['没有工单'] : []),
    ...(total !== 100 ? [`分值合计 ${total}，要等于 100`] : []),
  ];
}

function analyses(kernel: TrainingKernel, project: Project): Record<string, Analysis> {
  return Object.fromEntries(
    project.questions.map((q) => {
      const id = kernel.createSession(sessionRequest(q, 'teacher', 'learn', project.station));
      const event = kernel.dispatch(id, { type: 'analyze' }).events.find((e) => e.type === 'analysis');
      kernel.dispose(id);
      return [q.id, event!.analysis];
    }),
  );
}

interface ExportProps {
  open: boolean;
  onClose(): void;
  /** 去补有问题的那道题 */
  onOpen(questionId: string): void;
  project: Project;
  kernel: TrainingKernel;
  onDone(filename: string): void;
}

export function ExportDialog({ open, onClose, onOpen, project, kernel, onDone }: ExportProps) {
  const [error, setError] = useState('');
  useEffect(() => setError(''), [open]);
  const problems = project.questions.map((q) => ({ q, list: problemsOf(q) })).filter((p) => p.list.length);
  const run = async () => {
    try {
      const { buildPack } = await import('../pack/write.ts');
      const { filename, bytes } = await buildPack(project, analyses(kernel, project), new Date().toISOString());
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }));
      Object.assign(document.createElement('a'), { href: url, download: filename }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      onDone(filename);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Dialog title="导出题目包" open={open} onClose={onClose}>
      {problems.length > 0 ? (
        <>
          <p>有 {problems.length} 道题还没做完，补好才能导出。点题名过去改：</p>
          <ul className="plain">
            {problems.map(({ q, list }) => (
              <li key={q.id}>
                <button type="button" className="link" onClick={() => onOpen(q.id)}>{nameOf(q)}</button>
                <span className="warn">：{list.join('，')}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p>包里有整座箱变和 {project.questions.length} 道题。对方导入后可以直接做题，也可以接着改。试做记录不会写进去。</p>
          <ul className="plain">{project.questions.map((q) => <li key={q.id}>{nameOf(q)}</li>)}</ul>
        </>
      )}
      {error && <p className="warn" role="alert">没有导出：{error}</p>}
      <div className="row end">
        <button type="button" onClick={onClose}>取消</button>
        <button type="button" className="primary" disabled={problems.length > 0} onClick={run}>下载题目包</button>
      </div>
    </Dialog>
  );
}

type Loaded = { project: Project; from: string; notes: string[]; name: string };

export function ImportDialog({ open, onClose, onImport, onReset }: { open: boolean; onClose(): void; onImport(p: Project): void; onReset(): void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const close = () => {
    latest.current++;
    setLoaded(null);
    setError('');
    onClose();
  };
  const read = async (file: File | undefined) => {
    if (!file) return;
    // 连着选两个文件时，只认后选的那个
    const turn = ++latest.current;
    setLoaded(null);
    setError('');
    try {
      const { readPack } = await import('../pack/read.ts');
      const pack = await readPack(new Uint8Array(await file.arrayBuffer()));
      if (turn === latest.current) setLoaded({ ...pack, name: file.name });
    } catch (e) {
      if (turn === latest.current) setError(e instanceof Error ? e.message : String(e));
    }
  };
  // 整个窗口都接：放偏一点，浏览器就会离开本页去打开那个文件
  useEffect(() => {
    if (!open) return;
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      void read(e.dataTransfer?.files[0]);
    };
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
    };
  }, [open]);
  return (
    <Dialog title="导入题目包" open={open} onClose={close}>
      <label className="drop">
        <span>拖入 ModulePack.zip，或者自己选。3.0 和旧版 2.1 都可以。</span>
        <span className="button">选择文件</span>
        <input
          className="sr-only"
          type="file"
          accept=".zip,application/zip"
          onChange={(e) => {
            void read(e.target.files?.[0]);
            // 不清空的话，改好同名文件再选一次，浏览器不会通知
            e.target.value = '';
          }}
        />
      </label>
      {error && <p className="warn" role="alert">没有导入：{error}</p>}
      {loaded && (
        <div role="status">
          <p>{loaded.name} 校验通过，格式 {loaded.from}，共 {loaded.project.questions.length} 道题：</p>
          <ul className="plain">
            {loaded.project.questions.map((q) => <li key={q.id}>{q.title}</li>)}
          </ul>
          {loaded.notes.length > 0 && (
            <details open>
              <summary>{loaded.from === '2.1' ? `旧包转换时改动的 ${loaded.notes.length} 处` : `要留意的 ${loaded.notes.length} 处`}</summary>
              <ul className="plain notes">
                {loaded.notes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            </details>
          )}
          <p>导入会替换现在的全部题目。需要保留的话，先导出。</p>
        </div>
      )}
      <div className="row end">
        {!loaded && (
          <button
            type="button"
            className="link"
            style={{ marginRight: 'auto' }}
            title="用最初的样例题替换现在的全部题目，可以撤销"
            onClick={() => {
              onReset();
              close();
            }}
          >
            恢复样例
          </button>
        )}
        <button type="button" onClick={close}>取消</button>
        <button
          type="button"
          className="primary"
          disabled={!loaded}
          onClick={() => {
            onImport(loaded!.project);
            close();
          }}
        >
          导入
        </button>
      </div>
    </Dialog>
  );
}
