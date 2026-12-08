import React, { useRef, useState } from "react";
import {
  FiMaximize2,
  FiMinimize2,
  FiMoon,
  FiPlay,
  FiRotateCcw,
  FiSave,
  FiSearch,
  FiSend,
  FiSun,
} from "react-icons/fi";

const AUTO_CLOSE_PAIRS = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
};

const CodeEditorPanel = ({
  language = "python",
  supportedLanguages = ["python", "javascript", "cpp", "java", "c"],
  languageLabels = {},
  value = "",
  onChange,
  onLanguageChange,
  onSaveDraft,
  onRun,
  onSubmit,
  onReset,
  saveStatus = "idle", // idle | saving | saved | error
  running = false,
  submitting = false,
  runLabel = "Run Code",
  submitLabel = "Submit Code",
  showSubmit = true,
}) => {
  const textareaRef = useRef(null);
  const gutterRef = useRef(null);

  const [theme, setTheme] = useState("dark"); // dark | light
  const [fontSize, setFontSize] = useState(13);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFind, setShowFind] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [wordWrap, setWordWrap] = useState(false);

  const lines = String(value || "").split("\n");

  const handleScroll = () => {
    if (textareaRef.current && gutterRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const handleKeyDown = (e) => {
    const isMod = e.ctrlKey || e.metaKey;

    if (isMod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      onSaveDraft?.();
      return;
    }
    if (isMod && e.key === "Enter") {
      e.preventDefault();
      if (!running && !submitting) onRun?.();
      return;
    }
    if (isMod && e.key.toLowerCase() === "f") {
      e.preventDefault();
      setShowFind((s) => !s);
      return;
    }

    const el = textareaRef.current;
    if (!el) return;

    if (e.key === "Tab") {
      e.preventDefault();
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const nextVal = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange?.(nextVal);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2;
      });
      return;
    }

    if (AUTO_CLOSE_PAIRS[e.key] && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (start === end) {
        e.preventDefault();
        const closeChar = AUTO_CLOSE_PAIRS[e.key];
        const nextVal = `${value.slice(0, start)}${e.key}${closeChar}${value.slice(end)}`;
        onChange?.(nextVal);
        requestAnimationFrame(() => {
          el.selectionStart = el.selectionEnd = start + 1;
        });
      }
    }
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const nextVal = String(value || "").split(findQuery).join(replaceQuery);
    onChange?.(nextVal);
  };

  const handleResetClick = () => {
    if (!onReset) return;
    const ok = window.confirm("Reset editor code to the problem's starter template?");
    if (ok) onReset();
  };

  const isDark = theme === "dark";

  return (
    <div
      role="region"
      aria-label="Code Editor Workspace"
      className={`flex flex-col rounded-2xl border ${
        isDark ? "bg-slate-900 border-slate-700 text-slate-100" : "bg-white border-slate-200 text-slate-900"
      } ${isFullscreen ? "fixed inset-3 z-50 shadow-2xl" : ""}`}
    >
      {/* Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b ${
          isDark ? "border-slate-700 bg-slate-800/70" : "border-slate-200 bg-slate-50"
        } rounded-t-2xl`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select programming language"
            value={language}
            onChange={(e) => onLanguageChange?.(e.target.value)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
              isDark
                ? "bg-slate-900 border-slate-600 text-slate-100"
                : "bg-white border-slate-300 text-slate-800"
            }`}
          >
            {supportedLanguages.map((lang) => (
              <option key={lang} value={lang}>
                {languageLabels[lang] || lang}
              </option>
            ))}
          </select>

          <select
            aria-label="Editor font size"
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
            className={`px-2 py-1.5 rounded-lg text-xs border ${
              isDark
                ? "bg-slate-900 border-slate-600 text-slate-200"
                : "bg-white border-slate-300 text-slate-700"
            }`}
          >
            {[12, 13, 14, 16, 18].map((sz) => (
              <option key={sz} value={sz}>
                {sz}px
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setWordWrap((w) => !w)}
            className={`px-2 py-1.5 rounded-lg text-xs border ${
              wordWrap ? "bg-indigo-600 text-white border-indigo-600" : "border-slate-500/40"
            }`}
            title="Toggle Word Wrap"
          >
            Wrap
          </button>

          <button
            type="button"
            onClick={() => setShowFind((s) => !s)}
            className="p-1.5 rounded-lg border border-slate-500/40 hover:bg-slate-700/30"
            title="Find & Replace (Ctrl+F)"
          >
            <FiSearch className="text-xs" />
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            className="p-1.5 rounded-lg border border-slate-500/40 hover:bg-slate-700/30"
            title="Toggle Theme"
          >
            {isDark ? <FiSun className="text-xs" /> : <FiMoon className="text-xs" />}
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className="p-1.5 rounded-lg border border-slate-500/40 hover:bg-slate-700/30"
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <FiMinimize2 className="text-xs" /> : <FiMaximize2 className="text-xs" />}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] opacity-75">
            {saveStatus === "saving"
              ? "Saving..."
              : saveStatus === "saved"
                ? "Draft saved"
                : saveStatus === "error"
                  ? "Save failed"
                  : ""}
          </span>

          {onSaveDraft && (
            <button
              type="button"
              onClick={onSaveDraft}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-500/40 text-xs font-semibold hover:bg-slate-700/30"
              title="Save Draft (Ctrl+S)"
            >
              <FiSave /> Save
            </button>
          )}

          {onReset && (
            <button
              type="button"
              onClick={handleResetClick}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-500/40 text-xs font-semibold hover:bg-slate-700/30"
              title="Reset to Starter Code"
            >
              <FiRotateCcw /> Reset
            </button>
          )}

          {onRun && (
            <button
              type="button"
              disabled={running || submitting}
              onClick={onRun}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
              title="Run Code (Ctrl+Enter)"
            >
              <FiPlay /> {running ? "Running..." : runLabel}
            </button>
          )}

          {showSubmit && onSubmit && (
            <button
              type="button"
              disabled={running || submitting}
              onClick={onSubmit}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              <FiSend /> {submitting ? "Submitting..." : submitLabel}
            </button>
          )}
        </div>
      </div>

      {/* Find & Replace Bar */}
      {showFind && (
        <div
          className={`flex flex-wrap items-center gap-2 px-4 py-2 border-b text-xs ${
            isDark ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-slate-100"
          }`}
        >
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find..."
            className="px-2 py-1 rounded border border-slate-400 text-slate-900 bg-white"
          />
          <input
            type="text"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            placeholder="Replace with..."
            className="px-2 py-1 rounded border border-slate-400 text-slate-900 bg-white"
          />
          <button
            type="button"
            onClick={handleReplaceAll}
            className="px-2.5 py-1 rounded bg-indigo-600 text-white font-semibold"
          >
            Replace All
          </button>
        </div>
      )}

      {/* Editor Area with Line Numbers */}
      <div className="flex flex-1 min-h-[340px] max-h-[540px] overflow-hidden font-mono">
        <div
          ref={gutterRef}
          aria-hidden="true"
          style={{ fontSize: `${fontSize}px`, lineHeight: "1.5" }}
          className={`select-none py-3 px-2.5 text-right overflow-hidden border-r min-w-[44px] ${
            isDark
              ? "bg-slate-950/60 border-slate-800 text-slate-500"
              : "bg-slate-50 border-slate-200 text-slate-400"
          }`}
        >
          {lines.map((_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          aria-label="Source code editor"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          onBlur={() => onSaveDraft?.()}
          wrap={wordWrap ? "soft" : "off"}
          style={{ fontSize: `${fontSize}px`, lineHeight: "1.5" }}
          placeholder="Write your solution here..."
          className={`flex-1 p-3 resize-none focus:outline-none overflow-auto ${
            isDark ? "bg-slate-900 text-slate-100" : "bg-white text-slate-900"
          }`}
        />
      </div>

      {/* Shortcut Hint Footer */}
      <div
        className={`px-4 py-1.5 text-[11px] flex flex-wrap justify-between border-t rounded-b-2xl ${
          isDark ? "border-slate-800 text-slate-400 bg-slate-950/40" : "border-slate-200 text-slate-500 bg-slate-50"
        }`}
      >
        <span>Shortcuts: Ctrl/Cmd+S Save · Ctrl/Cmd+Enter Run · Ctrl/Cmd+F Find · Tab Indent</span>
        <span>{lines.length} lines</span>
      </div>
    </div>
  );
};

export default CodeEditorPanel;
