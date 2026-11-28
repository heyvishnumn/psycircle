"use client";
import { useState } from "react";
import { VAPID_PUBLIC_KEY } from "@/lib/push";

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

/** Admin-only: makes the push key pair right here in the browser, so the private key is never sent anywhere. */
export function PushSetup() {
  const [keys, setKeys] = useState<{ pub: string; priv: string } | null>(null);
  const [copied, setCopied] = useState("");
  if (VAPID_PUBLIC_KEY) return <div className="card"><div className="font-bold">Push notifications</div><p className="muted mt-1">Set up and working. ✓</p></div>;
  const make = async () => {
    const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
    const pub = new Uint8Array([4, ...fromB64url(jwk.x!), ...fromB64url(jwk.y!)]);
    setKeys({ pub: b64url(pub), priv: jwk.d! });
  };
  const copy = (label: string, v: string) => navigator.clipboard.writeText(v).then(() => setCopied(label));
  return (
    <div className="card space-y-3">
      <div className="font-bold">Set up push notifications</div>
      <p className="muted">Create the two keys here, add them in Vercel, then redeploy. The keys are made on this device and are not sent anywhere.</p>
      {!keys ? <button className="btn-primary" onClick={make}>Create keys</button> : (
        <div className="space-y-3 text-sm">
          {[["NEXT_PUBLIC_VAPID_PUBLIC_KEY", keys.pub], ["VAPID_PRIVATE_KEY", keys.priv]].map(([name, v]) => (
            <div key={name} className="rounded-2xl bg-cream p-3">
              <div className="text-xs font-bold text-ink/60">Key name</div>
              <div className="flex items-center gap-2"><code className="flex-1 break-all font-semibold">{name}</code><button className="btn-ghost !py-1 text-xs" onClick={() => copy(name + " name", name)}>{copied === name + " name" ? "Copied" : "Copy"}</button></div>
              <div className="mt-2 text-xs font-bold text-ink/60">Value</div>
              <div className="flex items-center gap-2"><code className="flex-1 break-all text-xs">{v}</code><button className="btn-ghost !py-1 text-xs" onClick={() => copy(name, v)}>{copied === name ? "Copied" : "Copy"}</button></div>
            </div>
          ))}
          <p className="text-xs text-ink/55">Keep this page open until both are saved in Vercel. If you leave, just create new keys.</p>
        </div>
      )}
    </div>
  );
}
