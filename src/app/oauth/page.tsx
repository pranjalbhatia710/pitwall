import { OAuthResume } from "@/components/client";

/** PLAID_REDIRECT_URI points here (https://<your-app>/oauth). Only needed for bank logins on phones. */
export default function OAuthPage() {
  return (
    <div className="card mx-auto max-w-md p-6">
      <OAuthResume />
    </div>
  );
}
