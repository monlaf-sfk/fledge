import { createHash } from "node:crypto";
import {
  createClient,
  type SupabaseClient,
  type WebSocketLikeConstructor,
} from "@supabase/supabase-js";
import WebSocket from "ws";

export type Role = "founder" | "investor";

export type AccountSession = {
  email: string;
  userId: string;
  role: Role;
  client: SupabaseClient;
};

export function anonClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    // supabase-js builds a Realtime client eagerly, and on Node <22 that throws
    // because there is no global WebSocket. We never open a socket; supplying the
    // constructor is only here to satisfy initialization on Node 20.
    realtime: { transport: WebSocket as unknown as WebSocketLikeConstructor },
  });
}

// Deterministic so a later run can log in to an account created earlier without
// storing per-account credentials anywhere.
export function derivePassword(secret: string, email: string): string {
  return `${createHash("sha256").update(`${secret}:${email}`).digest("base64url").slice(0, 28)}aA1!`;
}

async function login(
  url: string,
  key: string,
  email: string,
  password: string,
  role: Role,
): Promise<AccountSession> {
  const client = anonClient(url, key);
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (error || !data.user)
    throw new Error(
      `login failed for ${email}: ${error?.message ?? "no user"}`,
    );
  return { email, userId: data.user.id, role, client };
}

// Log in to an account created by an earlier run. Peer matching needs the other
// founder's own session, because RLS only lets an actor write its own swipe.
export async function loginAccount(
  url: string,
  key: string,
  secret: string,
  email: string,
  role: Role,
): Promise<AccountSession> {
  return login(url, key, email, derivePassword(secret, email), role);
}

export async function signUpOrLogin(
  url: string,
  key: string,
  secret: string,
  email: string,
  fullName: string,
  role: Role,
): Promise<AccountSession> {
  const password = derivePassword(secret, email);
  const client = anonClient(url, key);
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName, role } },
  });

  if (error) {
    if (
      error.code === "user_already_exists" ||
      /already|registered|exists/i.test(error.message)
    ) {
      return login(url, key, email, password, role);
    }
    throw new Error(`signup failed for ${email}: ${error.message}`);
  }

  // With email confirmation on, an existing address returns an obfuscated user with
  // no identities (anti-enumeration) instead of an error. Sign in instead.
  if (data.user?.identities && data.user.identities.length === 0) {
    return login(url, key, email, password, role);
  }

  // With email confirmation on, signUp returns no session and we must log in.
  if (!data.session || !data.user)
    return login(url, key, email, password, role);

  return { email, userId: data.user.id, role, client };
}
