import { Link, useRouterState } from "@tanstack/react-router";
import {
  ChartColumn,
  Cpu,
  Images,
  LayoutDashboard,
  ScanSearch,
  ShieldCheck,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useVisionForge } from "@/lib/visionforge/store";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/generate", label: "Generate", icon: ScanSearch },
  { to: "/dataset", label: "Dataset", icon: Images },
  { to: "/validation", label: "Validate", icon: ShieldCheck },
  { to: "/evaluate", label: "Evaluate", icon: Cpu },
  { to: "/analytics", label: "Analytics", icon: ChartColumn },
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    void Promise.resolve(useVisionForge.persist.rehydrate()).then(() => {
      useVisionForge.setState({ hydrated: true });
    });
  }, []);

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="sticky top-0 z-20 border-b border-line bg-bg">
        <div className="flex h-16 w-full items-center gap-3 px-4">
          <span className="grid size-9 place-items-center rounded-md bg-brass font-mono text-xs font-medium text-brass-ink">
            VF
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium tracking-wide">VisionForge</p>
            <p className="truncate text-xs text-muted">Generate. Question. Validate. Evaluate.</p>
          </div>
        </div>
      </header>
      <div className="flex w-full">
        <aside className="sticky top-16 hidden h-[calc(100vh-4rem)] w-52 shrink-0 border-r border-line py-4 md:block">
          <nav className="flex flex-col gap-1 px-3">
            {NAV.map((item) => (
              <NavLink key={item.to} {...item} pathname={pathname} />
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1 px-4 py-6 pb-28 md:px-8 md:pb-12">{children}</main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex gap-1 overflow-x-auto border-t border-line bg-bg px-2 py-2 md:hidden">
        {NAV.map((item) => (
          <NavLink key={item.to} {...item} pathname={pathname} compact />
        ))}
      </nav>
    </div>
  );
}

function NavLink({
  to,
  label,
  icon: Icon,
  pathname,
  compact,
}: {
  to: (typeof NAV)[number]["to"];
  label: string;
  icon: (typeof NAV)[number]["icon"];
  pathname: string;
  compact?: boolean;
}) {
  const active = to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
  return (
    <Link
      to={to}
      className={cn(
        "flex items-center gap-2 rounded-md text-sm text-muted",
        compact ? "h-11 shrink-0 px-3" : "h-11 px-3",
        active && "bg-surface-2 text-fg",
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      {label}
    </Link>
  );
}

export function PageHeader({
  kicker,
  title,
  lede,
  actions,
}: {
  kicker: string;
  title: string;
  lede?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        <p className="font-mono text-xs tracking-widest text-brass uppercase">{kicker}</p>
        <h1 className="mt-1 text-2xl font-medium text-fg sm:text-3xl">{title}</h1>
        {lede ? <p className="mt-2 text-sm leading-6 text-muted">{lede}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-lg border border-line bg-surface p-4", className)}>{children}</section>;
}
