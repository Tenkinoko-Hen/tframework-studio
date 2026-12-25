/**
 * 全站颜色。导线的颜色只回答一个问题：电是哪一路来的。
 * 两路电源避开黄绿红，那三种颜色留给相别；指示灯按电力柜习惯红合绿分，每盏都带文字。
 */
export const COLOR = {
  sourceI: '#1f5ad6',
  sourceII: '#b34d05',
  /** 没有电 */
  dead: '#39433e',
  /** 没有测过 */
  unknown: '#747e79',
  ink: '#17201d',
  paint: '#d5d9d6',
  board: '#eceeec',
  phaseA: '#d9a400',
  phaseB: '#1e8e4e',
  phaseC: '#c8321f',
  lampRed: '#e23b26',
  lampGreen: '#1fa45a',
  lampYellow: '#efb008',
  lampWhite: '#f6f4e8',
  lampOff: '#5d6461',
} as const;

export const sourceColor = (side: 'I' | 'II' | null | undefined): string =>
  side === 'I' ? COLOR.sourceI : side === 'II' ? COLOR.sourceII : COLOR.dead;
