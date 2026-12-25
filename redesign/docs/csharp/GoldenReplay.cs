// 在 .NET 或 Unity 的测试工程里直接回放 tests/golden/*.json，不需要浏览器。
// 比较规则与 tests/golden.test.ts 相同，改一边要同时改另一边。
#nullable enable
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace TFramework.Kernel
{
    public static class GoldenReplay
    {
        /// <summary>这几张表逐项增量，null 表示这一项没有了</summary>
        private static readonly string[] ById = { "devices", "doors", "ink" };
        /// <summary>这些数组只表示“有哪些”，先后不算数</summary>
        private static readonly HashSet<string> Sets = new() { "rulesOut", "unresolved", "separatedBy", "indistinct", "rootDevices" };
        /// <summary>编号和版本号由内核自己定</summary>
        private static readonly HashSet<string> Ignored = new() { "result.version", "snapshot.version", "snapshot.sessionId" };

        /// <summary>全部一致返回 null，否则返回第一个不一致的步骤和字段。</summary>
        public static string? Run(ITrainingKernel kernel, string goldenJson)
        {
            var golden = JsonNode.Parse(goldenJson)!;
            var id = kernel.CreateSession(golden["request"]!.Deserialize(KernelJson.Wire.CreateSessionRequest)!);
            var want = new JsonObject();
            var steps = golden["steps"]!.AsArray();
            for (var i = 0; i < steps.Count; i++)
            {
                var step = steps[i]!;
                var action = step["action"];
                var errors = new List<string>();
                if (action != null)
                {
                    var result = kernel.Dispatch(id, action.Deserialize(KernelJson.Wire.KernelAction)!);
                    Compare(step["result"], JsonSerializer.SerializeToNode(result, KernelJson.Wire.DispatchResult), "result", errors);
                }
                Merge(want, step["snapshot"]!.AsObject());
                Compare(want, JsonSerializer.SerializeToNode(kernel.GetSnapshot(id), KernelJson.Wire.Snapshot), "snapshot", errors);
                if (errors.Count > 0)
                {
                    return $"第 {i} 步 {action?.ToJsonString()}\n  {string.Join("\n  ", errors.Take(8))}";
                }
            }
            kernel.Dispose(id);
            return null;
        }

        private static void Merge(JsonObject target, JsonObject change)
        {
            foreach (var (key, value) in change)
            {
                if (!ById.Contains(key) || target[key] is not JsonObject table)
                {
                    target[key] = value?.DeepClone();
                    continue;
                }
                foreach (var (entry, item) in value!.AsObject())
                {
                    if (item == null) table.Remove(entry);
                    else table[entry] = item.DeepClone();
                }
            }
        }

        private static void Compare(JsonNode? want, JsonNode? got, string path, List<string> errors)
        {
            if (Ignored.Contains(path)) return;
            if (want is JsonObject a && got is JsonObject b)
            {
                foreach (var key in a.Select(p => p.Key).Union(b.Select(p => p.Key)))
                {
                    // 缺省和 null 要分开报：inspect 等字段两种情形含义不同
                    if (!b.ContainsKey(key)) errors.Add($"{path}.{key} 缺少，应为 {Text(a[key])}");
                    else if (!a.ContainsKey(key)) errors.Add($"{path}.{key} 不该出现，实际 {Text(b[key])}");
                    else Compare(a[key], b[key], $"{path}.{key}", errors);
                }
                return;
            }
            if (want is JsonArray x && got is JsonArray y)
            {
                if (x.Count != y.Count)
                {
                    errors.Add($"{path} 应有 {x.Count} 项，实际 {y.Count} 项：{Text(got)}");
                    return;
                }
                var isSet = Sets.Contains(path.Substring(path.LastIndexOf('.') + 1));
                var left = isSet ? x.OrderBy(Text, StringComparer.Ordinal).ToArray() : x.ToArray();
                var right = isSet ? y.OrderBy(Text, StringComparer.Ordinal).ToArray() : y.ToArray();
                for (var i = 0; i < left.Length; i++) Compare(left[i], right[i], $"{path}.{i}", errors);
                return;
            }
            if (!SameValue(want, got, path)) errors.Add($"{path} 应为 {Text(want)}，实际 {Text(got)}");
        }

        /// <summary>电压和表计读数允许差 1，其余数值必须相等</summary>
        private static bool SameValue(JsonNode? want, JsonNode? got, string path)
        {
            if (want is JsonValue a && got is JsonValue b && a.TryGetValue<double>(out var x) && b.TryGetValue<double>(out var y))
            {
                var volts = path.EndsWith("reading.value", StringComparison.Ordinal) || path.Contains(".volts.");
                return Math.Abs(x - y) <= (volts ? 1 : 0);
            }
            return Text(want) == Text(got);
        }

        private static string Text(JsonNode? node) => node == null ? "null" : node.ToJsonString(KernelJson.WireOptions());
    }
}
