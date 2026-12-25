/**
 * 零依赖 ZIP 读写。
 * 写：不压缩、时间戳固定，同样的内容永远得到同样的字节。
 * 读：外来文件一律不信，路径、数量、大小、校验和逐项核对。
 */

const LIMIT = { entries: 200, file: 5 * 1024 * 1024, total: 20 * 1024 * 1024 };
const SIG = { local: 0x04034b50, central: 0x02014b50, end: 0x06054b50 };
const UTF8_NAME = 0x0800;
/** 1980-01-01，DOS 日期里最早的合法值；写 0 有些解压工具会报错 */
const DOS_DATE = 0x0021;

const CRC_TABLE = new Uint32Array(256).map((_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/* ---------- 写 ---------- */

/** 按 [字节数, 值] 依次写小端整数 */
function pack(fields: [2 | 4, number][], tail: Uint8Array = new Uint8Array()): Uint8Array {
  const size = fields.reduce((n, [w]) => n + w, 0);
  const out = new Uint8Array(size + tail.length);
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += width;
  }
  out.set(tail, size);
  return out;
}

export function writeZip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const body: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = enc.encode(path);
    const data = enc.encode(content);
    // 本地头与中央目录共用的一段：标志、方法、时间、日期、CRC、两个大小、文件名长度、附加长度
    const common: [2 | 4, number][] = [
      [2, 20], [2, UTF8_NAME], [2, 0], [2, 0], [2, DOS_DATE], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0],
    ];
    const local = pack([[4, SIG.local], ...common], name);
    directory.push(pack([[4, SIG.central], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]], name));
    body.push(local, data);
    offset += local.length + data.length;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const count = directory.length;
  const end = pack([[4, SIG.end], [2, 0], [2, 0], [2, count], [2, count], [4, size], [4, offset], [2, 0]]);

  const parts = [...body, ...directory, end];
  const out = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/* ---------- 读 ---------- */

const mb = (n: number) => `${n / 1024 / 1024} MB`;

function checkPath(path: string) {
  if (path.length > 200) throw new Error(`压缩包里有个文件的路径太长：“${path.slice(0, 60)}……”。`);
  const why =
    /[\u0000-\u001f]/.test(path) ? '含有控制字符'
    : /^\/|^[A-Za-z]:/.test(path) ? '是绝对路径'
    : path.split('/').some((s) => s === '..' || s === '.') ? '想跳出包所在的目录'
    : '';
  if (why) throw new Error(`压缩包里的文件路径不安全：“${path}”${why}。`);
}

async function inflate(raw: Uint8Array<ArrayBuffer>, size: number, path: string): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size);
  const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new Error(`压缩包已损坏：${path} 解压失败。`);
    });
    if (done) break;
    // 目录里写的大小可以造假，边解边数，超出立刻停，不给压缩炸弹撑满内存的机会
    if (at + value.length > size) {
      void reader.cancel();
      throw new Error(`压缩包已损坏：${path} 解压后比登记的大。`);
    }
    out.set(value, at);
    at += value.length;
  }
  if (at !== size) throw new Error(`压缩包已损坏：${path} 解压后比登记的小。`);
  return out;
}

export async function readZip(bytes: Uint8Array): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder('utf-8', { fatal: true });
  const broken = () => new Error('这不是完整的 ZIP 文件，可能没有下载完，或者中途被改动过。');
  const nameAt = (at: number, length: number) => {
    try {
      return dec.decode(bytes.subarray(at, at + length));
    } catch {
      throw new Error('压缩包里有文件名不是 UTF-8 编码，无法识别。');
    }
  };

  // 结尾记录后面可以跟注释（最长 65535 字节），从后往前找，并要求注释长度对得上，免得认错
  let end = bytes.length - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && !(view.getUint32(end, true) === SIG.end && end + 22 + view.getUint16(end + 20, true) === bytes.length)) end--;
  if (end < first) throw broken();

  const count = view.getUint16(end + 10, true);
  if (count > LIMIT.entries) throw new Error(`压缩包里有 ${count} 个文件，超过上限 ${LIMIT.entries} 个。`);

  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  const seen = new Set<string>();
  let total = 0;
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || view.getUint32(at, true) !== SIG.central) throw broken();
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const stored = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = nameAt(at + 46, nameLength);
    // Windows PowerShell 5 压缩出来的包用反斜杠分隔目录，换成正斜杠后再做安全检查
    const path = name.replaceAll('\\', '/');
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);

    checkPath(path);
    // Windows 和 macOS 的磁盘不分大小写，只差大小写的两个文件解压后会互相覆盖
    const key = path.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw new Error(`压缩包里有重复的文件：${path}。`);
    seen.add(key);
    if (flags & 1) throw new Error(`压缩包里的 ${path} 加了密，无法读取。`);
    if (size > LIMIT.file) throw new Error(`${path} 超过单个文件上限 ${mb(LIMIT.file)}。`);
    // 压缩前后取大的算：几兆的压缩数据可以一个字节也解不出来，光看解压后的大小会漏掉
    total += Math.max(size, stored);
    if (total > LIMIT.total) throw new Error(`压缩包解压后超过总量上限 ${mb(LIMIT.total)}。`);
    if (path.endsWith('/') && !size) continue;

    if (local + 30 > end || view.getUint32(local, true) !== SIG.local) throw broken();
    const localName = view.getUint16(local + 26, true);
    const from = local + 30 + localName + view.getUint16(local + 28, true);
    if (from + stored > end) throw broken();
    if (nameAt(local + 30, localName) !== name) throw new Error(`压缩包已损坏：${path} 在目录里和正文里的名字不一致。`);

    const raw = bytes.slice(from, from + stored);
    if (method !== 0 && method !== 8) throw new Error(`${path} 用了不支持的压缩方式（${method}），请用普通 ZIP 重新打包。`);
    if (method === 0 && stored !== size) throw broken();
    const data = method === 0 ? raw : await inflate(raw, size, path);
    if (crc32(data) !== crc) throw new Error(`压缩包已损坏：${path} 的内容与校验和（CRC）不符。`);
    files.set(path, data);
  }
  return files;
}
