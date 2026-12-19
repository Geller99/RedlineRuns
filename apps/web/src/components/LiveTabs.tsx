import { useEffect } from "react";
import type { RaceSession } from "../hooks/useRaceSession";
import { useBest } from "../hooks/useBest";
import { usePrivacy } from "../hooks/usePrivacy";
import { useReplay } from "../hooks/useReplay";
import { useProfile } from "../hooks/useProfile";
import { useTabs } from "../hooks/useTabs";
import { BestShare } from "./BestShare";
import { DriverProfile } from "./DriverProfile";
import { DrawerTabs } from "./DrawerTabs";
import { FeedTab } from "./FeedTab";
import { PrivacyTerms } from "./PrivacyTerms";
import { ProfileTab } from "./ProfileTab";
import { RaceTab } from "./RaceTab";
import { RankedEntry } from "./RankedEntry";
import { PrivateEntry } from "./PrivateEntry";
import { useRaceStep } from "../hooks/useRaceStep";
import { RankingsTab } from "./RankingsTab";
import { ReplayBox } from "./ReplayBox";

type LiveTabsProps = {
  readonly session: RaceSession;
  readonly desktop: boolean; // desktop: your card already sits above the tabs, so PROFILE leaves it out
};

// LIVE on, signed in, no room: the tabs and the open tab's contents. The phone drawer and the
// desktop left panel both hold this. Someone's profile, a feed replay (FeedEvent) or your best link (BestShare)
// replaces the tabs until ← takes you back. On desktop the replay uses the phone layout, in the left panel.
export const LiveTabs = ({ session, desktop }: LiveTabsProps) => {
  const tab = useTabs((s) => s.tab);
  const viewing = useProfile((s) => s.viewing !== null);
  const replaying = useReplay((s) => s.status !== null);
  const sharing = useBest((s) => s.sharing !== null);
  const privacy = usePrivacy((s) => s.view === "profile");
  const loadMe = useProfile((s) => s.loadMe);
  const step = useRaceStep((s) => s.step); // RACE was pressed: its entry step stands in for the tabs

  // Fresh card and rivals each time the tabs appear (after a race, they've changed).
  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  if (privacy) return <PrivacyTerms />; // PRIVACY & TERMS from PROFILE, until ← PROFILE
  if (replaying) return <ReplayBox />;
  if (sharing) return <BestShare />;
  if (viewing) return <DriverProfile config={session.config} />;
  if (step === "ranked") return <RankedEntry session={session} />;
  if (step === "private") return <PrivateEntry session={session} />;

  return (
    <>
      <DrawerTabs />
      {tab === "race" && <RaceTab session={session} />}
      {tab === "feed" && <FeedTab config={session.config} />}
      {tab === "profile" && <ProfileTab withCard={!desktop} />}
      {tab === "rankings" && <RankingsTab />}
    </>
  );
};
