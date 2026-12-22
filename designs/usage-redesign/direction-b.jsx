// Direction B: Editorial Ledger — Warm-paper statement & shareable receipt.

function DirectionB({ initialView = "analysis", screenLabel = "B · 暖纸账单" }) {
  const d = window.RedesignData;
  const S = window.RedesignShared;

  const [lang, setLang] = React.useState("zh");
  const [view, setView] = React.useState(initialView);
  const [range, setRange] = React.useState(() => d.presetRange("all", d.CSV_BOUNDS, d.TODAY));
  const [dlRange, setDlRange] = React.useState(() => d.presetRange("d30", d.DOWNLOAD_BOUNDS, d.TODAY));
  const [calOpen, setCalOpen] = React.useState(false);
  const [dlCalOpen, setDlCalOpen] = React.useState(false);
  const [expandedModel, setExpandedModel] = React.useState(null);
  const [showAll, setShowAll] = React.useState(false);
  const [selectedDate, setSelectedDate] = React.useState(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);

  const calWrapRef = React.useRef(null);
  const dlCalWrapRef = React.useRef(null);

  React.useEffect(() => {
    if (!calOpen && !dlCalOpen) return undefined;
    const onDown = (e) => {
      if (calOpen && calWrapRef.current && !calWrapRef.current.contains(e.target)) setCalOpen(false);
      if (dlCalOpen && dlCalWrapRef.current && !dlCalWrapRef.current.contains(e.target)) setDlCalOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [calOpen, dlCalOpen]);

  const t = d.COPY[lang];
  const presetIds = ["all", "d30", "d7", "month"];
  const dlPresetIds = ["d7", "d30", "month", "d90"];
  const activePreset = d.matchPreset(range, presetIds, d.CSV_BOUNDS, d.TODAY);
  const activeDlPreset = d.matchPreset(dlRange, dlPresetIds, d.DOWNLOAD_BOUNDS, d.TODAY);

  const summary = React.useMemo(
    () => d.summarize(range.start, range.end, null),
    [range.start, range.end]
  );

  const inspectedDay = selectedDate
    ? summary.daily.find((day) => day.date === selectedDate) || null
    : null;

  const visibleModels = showAll ? summary.models : summary.models.slice(0, 5);
  const hiddenCount = Math.max(0, summary.models.length - 5);

  const chartColors = {
    fp: "#14594A",
    api: "#C78436",
    line: "#14594A",
    area: "rgba(20, 89, 74, 0.12)",
    grid: "#E8E2D7",
    axis: "#8A8377",
    hair: "rgba(24, 23, 21, 0.32)",
    dotStroke: "#FFFEFB",
    tipBg: "#181715",
    tipInk: "#F7F5F0",
    tipSub: "#BEB8AC",
    tipBorder: "#181715"
  };

  const exportUrl = d.buildCursorExportUrl(dlRange.start, dlRange.end);

  return (
    <div className={view === "entry" ? "db-stage is-entry" : "db-stage"} data-screen-label={screenLabel} lang={lang === "zh" ? "zh-CN" : "en"}>
      <div className="db-chrome">
        <span className="db-eyebrow">{lang === "zh" ? "CURSOR 用量账单" : "CURSOR SPEND LEDGER"}</span>
        <div className="db-chrome-actions">
          <button type="button" className="db-text-btn" onClick={() => setLang(lang === "zh" ? "en" : "zh")}>
            {lang === "zh" ? "EN" : "中文"}
          </button>
          {view === "analysis" ? (
            <React.Fragment>
              <button type="button" className="db-text-btn">{t.exportImg}</button>
              <button type="button" className="db-text-btn" onClick={() => { setView("entry"); setSheetOpen(false); }}>
                {t.replaceCsv}
              </button>
            </React.Fragment>
          ) : (
            <button type="button" className="db-text-btn db-text-strong" onClick={() => setView("analysis")}>
              {t.backToAnalysis}
            </button>
          )}
        </div>
      </div>

      {view === "entry" ? (
        <article className="db-sheet db-sheet-entry">
          <div className="db-entry-top">
            <h1>{t.brand}</h1>
            <p>{t.tagline}</p>
          </div>

          <div className="db-rule" />

          <div className="db-entry-step">
            <div className="db-step-label">STEP 01</div>
            <div className="db-step-content">
              <h3>{t.step1Title.replace(/^1\.\s*/, "")}</h3>
              <p className="db-muted">{t.step1Sub}</p>

              <div className="db-dl-bar" ref={dlCalWrapRef}>
                <div className="db-pills">
                  {dlPresetIds.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={activeDlPreset === id ? "is-on" : ""}
                      onClick={() => {
                        setDlRange(d.presetRange(id, d.DOWNLOAD_BOUNDS, d.TODAY));
                        setDlCalOpen(false);
                      }}
                    >
                      {t.presets[id]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className={dlCalOpen ? "db-date-trigger is-open" : "db-date-trigger"}
                  onClick={() => setDlCalOpen((v) => !v)}
                >
                  <S.IconCalendar size={13} />
                  <span>{d.formatRange(dlRange.start, dlRange.end, lang)}</span>
                  <S.IconChevron size={11} dir={dlCalOpen ? "up" : "down"} />
                </button>
                {dlCalOpen && (
                  <S.RangePopover
                    theme="warm"
                    lang={lang}
                    range={dlRange}
                    bounds={d.DOWNLOAD_BOUNDS}
                    presetIds={dlPresetIds}
                    align="right"
                    onChange={setDlRange}
                    onClose={() => setDlCalOpen(false)}
                  />
                )}
              </div>

              <div className="db-dl-actions">
                <a className="db-primary-btn" href={exportUrl} target="_blank" rel="noopener noreferrer">
                  <S.IconDownload size={14} />
                  <span>{t.downloadBtn}（{d.diffDaysInclusive(dlRange.start, dlRange.end)} {t.days}）</span>
                </a>
                <a className="db-subtle-link" href="https://cursor.com/dashboard/usage" target="_blank" rel="noopener noreferrer">
                  {t.notLoggedIn}
                </a>
              </div>
            </div>
          </div>

          <div className="db-rule" />

          <div className="db-entry-step">
            <div className="db-step-label">STEP 02</div>
            <div className="db-step-content">
              <h3>{t.step2Title.replace(/^2\.\s*/, "")}</h3>
              <button type="button" className="db-dropzone" onClick={() => setView("analysis")}>
                <S.IconUpload size={18} />
                <div>
                  <div className="db-drop-main">{t.dropPrompt}</div>
                  <div className="db-drop-sub">{t.trySample}</div>
                </div>
              </button>
            </div>
          </div>

          <div className="db-sheet-foot">
            <span>{t.disclaimer}</span>
          </div>
        </article>
      ) : (
        <article className="db-sheet">
          <div className="db-sheet-top">
            <div className="db-range-wrap" ref={calWrapRef}>
              <button
                type="button"
                className={calOpen ? "db-period-btn is-open" : "db-period-btn"}
                aria-expanded={calOpen}
                onClick={() => setCalOpen((v) => !v)}
              >
                <S.IconCalendar size={14} />
                <span className="db-period-label">
                  {activePreset ? t.presets[activePreset] + " · " : ""}
                  {d.formatRange(range.start, range.end, lang)}
                </span>
                <S.IconChevron size={12} dir={calOpen ? "up" : "down"} />
              </button>
              {calOpen && (
                <S.RangePopover
                  theme="warm"
                  lang={lang}
                  range={range}
                  bounds={d.CSV_BOUNDS}
                  presetIds={presetIds}
                  align="left"
                  onChange={(next) => { setRange(next); setSelectedDate(null); }}
                  onClose={() => setCalOpen(false)}
                />
              )}
            </div>
            <span className="db-stamp">{lang === "zh" ? "本地价表估算 · 非账单" : "LOCAL ESTIMATE"}</span>
          </div>

          <div className="db-verdict-row">
            <div>
              <div className="db-k">{t.totalSpend}</div>
              <div className="db-total">{d.formatUsd(summary.total)}</div>
            </div>
            <div className="db-narrative">
              <p className="db-lead">
                {lang === "zh"
                  ? `${summary.dayCount} 天共 ${d.formatInt(summary.matchedEvents)} 次调用，活跃日均 ${d.formatUsd(summary.dailyAvg)}。`
                  : `${d.formatInt(summary.matchedEvents)} calls across ${summary.dayCount} days — ${d.formatUsd(summary.dailyAvg)} per active day.`}
              </p>
              <p className="db-sublead">{d.buildVerdict(summary, lang)}</p>
            </div>
          </div>

          <div className="db-pool-block">
            <div className="db-pool-bar" aria-hidden="true">
              <span className="db-seg-fp" style={{ width: (summary.fpShare * 100) + "%" }} />
              <span className="db-seg-api" style={{ width: (summary.apiShare * 100) + "%" }} />
            </div>
            <div className="db-pool-meta">
              <div>
                <i className="db-dot-fp" />
                <span>{t.fpPool}</span>
                <b>{d.formatUsd(summary.fp)}</b>
                <span className="db-pct">{d.formatPct(summary.fpShare)}</span>
              </div>
              <div>
                <i className="db-dot-api" />
                <span>{t.apiPool}</span>
                <b>{d.formatUsd(summary.api)}</b>
                <span className="db-pct">{d.formatPct(summary.apiShare)}</span>
              </div>
            </div>
          </div>

          <div className="db-skyline">
            <div className="db-sec-head">
              <span className="db-k">{t.trend}</span>
              {inspectedDay ? (
                <button type="button" className="db-day-chip" onClick={() => setSelectedDate(null)}>
                  <span>
                    {d.formatDay(inspectedDay.date, lang)}：{d.formatUsd(inspectedDay.cost)}
                    {inspectedDay.models[0] ? `（${inspectedDay.models[0].name} ${d.formatUsd(inspectedDay.models[0].cost)}）` : ""}
                  </span>
                  <S.IconX size={11} />
                </button>
              ) : summary.peakDay ? (
                <span className="db-muted-sm">
                  {t.peakDay} {d.formatDay(summary.peakDay.date, lang)} · {d.formatUsd(summary.peakDay.cost)}
                </span>
              ) : null}
            </div>
            <S.InteractiveChart
              days={summary.daily}
              metric="cost"
              mode="daily"
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              lang={lang}
              colors={chartColors}
              width={660}
              height={108}
              compact
            />
          </div>

          <div className="db-receipt">
            <div className="db-sec-head">
              <span className="db-k">{t.models}</span>
              <span className="db-muted-sm">{lang === "zh" ? "点任意一行展开算式" : "Click a row for pricing math"}</span>
            </div>

            <div className="db-lines">
              {(() => {
                const maxShare = Math.max(0.01, ...summary.models.map((x) => x.costShare));
                return visibleModels.map((m) => {
                  const open = expandedModel === m.name;
                  const barPct = Math.max(3, (m.costShare / maxShare) * 94);
                  return (
                    <div className={open ? "db-line is-open" : "db-line"} key={m.name}>
                      <button
                        type="button"
                        className="db-line-btn"
                        aria-expanded={open}
                        onClick={() => setExpandedModel(open ? null : m.name)}
                      >
                        <span className="db-line-name">
                          <i className={m.pool === "fp" ? "db-dot-fp" : "db-dot-api"} />
                          <span>{m.name}</span>
                        </span>
                        <span className="db-line-bar">
                          <span className={m.pool === "fp" ? "db-fill-fp" : "db-fill-api"} style={{ width: barPct + "%" }} />
                        </span>
                        <span className="db-line-ev">{d.formatInt(m.events)} {t.events}</span>
                        <span className="db-line-cost">
                          <b>{d.formatUsd(m.cost)}</b>
                          <span>{d.formatPct(m.costShare)}</span>
                        </span>
                        <S.IconChevron size={11} dir={open ? "up" : "down"} />
                      </button>
                      {open && (
                        <div className="db-line-math">
                          {["input", "cacheWrite", "cacheRead", "output"].map((k) => {
                            if (m.price.isAuto && k === "cacheWrite") return null;
                            const rate = k === "cacheWrite" && m.price.cacheWrite == null ? m.price.input : m.price[k];
                            return (
                              <div className="db-math-chip" key={k}>
                                <span>{t.parts[k]}</span>
                                <b>{d.formatUsd(m.parts[k])}</b>
                                <em>{d.formatTokens(m.tokens[k])} × ${rate}</em>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>

            {hiddenCount > 0 && (
              <button type="button" className="db-more-btn" onClick={() => setShowAll((v) => !v)}>
                {showAll ? t.collapseModels : `${t.showAllModels} ${summary.models.length} ${lang === "zh" ? "个模型" : "models"}`}
              </button>
            )}
          </div>

          <footer className="db-sheet-foot">
            <span className="db-foot-stats">
              {t.perEvent} <b>{d.formatUsd(summary.eventAvg)}</b>
              {" · "}{t.cacheRead} <b>{d.formatPct(summary.cacheReadShare)}</b>
              {" · "}{t.maxMode} <b>{d.formatPct(summary.maxShare)}</b>
            </span>
            <button type="button" className="db-foot-link" onClick={() => setSheetOpen(true)}>
              <span>{t.auditLink} · {summary.unmatchedEvents} {t.unmatchedShort}</span>
              <S.IconArrowUpRight size={12} />
            </button>
          </footer>

          {sheetOpen && (
            <div className="db-modal-backdrop" onClick={() => setSheetOpen(false)}>
              <div className="db-modal" role="dialog" aria-label={t.auditTitle} onClick={(e) => e.stopPropagation()}>
                <div className="db-modal-head">
                  <h3>{t.auditTitle}</h3>
                  <button type="button" className="db-close" onClick={() => setSheetOpen(false)} aria-label="Close">
                    <S.IconX size={14} />
                  </button>
                </div>
                <p className="db-muted">{t.policyNote}</p>
                <div className="db-modal-comp">
                  {summary.composition.map((c) => (
                    <div className="db-mc-item" key={c.key}>
                      <span>{t.parts[c.key]}</span>
                      <b>{d.formatUsd(c.cost)}</b>
                      <em>{d.formatPct(c.costShare)} · {d.formatTokens(c.tokens)} tokens</em>
                    </div>
                  ))}
                </div>
                {summary.unmatched.length > 0 && (
                  <div className="db-modal-unmatched">
                    <h4>{t.unmatchedShort} ({summary.unmatchedEvents} {t.events})</h4>
                    <p className="db-muted">{t.unmatchedNote}</p>
                    {summary.unmatched.map((u) => (
                      <div className="db-mu-row" key={u.name}>
                        <span>{u.name}</span>
                        <span>{u.events} {t.events} · $0.00</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </article>
      )}
    </div>
  );
}

window.DirectionB = DirectionB;
