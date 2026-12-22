import { useEffect } from "react";
import { garageCar } from "@redline/shared";
import type { Bank } from "../game/bank/bank";
import { useAccount } from "../hooks/useAccount";
import { useLiveGarage } from "../hooks/useLiveGarage";
import { useLiveMode } from "../hooks/useLiveMode";
import { useLiveRoom } from "../hooks/useLiveRoom";
import type { RaceSession } from "../hooks/useRaceSession";
import { DailyCard } from "./DailyCard";
import { Garage, type LivePit } from "./Garage";
import { RaceReport } from "./RaceReport";

type RightPanelProps = {
  readonly session: RaceSession;
  readonly bank: Bank;
};

// Desktop right column: garage, race report, daily challenge.
// The garage shows the car you're about to race, priced in the credits you'd pay with:
// · in a live room: your room car (its condition is the server's); a tap fixes it through the pit lane
// · LIVE on, no room: your live car from the garage on the server; a tap fixes it from your live wallet
// · offline: your offline car; a tap opens the repair quote
export const RightPanel = ({ session, bank }: RightPanelProps) => {
  const room = useLiveRoom((s) => s.room);
  const send = useLiveRoom((s) => s.send);
  const liveOn = useLiveMode((s) => s.live);
  const signedIn = useAccount((s) => s.status === "signedIn");
  const garage = useLiveGarage((s) => s.report);
  const garageBusy = useLiveGarage((s) => s.busy);
  const roomCar = room?.players[room.you];
  const carId = session.config.carId;
  const liveGarage = liveOn && signedIn && !roomCar; // LIVE on, between rooms

  // Read the live garage whenever it's the one showing: LIVE switched on, a room left, another car picked.
  useEffect(() => {
    if (liveGarage) void useLiveGarage.getState().load();
  }, [liveGarage, carId]);

  const garageCondition = liveGarage && garage ? garageCar(garage, carId) : null;

  const livePit: LivePit | undefined = roomCar && room
    ? { credits: room.credits, onFix: (service) => send({ type: "repair", service }) }
    : garageCondition && garage
      ? { credits: garage.balance, onFix: (service) => void useLiveGarage.getState().fix(carId, service) }
      : undefined;

  return (
    <aside className="panel">
      <Garage
        bank={bank}
        carId={roomCar?.carId ?? carId}
        condition={roomCar?.condition ?? garageCondition ?? session.condition}
        lastWear={roomCar || garageCondition ? null : session.lastWear}
        heat={roomCar || garageCondition ? null : session.heat}
        busy={roomCar ? room?.phase === "racing" : session.phase === "racing" || garageBusy}
        livePit={livePit}
      />
      <RaceReport
        report={session.report}
        bestS={session.bestS}
        newBest={session.newBest}
        distanceM={session.config.distanceM}
      />
      <DailyCard
        matchup={session.todaysDaily}
        done={session.dailyDone}
        active={session.daily !== null}
        disabled={!session.canEnterDaily}
        onEnter={session.enterDaily}
      />
    </aside>
  );
};
