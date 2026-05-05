const MODE_OPTIONS = [
  { value: 'fast', label: '快速', hint: '回答更短、首字节更快' },
  { value: 'think', label: '思考', hint: '默认模式，长度均衡' },
  { value: 'deep', label: '深度', hint: '不截断，成本较高' },
];

export function ResponseModeSwitch({ value, onChange, disabled }) {
  return (
    <div className="response-mode" role="radiogroup" aria-label="响应模式">
      {MODE_OPTIONS.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            title={option.hint}
            className={`response-mode-button${selected ? ' is-selected' : ''}`}
            disabled={disabled}
            onClick={() => {
              if (!selected) {
                onChange(option.value);
              }
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
