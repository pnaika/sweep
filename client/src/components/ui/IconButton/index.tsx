import type { ReactNode } from 'react';

interface IconButtonProps {
  onClick: () => void;
  title: string;
  children: ReactNode;
  className?: string;
}

export function IconButton({ onClick, title, children, className = '' }: IconButtonProps) {
  return (
    <button
      type="button"
      className={`icon-btn${className ? ` ${className}` : ''}`}
      onClick={onClick}
      title={title}
      aria-label={title}
    >
      {children}
    </button>
  );
}
