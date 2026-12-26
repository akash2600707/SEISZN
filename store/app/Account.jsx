import React, { useEffect, useState } from "react";
import { AuthClient } from "@supabase/auth-js";
import {
  LockKeyhole,
  ArrowRight,
  Eye,
  EyeOff,
  UserRound,
  LogOut,
} from "lucide-react";
import { configureAuth, connectAuth } from "../lib/live";
export const auth = new AuthClient(configureAuth());
connectAuth(auth);
export function useLogin() {
  const [who, set] = useState(undefined),
    [recover, reset] = useState(false);
  useEffect(() => {
    const {
      data: { subscription },
    } = auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") reset(true);
      if (event === "SIGNED_OUT") reset(false);
      set(session?.user || null);
    });
    return () => subscription.unsubscribe();
  }, []);
  return { who, recover, reset };
}
export async function logout() {
  const { error } = await auth.signOut({ scope: "local" });
  if (error) throw error;
}
export function Login({
  admin = false,
  recover = false,
  finish = () => {},
  who,
}) {
  const [mode, M] = useState("login"),
    [email, E] = useState(""),
    [visible, V] = useState(false),
    [busy, B] = useState(false),
    [note, N] = useState(""),
    [error, X] = useState("");
  const page = recover ? "update" : mode;
  const title = {
    login: admin ? "Admin sign in" : "Welcome back",
    join: admin ? "Set up admin access" : "Create an account",
    forgot: "Reset your password",
    update: "New password",
    resend: "Verify your email",
  }[page];
  const action = {
    login: "Sign in",
    join: admin ? "Verify admin email" : "Create account",
    forgot: "Send reset link",
    update: "Save new password",
    resend: "Send verification link",
  }[page];
  const go = (m) => {
    M(m);
    V(false);
    N("");
    X("");
  };
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const password = new FormData(e.currentTarget).get("password"),
      address = email.trim();
    const redirect = location.origin + (admin ? "/admin/" : "/account/");
    B(true);
    X("");
    N("");
    try {
      let response;
      if (page === "login")
        response = await auth.signInWithPassword({ email: address, password });
      if (page === "join")
        response = await auth.signUp({
          email: address,
          password,
          options: { emailRedirectTo: redirect },
        });
      if (page === "forgot")
        response = await auth.resetPasswordForEmail(address, {
          redirectTo: redirect,
        });
      if (page === "update") response = await auth.updateUser({ password });
      if (page === "resend")
        response = await auth.resend({
          type: "signup",
          email: address,
          options: { emailRedirectTo: redirect },
        });
      if (response.error) throw response.error;
      if (page === "update") {
        finish();
        go("login");
        return;
      }
      if (
        page === "resend" ||
        page === "forgot" ||
        (page === "join" && !response.data.session)
      ) {
        go("login");
        N(
          page === "forgot"
            ? "If you have an account, check your inbox for a reset link. Open it in this browser."
            : "Check your inbox and spam folder. Open the verification link in this browser, then sign in.",
        );
      }
    } catch (e) {
      X(
        e.code === "invalid_credentials"
          ? "Check your email and password and try again."
          : e.code === "email_not_confirmed"
            ? "Verify your email before signing in."
            : /rate.limit/i.test(e.message)
              ? "Too many requests. Please wait a few minutes and try again."
              : e.message || "Unable to sign in. Please try again.",
      );
    } finally {
      B(false);
    }
  }
  if (who && !recover)
    return (
      <div className="identity">
        <UserRound />
        <h3>My account</h3>
        <p>{who.email}</p>
        <button
          className="under"
          onClick={() =>
            logout().catch(() => X("Could not sign out. Try again."))
          }
        >
          <LogOut size={16} />
          Sign out
        </button>
        <button
          className="under"
          onClick={async () => {
            if (!confirm("Sign out of all devices?")) return;
            const r = await auth.signOut({ scope: "global" });
            if (r.error) X("Sign-out failed. Please try again.");
          }}
        >
          Sign out everywhere
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    );
  return (
    <div className="loginbox">
      <div className="micro">
        <LockKeyhole size={15} />
        {admin ? "Store management" : "SEISZN account"}
      </div>
      <h3>{title}</h3>
      <p>
        {page === "update"
          ? "Choose a new password with at least 10 characters."
          : page === "forgot" || page === "resend"
            ? "Enter the email you use for your account."
            : admin
              ? "Only the verified store administrator can view and manage orders."
              : "Track orders, resume payments and see purchases made while signed in."}
      </p>
      <form key={page} onSubmit={submit}>
        {page !== "update" && (
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => E(e.target.value)}
              required
              placeholder="you@example.com"
            />
          </label>
        )}
        {page !== "forgot" && page !== "resend" && (
          <label>
            Password
            <span className="reveal">
              <input
                type={visible ? "text" : "password"}
                name="password"
                required
                minLength={page === "login" ? 1 : 10}
                maxLength={72}
                autoComplete={
                  page === "login" ? "current-password" : "new-password"
                }
                placeholder={
                  page === "login" ? "Enter password" : "At least 10 characters"
                }
              />
              <button
                aria-label={visible ? "Hide password" : "Show password"}
                type="button"
                onClick={() => V(!visible)}
              >
                {visible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>
        )}
        {page === "login" && (
          <button
            type="button"
            className="under"
            disabled={busy}
            onClick={() => go("forgot")}
          >
            Forgot password?
          </button>
        )}
        {note && (
          <p className="info" role="status">
            {note}
          </p>
        )}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <button className="solid" disabled={busy}>
          {busy ? "Please wait…" : action}
          <ArrowRight size={16} />
        </button>
      </form>
      {!recover && (
        <div className="alternates">
          {page === "login" ? (
            <>
              {!admin && (
                <button
                  disabled={busy}
                  className="under"
                  onClick={() => go("join")}
                >
                  Create account
                </button>
              )}
              <button
                className="under"
                disabled={busy}
                onClick={() => go("resend")}
              >
                Resend verification
              </button>
            </>
          ) : (
            <button
              className="under"
              onClick={() => go("login")}
              disabled={busy}
            >
              Back to sign in
            </button>
          )}
        </div>
      )}
    </div>
  );
}
