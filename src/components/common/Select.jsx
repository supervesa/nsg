import React from 'react';
import { ChevronDown } from 'lucide-react';

// options odottaa taulukkoa: [{ value: 'tuttu', label: 'Tuttu' }, ...]
function Select({ value, options, onChange, label, disabled = false }) {
  return (
    <div style={{ width: '100%' }}>
      {label && (
        <label className="text-label mb-2">
          {label}
        </label>
      )}
      <div style={{ position: 'relative', width: '100%' }}>
        <select
          value={value}
          onChange={(e) => onChange && onChange(e.target.value)}
          disabled={disabled}
          className="ui-select"
          style={{
            paddingRight: '34px',
            boxSizing: 'border-box',
            opacity: disabled ? 0.6 : 1
          }}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <ChevronDown
          size={16}
          style={{
            position: 'absolute',
            right: '10px',
            top: '50%',
            transform: 'translateY(-50%)',
            pointerEvents: 'none',
            color: 'var(--color-text-muted)'
          }}
        />
      </div>
    </div>
  );
}

export default Select;