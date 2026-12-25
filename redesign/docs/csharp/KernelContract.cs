// 与 src/kernel/contract.ts 1.0 对应的数据类型和内核接口。
// Unity 与 WASM 共用这一份，所以只用 C# 9 语法，不碰浏览器 API。
//
// null 与缺省不是一回事：contract.ts 里写成 `x?:` 的字段没有就不输出，写成 `T | null` 的必须输出 null。
// 序列化选项统一省略 null（见文末 KernelJson），必须输出 null 的几个字段在这里逐个标 Never。
#nullable enable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace TFramework.Kernel
{
    public interface ITrainingKernel
    {
        KernelInfo Info { get; }
        string CreateSession(CreateSessionRequest request);
        DispatchResult Dispatch(string sessionId, KernelAction action);
        Snapshot GetSnapshot(string sessionId);
        void Dispose(string sessionId);
    }

    public sealed class KernelInfo
    {
        public string Name { get; set; } = "";
        public string Version { get; set; } = "";
        public string Contract { get; set; } = "1.0";
    }

    /* ---------- 取值固定的字符串 ---------- */

    /// <summary>成员名就是 JSON 里的写法，例如 I、Uab、AND。</summary>
    public sealed class Exact<T> : JsonStringEnumConverter<T> where T : struct, Enum
    {
        public Exact() : base(null, allowIntegerValues: false) { }
    }

    /// <summary>AutoReturn 写成 auto-return。</summary>
    public sealed class Kebab<T> : JsonStringEnumConverter<T> where T : struct, Enum
    {
        public Kebab() : base(JsonNamingPolicy.KebabCaseLower, allowIntegerValues: false) { }
    }

    [JsonConverter(typeof(Exact<Side>))] public enum Side { I, II }
    [JsonConverter(typeof(Exact<AtsPosition>))] public enum AtsPosition { I, II, O }
    [JsonConverter(typeof(Exact<Phase>))] public enum Phase { A, B, C }
    [JsonConverter(typeof(Exact<Terminal>))] public enum Terminal { A, B, C, N }
    [JsonConverter(typeof(Exact<MeterChannel>))] public enum MeterChannel { Uab, Ubc, Uca }
    [JsonConverter(typeof(Exact<GateType>))] public enum GateType { AND, PRIORITY, INTERLOCK }
    [JsonConverter(typeof(Kebab<Remedy>))] public enum Remedy { Repair, Operate, Report }
    [JsonConverter(typeof(Kebab<ScoreKind>))] public enum ScoreKind { Conclusion, Evidence, Safety, Restore, Observe }
    [JsonConverter(typeof(Kebab<SessionRole>))] public enum SessionRole { Teacher, Student }
    [JsonConverter(typeof(Kebab<Assist>))] public enum Assist { Learn, Practice, Exam }
    [JsonConverter(typeof(Kebab<SessionPhase>))] public enum SessionPhase { Investigating, Concluded, Submitted }
    [JsonConverter(typeof(Kebab<AtsMode>))] public enum AtsMode { AutoReturn, AutoHold, Manual }
    [JsonConverter(typeof(Kebab<SwitchPosition>))] public enum SwitchPosition { Closed, Open, Tripped }
    [JsonConverter(typeof(Kebab<LampState>))] public enum LampState { On, Blink, Dim, Off }
    [JsonConverter(typeof(Kebab<Ink>))] public enum Ink { Live, Low, Dead, Lit, Unlit }
    [JsonConverter(typeof(Kebab<LoadState>))] public enum LoadState { Ok, Low, Off, Partial }

    /* ---------- 站体与题目 ---------- */

    /// <summary>params 里的值：字符串或数字。TSV 里读来的数字常常是字符串，取用时再转。</summary>
    [JsonConverter(typeof(ParamValueConverter))]
    public readonly struct ParamValue
    {
        private readonly string? text;
        private readonly double number;
        public ParamValue(string value) { text = value; number = 0; }
        public ParamValue(double value) { text = null; number = value; }
        public bool IsText => text != null;
        public override string ToString() => text ?? number.ToString(CultureInfo.InvariantCulture);
        public double ToNumber() => text == null ? number : double.Parse(text, CultureInfo.InvariantCulture);
    }

    public sealed class ParamValueConverter : JsonConverter<ParamValue>
    {
        public override ParamValue Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) =>
            reader.TokenType == JsonTokenType.String ? new ParamValue(reader.GetString()!) : new ParamValue(reader.GetDouble());

        public override void Write(Utf8JsonWriter writer, ParamValue value, JsonSerializerOptions options)
        {
            if (value.IsText) writer.WriteStringValue(value.ToString());
            else writer.WriteNumberValue(value.ToNumber());
        }
    }

    public sealed class ComponentRow
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string Zone { get; set; } = "";
        public string Category { get; set; } = "";
        public int BaseValue { get; set; }
        public string ValueType { get; set; } = "";
        public string MeshId { get; set; } = "";
        /// <summary>"I"、"II"，两路公用的设备为空串，所以不用 Side 枚举</summary>
        public string Side { get; set; } = "";
        public string Cabinet { get; set; } = "";
        public Dictionary<string, ParamValue> Params { get; set; } = new();
    }

    public sealed class ConnectionRow
    {
        public string Id { get; set; } = "";
        public string From { get; set; } = "";
        public string FromPort { get; set; } = "";
        public string To { get; set; } = "";
        public string ToPort { get; set; } = "";
        public string Kind { get; set; } = "";
    }

    public sealed class RuleRow
    {
        public string Id { get; set; } = "";
        public string TargetId { get; set; } = "";
        public GateType GateType { get; set; }
        public List<string> Inputs { get; set; } = new();
        public Dictionary<string, ParamValue> Params { get; set; } = new();
        public string Message { get; set; } = "";
    }

    public sealed class OverrideRow
    {
        public string FaultId { get; set; } = "";
        public string TargetId { get; set; } = "";
        public int Value { get; set; }
        public string FaultCode { get; set; } = "";
        public string ParamNote { get; set; } = "";
        public Dictionary<string, ParamValue> Params { get; set; } = new();
    }

    public sealed class StationModel
    {
        public List<ComponentRow> Components { get; set; } = new();
        public List<ConnectionRow> Connections { get; set; } = new();
        public List<RuleRow> Rules { get; set; } = new();
    }

    public sealed class Cause
    {
        public string Id { get; set; } = "";
        public string Label { get; set; } = "";
        public string DeviceId { get; set; } = "";
        public Remedy Remedy { get; set; }
        public List<List<OverrideRow>> Variants { get; set; } = new();
    }

    public sealed class ScoreItem
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string Description { get; set; } = "";
        public double Score { get; set; }
        public bool Required { get; set; }
        public ScoreKind Kind { get; set; }
        public string? TestId { get; set; }
        public string WrongFeedback { get; set; } = "";
    }

    public sealed class CreateSessionRequest
    {
        public StationModel Station { get; set; } = new();
        public List<OverrideRow> Overrides { get; set; } = new();
        public SessionRole Role { get; set; }
        public Assist Assist { get; set; }
        public List<Cause> Causes { get; set; } = new();
        public List<ScoreItem> Scoring { get; set; } = new();
        public double PassScore { get; set; }
        public string ArrivalClock { get; set; } = "00:00";
    }

    /* ---------- 动作、结果与事件 ---------- */

    public sealed class TerminalRef
    {
        public string PointId { get; set; } = "";
        public Terminal Terminal { get; set; }
    }

    /// <summary>
    /// 摊平成一个类，按 Type 取用字段。没有用 [JsonPolymorphic]：
    /// .NET 8 要求 type 必须是对象里的第一个字段，而契约不保证字段顺序。
    /// </summary>
    public sealed class KernelAction
    {
        public string Type { get; set; } = "";
        public double? Ms { get; set; }
        public string? DeviceId { get; set; }
        public string? PointId { get; set; }
        public string? CabinetId { get; set; }
        public string? CauseId { get; set; }
        public MeterChannel? Channel { get; set; }
        public Phase? Phase { get; set; }
        public Side? Side { get; set; }
        public AtsMode? Mode { get; set; }
        public TerminalRef? Red { get; set; }
        public TerminalRef? Black { get; set; }
        public bool? On { get; set; }
        public bool? Open { get; set; }
        /// <summary>operate 为 open / close，atsTransfer 为 I / II</summary>
        public string? To { get; set; }
        public List<OverrideRow>? Overrides { get; set; }
    }

    public sealed class Refusal
    {
        public string Code { get; set; } = "";
        public string Message { get; set; } = "";
        public bool Violation { get; set; }
    }

    public sealed class DispatchResult
    {
        public bool Ok { get; set; }
        public int Version { get; set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.Never)] public Refusal? Refusal { get; set; }
        public List<KernelEvent> Events { get; set; } = new();
    }

    /// <summary>同样按 Type 摊平：evidence / ats / position / repaired / submitted / analysis</summary>
    public sealed class KernelEvent
    {
        public string Type { get; set; } = "";
        public string? EvidenceId { get; set; }
        public AtsPosition? From { get; set; }
        public AtsPosition? To { get; set; }
        public string? DeviceId { get; set; }
        public SwitchPosition? Position { get; set; }
        public Analysis? Analysis { get; set; }
    }

    /* ---------- 快照 ---------- */

    public sealed class Reading
    {
        [JsonIgnore(Condition = JsonIgnoreCondition.Never)] public double? Value { get; set; }
        public string Unit { get; set; } = "";
        public MeterChannel? Channel { get; set; }
    }

    /// <summary>
    /// inspect 有三种情形：不输出（这台设备没有这一项）、null（柜门关着看不到）、文字。
    /// 对象本身为 null 表示不输出，Text 为 null 表示输出 null。
    /// </summary>
    [JsonConverter(typeof(InspectConverter))]
    public sealed class Inspect
    {
        public Inspect(string? text) { Text = text; }
        public string? Text { get; }
    }

    public sealed class InspectConverter : JsonConverter<Inspect>
    {
        public override bool HandleNull => true;
        public override Inspect Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) => new Inspect(reader.GetString());
        public override void Write(Utf8JsonWriter writer, Inspect value, JsonSerializerOptions options) => writer.WriteStringValue(value.Text);
    }

    public sealed class DeviceView
    {
        public string Id { get; set; } = "";
        public SwitchPosition? Position { get; set; }
        public LampState? Lamp { get; set; }
        public LampState[]? Lamps { get; set; }
        public Reading? Reading { get; set; }
        public bool? Flag { get; set; }
        public AtsMode? Mode { get; set; }
        public Inspect? Inspect { get; set; }
        public bool[]? Blown { get; set; }
    }

    public sealed class SoeEntry
    {
        public double AtMs { get; set; }
        public string Clock { get; set; } = "";
        public string DeviceId { get; set; } = "";
        public string Text { get; set; } = "";
    }

    public sealed class Evidence
    {
        public string Id { get; set; } = "";
        public double AtMs { get; set; }
        public string Clock { get; set; } = "";
        public string TestId { get; set; } = "";
        public string NetId { get; set; } = "";
        public string Label { get; set; } = "";
        public string Value { get; set; } = "";
        public List<string> RulesOut { get; set; } = new();
    }

    public sealed class NetInk
    {
        public Ink?[] Phases { get; set; } = new Ink?[3];
        [JsonIgnore(Condition = JsonIgnoreCondition.Never)] public Side? Feed { get; set; }
        public string Note { get; set; } = "";
    }

    public sealed class SuspectView
    {
        public string CauseId { get; set; } = "";
        public string Label { get; set; } = "";
        public string DeviceId { get; set; } = "";
        public string RuledOutBy { get; set; } = "";
    }

    public sealed class TimerView
    {
        public string Label { get; set; } = "";
        public double RemainingMs { get; set; }
        public double TotalMs { get; set; }
    }

    public sealed class ToolState
    {
        public bool Gloves { get; set; }
        public bool DetectorChecked { get; set; }
    }

    public sealed class Violation
    {
        public double AtMs { get; set; }
        public string Clock { get; set; } = "";
        public string Message { get; set; } = "";
    }

    public sealed class Snapshot
    {
        public string SessionId { get; set; } = "";
        public int Version { get; set; }
        public SessionRole Role { get; set; }
        public Assist Assist { get; set; }
        public SessionPhase Phase { get; set; }
        public double TimeMs { get; set; }
        public string Clock { get; set; } = "";
        public Dictionary<string, DeviceView> Devices { get; set; } = new();
        public Dictionary<string, bool> Doors { get; set; } = new();
        public List<TimerView> Timers { get; set; } = new();
        public List<SoeEntry> Soe { get; set; } = new();
        public ToolState Tools { get; set; } = new();
        public List<Evidence> Evidence { get; set; } = new();
        public Dictionary<string, NetInk> Ink { get; set; } = new();
        [JsonIgnore(Condition = JsonIgnoreCondition.Never)] public List<SuspectView>? Suspects { get; set; }
        public string Conclusion { get; set; } = "";
        public List<Violation> Violations { get; set; } = new();
        [JsonIgnore(Condition = JsonIgnoreCondition.Never)] public Truth? Truth { get; set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.Never)] public Report? Report { get; set; }
    }

    /* ---------- 真相、分析与成绩 ---------- */

    public sealed class NetTruth
    {
        public double[] Volts { get; set; } = new double[3];
        public bool[] Floating { get; set; } = new bool[3];
        public Side?[] Feed { get; set; } = new Side?[3];
    }

    public sealed class Truth
    {
        public Dictionary<string, NetTruth> Nets { get; set; } = new();
        public AtsPosition AtsPosition { get; set; }
        public Dictionary<string, LoadState> Loads { get; set; } = new();
        public List<string> RootDevices { get; set; } = new();
    }

    public sealed class Headline
    {
        public LoadState Loads { get; set; }
        public AtsPosition Ats { get; set; }
        public bool RtuOnline { get; set; }
    }

    public sealed class Observation
    {
        public string TestId { get; set; } = "";
        public string DeviceId { get; set; } = "";
        public string Cabinet { get; set; } = "";
        public string Label { get; set; } = "";
        public string Normal { get; set; } = "";
        public string Now { get; set; } = "";
        public bool Changed { get; set; }
    }

    public sealed class Confusable
    {
        public string CauseId { get; set; } = "";
        public string Label { get; set; } = "";
        public string DeviceId { get; set; } = "";
        public List<string> SeparatedBy { get; set; } = new();
    }

    public sealed class KeyTest
    {
        public string TestId { get; set; } = "";
        public string Label { get; set; } = "";
        /// <summary>只在 Analysis 里有，成绩单里的关键证据没有这一项</summary>
        public string? Now { get; set; }
        public List<string> RulesOut { get; set; } = new();
    }

    public sealed class Analysis
    {
        public Headline Headline { get; set; } = new();
        public List<Observation> Observations { get; set; } = new();
        public string CauseId { get; set; } = "";
        public List<Confusable> Confusable { get; set; } = new();
        public List<KeyTest> KeyTests { get; set; } = new();
        public List<string> Indistinct { get; set; } = new();
    }

    public sealed class ReportItem
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public double Got { get; set; }
        public double Max { get; set; }
        public string Feedback { get; set; } = "";
    }

    public sealed class TraceStep
    {
        public string EvidenceId { get; set; } = "";
        public string Label { get; set; } = "";
        public string Value { get; set; } = "";
        public int Remaining { get; set; }
        public List<string> RulesOut { get; set; } = new();
    }

    public sealed class Report
    {
        public double Score { get; set; }
        public double PassScore { get; set; }
        public bool Passed { get; set; }
        public List<ReportItem> Items { get; set; } = new();
        public string ActualCauseId { get; set; } = "";
        public string AnswerCauseId { get; set; } = "";
        public bool Correct { get; set; }
        public List<string> Unresolved { get; set; } = new();
        public List<TraceStep> Trace { get; set; } = new();
        public int SuspectCount { get; set; }
        public List<KeyTest> KeyTests { get; set; } = new();
        public bool Restored { get; set; }
    }

    /* ---------- 序列化 ---------- */

    /// <summary>源生成的序列化信息：裁剪和 AOT 之后反射不可用，类型必须在这里登记。</summary>
    [JsonSerializable(typeof(KernelInfo))]
    [JsonSerializable(typeof(CreateSessionRequest))]
    [JsonSerializable(typeof(KernelAction))]
    [JsonSerializable(typeof(DispatchResult))]
    [JsonSerializable(typeof(Snapshot))]
    public sealed partial class KernelJson : JsonSerializerContext
    {
        public static JsonSerializerOptions WireOptions() => new()
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            // 默认会把中文写成 \uXXXX，快照体积大约翻倍
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        };

        public static readonly KernelJson Wire = new(WireOptions());
    }
}
