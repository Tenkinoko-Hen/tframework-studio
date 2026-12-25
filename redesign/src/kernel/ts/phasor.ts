/** 相量。只做这个站用得到的几种运算。 */
export interface C {
  re: number;
  im: number;
}

export const ZERO: C = { re: 0, im: 0 };
export const polar = (mag: number, deg: number): C => ({
  re: mag * Math.cos((deg * Math.PI) / 180),
  im: mag * Math.sin((deg * Math.PI) / 180),
});
export const sub = (a: C, b: C): C => ({ re: a.re - b.re, im: a.im - b.im });
export const mid = (a: C, b: C): C => ({ re: (a.re + b.re) / 2, im: (a.im + b.im) / 2 });
export const scale = (a: C, k: number): C => ({ re: a.re * k, im: a.im * k });
export const abs = (a: C): number => Math.hypot(a.re, a.im);
