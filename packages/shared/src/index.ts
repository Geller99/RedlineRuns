export type { BodyStyle, BoostSound, CarProfile, Drivetrain, Tier, Transmission, TransmissionKind } from "./cars/types";
export { boostSoundOf } from "./cars/boostSound";
export { activeRoster } from "./cars/active";
export { CAR_HP, carHp } from "./cars/specs";
export { roster } from "./cars/roster";
export { canDrive, canDriveId, higherRank, unlockRankOf } from "./cars/unlocks";
export { createRng } from "./sim/rng";
export { COUNTDOWN_SECONDS, isValidLog, type InputLog, type InputType, type RaceInput } from "./sim/inputs";
export { DIFFICULTIES, isPlayerDifficulty, type Difficulty, type DifficultyLevel } from "./sim/difficulty";
export { buildGearing, type Gearing } from "./sim/gearing";
export type { CarState, LaunchQuality, LaunchResult, ShiftQuality, ShiftRecord } from "./sim/carState";
export { NOS_DURATION_S, OVERHEAT_HEAT, launchRpmAt, type Driver } from "./sim/actions";
export { createAiDriver } from "./sim/ai";
export { FRESH_CONDITION, createHumanDriver, launchWindow, type Condition, type LaunchWindow } from "./sim/drivers";
export { MAX_RACE_S, addInput, advanceRace, isRaceOver, raceResult, raceTimeS, simulateRace, startRace, type RaceResult, type RaceRun, type RaceSetup, type Racer, type RacerResult } from "./sim/race";
export {
  FIX_BOTH_DISCOUNT,
  bothPrice,
  repairAll,
  applyWear,
  canRace,
  conditionOf,
  quotes,
  raceWear,
  repair,
  type Garage,
  type Part,
  type Quote,
  type Repaired,
  type Service,
  type Wear,
} from "./economy/garage";
export {
  DAILY_DIFFICULTY,
  DAILY_DISTANCE_M,
  dailyAccuracy,
  dailyMatchup,
  dailyReward,
  dayKey,
  type DailyMatchup,
} from "./economy/daily";
export {
  ENTRY_FEES,
  REFUND_CREDITS,
  STARTING_CREDITS,
  enterSeries,
  isSeriesOver,
  recordRace,
  refundIfBroke,
  wonSeries,
  type Entered,
  type Format,
  type Recorded,
  type Series,
  type SeriesFormat,
} from "./economy/series";
// New: form-based odds (what a series pays you) and lifetime win-rate stats.
export {
  FORM_WINDOW,
  MAX_PAYOUT_RATES,
  MIN_PAYOUT_RATE,
  formRate,
  offerFor,
  raceWinChance,
  recordForm,
  type Form,
  type FormResult,
} from "./economy/form";
export { recordStats, type DifficultyStats, type Stats } from "./economy/stats";

export {
  parseClientMessage,
  type ClientMessage,
  type CloseReason,
  type ErrorCode,
  type LiveResult,
  type PlayerView,
  type RacerSetup,
  type RankChange,
  type RoomPhase,
  type RoomSettings,
  type RoomNotice,
  type RoomView,
  type ServerMessage,
} from "./live/protocol";

export { HOUSE_TAX, LIVE_REFILL_CREDITS, LIVE_START_CREDITS, crewLossRefund, leavePenaltyFor, potFor, refillIfBroke, type LedgerReason } from "./live/money";
export {
  LOBBY_MS,
  START_LEAD_MS,
  WAITING_MS,
  createRoom,
  nextAlarm,
  stepRoom,
  type Change,
  type CrewSeat,
  type Joining,
  type LivePlayer,
  type LiveRace,
  type Outgoing,
  type RaceEntry,
  type RaceOutcome,
  type RaceRecord,
  type Room,
  type RoomEvent,
  type Step,
  QUIT_MS,
} from "./live/room";

export { LIVE_DISTANCES_M, MAX_PRIVATE_STAKE, PRIVATE_STAKE_STEP, isPrivateStake, parseCreateRoom, type CreateRoomRequest, type RoomInfo } from "./live/settings";
export { DEFAULT_LAG_S, LAG_SAMPLES, LATE_TAP_S, acceptTap, addLagSample, judge, lagSeconds, liveSetup, raceTimeAt } from "./live/referee";

// V2: accounts (driver names, login codes, the sign-in API) and ranks.
export {
  DRIVER_NAME_MAX,
  DRIVER_NAME_MIN,
  nameFontPx,
  nameKey,
  nameProblem,
  parseDriverName,
  type NameProblem,
} from "./accounts/names";
export {
  LOGIN_CODES_PER_HOUR,
  LOGIN_CODE_DIGITS,
  LOGIN_CODE_MAX_TRIES,
  LOGIN_CODE_RESEND_MS,
  LOGIN_CODE_TTL_MS,
  checkSend,
  drawLoginCode,
  loginCodeStatus,
  newLoginCodeState,
  parseLoginCode,
  resendWaitS,
  withWrongTry,
  type LoginCodeState,
  type LoginCodeStatus,
  type SendCheck,
  type SendHistory,
} from "./accounts/loginCode";
export {
  AUTH_ERRORS,
  CURRENCIES,
  EMAIL_MAX,
  parseAuthError,
  parseCodeRequest,
  parseEmail,
  parseMe,
  parseNameCheck,
  parseNameRequest,
  parseVerifyRequest,
  type AuthError,
  type AuthErrorBody,
  type CodeRequest,
  type Currency,
  type Me,
  type NameCheck,
  type NameRequest,
  type VerifyRequest,
} from "./accounts/api";
export {
  RANKS,
  RANK_COLORS,
  RANK_MIN_RACES,
  RANK_WINDOW,
  parseRank,
  rankIndex,
  rankMove,
  rankStanding,
  type Rank,
  type RankRace,
  type RankStanding,
} from "./ranks/ranks";export {
  CAR_CHECK_BELOW,
  fixBoth,
  fixBothBill,
  garageCar,
  jobFor,
  needsCarCheck,
  parseGarageReport,
  parseRepairRequest,
  type GarageCar,
  type GarageReport,
  type RepairRequest,
} from "./live/garageApi";

// V2 P4: PlayerHub (online status, challenges, FOR YOU) and profiles.
export {
  CHALLENGE_MS,
  EMPTY_HUB,
  ROOM_CODE_PATTERN,
  addBestNotice,
  addChallenge,
  forYouItems,
  loadedHub,
  liveChallenges,
  newChallenge,
  nextHubAlarm,
  parseChallengeRequest,
  parseHubMessage,
  removeChallenge,
  type Challenge,
  type ChallengeEnd,
  type ForYouItem,
  type HubMessage,
  type HubState,
  type Presence,
} from "./social/player";
export {
  TOP_RIVALS,
  followersLabel,
  parseProfile,
  seenAgo,
  streakOf,
  winPct,
  type HeadToHead,
  type Profile,
  type ProfileStats,
  type RivalRow,
} from "./social/profile";

// V2 P5: the FEED tab (ON THE STRIP, online count) and RANKINGS (quickest today).
export {
  BROKE_LOOKBACK,
  ONLINE_BEAT_MS,
  ONLINE_STALE_MS,
  RACES_NOW_MS,
  FEED_ROWS,
  FOR_YOU_SHOWN,
  STRIP_LIMIT,
  STRIP_LINE_AFTER,
  agoText,
  isDayRecord,
  lossesInARow,
  mergeStrip,
  parseFeed,
  parseFeedDriver,
  raceEvent,
  utcDayStart,
  type BrokeEvent,
  type Feed,
  type FeedDriver,
  type FeedEvent,
  type RaceEvent,
  type StripRace,
} from "./social/feed";
export {
  RANKINGS_LIMIT,
  RANKING_DISTANCES,
  parseRankingDistance,
  parseRankings,
  pinnedRow,
  placeRows,
  rankingMeters,
  type RankingDistance,
  type RankingRow,
  type Rankings,
} from "./social/rankings";
// V2 P6: Beat My Run (share links, the ghost race, the server's check, FOR YOU tries) and feed replays.
export {
  BEST_DISTANCE_M,
  BEST_LINK_PATTERN,
  BEST_RUNS_PER_HOUR,
  BEST_SIGNUP_BONUS,
  BEST_TAPS_MAX,
  BONUS_WINDOW_MS,
  NOTICE_KEEP_MS,
  NOTICE_LIMIT,
  addNotice,
  bestPath,
  checkRun,
  runAccuracy,
  ghostSetup,
  liveNotices,
  parseBestNotice,
  aiGhostTimeS,
  parseBestRun,
  parseBestRunRequest,
  parseBestRunResult,
  parseTaps,
  unseenBeats,
  type BestNotice,
  type BestRun,
  type BestRunRequest,
  type BestRunResult,
  type RunCheck,
} from "./best/best";
export { parseReplay, replayLead, replaySetup, type RaceReplay, type ReplayDriver } from "./social/replay";

// P7: open matchmaking (the 6 queues) and the house crews.
export {
  EMPTY_QUEUES,
  MATCHED_KEEP_MS,
  OPEN_DIFFICULTY,
  OPEN_FINISH_M,
  OPEN_JOIN_MS,
  OPEN_STAKES,
  POLL_MS,
  RETRY_MS,
  SEARCH_MS,
  cancel as cancelSearch,
  due as dueSeekers,
  found as foundRoom,
  join as joinQueue,
  nextWake as queuesWake,
  openSettings,
  parseMatchTicket,
  parseOpenMatch,
  prune as pruneQueues,
  retryLater,
  ticketOf,
  type MatchTicket,
  type OpenMatchRequest,
  type OpenStake,
  type Queues,
  type Seeker,
} from "./open/queues";
export {
  BOSS_CREW,
  CREW_NAMES,
  AI_LEVELS,
  CREW,
  CREW_BROKE_BELOW,
  CREW_TOPUP,
  crewById,
  crewCar,
  crewLevel,
  crewMatches,
  crewRace,
  crewRacesFor,
  crewReadyDelayMs,
  crewSkill,
  isCrewId,
  pickCrew,
  type CrewDriver,
  type CrewMatch,
  type CrewTag,
} from "./open/crew";

// P9: link previews (the words; the Worker draws the pictures).
export {
  PAINTS,
  cardArtPath,
  paintOf,
  parsePaint,
  randomPaint,
  CARD_H,
  CARD_W,
  COVER_PATH,
  SITE_META,
  SITE_NAME,
  SITE_URL,
  bestMeta,
  escapeHtml,
  inviteMeta,
  profileMeta,
  type LinkMeta,
} from "./og/meta";
