const D = () => window.UsageData;

function RangeField({ lang, range, onChange }) {
  const data = D();
  const t = data.STR[lang];
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState(() => data.parseISO(range.end));
  const [draft, setDraft] = React.useState(null);
  const [hoverDay, setHoverDay] = React.useState(null);
  const rootRef = React.useRef(null);

  React.useEffect(() => {
    if (!open) return undefined;
    const onDoc = (event) => {
      if (!rootRef.current || !rootRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const preset = data.matchPreset(range);
  const fieldText = (preset ? t.presets[preset] + " · " : "") + data.formatRange(range.start, range.end, lang);
  const minMonth = data.parseISO(data.bounds.start);
  const maxMonth = data.parseISO(data.bounds.end);
  const atMin = view.y === minMonth.y && view.m === minMonth.m;
  const atMax = view.y === maxMonth.y && view.m === maxMonth.m;

  let lo = range.start;
  let hi = range.end;
  if (draft && !draft.end) {
    lo = draft.start;
    hi = hoverDay || draft.start;
    if (hi < lo) {
      const swap = lo;
      lo = hi;
      hi = swap;
    }
  }

  function shiftMonth(step) {
    let y = view.y;
    let m = view.m + step;
    if (m < 1) { y -= 1; m = 12; }
    if (m > 12) { y += 1; m = 1; }
    if (y < minMonth.y || (y === minMonth.y && m < minMonth.m)) return;
    if (y > maxMonth.y || (y === maxMonth.y && m > maxMonth.m)) return;
    setView({ y, m, d: 1 });
  }

  function choosePreset(id) {
    onChange(data.presetRange(id));
    setDraft(null);
    setHoverDay(null);
    const next = data.presetRange(id);
    setView(data.parseISO(next.end));
    setOpen(false);
  }

  function chooseDay(iso) {
    if (!iso || iso < data.bounds.start || iso > data.bounds.end) return;
    if (!draft || draft.end) {
      setDraft({ start: iso, end: null });
      setHoverDay(null);
      return;
    }
    let start = draft.start;
    let end = iso;
    if (end < start) {
      const swap = start;
      start = end;
      end = swap;
    }
    onChange({ start, end });
    setDraft(null);
    setHoverDay(null);
    setOpen(false);
  }

  const cells = data.monthCells(view.y, view.m);

  return (
    <div className="ua-range" ref={rootRef}>
      <button
        type="button"
        className="ua-field"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t.range + " " + fieldText}
        onClick={() => {
          setOpen((value) => !value);
          setView(data.parseISO(range.end));
          setDraft(null);
        }}
      >
        <span>{fieldText}</span>
        <i className="ua-chev" aria-hidden="true"></i>
      </button>
      {open && (
        <div className="ua-pop" role="dialog" aria-label={t.range}>
          <div className="ua-presets">
            {t.presetOrder.map((id) => (
              <button
                key={id}
                type="button"
                className={preset === id && !draft ? "ua-preset is-on" : "ua-preset"}
                onClick={() => choosePreset(id)}
              >
                {t.presets[id]}
              </button>
            ))}
          </div>
          <div className="ua-cal">
            <div className="ua-cal-head">
              <button type="button" className="ua-icon" aria-label={t.prevMonth} disabled={atMin} onClick={() => shiftMonth(-1)}>
                <i className="ua-chev ua-chev-left" aria-hidden="true"></i>
              </button>
              <span>{data.formatMonth(view.y, view.m, lang)}</span>
              <button type="button" className="ua-icon" aria-label={t.nextMonth} disabled={atMax} onClick={() => shiftMonth(1)}>
                <i className="ua-chev ua-chev-right" aria-hidden="true"></i>
              </button>
            </div>
            <div className="ua-week" aria-hidden="true">
              {t.weekdays.map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="ua-grid">
              {cells.map((iso, index) => {
                if (!iso) return <span key={"e" + index}></span>;
                const disabled = iso < data.bounds.start || iso > data.bounds.end;
                const start = iso === lo;
                const end = iso === hi;
                const inside = iso >= lo && iso <= hi;
                const today = iso === data.today;
                const className = [
                  "ua-day",
                  inside ? "is-in" : "",
                  start ? "is-start" : "",
                  end ? "is-end" : "",
                  today ? "is-today" : ""
                ].filter(Boolean).join(" ");
                return (
                  <button
                    key={iso}
                    type="button"
                    className={className}
                    disabled={disabled}
                    aria-label={data.formatRange(iso, iso, lang)}
                    onMouseEnter={() => setHoverDay(iso)}
                    onMouseLeave={() => setHoverDay(null)}
                    onClick={() => chooseDay(iso)}
                  >
                    {data.parseISO(iso).d}
                  </button>
                );
              })}
            </div>
            <p className="ua-pick">{draft && !draft.end ? t.pickEnd : t.pickHint}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function ShareBars({ model, totalCost, totalTokens }) {
  const data = D();
  const costShare = totalCost > 0 ? model.cost / totalCost : 0;
  const tokenShare = totalTokens > 0 ? model.tokens / totalTokens : 0;
  return (
    <React.Fragment>
      <div className="ua-metric">
        <span className="ua-track"><span className="ua-fill is-cost" style={{ width: (costShare * 100) + "%" }}></span></span>
        <span className="ua-fig">
          <b>{data.formatUsd(model.cost)}</b>
          <span>{data.formatPct(costShare)}</span>
        </span>
      </div>
      <div className="ua-metric">
        <span className="ua-track"><span className="ua-fill is-token" style={{ width: (tokenShare * 100) + "%" }}></span></span>
        <span className="ua-fig">
          <b>{data.formatTokens(model.tokens)}</b>
          <span>{data.formatPct(tokenShare)}</span>
        </span>
      </div>
    </React.Fragment>
  );
}

function ModelBody({ lang, summary }) {
  const data = D();
  const t = data.STR[lang];
  return (
    <React.Fragment>
      <div className="ua-legend">
        <span>{t.modelLegend[0]}</span>
        <span>{t.modelLegend[1]}</span>
        <span>{t.modelLegend[2]}</span>
        <span className="ua-side">{t.modelLegend[3]}</span>
      </div>
      <div role="list">
        {summary.models.map((model) => {
          const avg = model.events ? model.cost / model.events : 0;
          const pool = model.pool === "fp" ? t.poolFp : t.poolApi;
          return (
            <div className="ua-row" role="listitem" key={model.name}>
              <span className="ua-name">{model.name}</span>
              <ShareBars model={model} totalCost={summary.total} totalTokens={summary.totalTokens} />
              <span className="ua-side">
                <b>{data.formatInt(model.events)}</b> {t.times}
                {" · "}
                <b>{data.formatUsd(avg)}</b>
                {" · "}
                <span className="ua-pool">{pool}</span>
              </span>
            </div>
          );
        })}
      </div>
      <p className="ua-mix-title">{t.mix}</p>
      <div className="ua-stack" aria-hidden="true">
        {summary.tokenMix.map((part) => (
          <span key={part.key} className={"ua-segbar is-" + part.key} style={{ width: (part.share * 100) + "%" }}></span>
        ))}
      </div>
      <p className="ua-mix-legend">
        {summary.tokenMix.map((part, index) => (
          <span key={part.key}>
            {index > 0 ? " · " : ""}
            {t.parts[part.key]} {data.formatPct(part.share)}
          </span>
        ))}
      </p>
    </React.Fragment>
  );
}

function TrendBody({ lang, summary, metric, setMetric }) {
  const data = D();
  const t = data.STR[lang];
  const [hover, setHover] = React.useState(null);
  const days = summary.daily;
  const n = days.length;
  const W = 976;
  const cumH = 156;
  const dayH = 112;
  const padL = 56;
  const padR = 8;
  const padT = 12;
  const padB = 8;
  const dayPadB = 22;

  function valueOf(day, pool) {
    if (metric === "events") return pool === "fp" ? day.fpEvents : pool === "api" ? day.apiEvents : day.events;
    if (metric === "tokens") return pool === "fp" ? day.fpTokens : pool === "api" ? day.apiTokens : day.tokens;
    return pool === "fp" ? day.fpCost : pool === "api" ? day.apiCost : day.cost;
  }

  const maxDay = Math.max.apply(null, days.map((day) => valueOf(day, "all")).concat([1]));
  let run = 0;
  const cumulative = days.map((day) => {
    run += valueOf(day, "all");
    return run;
  });
  const maxRun = cumulative[cumulative.length - 1] || 1;
  const innerW = W - padL - padR;
  const barSlot = innerW / Math.max(n, 1);

  function xAt(index) {
    return padL + index * barSlot + barSlot / 2;
  }

  function yAt(value, max, height, bottom) {
    const inner = height - padT - bottom;
    return padT + inner - (value / max) * inner;
  }

  const line = cumulative.map((value, index) => (index === 0 ? "M" : "L") + xAt(index).toFixed(1) + " " + yAt(value, maxRun, cumH, padB).toFixed(1)).join(" ");
  const area = line + " L" + xAt(n - 1).toFixed(1) + " " + (cumH - padB) + " L" + xAt(0).toFixed(1) + " " + (cumH - padB) + " Z";
  const barW = Math.max(2, Math.min(18, barSlot * 0.62));

  function onMove(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * W;
    let index = Math.floor((x - padL) / barSlot);
    index = Math.max(0, Math.min(n - 1, index));
    setHover(index);
  }

  const hoverDay = hover == null ? null : days[hover];
  const tipLeft = hover == null ? 0 : Math.min(88, Math.max(8, (xAt(hover) / W) * 100));
  const yTicks = [maxRun, maxRun / 2, 0];
  const dayTicks = [maxDay, 0];

  return (
    <React.Fragment>
      <div className="ua-trend-bar">
        <div className="ua-legend-pills">
          <span><i className="ua-swatch is-fp"></i>{t.fp}</span>
          <span><i className="ua-swatch is-api"></i>{t.api}</span>
        </div>
        <div className="ua-seg" role="group" aria-label={t.trend}>
          {["cost", "events", "tokens"].map((key) => (
            <button key={key} type="button" className={metric === key ? "is-on" : ""} aria-pressed={metric === key} onClick={() => setMetric(key)}>
              {t.metrics[key]}
            </button>
          ))}
        </div>
      </div>
      <div className="ua-stage" onMouseLeave={() => setHover(null)}>
        <p className="ua-chart-k">{t.cumulative}</p>
        <svg viewBox={"0 0 " + W + " " + cumH} className="ua-chart" role="img" aria-label={t.cumulative} onMouseMove={onMove}>
          {yTicks.map((tick) => {
            const y = yAt(tick, maxRun, cumH, padB);
            return (
              <g key={tick}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} className="ua-gridline" />
                <text x={padL - 8} y={y + 3} className="ua-axis" textAnchor="end">{data.formatAxis(tick, metric)}</text>
              </g>
            );
          })}
          <path d={area} className="ua-area" />
          <path d={line} className="ua-line" />
          {hover != null && <line x1={xAt(hover)} x2={xAt(hover)} y1={padT} y2={cumH - padB} className="ua-hair" />}
        </svg>
        <p className="ua-chart-k">{t.byDay}</p>
        <svg viewBox={"0 0 " + W + " " + dayH} className="ua-chart" role="img" aria-label={t.byDay} onMouseMove={onMove}>
          {dayTicks.map((tick) => {
            const y = yAt(tick, maxDay, dayH, dayPadB);
            return (
              <g key={tick}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} className="ua-gridline" />
                <text x={padL - 8} y={y + 3} className="ua-axis" textAnchor="end">{data.formatAxis(tick, metric)}</text>
              </g>
            );
          })}
          {days.map((day, index) => {
            const fp = valueOf(day, "fp");
            const api = valueOf(day, "api");
            const x = padL + index * barSlot + (barSlot - barW) / 2;
            const base = dayH - dayPadB;
            const fpH = (fp / maxDay) * (dayH - padT - dayPadB);
            const apiH = (api / maxDay) * (dayH - padT - dayPadB);
            return (
              <g key={day.date}>
                <rect x={x} y={base - fpH - apiH} width={barW} height={Math.max(apiH, 0)} className="ua-bar is-api" />
                <rect x={x} y={base - fpH} width={barW} height={Math.max(fpH, 0)} className="ua-bar is-fp" />
              </g>
            );
          })}
          {[0, Math.floor((n - 1) / 2), n - 1].filter((index, pos, list) => list.indexOf(index) === pos).map((index) => (
            <text key={index} x={xAt(index)} y={dayH - 6} className="ua-axis" textAnchor="middle">{data.formatDay(days[index].date, lang)}</text>
          ))}
          {hover != null && <line x1={xAt(hover)} x2={xAt(hover)} y1={padT} y2={dayH - dayPadB} className="ua-hair" />}
        </svg>
        {hoverDay && (
          <div className="ua-tip" style={{ left: tipLeft + "%" }}>
            <b>{data.formatDay(hoverDay.date, lang)}</b>
            <span>
              {metric === "events"
                ? data.formatInt(hoverDay.events) + " " + t.times
                : metric === "tokens"
                  ? data.formatTokens(hoverDay.tokens)
                  : data.formatUsd(hoverDay.cost)}
            </span>
          </div>
        )}
      </div>
    </React.Fragment>
  );
}

function CompositionBody({ lang, summary }) {
  const data = D();
  const t = data.STR[lang];
  return (
    <div>
      {summary.composition.map((part) => (
        <div className="ua-comp" key={part.key}>
          <span>{t.parts[part.key]}</span>
          <span className="ua-track"><span className="ua-fill is-cost" style={{ width: (part.share * 100) + "%" }}></span></span>
          <span className="ua-fig">
            <b>{data.formatUsd(part.cost)}</b>
            <span>{data.formatPct(part.share)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function CalcBody({ lang, summary }) {
  const data = D();
  const t = data.STR[lang];
  const shown = summary.models.slice(0, 3);
  const rest = summary.models.slice(3);
  const restCost = rest.reduce((sum, model) => sum + model.cost, 0);
  const keys = ["input", "cacheWrite", "cacheRead", "output"];
  return (
    <div>
      <p className="ua-note">{t.calcNote}</p>
      <table className="ua-table">
        <thead>
          <tr>
            <th>{t.modelLegend[0]}</th>
            <th>{t.kind}</th>
            <th className="num">{t.metrics.cost}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((model) => keys.map((key, index) => (
            <tr key={model.name + key}>
              {index === 0 && <td rowSpan={4} className="ua-name">{model.name}</td>}
              <td>{t.parts[key]}</td>
              <td className="num">{data.formatUsd(model.parts[key])}</td>
            </tr>
          )))}
        </tbody>
      </table>
      {rest.length > 0 && (
        <p className="ua-note ua-note-end">{t.restModels} · {data.formatUsd(restCost)}</p>
      )}
    </div>
  );
}

function UnmatchedBody({ lang, summary }) {
  const data = D();
  const t = data.STR[lang];
  const rows = [];
  data.days.forEach((day) => {
    if (day.date < summary.start || day.date > summary.end) return;
    day.rows.forEach((row) => {
      if (row.matched) return;
      const prev = rows.find((item) => item.name === row.name);
      if (prev) prev.events += row.events;
      else rows.push({ name: row.name, events: row.events });
    });
  });
  return (
    <div>
      <p className="ua-note">{t.unmatchedNote}</p>
      <table className="ua-table">
        <thead>
          <tr>
            <th>{t.cols.model}</th>
            <th className="num">{t.cols.events}</th>
            <th className="num">{t.metrics.cost}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td className="num">{data.formatInt(row.events)}</td>
              <td className="num">$0.00</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({ fold, title, summary, open, onToggle, panelId, children }) {
  if (!fold) {
    return (
      <section className="ua-sec">
        <h2>{title}</h2>
        {children}
      </section>
    );
  }
  return (
    <section className="ua-sec">
      <button type="button" className="ua-disc" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
        <span className="ua-disc-main">
          <i className="ua-chev" aria-hidden="true"></i>
          <span>{title}</span>
        </span>
        {!open && summary ? <span className="ua-disc-sum">{summary}</span> : null}
      </button>
      {open && <div id={panelId} className="ua-panel">{children}</div>}
    </section>
  );
}

function Screen({ fold, screenLabel, idPrefix }) {
  const data = D();
  const [lang, setLang] = React.useState("zh");
  const [range, setRange] = React.useState(() => data.presetRange("all"));
  const [metric, setMetric] = React.useState("cost");
  const [policy, setPolicy] = React.useState(false);
  const [openModel, setOpenModel] = React.useState(false);
  const [openComp, setOpenComp] = React.useState(false);
  const [openCalc, setOpenCalc] = React.useState(false);
  const [openMiss, setOpenMiss] = React.useState(false);
  const t = data.STR[lang];
  const summary = React.useMemo(() => data.summarize(range.start, range.end), [range.start, range.end]);

  const poolName = summary.dominant === "api" ? t.api : t.fp;
  const poolShare = summary.dominant === "api" ? summary.apiShare : summary.fpShare;
  const insight = !summary.empty && summary.topModel && summary.peak
    ? (lang === "zh"
      ? poolName + t.insightPool + " " + data.formatPct(poolShare) + " · " + t.insightModel + " " + summary.topModel.name + " " + data.formatPct(summary.topModel.share) + " · " + t.insightPeak + " " + data.formatDay(summary.peak.date, lang) + " " + data.formatUsd(summary.peak.cost)
      : poolName + " " + t.insightPool + " " + data.formatPct(poolShare) + " · " + t.insightModel + " " + summary.topModel.name + " " + data.formatPct(summary.topModel.share) + " · " + t.insightPeak + " " + data.formatDay(summary.peak.date, lang) + " " + data.formatUsd(summary.peak.cost))
    : "";

  const modelSummary = summary.topModel
    ? data.formatInt(summary.models.length) + " " + t.openModel + " · " + summary.topModel.name + " " + t.highest
    : "";
  const compSummary = summary.topComposition
    ? t.parts[summary.topComposition.key] + " " + data.formatPct(summary.topComposition.share)
    : "";
  const missSummary = summary.unmatchedEvents
    ? data.formatInt(summary.unmatchedEvents) + " " + t.times + " · $0"
    : "";

  const model = (
      <Section fold={fold} title={t.model} summary={modelSummary} open={openModel} onToggle={() => setOpenModel((v) => !v)} panelId={idPrefix + "-model"}>
      <ModelBody lang={lang} summary={summary} />
    </Section>
  );
  const trend = (
    <section className="ua-sec">
      <h2>{t.trend}</h2>
      <TrendBody lang={lang} summary={summary} metric={metric} setMetric={setMetric} />
    </section>
  );
  const comp = (
      <Section fold={fold} title={t.comp} summary={compSummary} open={openComp} onToggle={() => setOpenComp((v) => !v)} panelId={idPrefix + "-comp"}>
      <CompositionBody lang={lang} summary={summary} />
    </Section>
  );
  const calc = (
    <Section fold title={t.calc} summary={t.calcNote} open={openCalc} onToggle={() => setOpenCalc((v) => !v)} panelId={idPrefix + "-calc"}>
      <CalcBody lang={lang} summary={summary} />
    </Section>
  );
  const miss = summary.unmatchedEvents > 0 ? (
    <Section fold={fold} title={t.unmatchedTitle} summary={missSummary} open={openMiss} onToggle={() => setOpenMiss((v) => !v)} panelId={idPrefix + "-miss"}>
      <UnmatchedBody lang={lang} summary={summary} />
    </Section>
  ) : null;

  return (
    <div className="ua-page" data-screen-label={screenLabel} lang={lang === "zh" ? "zh-CN" : "en"}>
      <header className="ua-top">
        <div className="ua-id">
          <h1>{t.title}</h1>
          <p className="ua-sub">{t.subtitle}</p>
          <button type="button" className="ua-link" aria-expanded={policy} aria-controls={idPrefix + "-policy"} onClick={() => setPolicy((v) => !v)}>
            {t.policy} <i className="ua-chev" aria-hidden="true"></i>
          </button>
          {policy && (
            <p className="ua-policy" id={idPrefix + "-policy"}>
              {t.policyBody}{" "}
              <a href="https://cursor.com/cn/docs/models-and-pricing" target="_blank" rel="noopener noreferrer">{t.policyLink}</a>
            </p>
          )}
          <p className="ua-file"><b>{t.file}</b></p>
        </div>
        <div className="ua-actions">
          <div className="ua-seg" role="group" aria-label={lang === "zh" ? "语言" : "Language"}>
            <button type="button" className={lang === "zh" ? "is-on" : ""} aria-pressed={lang === "zh"} onClick={() => setLang("zh")}>中文</button>
            <button type="button" className={lang === "en" ? "is-on" : ""} aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
          </div>
          <button type="button" className="ua-btn">{t.export}</button>
          <button type="button" className="ua-btn">{t.replace}</button>
        </div>
      </header>

      <div className="ua-hero">
        <p className="ua-k">{t.total}</p>
        <p className="ua-k ua-k-right">{t.range}</p>
        <p className="ua-total">{data.formatUsd(summary.total)}</p>
        <RangeField lang={lang} range={range} onChange={setRange} />
      </div>

      <div className="ua-pools">
        <div>
          <p className="ua-k">{t.fp}</p>
          <p className="ua-pool-num">{data.formatUsd(summary.fp)} <span>{data.formatPct(summary.fpShare)}</span></p>
        </div>
        <div>
          <p className="ua-k">{t.api}</p>
          <p className="ua-pool-num">{data.formatUsd(summary.api)} <span>{data.formatPct(summary.apiShare)}</span></p>
        </div>
      </div>
      <p className="ua-aux">
        {t.daily} <b>{data.formatUsd(summary.dailyAvg)}</b>
        {" · "}{t.each} <b>{data.formatUsd(summary.eventAvg)}</b>
        {" · "}{t.cache} <b>{data.formatPct(summary.cacheShare)}</b>
        {" · "}{t.max} <b>{data.formatPct(summary.maxShare)}</b>
      </p>
      <p className="ua-meta">
        {data.formatInt(summary.matchedEvents)} {t.billable}
        {" · "}{t.excluded} {data.formatInt(summary.excluded)}
        {" · "}{t.exact} {data.formatPct(summary.exactRate)}
        {" · "}{t.unmatched} {data.formatInt(summary.unmatchedEvents)}
      </p>

      {summary.empty ? <p className="ua-empty">{t.empty}</p> : (
        <React.Fragment>
          {insight && <p className="ua-insight">{insight}</p>}
          {fold ? trend : model}
          {fold ? model : trend}
          {comp}
          {calc}
          {miss}
        </React.Fragment>
      )}
    </div>
  );
}

function App() {
  return (
    <DesignCanvas>
      <DCSection
        id="usage"
        title="用量页"
        subtitle="A 去掉卡片边框，内容都留着。B 首屏是时间、总花费和趋势，其余折起。两版都能改时间，数字按样例 CSV 重算。"
      >
        <DCArtboard id="quiet" label="A · 收边框" width={1040} height={1760} style={{ height: "auto", overflow: "hidden", background: "#F4F6F8" }}>
          <Screen fold={false} screenLabel="A 收边框" idPrefix="quiet" />
        </DCArtboard>
        <DCArtboard id="fold" label="B · 次要折起" width={1040} height={1280} style={{ height: "auto", overflow: "hidden", background: "#F4F6F8" }}>
          <Screen fold screenLabel="B 次要折起" idPrefix="fold" />
        </DCArtboard>
      </DCSection>
    </DesignCanvas>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App />);
