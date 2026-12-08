import React, { useState } from "react";
import type { ExtensionSettings } from "../shared/types";

interface SettingsModalProps {
  settings: ExtensionSettings;
  onSave: (next: ExtensionSettings) => Promise<void>;
  onTestAi: (cfg: ExtensionSettings["aiConfig"]) => Promise<{
    ok: boolean;
    provider: string;
    model: string;
    capabilities: string[];
    message: string;
    latency_ms: number;
  }>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onSave,
  onTestAi,
  onClose,
}) => {
  const [draft, setDraft] = useState<ExtensionSettings>({
    ...settings,
    aiConfig: { ...settings.aiConfig },
  });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    capabilities: string[];
    latency_ms: number;
  } | null>(null);

  const handleProviderChange = (nextProvider: ExtensionSettings["aiConfig"]["provider"]) => {
    let model = draft.aiConfig.model;
    let apiBase = draft.aiConfig.apiBase;
    if (nextProvider === "gemini_compatible") {
      if (!model || !model.includes("gemini")) model = "gemini-2.5-flash";
      if (!apiBase || !apiBase.includes("googleapis")) apiBase = "https://generativelanguage.googleapis.com/v1beta";
    } else if (nextProvider === "openai_compatible") {
      if (!model || model.includes("gemini") || model.includes("llava") || model.includes("qwen")) model = "gpt-4o-mini";
      if (!apiBase || apiBase.includes("googleapis") || apiBase.includes("11434")) apiBase = "https://api.openai.com/v1";
    } else if (nextProvider === "local_vision_http") {
      if (!model || model.includes("gemini") || model.includes("gpt") || model === "qwen2.5vl:7b") model = "qwen2.5vl:3b";
      if (!apiBase || !apiBase.includes("11434")) apiBase = "http://127.0.0.1:11434/api/chat";
    }
    setDraft({
      ...draft,
      aiConfig: {
        ...draft.aiConfig,
        provider: nextProvider,
        model,
        apiBase,
        timeoutSeconds: nextProvider === "local_vision_http" ? Math.max(90, draft.aiConfig.timeoutSeconds) : draft.aiConfig.timeoutSeconds,
      },
    });
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await onTestAi(draft.aiConfig);
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        capabilities: [],
        latency_ms: 0,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="lp-modal-backdrop" role="dialog" aria-label="LabPilot Settings">
      <div className="lp-modal">
        <div className="lp-modal-header">
          <span>LabPilot Settings</span>
          <button type="button" className="lp-btn-icon" onClick={onClose} aria-label="Close settings">
            ✕
          </button>
        </div>

        <div className="lp-modal-body">
          <div className="lp-field">
            <label htmlFor="lp-backend-url">Local Backend URL (127.0.0.1 only)</label>
            <input
              id="lp-backend-url"
              type="text"
              value={draft.backendUrl}
              onChange={(e) => setDraft({ ...draft, backendUrl: e.target.value })}
            />
          </div>

          <div className="lp-field">
            <label htmlFor="lp-backend-token">Backend Auth Token (from backend/.labpilot_token)</label>
            <input
              id="lp-backend-token"
              type="password"
              value={draft.backendToken}
              placeholder="Paste token from backend/.labpilot_token"
              onChange={(e) => setDraft({ ...draft, backendToken: e.target.value })}
            />
          </div>

          <div className="lp-checkbox-row">
            <input
              id="lp-cal-highlight"
              type="checkbox"
              checked={draft.calibrationHighlightEnabled}
              onChange={(e) => setDraft({ ...draft, calibrationHighlightEnabled: e.target.checked })}
            />
            <label htmlFor="lp-cal-highlight">Highlight target location before guest click</label>
          </div>

          <div className="lp-field">
            <label htmlFor="lp-max-retries">Max Retries Per Task (1-5)</label>
            <input
              id="lp-max-retries"
              type="number"
              min={1}
              max={5}
              value={draft.maxRetriesPerTask}
              onChange={(e) =>
                setDraft({ ...draft, maxRetriesPerTask: Math.max(1, Math.min(5, Number(e.target.value) || 3)) })
              }
            />
          </div>

          <hr style={{ border: "none", borderTop: "1px solid #dadce0", margin: "2px 0" }} />

          <div className="lp-field">
            <label htmlFor="lp-ai-provider">Reasoning & Vision Provider</label>
            <select
              id="lp-ai-provider"
              value={draft.aiConfig.provider}
              onChange={(e) =>
                handleProviderChange(e.target.value as ExtensionSettings["aiConfig"]["provider"])
              }
            >
              <option value="local_deterministic">Local Deterministic + OpenCV/OCR (Offline Rules)</option>
              <option value="gemini_compatible">Gemini Vision Agent (Recommended for Any Lab)</option>
              <option value="openai_compatible">OpenAI-Compatible Vision Agent (GPT-4o / OpenRouter / LM Studio)</option>
              <option value="local_vision_http">Local Ollama Vision Agent (127.0.0.1 — Private & Free)</option>
            </select>
          </div>

          {draft.aiConfig.provider !== "local_deterministic" && (
            <>
              <div className="lp-field">
                <label htmlFor="lp-ai-model">Model Name</label>
                <input
                  id="lp-ai-model"
                  type="text"
                  value={draft.aiConfig.model}
                  onChange={(e) =>
                    setDraft({ ...draft, aiConfig: { ...draft.aiConfig, model: e.target.value } })
                  }
                />
              </div>

              <div className="lp-field">
                <label htmlFor="lp-ai-base">Provider Endpoint URL</label>
                <input
                  id="lp-ai-base"
                  type="text"
                  value={draft.aiConfig.apiBase}
                  onChange={(e) =>
                    setDraft({ ...draft, aiConfig: { ...draft.aiConfig, apiBase: e.target.value } })
                  }
                />
              </div>

              <div className="lp-field">
                <label htmlFor="lp-ai-timeout">Timeout (seconds)</label>
                <input
                  id="lp-ai-timeout"
                  type="number"
                  min={5}
                  max={120}
                  value={draft.aiConfig.timeoutSeconds}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      aiConfig: { ...draft.aiConfig, timeoutSeconds: Number(e.target.value) || 30 },
                    })
                  }
                />
              </div>
            </>
          )}

          {(draft.aiConfig.provider === "gemini_compatible" || draft.aiConfig.provider === "openai_compatible") && (
            <>
              <div className="lp-checkbox-row">
                <input
                  id="lp-ext-ai"
                  type="checkbox"
                  checked={draft.aiConfig.externalAiEnabled}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      aiConfig: { ...draft.aiConfig, externalAiEnabled: e.target.checked },
                    })
                  }
                />
                <label htmlFor="lp-ext-ai">
                  Explicitly enable external Vision AI agent requests (API keys/local tokens are redacted before sending)
                </label>
              </div>
              <div className="lp-field">
                <label htmlFor="lp-ai-key">API Key</label>
                <input
                  id="lp-ai-key"
                  type="password"
                  value={draft.aiConfig.apiKey}
                  placeholder={draft.aiConfig.provider === "gemini_compatible" ? "Paste Gemini API key (AIza...)" : "Paste API key (sk-...)"}
                  onChange={(e) =>
                    setDraft({ ...draft, aiConfig: { ...draft.aiConfig, apiKey: e.target.value } })
                  }
                />
              </div>
            </>
          )}

          <div>
            <button type="button" className="lp-btn" onClick={handleTest} disabled={testing}>
              {testing ? "Testing..." : "Test Provider Connection"}
            </button>
          </div>

          {testResult && (
            <div className={`lp-banner ${testResult.ok ? "lp-pill-ok" : "lp-banner-error"}`}>
              <div>
                <strong>{testResult.ok ? "Connected" : "Connection Failed"}</strong> ({testResult.latency_ms}ms)
              </div>
              <div>{testResult.message}</div>
              {testResult.capabilities.length > 0 && (
                <div style={{ marginTop: 3 }}>Capabilities: {testResult.capabilities.join(", ")}</div>
              )}
            </div>
          )}
        </div>

        <div className="lp-modal-footer">
          <button type="button" className="lp-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="lp-btn lp-btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </div>
    </div>
  );
};
