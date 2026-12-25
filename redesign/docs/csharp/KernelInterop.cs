// 浏览器端的字符串边界，对应 src/kernel/wire.ts 的 WireKernel。只编进 browser-wasm 工程，Unity 不需要。
// 工程需要 AllowUnsafeBlocks（JSExport 的生成代码用到）；程序集名为 TFramework.Kernel。
#nullable enable
using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Text.Json;

namespace TFramework.Kernel
{
    /// <summary>
    /// 方法名与参数顺序必须和 WireKernel 一致，loadKernel 才能直接写 fromWire(exports.TFramework.Kernel.Interop)。
    /// 这里不捕获异常：会话不存在、请求不合法时，JS 一侧会收到同样抛出的 Error。
    /// </summary>
    [SupportedOSPlatform("browser")]
    public static partial class Interop
    {
        /// <summary>在 Main 里赋值一次。浏览器里只有一个线程，不需要加锁。</summary>
        public static ITrainingKernel Kernel { get; set; } = null!;

        [JSExport]
        public static string Info() => JsonSerializer.Serialize(Kernel.Info, KernelJson.Wire.KernelInfo);

        [JSExport]
        public static string CreateSession(string requestJson) =>
            Kernel.CreateSession(JsonSerializer.Deserialize(requestJson, KernelJson.Wire.CreateSessionRequest)!);

        [JSExport]
        public static string Dispatch(string sessionId, string actionJson) =>
            JsonSerializer.Serialize(
                Kernel.Dispatch(sessionId, JsonSerializer.Deserialize(actionJson, KernelJson.Wire.KernelAction)!),
                KernelJson.Wire.DispatchResult);

        [JSExport]
        public static string GetSnapshot(string sessionId) =>
            JsonSerializer.Serialize(Kernel.GetSnapshot(sessionId), KernelJson.Wire.Snapshot);

        [JSExport]
        public static void Dispose(string sessionId) => Kernel.Dispose(sessionId);
    }
}
