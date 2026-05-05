import { useEffect, useMemo, useState } from 'react';

const EMPTY_ERRORS = {};
const DEFAULT_BUDGET = 2400;
const DEFAULT_KEEP_RECENT_N = 6;

export function SettingsDialog({ isOpen, initialSettings, onClose, onSave }) {
  const [draft, setDraft] = useState(() => toFormShape(initialSettings));
  const [errors, setErrors] = useState(EMPTY_ERRORS);

  useEffect(() => {
    setDraft(toFormShape(initialSettings));
    setErrors(EMPTY_ERRORS);
  }, [initialSettings]);

  const isValid = useMemo(() => Object.keys(errors).length === 0, [errors]);

  if (!isOpen) {
    return null;
  }

  const handleSave = () => {
    const validation = validate(draft);
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    onSave({
      ...initialSettings,
      model: draft.model.trim(),
      summaryModel: draft.summaryModel.trim(),
      contextBudget: Number(draft.contextBudget),
      keepRecentN: Number(draft.keepRecentN),
    });
    onClose();
  };

  const updateField = (field, value) => {
    setDraft((current) => ({ ...current, [field]: value }));
    if (errors[field]) {
      setErrors((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <section
        className="settings-dialog"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="模型设置"
      >
        <div className="settings-header">
          <div>
            <p className="eyebrow">Runtime Settings</p>
            <h2>运行时配置</h2>
          </div>
          <button className="secondary-button" onClick={onClose} type="button">
            关闭
          </button>
        </div>

        <label className="settings-field">
          <span>主模型 ID</span>
          <input
            className="settings-input"
            type="text"
            value={draft.model}
            onChange={(event) => updateField('model', event.target.value)}
            placeholder="使用服务端默认 LLM_MODEL_ID"
          />
        </label>

        <label className="settings-field">
          <span>摘要模型 ID</span>
          <input
            className="settings-input"
            type="text"
            value={draft.summaryModel}
            onChange={(event) =>
              updateField('summaryModel', event.target.value)
            }
            placeholder="使用服务端默认（LLM_SUMMARY_MODEL_ID 或主模型）"
          />
        </label>

        <label className="settings-field">
          <span>上下文 token 预算</span>
          <input
            className="settings-input"
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            value={draft.contextBudget}
            onChange={(event) =>
              updateField('contextBudget', event.target.value)
            }
            placeholder={String(DEFAULT_BUDGET)}
          />
          {errors.contextBudget ? (
            <span className="settings-error">{errors.contextBudget}</span>
          ) : null}
        </label>

        <label className="settings-field">
          <span>保留近 N 条原文</span>
          <input
            className="settings-input"
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            value={draft.keepRecentN}
            onChange={(event) => updateField('keepRecentN', event.target.value)}
            placeholder={String(DEFAULT_KEEP_RECENT_N)}
          />
          {errors.keepRecentN ? (
            <span className="settings-error">{errors.keepRecentN}</span>
          ) : null}
        </label>

        <p className="settings-note">
          所有字段都仅保存在当前浏览器。模型 ID 字段留空时由服务端选择默认。
          超出 token 预算时，会自动调用摘要模型生成上下文摘要并保留最近 N
          条原文。
        </p>

        <div className="settings-actions">
          <button
            className="secondary-button"
            type="button"
            onClick={() =>
              setDraft((current) => ({
                ...current,
                model: '',
                summaryModel: '',
                contextBudget: String(DEFAULT_BUDGET),
                keepRecentN: String(DEFAULT_KEEP_RECENT_N),
              }))
            }
          >
            恢复默认
          </button>
          <button
            className="primary-button"
            type="button"
            onClick={handleSave}
            disabled={!isValid && Object.keys(errors).length > 0}
          >
            保存设置
          </button>
        </div>
      </section>
    </div>
  );
}

function toFormShape(settings) {
  return {
    apiKey: settings?.apiKey || '',
    model: settings?.model || '',
    baseUrl: settings?.baseUrl || '',
    summaryModel: settings?.summaryModel || '',
    contextBudget:
      settings?.contextBudget != null ? String(settings.contextBudget) : '',
    keepRecentN:
      settings?.keepRecentN != null ? String(settings.keepRecentN) : '',
  };
}

function validate(draft) {
  const errors = {};
  const budget = Number(draft.contextBudget);
  if (!Number.isInteger(budget) || budget <= 0) {
    errors.contextBudget = '必须是正整数';
  }
  const keepN = Number(draft.keepRecentN);
  if (!Number.isInteger(keepN) || keepN <= 0) {
    errors.keepRecentN = '必须是正整数';
  }
  return { ok: Object.keys(errors).length === 0, errors };
}
