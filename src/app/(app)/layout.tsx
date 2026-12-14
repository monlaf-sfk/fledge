import { Logo } from "@/components/logo";
import { LanguageSwitcher } from "@/components/language-switcher";
import { AccountLink, NavLinks } from "@/components/nav-links";
import { AnalyticsProvider } from "@/components/analytics-provider";
import { MatchNotifier } from "@/components/match-notifier";
import { signOut } from "@/app/auth/actions";
import { requireSession } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { role, fullName, avatarUrl, ownCardId, isAdmin, isTest, createdAt, userId } = await requireSession();
  const { d } = await getDictionary();

  return (
    <div className="min-h-screen">
      <AnalyticsProvider user={{ id: userId, role, isTest, createdAt }} />
      <header className="sticky top-0 z-40 border-b border-line bg-paper/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
          <Logo />
          {(ownCardId || isAdmin) && <NavLinks isAdmin={isAdmin} />}
          <div className="flex items-center gap-3">
            <LanguageSwitcher />
            {ownCardId || isAdmin ? (
              <AccountLink fullName={fullName} role={role} avatarUrl={avatarUrl} />
            ) : (
              // Mid-onboarding there is no account page yet; keep a way out.
              <form action={signOut}>
                <button className="rounded-full border border-ink/20 px-4 py-2 text-sm font-medium transition hover:border-ink">
                  {d.common.logOut}
                </button>
              </form>
            )}
          </div>
        </div>
        {(ownCardId || isAdmin) && (
          <div className="border-t border-line md:hidden">
            <NavLinks mobile isAdmin={isAdmin} />
          </div>
        )}
      </header>
      {ownCardId && <MatchNotifier userId={userId} />}
      {children}
    </div>
  );
}
