const RD = () => window.RedesignData;

function IconCalendar({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="3" width="12" height="11" rx="2" />
      <path d="M5 1.8v2.4M11 1.8v2.4M2 6.5h12" />
    </svg>
  );
}

function IconDownload({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2.5v7.5M5 7.5L8 10.5l3-3M2.5 12.8h11" />
    </svg>
  );
}

function IconUpload({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13V4.5M6.5 7.5L10 4l3.5 3.5M3.5 14v1.5a1.5 1.5 0 001.5 1.5h10a1.5 1.5 0 001.5-1.5V14" />
    </svg>
  );
}

function IconChevron({ size = 12, dir = "down" }) {
  const rot = dir === "left" ? 90 : dir === "right" ? -90 : dir === "up" ? 180 : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${rot}deg)`, flexShrink: 0, transition: "transform 150ms ease" }} aria-hidden="true">
      <path d="M2.5 4.2L6 7.8l3.5-3.6" />
    </svg>
  );
}

function IconX({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" />
    </svg>
  );
}

function IconArrowUpRight({ size = 13 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.5 9.5l5-5M5.5 4.5h4v4" />
    </svg>
  );
}

function IconImage({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <circle cx="5.8" cy="6" r="1.1" />
      <path d="M14 10.6l-3.2-3.2-4.6 4.6" />
    </svg>
  );
}

// Reusable Range Popover (presets + interactive month calendar)
function RangePopover({
  theme,
  lang,
  range,
  bounds,
  presetIds,
  align = "right",
  onChange,
  onClose
}) {
  const d = RD();
  const t = d.COPY[lang];
  const [view, setView] = React.useState(() => d.parseISO(range.end));
  const [draftStart, setDraftStart] = React.useState(null);
  const [hoverDay, setHoverDay] = React.useState(null);

  React.useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activePreset = d.matchPreset(range, presetIds, bounds, d.TODAY);
  const minM = d.parseISO(bounds.start);
  const maxM = d.parseISO(bounds.end);
  const atMin = view.y === minM.y && view.m === minM.m;
  const atMax = view.y === maxM.y && view.m === maxM.m;

  let lo = range.start;
  let hi = range.end;
  if (draftStart) {
    lo = draftStart;
    hi = hoverDay || draftStart;
    if (hi < lo) { const tmp = lo; lo = hi; hi = tmp; }
  }

  function shiftMonth(step) {
    let y = view.y;
    let m = view.m + step;
    if (m < 1) { y -= 1; m = 12; }
    if (m > 12) { y += 1; m = 1; }
    if (y < minM.y || (y === minM.y && m < minM.m)) return;
    if (y > maxM.y || (y === maxM.y && m > maxM.m)) return;
    setView({ y, m, d: 1 });
  }

  function pickDay(iso) {
    if (!iso || iso < bounds.start || iso > bounds.end) return;
    if (!draftStart) {
      setDraftStart(iso);
      setHoverDay(null);
      return;
    }
    let s = draftStart;
    let e = iso;
    if (e < s) { const tmp = s; s = e; e = tmp; }
    onChange({ start: s, end: e });
    setDraftStart(null);
    onClose();
  }

  const cells = d.monthCells(view.y, view.m);

  return (
    <div
      className={`rp-pop rp-${theme} ${align === "left" ? "rp-left" : "rp-right"}`}
      role="dialog"
      aria-label="Date range"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="rp-presets">
        {presetIds.map((id) => (
          <button
            key={id}
            type="button"
            className={activePreset === id && !draftStart ? "rp-preset is-on" : "rp-preset"}
            onClick={() => {
              const next = d.presetRange(id, bounds, d.TODAY);
              onChange(next);
              setDraftStart(null);
              onClose();
            }}
          >
            {t.presets[id]}
          </button>
        ))}
      </div>
      <div className="rp-cal">
        <div className="rp-cal-head">
          <button type="button" className="rp-nav" disabled={atMin} onClick={() => shiftMonth(-1)} aria-label="Previous month">
            <IconChevron dir="left" size={12} />
          </button>
          <span className="rp-month">{d.formatMonth(view.y, view.m, lang)}</span>
          <button type="button" className="rp-nav" disabled={atMax} onClick={() => shiftMonth(1)} aria-label="Next month">
            <IconChevron dir="right" size={12} />
          </button>
        </div>
        <div className="rp-week">
          {t.weekdays.map((w) => <span key={w}>{w}</span>)}
        </div>
        <div className="rp-grid">
          {cells.map((iso, i) => {
            if (!iso) return <span key={"x" + i} />;
            const disabled = iso < bounds.start || iso > bounds.end;
            const isStart = iso === lo;
            const isEnd = iso === hi;
            const isIn = iso >= lo && iso <= hi;
            const isToday = iso === d.TODAY;
            const cls = [
              "rp-day",
              isIn ? "is-in" : "",
              isStart ? "is-start" : "",
              isEnd ? "is-end" : "",
              isToday ? "is-today" : ""
            ].filter(Boolean).join(" ");
            return (
              <button
                key={iso}
                type="button"
                className={cls}
                disabled={disabled}
                onMouseEnter={() => setHoverDay(iso)}
                onMouseLeave={() => setHoverDay(null)}
                onClick={() => pickDay(iso)}
              >
                {d.parseISO(iso).d}
              </button>
            );
          })}
        </div>
        <div className="rp-foot">
          <span>{draftStart ? t.pickEnd : t.pickStart}</span>
          <span className="rp-span">{d.diffDaysInclusive(lo, hi)} {t.days}</span>
        </div>
      </div>
    </div>
  );
}

// Reusable crisp SVG trend chart (Daily stacked bars OR Cumulative line/area)
function InteractiveChart({
  days,
  metric = "cost",
  mode = "daily",
  filterModel = null,
  selectedDate = null,
  onSelectDate,
  lang = "zh",
  colors,
  width = 620,
  height = 176,
  compact = false
}) {
  const d = RD();
  const [hoverIdx, setHoverIdx] = React.useState(null);
  const n = days.length;
  if (!n) return null;

  const padL = compact ? 6 : 46;
  const padR = compact ? 6 : 8;
  const padT = compact ? 10 : 14;
  const padB = compact ? 18 : 22;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const slot = innerW / Math.max(n, 1);
  const barW = Math.max(2.5, Math.min(18, slot * 0.64));

  function val(day, pool) {
    if (filterModel) {
      if (metric === "events") return day.filteredEvents;
      if (metric === "tokens") return day.filteredTokens;
      return day.filteredCost;
    }
    if (metric === "events") return pool === "fp" ? day.fpEvents : pool === "api" ? day.apiEvents : day.events;
    if (metric === "tokens") return pool === "fp" ? day.fpTokens : pool === "api" ? day.apiTokens : day.tokens;
    return pool === "fp" ? day.fpCost : pool === "api" ? day.apiCost : day.cost;
  }

  let cumSum = 0;
  const cumSeries = days.map((day) => {
    cumSum += val(day, "all");
    return cumSum;
  });

  const maxDaily = Math.max(1e-6, ...days.map((day) => val(day, "all")));
  const maxCum = Math.max(1e-6, cumSeries[cumSeries.length - 1] || 0);
  const maxY = mode === "cumulative" ? maxCum : maxDaily;

  function xCenter(i) { return padL + i * slot + slot / 2; }
  function yPos(v) { return padT + innerH - (v / maxY) * innerH; }

  function fmtVal(v) {
    if (metric === "events") return d.formatInt(v) + (lang === "zh" ? " 次" : " calls");
    if (metric === "tokens") return d.formatTokens(v);
    return d.formatUsd(v);
  }

  function fmtAxis(v) {
    if (metric === "events") return d.formatInt(v);
    if (metric === "tokens") return d.formatTokens(v);
    return d.formatUsdCompact(v);
  }

  function handleMove(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = ((e.clientX - rect.left) / rect.width) * width;
    const idx = Math.max(0, Math.min(n - 1, Math.floor((rx - padL) / slot)));
    setHoverIdx(idx);
  }

  function handleClick() {
    if (hoverIdx == null || !onSelectDate) return;
    const clicked = days[hoverIdx].date;
    onSelectDate(selectedDate === clicked ? null : clicked);
  }

  const activeIdx = hoverIdx != null ? hoverIdx : (selectedDate ? days.findIndex((x) => x.date === selectedDate) : -1);
  const hoverDay = hoverIdx != null ? days[hoverIdx] : null;
  const tipPct = hoverIdx != null ? Math.min(82, Math.max(18, (xCenter(hoverIdx) / width) * 100)) : 50;

  const linePath = cumSeries
    .map((v, i) => (i === 0 ? "M" : "L") + xCenter(i).toFixed(1) + " " + yPos(v).toFixed(1))
    .join(" ");
  const areaPath = n > 0
    ? linePath + " L" + xCenter(n - 1).toFixed(1) + " " + (padT + innerH) + " L" + xCenter(0).toFixed(1) + " " + (padT + innerH) + " Z"
    : "";

  const xTickIdxs = n <= 1 ? [0] : n <= 6 ? [0, n - 1] : [0, Math.floor((n - 1) / 2), n - 1];

  return (
    <div className="ic-wrap" onMouseLeave={() => setHoverIdx(null)}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="ic-svg"
        onMouseMove={handleMove}
        onClick={handleClick}
        style={{ cursor: onSelectDate ? "pointer" : "default" }}
      >
        {!compact && [maxY, maxY / 2, 0].map((tk, i) => {
          const y = yPos(tk);
          return (
            <g key={i}>
              <line x1={padL} x2={width - padR} y1={y} y2={y} stroke={colors.grid} strokeWidth="1" />
              <text x={padL - 8} y={y + 3.5} textAnchor="end" fill={colors.axis} fontSize="10.5">{fmtAxis(tk)}</text>
            </g>
          );
        })}

        {compact && (
          <line x1={padL} x2={width - padR} y1={padT + innerH} y2={padT + innerH} stroke={colors.grid} strokeWidth="1" />
        )}

        {mode === "cumulative" ? (
          <g>
            <path d={areaPath} fill={colors.area} />
            <path d={linePath} fill="none" stroke={colors.line} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {activeIdx >= 0 && (
              <circle cx={xCenter(activeIdx)} cy={yPos(cumSeries[activeIdx])} r="4" fill={colors.line} stroke={colors.dotStroke} strokeWidth="2" />
            )}
          </g>
        ) : (
          days.map((day, i) => {
            const x = padL + i * slot + (slot - barW) / 2;
            const base = padT + innerH;
            const isSelected = selectedDate === day.date;
            const dimmed = (selectedDate && !isSelected) || (hoverIdx != null && hoverIdx !== i && !isSelected);
            const opacity = dimmed ? 0.42 : 1;

            if (filterModel) {
              const v = val(day, "all");
              const h = (v / maxY) * innerH;
              return (
                <rect
                  key={day.date}
                  x={x}
                  y={base - h}
                  width={barW}
                  height={Math.max(0, h)}
                  rx={barW >= 6 ? 2 : 1}
                  fill={colors.fp}
                  opacity={opacity}
                />
              );
            }

            const fpV = val(day, "fp");
            const apiV = val(day, "api");
            const fpH = (fpV / maxY) * innerH;
            const apiH = (apiV / maxY) * innerH;
            return (
              <g key={day.date} opacity={opacity}>
                {apiH > 0.3 && (
                  <rect
                    x={x}
                    y={base - fpH - apiH}
                    width={barW}
                    height={apiH}
                    rx={barW >= 6 ? 1.5 : 0.8}
                    fill={colors.api}
                  />
                )}
                {fpH > 0.3 && (
                  <rect
                    x={x}
                    y={base - fpH}
                    width={barW}
                    height={fpH}
                    rx={barW >= 6 ? 1.5 : 0.8}
                    fill={colors.fp}
                  />
                )}
              </g>
            );
          })
        )}

        {activeIdx >= 0 && (
          <line x1={xCenter(activeIdx)} x2={xCenter(activeIdx)} y1={padT} y2={padT + innerH} stroke={colors.hair} strokeWidth="1" strokeDasharray="2 2" />
        )}

        {xTickIdxs.map((idx, pos) => (
          <text
            key={idx}
            x={xCenter(idx)}
            y={height - 4}
            textAnchor={pos === 0 ? "start" : pos === xTickIdxs.length - 1 ? "end" : "middle"}
            fill={colors.axis}
            fontSize="10.5"
          >
            {d.formatDay(days[idx].date, lang)}
          </text>
        ))}
      </svg>

      {hoverDay && (
        <div
          className="ic-tip"
          style={{
            left: tipPct + "%",
            background: colors.tipBg,
            color: colors.tipInk,
            borderColor: colors.tipBorder
          }}
        >
          <div className="ic-tip-date">{d.formatDay(hoverDay.date, lang)}</div>
          <div className="ic-tip-val">
            {mode === "cumulative"
              ? fmtVal(cumSeries[hoverIdx])
              : fmtVal(val(hoverDay, "all"))}
          </div>
          {!filterModel && mode === "daily" && metric === "cost" && (
            <div className="ic-tip-sub" style={{ color: colors.tipSub }}>
              <span>{lang === "zh" ? "第一方" : "1P"} {d.formatUsd(hoverDay.fpCost)}</span>
              <span>·</span>
              <span>API {d.formatUsd(hoverDay.apiCost)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

window.RedesignShared = {
  IconCalendar,
  IconDownload,
  IconUpload,
  IconChevron,
  IconX,
  IconArrowUpRight,
  IconImage,
  RangePopover,
  InteractiveChart
};
