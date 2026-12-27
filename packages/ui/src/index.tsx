import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  LabelHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

type ClassProps = { className?: string };

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export function Bar({ className, children, ...rest }: HTMLAttributes<HTMLDivElement> & ClassProps) {
  return (
    <div className={cx("ui-bar", className)} {...rest}>
      {children}
    </div>
  );
}

export function Status({ className, children, ...rest }: HTMLAttributes<HTMLDivElement> & ClassProps) {
  return (
    <div className={cx("ui-status", className)} {...rest}>
      {children}
    </div>
  );
}

export function Toolbar({ className, children, ...rest }: HTMLAttributes<HTMLDivElement> & ClassProps) {
  return (
    <div className={cx("ui-toolbar", className)} role="toolbar" {...rest}>
      {children}
    </div>
  );
}

export function Button({
  className,
  variant = "default",
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & ClassProps & { variant?: "default" | "primary" | "quiet" | "destructive" }) {
  return (
    <button
      type={type}
      className={cx(
        "ui-control",
        variant === "primary" && "ui-control-primary",
        variant === "quiet" && "ui-control-quiet",
        variant === "destructive" && "ui-control-destructive",
        className,
      )}
      {...rest}
    />
  );
}

export function Row({
  className,
  selected,
  current,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & ClassProps & { selected?: boolean; current?: boolean }) {
  return (
    <button
      type="button"
      className={cx("ui-row", className)}
      aria-pressed={selected || undefined}
      aria-current={current ? "true" : undefined}
      data-nav=""
      {...rest}
    >
      {children}
    </button>
  );
}

export function List({ className, children, ...rest }: HTMLAttributes<HTMLDivElement> & ClassProps) {
  return (
    <div className={cx("ui-list", className)} {...rest}>
      {children}
    </div>
  );
}

export function Field({
  className,
  children,
  htmlFor,
  ...rest
}: LabelHTMLAttributes<HTMLLabelElement> & ClassProps) {
  return (
    <label htmlFor={htmlFor} className={cx("ui-field-label", className)} {...rest}>
      {children}
    </label>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement> & ClassProps) {
  return <input className={cx("ui-field", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & ClassProps) {
  return <textarea className={cx("ui-field", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & ClassProps) {
  return (
    <select className={cx("ui-field", className)} {...rest}>
      {children}
    </select>
  );
}

export function Message({ className, children, ...rest }: HTMLAttributes<HTMLParagraphElement> & ClassProps) {
  return (
    <p className={cx("ui-message", className)} role="status" {...rest}>
      {children}
    </p>
  );
}

export function Empty({ className, children, ...rest }: HTMLAttributes<HTMLDivElement> & ClassProps) {
  return (
    <div className={cx("ui-empty", className)} role="status" {...rest}>
      {children}
    </div>
  );
}

export function Busy({ className, children = "loading…", ...rest }: HTMLAttributes<HTMLDivElement> & ClassProps) {
  return (
    <div className={cx("ui-busy", className)} role="status" aria-live="polite" aria-busy="true" {...rest}>
      {children}
    </div>
  );
}

export function ErrorMessage({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLParagraphElement> & ClassProps & { children: ReactNode }) {
  return (
    <p className={cx("ui-message ui-error", className)} role="alert" {...rest}>
      {children}
    </p>
  );
}

export function Selection({ className, children, ...rest }: HTMLAttributes<HTMLDivElement> & ClassProps) {
  return (
    <div className={cx("ui-selection", className)} {...rest}>
      {children}
    </div>
  );
}
