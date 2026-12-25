import { useState } from 'react';
import ChipBox from './ChipBox';
import { candidateList } from './specBuilder';
import { useSettleOnLeave } from './useSettleOnLeave';

/** Parameter pairs to compare, kept one per line. Enter or leaving the box adds what was typed. */
export default function CandidateInput({
  id,
  value,
  onChange,
  placeholder,
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  invalid: boolean;
  describedBy?: string;
}) {
  const [text, setText] = useState('');
  const chosen = candidateList(value);
  const add = (more: string) => {
    onChange([...new Set([...chosen, ...candidateList(more)])].join('\n'));
    setText('');
  };
  const leave = useSettleOnLeave(() => {
    if (text.trim()) add(text);
  });
  return (
    <ChipBox
      chips={chosen.map((pair) => ({ text: pair.replace(',', ' / '), bad: !/^\d+,\d+$/.test(pair) }))}
      onRemove={(index) => onChange(chosen.filter((_, i) => i !== index).join('\n'))}
      invalid={invalid}
    >
      <input
        id={id}
        type="text"
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => setText(e.target.value)}
        onBlur={leave}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData('text');
          if (!pasted.includes('\n')) return;
          e.preventDefault();
          add(pasted);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (text.trim()) add(text);
          } else if (e.key === 'Backspace' && !text && chosen.length > 0) {
            onChange(chosen.slice(0, -1).join('\n'));
          }
        }}
        className="flex-1 min-w-24 h-6.5 px-1 bg-transparent border-none focus:outline-none font-label text-[13px] text-on-surface placeholder:text-outline"
      />
    </ChipBox>
  );
}
