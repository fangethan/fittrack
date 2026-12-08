import { StyleSheet, Text, View } from "react-native";

import type { CardioSummary, Sport, SportStats } from "@/lib/coach-types";
import { ZoneBar, ZoneBreakdown } from "@/components/HeartZones";
import { RunningInsights } from "@/components/RunningInsights";
import { RunTag } from "@/components/RunTag";
import { Fragment } from "react";
import { Card, ICONS, Stat, useTheme } from '@/lib/ui';
import { fmtDistance, fmtDuration, fmtRunPace, type Units } from "@/lib/units";

const SPORT_LABEL: Record<Sport, string> = {
  running: "Running",
  swimming: "Swimming",
  cycling: "Cycling",
  other: "Other cardio",
};

/** Human pace for a sport. Running: per km/mi. Swimming: per 100 m. Cycling: speed. */
function fmtPace(sport: Sport, v: number | null, u: Units) {
  if (v === null) return "—";
  if (sport === "running") return fmtRunPace(v, u);
  if (sport === "swimming") return `${fmtDuration(v)} /100m`;
  if (sport === "cycling")
    return u === "kg"
      ? `${v.toFixed(1)} km/h`
      : `${(v / 1.60934).toFixed(1)} mph`;
  return "—";
}

/** For pace, lower is better (running, swimming); for speed, higher is better (cycling). */
function paceDelta(s: SportStats): { text: string; good: boolean } | null {
  const { recent, baseline, unit } = s.pace;
  if (recent === null || baseline === null) return null;
  const pct = ((recent - baseline) / baseline) * 100;
  if (Math.abs(pct) < 1)
    return { text: "about the same as the 4 weeks before", good: true };
  const faster = unit === "kmh" ? pct > 0 : pct < 0;
  return {
    text: `${Math.abs(pct).toFixed(0)}% ${
      faster ? "faster" : "slower"
    } than the 4 weeks before`,
    good: faster,
  };
}

export function CardioView({
  data,
  units: u,
  first,
}: {
  data: CardioSummary;
  units: Units;
  first?: Sport | null;
}) {
  const t = useTheme();

  if (!data.sports.length) {
    return (
      <Card>
        <Text style={{ color: t.muted }}>
          No runs, swims or rides from Garmin in the last 8 weeks.
        </Text>
      </Card>
    );
  }

  const ramp = data.rampRatio;

  return (
    <>
      {ramp !== null ? (
        <Card title="Training load" icon={ICONS.trend} tint={t.training}>
          <Text
            style={{
              fontSize: 20,
              fontWeight: "700",
              color:
                ramp > 1.5
                  ? t.bad
                  : ramp > 1.3
                  ? t.warn
                  : ramp < 0.8
                  ? t.muted
                  : t.good,
            }}
          >
            {ramp > 1.5
              ? "Big spike"
              : ramp > 1.3
              ? "Ramping up fast"
              : ramp < 0.8
              ? "Lighter than usual"
              : "Steady"}{" "}
            · {ramp.toFixed(2)}×
          </Text>
          <Text style={[styles.note, { color: t.muted }]}>
            Cardio time in the last 7 days compared with your weekly average
            over the 4 weeks before. Keeping this between 0.8 and 1.3 lowers
            injury risk.
          </Text>
        </Card>
      ) : null}

      {[...data.sports]
        .sort((a, b) => Number(b.sport === first) - Number(a.sport === first))
        .map((s) => {
          const maxDist = Math.max(1, ...s.weeks.map((w) => w.distanceM));
          const delta = paceDelta(s);
          return (
            <Fragment key={s.sport}>
              <Card title={`${SPORT_LABEL[s.sport]} · last 4 weeks`}>
                <View style={styles.row}>
                  <Stat label="sessions" value={String(s.totals4w.sessions)} />
                  <Stat
                    label="distance"
                    value={fmtDistance(s.totals4w.distanceM, u)}
                  />
                  <Stat
                    label={s.sport === "cycling" ? "avg speed" : "avg pace"}
                    value={fmtPace(s.sport, s.pace.recent, u)}
                  />
                </View>
                {delta ? (
                  <Text
                    style={{
                      color: delta.good ? t.good : t.warn,
                      marginTop: 8,
                    }}
                  >
                    Pace {delta.text}.
                  </Text>
                ) : null}

                <View style={[styles.bars, { marginTop: 12 }]}>
                  {s.weeks.map((w, i) => (
                    <View key={w.weekStart} style={styles.barCol}>
                      <View
                        style={{
                          height: Math.max(2, (w.distanceM / maxDist) * 70),
                          width: "70%",
                          borderRadius: 4,
                          backgroundColor:
                            i === s.weeks.length - 1 ? t.accent : t.border,
                        }}
                      />
                    </View>
                  ))}
                </View>
                <Text style={[styles.note, { color: t.muted, marginTop: 4 }]}>
                  Weekly distance, last 8 weeks (this week in blue).
                </Text>

                <View style={[styles.row, { marginTop: 12 }]}>
                  <Stat
                    label="avg HR"
                    value={s.avgHR.recent ? String(s.avgHR.recent) : "—"}
                  />
                  {s.sport === "running" ? (
                    <>
                      <Stat
                        label="longest"
                        value={
                          s.longestM4w ? fmtDistance(s.longestM4w, u) : "—"
                        }
                      />
                      <Stat
                        label="cadence"
                        value={
                          s.runCadenceRecent ? `${s.runCadenceRecent} spm` : "—"
                        }
                      />
                    </>
                  ) : null}
                  {s.sport === "swimming" && s.swim ? (
                    <>
                      <Stat
                        label="SWOLF"
                        value={
                          s.swim.avgSwolfRecent !== null
                            ? String(s.swim.avgSwolfRecent)
                            : "—"
                        }
                      />
                      <Stat
                        label="strokes/min"
                        value={
                          s.swim.strokeRateRecent
                            ? String(Math.round(s.swim.strokeRateRecent))
                            : "—"
                        }
                      />
                    </>
                  ) : null}
                  {s.sport === "cycling" || s.sport === "other" ? (
                    <Stat
                      label="time"
                      value={`${Math.round(s.totals4w.minutes / 60)} h`}
                    />
                  ) : null}
                </View>

                {s.sport === "running" &&
                s.efficiency?.recent &&
                s.efficiency.baseline ? (
                  <Text style={[styles.note, { color: t.muted }]}>
                    Aerobic efficiency {s.efficiency.recent} vs{" "}
                    {s.efficiency.baseline} before (distance per heartbeat;
                    {s.efficiency.recent >= s.efficiency.baseline
                      ? " up means fitter."
                      : " it dropped, which can mean fatigue, heat or illness."}
                    )
                  </Text>
                ) : null}
                {s.sport === "swimming" && s.swim ? (
                  <Text style={[styles.note, { color: t.muted }]}>
                    SWOLF = seconds + strokes per length, lower is more
                    efficient.
                    {s.swim.avgSwolfBaseline !== null &&
                    s.swim.avgSwolfRecent !== null
                      ? ` Was ${s.swim.avgSwolfBaseline} in the 4 weeks before.`
                      : ""}
                    {s.swim.poolLengthM
                      ? ` Pool: ${s.swim.poolLengthM} m.`
                      : ""}{" "}
                    Only compare SWOLF within the same stroke and pool.
                  </Text>
                ) : null}
                {s.zones4w ? <ZoneBreakdown minutes={s.zones4w} /> : null}
              </Card>
              {s.sport === "running" ? (
                <RunningInsights stats={s} units={u} />
              ) : null}
            </Fragment>
          );
        })}

      <Card title="Recent sessions" icon={ICONS.workout} tint={t.training}>
        <Text style={{ color: t.muted, fontSize: 12, marginBottom: 4 }}>
          Bars show time in heart-rate zones: grey warm up, blue easy, green
          aerobic, orange threshold, red maximum.
        </Text>
        {data.recent.map((a) => (
          <View key={a.id} style={[styles.session, { borderColor: t.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontWeight: "600" }}>{a.name}</Text>
              <Text style={{ color: t.muted, fontSize: 12 }}>
                {new Date(a.start.replace(" ", "T")).toLocaleDateString(
                  undefined,
                  { weekday: "short", month: "short", day: "numeric" },
                )}{" "}
                · {a.minutes} min{a.avgHR ? ` · ${a.avgHR} bpm` : ""}
                {a.trainingEffect ? ` · TE ${a.trainingEffect.toFixed(1)}` : ""}
              </Text>
              <RunTag run={a.run} units={u} />
              {a.zones ? (
                <View style={{ marginTop: 6, marginRight: 16 }}>
                  <ZoneBar minutes={a.zones} height={6} />
                </View>
              ) : null}
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={{ color: t.text, fontVariant: ["tabular-nums"] }}>
                {a.distanceM ? fmtDistance(a.distanceM, u) : "—"}
              </Text>
              <Text style={{ color: t.muted, fontSize: 12 }}>
                {fmtPace(a.sport, a.pace, u)}
              </Text>
            </View>
          </View>
        ))}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  note: { fontSize: 12, marginTop: 10, lineHeight: 17 },
  bars: { flexDirection: "row", alignItems: "flex-end", height: 74 },
  barCol: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  session: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
