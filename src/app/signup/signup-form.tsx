"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { signUp, type AuthState, type Role } from "@/app/auth/actions";
import { Field, FormAlert } from "@/components/auth-shell";
import { anonId } from "@/components/public-track";
import { useI18n } from "@/lib/i18n/client";

export function SignupForm({ initialRole }: { initialRole?: Role }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(signUp, {});
  const { d } = useI18n();
  const roles: { value: Role; title: string; hint: string }[] = [
    { value: "founder", title: d.auth.signup.roles[0].title, hint: d.auth.signup.roles[0].hint },
    { value: "investor", title: d.auth.signup.roles[1].title, hint: d.auth.signup.roles[1].hint },
  ];
  const [role, setRole] = useState<Role | undefined>(state.fields?.role ?? initialRole);
  const [visitorId, setVisitorId] = useState("");
  useEffect(() => setVisitorId(anonId()), []);

  if (state.message) {
    return (
      <div className="space-y-6">
        <FormAlert message={state.message} />
        <Link href="/login" className="inline-flex items-center gap-1.5 font-medium underline decoration-signal decoration-2 underline-offset-4">
          {d.auth.signup.goToLogin}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    );
  }

  // After a failed server action React resets the form DOM, which can silently uncheck
  // the role radio even though the card still looks selected. Always submit the role
  // from React state so a corrected email or password never asks for the role again.
  const submit = (formData: FormData) => {
    formData.set("role", role ?? "");
    action(formData);
  };

  return (
    <form action={submit} className="space-y-5" noValidate>
      <input type="hidden" name="anon_id" value={visitorId} />
      <fieldset>
        <legend className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.auth.signup.roleLegend}</legend>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {roles.map((r) => {
            const active = role === r.value;
            return (
              <label
                key={r.value}
                className={`cursor-pointer rounded-2xl border-2 p-4 transition ${
                  active ? "border-ink bg-ink text-paper" : "border-ink/15 bg-white/60 hover:border-ink/40"
                }`}
              >
                <input
                  type="radio"
                  name="role"
                  value={r.value}
                  checked={active}
                  onChange={() => setRole(r.value)}
                  className="sr-only"
                />
                <span className="flex items-center justify-between">
                  <span className="font-display text-2xl">{r.title}</span>
                  <span className={`h-3 w-3 rounded-full ${active ? "bg-signal" : "border border-ink/30"}`} />
                </span>
                <span className={`mt-1 block text-xs ${active ? "text-paper/70" : "text-ink-soft"}`}>{r.hint}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <Field label={d.common.fullName} name="fullName" autoComplete="name" required defaultValue={state.fields?.fullName} placeholder={d.auth.signup.fullNamePlaceholder} />
      <Field label={d.common.email} name="email" type="email" autoComplete="email" required defaultValue={state.fields?.email} placeholder="you@startup.kz" />
      <Field label={d.common.password} name="password" type="password" autoComplete="new-password" required minLength={8} placeholder={d.auth.signup.passwordPlaceholder} />

      <FormAlert error={state.error} />

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-2xl bg-signal px-6 py-4 text-lg font-medium text-white transition hover:bg-ink disabled:opacity-60"
      >
        {pending ? d.auth.signup.creating : role === "investor" ? d.auth.signup.submitInvestor : role === "founder" ? d.auth.signup.submitFounder : d.auth.signup.submitGeneric}
      </button>

      <p className="text-center text-sm text-ink-soft">
        {d.auth.signup.already}{" "}
        <Link href="/login" className="font-medium text-ink underline decoration-signal decoration-2 underline-offset-4">
          {d.auth.signup.submitLogin}
        </Link>
      </p>
    </form>
  );
}
