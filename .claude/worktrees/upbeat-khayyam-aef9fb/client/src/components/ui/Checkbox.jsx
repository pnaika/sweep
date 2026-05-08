export function Checkbox({ checked, disabled, onChange, label }) {
  return (
    <label className={`checkbox-wrapper${disabled ? ' disabled' : ''}`}>
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-label={label}
      />
      <span
        className={`checkbox-box${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}`}
        aria-hidden="true"
      />
    </label>
  );
}
