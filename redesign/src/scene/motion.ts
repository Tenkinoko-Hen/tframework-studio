interface Job { start: number; ms: number; step(t: number): void }

const ease = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** 所有过渡都登记在这里，全部走完之后渲染循环才能停 */
export class Motion {
  /** 初次摆放和“减少动态效果”时直接到位 */
  still = true;
  readonly #jobs = new Map<object, Job>();
  readonly #wake: () => void;

  constructor(wake: () => void) {
    this.#wake = wake;
  }

  /** 同一个 key 后来的顶掉先来的 */
  run(key: object, ms: number, step: (t: number) => void): void {
    this.#jobs.delete(key);
    if (this.still) step(1);
    else this.#jobs.set(key, { start: performance.now(), ms, step });
    this.#wake();
  }

  cancel(key: object): void {
    this.#jobs.delete(key);
  }

  running(key: object): boolean {
    return this.#jobs.has(key);
  }

  /** 返回这一帧有没有东西在动 */
  tick(now: number): boolean {
    const moving = this.#jobs.size > 0;
    for (const [key, job] of this.#jobs) {
      const t = Math.min(1, Math.max(0, (now - job.start) / job.ms));
      if (t === 1) this.#jobs.delete(key);
      job.step(ease(t));
    }
    return moving;
  }
}
