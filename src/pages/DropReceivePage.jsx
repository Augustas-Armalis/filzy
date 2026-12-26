import { useNavigate, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { Unlink } from "lucide-react";
import { DropReceiveCard, Notice, PasswordGate, TransferLoading } from "@/components/TransferUI";
import { CtaButton, GlassCard, Phases } from "@/components/ui";
import { getDropShare, unlockDropShare } from "@/lib/drops";
import { useSeo } from "@/lib/seo";

export default function DropReceivePage() {
  const { transferId = "" } = useParams();
  const navigate = useNavigate();
  const valid = /^[A-Za-z0-9_-]+$/.test(transferId);
  const [share, setShare] = useState(null);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [accessToken, setAccessToken] = useState(() => sessionStorage.getItem(`filzy-drop-access:${transferId}`) || "");
  useSeo({
    title: "Download shared files | Filzy",
    description: "Open files shared through Filzy.",
    path: valid ? `/d/${transferId}` : "/d",
    robots: "noindex, nofollow",
  });

  useEffect(() => {
    if (!valid) { setError("This link is not complete. Check that you copied all of it."); return undefined; }
    let alive = true;
    getDropShare(transferId, accessToken).then((value) => { if (alive) setShare({ ...value, id: transferId }); }).catch((cause) => { if (alive) setError(cause?.message || "This transfer is unavailable."); });
    return () => { alive = false; };
  }, [transferId, valid, accessToken]);

  const unlock = async () => {
    try {
      const next = await unlockDropShare(transferId, password);
      sessionStorage.setItem(`filzy-drop-access:${transferId}`, next.accessToken);
      setAccessToken(next.accessToken);
      setShare({ ...next, id: transferId });
      setPassword("");
      setError("");
    } catch (cause) { setError(cause?.message || "Incorrect password."); }
  };

  return (
    <div className="flex min-h-[100svh] items-center justify-center page-pad [&>*]:pointer-events-auto lg:justify-start lg:p-0 lg:pl-32">
      <GlassCard width="max-w-[280px]">
        <Phases id={share?.locked ? "locked" : share ? "files" : error ? "error" : "loading"}>
          {share?.locked ? (
            <PasswordGate title="Enter it to open these files." cta="Open files" password={password} setPassword={setPassword} error={error} onUnlock={unlock} />
          ) : share ? <DropReceiveCard share={share} accessToken={accessToken} /> : error ? (
            <>
              <Notice Icon={Unlink}>{error}</Notice>
              <CtaButton label="Send something" onClick={() => navigate("/")} />
            </>
          ) : <TransferLoading />}
        </Phases>
      </GlassCard>
    </div>
  );
}
