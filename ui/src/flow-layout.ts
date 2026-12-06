/**
 * The Flow view's geometry, as a pure function of the administrative statistics, so it can be tested without a page. One
 * route is a trunk (the requests that came in or, in Failures, the attempts made) that fans out into tracks, one per target.
 *
 * Two perspectives, each stating its own unit:
 * - Traffic: a track is the requests the target answered (`answered`). What the route received and nothing answered is its own
 *   "unanswered" track, so the tracks always add up to the trunk. Targets that answered nothing are not drawn; they are counted
 *   in `silent`, because a target that took part and answered nothing is what Failures is for.
 * - Failures: a track is the attempts that reached the target, split into the ones that succeeded and the rest. The trunk is the
 *   sum of the attempts. The statistics do not say which target an attempt went on to, so a failed part is only a part: nothing
 *   here links it to another track.
 */
import { highest, type FlowGroup } from "./flow-group";
import type { Perspective } from "./flow-query";

/** How many targets are drawn before the rest are summed into one track. */
export const MAX_TRACKS = 12;
/** The drawn width of the whole trunk, in pixels; a track is its share of it. */
export const TRUNK_PX = 64;
/** The narrowest a non-empty track is drawn, so a rare target is still seen. */
export const MIN_PX = 2;

export interface Track {
  /** The target's name, or `(unanswered)` and `(others)` for the two summed tracks. */
  id: string;
  kind: "target" | "unanswered" | "others";
  /** The measure in the perspective's unit. */
  value: number;
  /** Failures: attempts that succeeded. Traffic: the same as `value`. */
  ok: number;
  /** Failures: attempts that did not. Traffic: 0. */
  failed: number;
  /** `value` over the trunk, 0 to 1. */
  share: number;
  /** The drawn width in pixels, and how much of it is the failed part. */
  width: number;
  failedWidth: number;
  /** For an `others` track: how many targets it sums. */
  count: number;
  /** The target's own figures whatever the perspective, for the table: requests answered, attempts, attempts that failed. */
  answered: number;
  attempts: number;
  failures: number;
  /** For a provider track: the endpoints it sums, for the table. Empty for every other kind of track. */
  members: readonly FlowGroup[];
  /** The p90 time to answer in milliseconds, or null when there is none; `p90Bound` says it is an upper bound, not the gateway's figure. */
  p90: number | null;
  p90Bound: boolean;
}

export interface Layout {
  perspective: Perspective;
  /** What the numbers count: requests in Traffic, attempts in Failures. */
  unit: "requests" | "attempts";
  /** The trunk's measure: the route's requests in Traffic, the attempts of all targets in Failures. */
  trunk: number;
  /** The tracks to draw, widest first, with the summed tracks last. */
  tracks: Track[];
  /** Every target with a measure, widest first: what "show all" draws and the table lists. */
  all: Track[];
  /** Targets drawn as part of the `others` track (0 when everything is drawn). */
  hidden: number;
  /** Traffic only: targets that took part but answered nothing. */
  silent: number;
}

function px(value: number, trunk: number): number {
  if (value <= 0 || trunk <= 0) return 0;
  return Math.max(MIN_PX, (value / trunk) * TRUNK_PX);
}

type Raw = Pick<Track, "answered" | "attempts" | "failures" | "p90" | "p90Bound">;
const NO_RAW: Raw = { answered: 0, attempts: 0, failures: 0, p90: null, p90Bound: false };

function track(id: string, kind: Track["kind"], ok: number, failed: number, trunk: number, raw: Raw, count = 1, members: readonly FlowGroup[] = []): Track {
  const value = ok + failed;
  return {
    ...raw,
    members,
    id,
    kind,
    value,
    ok,
    failed,
    share: trunk > 0 ? value / trunk : 0,
    width: px(value, trunk),
    failedWidth: value > 0 ? px(value, trunk) * (failed / value) : 0,
    count,
  };
}

/**
 * The layout of one route. `trunkRequests` is the route's request count over the same window and key; `groups` is
 * `group_by=target` for that route. `showAll` draws every target instead of the widest `MAX_TRACKS`.
 */
export function layoutFlow(trunkRequests: number, groups: readonly FlowGroup[], perspective: Perspective, showAll = false): Layout {
  const traffic = perspective === "traffic";
  const targets = groups.map((g) => ({
    id: g.group,
    raw: { answered: g.answered, attempts: g.attempts, failures: g.failures, p90: g.p90 ?? null, p90Bound: g.p90Bound ?? false },
    members: g.members ?? [],
    ok: traffic ? g.answered : g.attempts - g.failures,
    failed: traffic ? 0 : g.failures,
  }));
  const measured = targets.filter((t) => t.ok + t.failed > 0);
  const silent = traffic ? targets.length - measured.length : 0;
  const answered = measured.reduce((sum, t) => sum + t.ok + t.failed, 0);
  const trunk = traffic ? Math.max(trunkRequests, answered) : answered;

  const all = measured
    .map((t) => track(t.id, "target", t.ok, t.failed, trunk, t.raw, 1, t.members))
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));

  const drawn = showAll ? all : all.slice(0, MAX_TRACKS);
  const rest = showAll ? [] : all.slice(MAX_TRACKS);
  const tracks = [...drawn];
  if (rest.length > 0) {
    const ok = rest.reduce((sum, t) => sum + t.ok, 0);
    const failed = rest.reduce((sum, t) => sum + t.failed, 0);
    const raw: Raw = {
      answered: rest.reduce((sum, t) => sum + t.answered, 0),
      attempts: rest.reduce((sum, t) => sum + t.attempts, 0),
      failures: rest.reduce((sum, t) => sum + t.failures, 0),
      // Several tracks together: the largest of their p90s is all that can be said, and it is an upper bound.
      p90: highest(rest.map((t) => t.p90)),
      p90Bound: true,
    };
    tracks.push(track("(others)", "others", ok, failed, trunk, raw, rest.length));
  }
  if (traffic && trunk > answered) {
    tracks.push(track("(unanswered)", "unanswered", trunk - answered, 0, trunk, NO_RAW));
  }
  return { perspective, unit: traffic ? "requests" : "attempts", trunk, tracks, all, hidden: rest.length, silent };
}
