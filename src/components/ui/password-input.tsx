import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "./input";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type PasswordInputProps = Omit<ComponentProps<typeof Input>, "type">;

/** Password field with a show/hide (eye) toggle. Defaults to hidden. */
export function PasswordInput({ className, ...props }: PasswordInputProps) {
  const t = useT();
  const [show, setShow] = useState(false);
  return (
    <span className="relative block w-full">
      <Input type={show ? "text" : "password"} className={cn("pe-10", className)} {...props} />
      <button
        type="button"
        aria-label={show ? t("Hide password") : t("Show password")}
        title={show ? t("Hide password") : t("Show password")}
        onClick={() => setShow((v) => !v)}
        className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </span>
  );
}
