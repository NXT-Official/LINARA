import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import { Toaster as Sonner } from "sonner";

/** No rich colours: sonner's stock red and blue failed AA contrast (audit HEAD-01). */
type ToasterProps = Omit<React.ComponentProps<typeof Sonner>, "richColors">;

/**
 * Presko Haven toasts: the dark bubble of the help tooltips (foreground fill,
 * white words, 12px radius). Success and error are told apart by their icon
 * (a tick, an exclamation) and by the message itself, never by colour alone.
 * Sonner's injected CSS outranks the app's classes, so rich colours stay off
 * and the app's font is set inline, over sonner's system font stack.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      icons={{
        success: <CheckCircle2 className="h-4 w-4" aria-hidden />,
        error: <AlertCircle className="h-4 w-4" aria-hidden />,
        warning: <TriangleAlert className="h-4 w-4" aria-hidden />,
        info: <Info className="h-4 w-4" aria-hidden />,
      }}
      style={
        {
          "--normal-bg": "var(--foreground)",
          "--normal-text": "#ffffff",
          "--normal-border": "var(--foreground)",
          "--border-radius": "12px",
          // The close button's cross, outline and hover come from sonner's
          // greys: on the dark bubble the cross was near-black and invisible.
          "--gray12": "#ffffff",
          "--gray4": "rgb(255 255 255 / 0.25)",
          "--gray2": "#2f3d32",
          "--gray5": "rgb(255 255 255 / 0.4)",
          fontFamily: "var(--app-font-sans)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-[12px] group-[.toaster]:border-0 group-[.toaster]:bg-foreground group-[.toaster]:px-3 group-[.toaster]:py-2.5 group-[.toaster]:text-body group-[.toaster]:text-white group-[.toaster]:shadow-lift",
          title: "group-[.toast]:font-semibold",
          description: "group-[.toast]:text-small group-[.toast]:text-white/75",
          icon: "group-[.toast]:text-apricot",
          actionButton:
            "group-[.toast]:min-h-9 group-[.toast]:rounded-button group-[.toast]:bg-apricot group-[.toast]:text-apricot-ink",
          cancelButton:
            "group-[.toast]:min-h-9 group-[.toast]:rounded-button group-[.toast]:bg-white/10 group-[.toast]:text-white",
        },
      }}
      {...props}
      richColors={false}
    />
  );
};

export { Toaster };
