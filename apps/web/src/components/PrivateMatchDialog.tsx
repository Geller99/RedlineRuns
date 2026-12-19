import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { liveErrorText, mmss, picksLine, termsLine } from "../game/liveText";
import type { RaceConfig } from "../game/races";
import { serverNow } from "../live/clock";
import { copyRoomLink, linkFor, shareRoom } from "../live/share";
import { useLiveMode } from "../hooks/useLiveMode";
import { useLiveRoom } from "../hooks/useLiveRoom";
import { useRaceStep } from "../hooks/useRaceStep";
import { usePhoneLayout } from "../hooks/usePhoneLayout";
import { useTicker } from "../hooks/useTicker";
import { CodeDigits } from "./CodeDigits";
import { StageModal } from "./StageModal";

const SLOW_MS = 10_000; // "Opening your room…" this long: say so, and offer to try again

type PrivateMatchDialogProps = {
  readonly config: RaceConfig; // the creator's picks: distance, difficulty, car (the entry is PRIVATE's slider)
};

// The Private Match dialog, over the track: CREATE or JOIN, then your room's code, link and QR.
// It closes by itself once a friend joins: the lobby lives in the panel from there.
export const PrivateMatchDialog = ({ config }: PrivateMatchDialogProps) => {
  const step = useLiveMode((s) => s.dialog);
  const joinCode = useLiveMode((s) => s.joinCode);
  const openDialog = useLiveMode((s) => s.openDialog);
  const closeDialog = useLiveMode((s) => s.closeDialog);
  const room = useLiveRoom((s) => s.room);
  const clock = useLiveRoom((s) => s.clock);
  const status = useLiveRoom((s) => s.status);
  const error = useLiveRoom((s) => s.error);
  const create = useLiveRoom((s) => s.create);
  const joinByCode = useLiveRoom((s) => s.joinByCode);
  const leave = useLiveRoom((s) => s.leave);
  const phone = usePhoneLayout();
  const stake = useRaceStep((s) => s.privateStake); // the entry picked on PRIVATE's slider
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [slow, setSlow] = useState(false); // the room is taking too long to open
  useTicker(step === "room" && room?.phase === "waiting", 500); // the room's closing countdown

  // Opening a room that never arrives: after 10 s, stop waiting silently.
  useEffect(() => {
    setSlow(false);
    if (step !== "room" || room) return;
    const id = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(id);
  }, [step, room]);

  // A /j/CODE link fills the code in.
  useEffect(() => setCode(joinCode), [joinCode]);

  // Joined someone's room, or a friend joined yours: the panel's lobby takes over.
  useEffect(() => {
    if (step && room && room.phase !== "waiting") closeDialog();
  }, [step, room, closeDialog]);

  const busy = status === "connecting";
  const roomCode = room?.code ?? "";

  const onCreate = async () => {
    setSlow(false);
    await create({ finishM: config.distanceM, difficulty: config.difficulty, stake, carId: config.carId });
    if (useLiveRoom.getState().status !== "ended") openDialog("room"); // failed: stay here so the error shows
  };

  const onJoin = () => void joinByCode(code, config.carId);

  // Closing while you're the only one in your room cancels it (nothing at stake yet).
  const onClose = useCallback(() => {
    if (useLiveRoom.getState().room?.phase === "waiting") leave();
    closeDialog();
  }, [leave, closeDialog]);

  // The room didn't open: turned away (status "ended") or nothing heard for 10 s.
  const failed = status === "ended" || slow;

  // BACK from a room that never opened: drop the attempt, return to CREATE / JOIN.
  const back = () => {
    if (status !== "ended") leave();
    openDialog("choose");
  };

  const copy = async () => setCopied((await copyRoomLink(roomCode)) === "copied");

  const close = <button type="button" className="sd-close" aria-label="Close" onClick={onClose}>×</button>;

  return (
    <StageModal open={step !== null} label="Private match" wide={step === "room"} onClose={onClose}>
      {step === "choose" && (
        <>
          <div className="sd-head"><span>PRIVATE MATCH</span>{close}</div>
          <button type="button" className="sd-choice sd-primary" disabled={busy} onClick={() => void onCreate()}>
            <b>CREATE ROOM</b>
            <small>Uses your picks: {picksLine(config.distanceM, config.difficulty, stake)}</small>
          </button>
          <button type="button" className="sd-choice" onClick={() => openDialog("join")}>
            <b>JOIN ROOM</b>
            <small>Enter the code your friend sent</small>
          </button>
        </>
      )}

      {step === "join" && (
        <>
          {/* phone: a title (the sheet has no room for BACK); desktop: BACK to the choice */}
          <div className="sd-head">
            {phone ? <span>JOIN A ROOM</span> : <button type="button" className="sd-back" onClick={() => openDialog("choose")}>← BACK</button>}
            {close}
          </div>
          <span className="sd-label">ENTER ROOM CODE</span>
          <CodeDigits value={joinCode} onChange={setCode} />
          <button type="button" className="sd-primary" disabled={!/^\d{5}$/.test(code) || busy} onClick={onJoin}>
            {busy ? "JOINING…" : "JOIN"}
          </button>
          <p className="sd-hint">Got a link instead? Just open it.</p>
        </>
      )}

      {step === "room" && (
        <>
          <div className="sd-head"><span>YOUR ROOM</span>{close}</div>
          {!room && !failed && <p className="sd-waiting"><i />Opening your room…</p>}
          {/* it didn't open: say why (or that the server isn't answering), and offer another go */}
          {!room && failed && (
            <>
              <p className="sd-error">{status === "ended" ? liveErrorText(error ?? "network") : "The server isn't answering. Check your connection."}</p>
              <div className="sd-actions">
                <button type="button" onClick={back}>BACK</button>
                <button type="button" className="sd-primary" disabled={busy && !slow} onClick={() => void onCreate()}>TRY AGAIN</button>
              </div>
            </>
          )}
          {room && (
            <>
              <div className="sd-invite">
                <div className="sd-digits">{roomCode.split("").map((d, i) => <span key={i} className="sd-digit">{d}</span>)}</div>
                <div className="sd-link">
                  <span title={linkFor(roomCode)}>{linkFor(roomCode).replace(/^https?:\/\//, "")}</span>
                  <button type="button" onClick={() => void copy()}>{copied ? "COPIED ✓" : "COPY"}</button>
                </div>
                <button type="button" className="sd-primary sd-share" onClick={() => void shareRoom(roomCode)}>SHARE</button>
                <div className="sd-qr">
                  <QRCodeSVG value={linkFor(roomCode)} size={128} bgColor="#f4f7ff" fgColor="#101722" marginSize={2} />
                  <small>Scan to join</small>
                </div>
                <button type="button" className="sd-copy" onClick={() => void copy()}>{copied ? "COPIED ✓" : "COPY LINK"}</button>
              </div>
              <p className="sd-rules">{termsLine(room.settings)}</p>
              <p className="sd-waiting">
                <i />Waiting for a friend…
                {room.expiresAt !== null && <b>closes in {mmss(room.expiresAt - serverNow(clock))}</b>}
              </p>
            </>
          )}
        </>
      )}

      {error && step !== "room" && <p className="sd-error">{liveErrorText(error)}</p>}
    </StageModal>
  );
};