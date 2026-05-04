import { useEffect, useState } from 'react';

export function SettingsDialog({ isOpen, initialSettings, onClose, onSave }) {
  const [draft, setDraft] = useState(initialSettings);

  useEffect(() => {
    setDraft(initialSettings);
  }, [initialSettings]);

  if (!isOpen) {
    return null;
  }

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
            <h2>模型配置</h2>
          </div>
          <button className="secondary-button" onClick={onClose} type="button">
            关闭
          </button>
        </div>

        <label className="settings-field">
          <span>LLM API Key</span>
          <input
            className="settings-input"
            type="password"
            value={draft.apiKey}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                apiKey: event.target.value,
              }))
            }
            placeholder="未填写时使用服务端 .env"
          />
        </label>

        <label className="settings-field">
          <span>LLM Model</span>
          <input
            className="settings-input"
            type="text"
            value={draft.model}
            onChange={(event) =>
              setDraft((current) => ({ ...current, model: event.target.value }))
            }
            placeholder="例如 coding-glm-4.7-free"
          />
        </label>

        <label className="settings-field">
          <span>LLM Base URL</span>
          <input
            className="settings-input"
            type="text"
            value={draft.baseUrl}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                baseUrl: event.target.value,
              }))
            }
            placeholder="例如 https://aihubmix.com/v1"
          />
        </label>

        <p className="settings-note">
          本地填写的 Key、Model 和 Base URL
          仅保存在当前浏览器，用于覆盖服务端默认 `.env` 配置。
        </p>

        <div className="settings-actions">
          <button
            className="secondary-button"
            type="button"
            onClick={() => setDraft({ apiKey: '', model: '', baseUrl: '' })}
          >
            清空覆盖
          </button>
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            保存设置
          </button>
        </div>
      </section>
    </div>
  );
}
