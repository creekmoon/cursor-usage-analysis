// Direction C: Swiss Crisp Bento — High-contrast monochrome + signal vermilion, 1-screen grid.

function DirectionC({ initialView = "analysis", screenLabel = "C · 极简一屏 Bento" }) {
  const d = window.RedesignData;
  const S = window.RedesignShared;

  const [lang, setLang] = React.useState("zh");
  const [view, setView] = React.useState(initialView);
  const [range, setRange] = React.useState(() => d.presetRange("all", d.CSV_BOUNDS, d.TODAY));
  const [dlRange, setDlRange] = React.useState(() => d.presetRange("d30", d.DOWNLOAD_BOUNDS, d.TODAY));
  const [calOpen, setCalOpen] = React.useState(false);
  const [dlCalOpen, setDlCalOpen] = React.useState(false);
  const [chartMode, setChartMode] = React.useState("daily");
  const [metric, setMetric] = React.useState("cost");
  const [rightTab, setRightTab] = React.useState("models");
  const [selectedModel, setSelectedModel] = React.useState(null);
  const [selectedDate, setSelectedDate] = React.useState(null);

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
  const presetIds = ["d7", "d30", "month", "all"];
  const dlPresetIds = ["d7", "d30", "month", "d90"];
  const activePreset = d.matchPreset(range, presetIds, d.CSV_BOUNDS, d.TODAY);
  const activeDlPreset = d.matchPreset(dlRange, dlPresetIds, d.DOWNLOAD_BOUNDS, d.TODAY);

  const summary = React.useMemo(
    () => d.summarize(range.start, range.end, selectedModel),
    [range.start, range.end, selectedModel]
  );

  const inspectedDay = selectedDate
    ? summary.daily.find((day) => day.date === selectedDate) || null
    : null;

  const chartColors = {
    fp: "#14161A",
    api: "#DC4A25",
    line: "#14161A",
    area: "rgba(20, 22, 26, 0.08)",
    grid: "#EBEDF0",
    axis: "#8A909B",
    hair: "rgba(20, 22, 26, 0.35)",
    dotStroke: "#FFFFFF",
    tipBg: "#14161A",
    tipInk: "#FFFFFF",
    tipSub: "#A3AAB4",
    tipBorder: "#14161A"
  };

  const exportUrl = d.buildCursorExportUrl(dlRange.start, dlRange.end);

  return (
    <div className={view === "entry" ? "dx-shell is-entry" : "dx-shell"} data-screen-label={screenLabel} lang={lang === "zh" ? "zh-CN" : "en"}>
      <header className="dx-bar">
        <div className="dx-bar-left">
          <span className="dx-mark" aria-hidden="true" />
          <span className="dx-brand">{t.brand}</span>
        </div>

        {view === "analysis" && (
          <div className="dx-time-pill" ref={calWrapRef}>
            {presetIds.map((id) => (
              <button
                key={id}
                type="button"
                className={activePreset === id ? "dx-tp-btn is-on" : "dx-tp-btn"}
                onClick={() => {
                  setRange(d.presetRange(id, d.CSV_BOUNDS, d.TODAY));
                  setSelectedDate(null);
                  setCalOpen(false);
                }}
              >
                {t.presets[id]}
              </button>
            ))}
            <span className="dx-tp-div" aria-hidden="true" />
            <button
              type="button"
              className={calOpen ? "dx-tp-cal is-open" : "dx-tp-cal"}
              aria-expanded={calOpen}
              onClick={() => setCalOpen((v) => !v)}
            >
              <S.IconCalendar size={13} />
              <span>{d.formatShortSlash(range.start)} – {d.formatShortSlash(range.end)}</span>
              <S.IconChevron size={11} dir={calOpen ? "up" : "down"} />
            </button>
            {calOpen && (
              <S.RangePopover
                theme="swiss"
                lang={lang}
                range={range}
                bounds={d.CSV_BOUNDS}
                presetIds={presetIds}
                align="right"
                onChange={(next) => { setRange(next); setSelectedDate(null); }}
                onClose={() => setCalOpen(false)}
              />
            )}
          </div>
        )}

        <div className="dx-bar-right">
          <button type="button" className="dx-btn-ghost" onClick={() => setLang(lang === "zh" ? "en" : "zh")}>
            {lang === "zh" ? "EN" : "中"}
          </button>
          {view === "analysis" ? (
            <React.Fragment>
              <button type="button" className="dx-btn">
                <S.IconImage size={13} />
                <span>{t.exportImg}</span>
              </button>
              <button type="button" className="dx-btn dx-btn-ink" onClick={() => setView("entry")}>
                <span>{t.replaceCsv}</span>
              </button>
            </React.Fragment>
          ) : (
            <button type="button" className="dx-btn dx-btn-ink" onClick={() => setView("analysis")}>
              <span>{t.backToAnalysis}</span>
            </button>
          )}
        </div>
      </header>

      {view === "entry" ? (
        <div className="dx-entry">
          <div className="dx-entry-banner">
            <h2>{t.tagline}</h2>
            <span>{t.disclaimer}</span>
          </div>

          <div className="dx-entry-grid">
            <section className="dx-tile dx-entry-tile">
              <div className="dx-tile-k">01 · {lang === "zh" ? "选区间导出" : "PICK RANGE & EXPORT"}</div>
              <h3>{t.step1Title.replace(/^1\.\s*/, "")}</h3>
              <p className="dx-muted">{t.step1Sub}</p>

              <div className="dx-dl-controls" ref={dlCalWrapRef}>
                <div className="dx-dl-pills">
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
                  className={dlCalOpen ? "dx-date-box is-open" : "dx-date-box"}
                  onClick={() => setDlCalOpen((v) => !v)}
                >
                  <S.IconCalendar size={14} />
                  <span>{d.formatRange(dlRange.start, dlRange.end, lang)}</span>
                  <em>{d.diffDaysInclusive(dlRange.start, dlRange.end)} {t.days}</em>
                  <S.IconChevron size={11} dir={dlCalOpen ? "up" : "down"} />
                </button>
                {dlCalOpen && (
                  <S.RangePopover
                    theme="swiss"
                    lang={lang}
                    range={dlRange}
                    bounds={d.DOWNLOAD_BOUNDS}
                    presetIds={dlPresetIds}
                    align="left"
                    onChange={setDlRange}
                    onClose={() => setDlCalOpen(false)}
                  />
                )}
              </div>

              <a className="dx-cta-main" href={exportUrl} target="_blank" rel="noopener noreferrer">
                <S.IconDownload size={14} />
                <span>{t.downloadBtn}</span>
              </a>
              <a className="dx-help-link" href="https://cursor.com/dashboard/usage" target="_blank" rel="noopener noreferrer">
                {t.notLoggedIn} <S.IconArrowUpRight size={12} />
              </a>
            </section>

            <section className="dx-tile dx-entry-tile">
              <div className="dx-tile-k">02 · {lang === "zh" ? "拖入即算" : "DROP & CALCULATE"}</div>
              <h3>{t.step2Title.replace(/^2\.\s*/, "")}</h3>
              <p className="dx-muted">{t.step2Sub}</p>

              <button type="button" className="dx-drop" onClick={() => setView("analysis")}>
                <span className="dx-drop-ico"><S.IconUpload size={20} /></span>
                <b>{t.dropPrompt}</b>
                <span>{t.trySample}</span>
              </button>
            </section>
          </div>
        </div>
      ) : (
        <div className="dx-bento">
          <div className="dx-row-top">
            <section className="dx-tile dx-tile-hero">
              <div className="dx-tile-head">
                <span className="dx-tile-k">{t.totalSpend}</span>
                <span className="dx-tag">{summary.dayCount} {t.days}</span>
              </div>
              <div className="dx-total">{d.formatUsd(summary.total)}</div>
              <p className="dx-verdict">{d.buildVerdict(summary, lang)}</p>
              <div className="dx-hero-foot">
                <span>{t.dailyAvg} <b>{d.formatUsd(summary.dailyAvg)}</b></span>
                <span>{t.perEvent} <b>{d.formatUsd(summary.eventAvg)}</b></span>
                <span><b>{d.formatInt(summary.matchedEvents)}</b> {t.events}</span>
              </div>
            </section>

            <section className="dx-tile dx-tile-pools">
              <div className="dx-tile-head">
                <span className="dx-tile-k">{lang === "zh" ? "两个用量池" : "QUOTA POOLS"}</span>
                <span className="dx-muted-xs">{lang === "zh" ? "额度互不共用" : "Separate pools"}</span>
              </div>

              <div className="dx-pool-bars">
                <div className="dx-pcard">
                  <div className="dx-pc-top">
                    <span><i className="dx-dot is-fp" />{t.fpPool}</span>
                    <b>{d.formatPct(summary.fpShare)}</b>
                  </div>
                  <div className="dx-pc-val">{d.formatUsd(summary.fp)}</div>
                  <div className="dx-pc-track"><span className="is-fp" style={{ width: (summary.fpShare * 100) + "%" }} /></div>
                  <div className="dx-pc-sub">{d.formatInt(summary.fpEvents)} {t.events} · {t.fpSub}</div>
                </div>

                <div className="dx-pcard">
                  <div className="dx-pc-top">
                    <span><i className="dx-dot is-api" />{t.apiPool}</span>
                    <b className="is-api-text">{d.formatPct(summary.apiShare)}</b>
                  </div>
                  <div className="dx-pc-val">{d.formatUsd(summary.api)}</div>
                  <div className="dx-pc-track"><span className="is-api" style={{ width: (summary.apiShare * 100) + "%" }} /></div>
                  <div className="dx-pc-sub">{d.formatInt(summary.apiEvents)} {t.events} · {t.apiSub}</div>
                </div>
              </div>
            </section>

            <section className="dx-tile dx-tile-anat">
              <div className="dx-tile-head">
                <span className="dx-tile-k">{t.costAnatomy}</span>
                <span className="dx-badge-max">Max {d.formatPct(summary.maxShare)}</span>
              </div>
              <div className="dx-anat-bar">
                {summary.composition.map((c) => (
                  <span key={c.key} className={"dx-as is-" + c.key} style={{ width: (c.costShare * 100) + "%" }} />
                ))}
              </div>
              <div className="dx-anat-grid">
                {summary.composition.map((c) => (
                  <div className="dx-ag-item" key={c.key}>
                    <span><i className={"dx-ad is-" + c.key} />{t.parts[c.key]}</span>
                    <b>{d.formatPct(c.costShare)}</b>
                  </div>
                ))}
              </div>
              <div className="dx-anat-foot">
                {t.cacheHit} <b>{d.formatPct(summary.cacheHitRate)}</b>
              </div>
            </section>
          </div>

          <div className="dx-row-bot">
            <section className="dx-tile dx-tile-chart">
              <div className="dx-tile-head">
                <div className="dx-ch-left">
                  <span className="dx-tile-k">{selectedModel ? `${selectedModel} · ${t.trend}` : t.trend}</span>
                  {selectedModel && (
                    <button type="button" className="dx-chip-clear" onClick={() => setSelectedModel(null)}>
                      <S.IconX size={11} /> {t.clearFilter}
                    </button>
                  )}
                  {inspectedDay && !selectedModel && (
                    <button type="button" className="dx-chip-day" onClick={() => setSelectedDate(null)}>
                      <span>
                        {d.formatDay(inspectedDay.date, lang)} · {d.formatUsd(inspectedDay.cost)}
                        {inspectedDay.models[0] ? ` (${inspectedDay.models[0].name})` : ""}
                      </span>
                      <S.IconX size={11} />
                    </button>
                  )}
                </div>
                <div className="dx-ch-tools">
                  <div className="dx-mini-seg">
                    <button type="button" className={chartMode === "daily" ? "is-on" : ""} onClick={() => setChartMode("daily")}>{t.daily}</button>
                    <button type="button" className={chartMode === "cumulative" ? "is-on" : ""} onClick={() => setChartMode("cumulative")}>{t.cumulative}</button>
                  </div>
                  <div className="dx-mini-seg">
                    <button type="button" className={metric === "cost" ? "is-on" : ""} onClick={() => setMetric("cost")}>{t.costMetric}</button>
                    <button type="button" className={metric === "tokens" ? "is-on" : ""} onClick={() => setMetric("tokens")}>{t.tokenMetric}</button>
                    <button type="button" className={metric === "events" ? "is-on" : ""} onClick={() => setMetric("events")}>{t.eventMetric}</button>
                  </div>
                </div>
              </div>

              <S.InteractiveChart
                days={summary.daily}
                metric={metric}
                mode={chartMode}
                filterModel={selectedModel}
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                lang={lang}
                colors={chartColors}
                width={610}
                height={232}
              />

              <div className="dx-ch-foot">
                <span className="dx-legend">
                  <span><i className="dx-dot is-fp" />{t.fpPool}</span>
                  <span><i className="dx-dot is-api" />{t.apiPool}</span>
                </span>
                <span className="dx-muted-xs">{t.clickInspect}</span>
              </div>
            </section>

            <section className="dx-tile dx-tile-side">
              <div className="dx-tile-head">
                <div className="dx-tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={rightTab === "models"} className={rightTab === "models" ? "is-on" : ""} onClick={() => setRightTab("models")}>
                    {t.modelsShort}
                  </button>
                  <button type="button" role="tab" aria-selected={rightTab === "math"} className={rightTab === "math" ? "is-on" : ""} onClick={() => setRightTab("math")}>
                    {t.auditLink}
                  </button>
                  <button type="button" role="tab" aria-selected={rightTab === "unmatched"} className={rightTab === "unmatched" ? "is-on" : ""} onClick={() => setRightTab("unmatched")}>
                    {t.unmatchedShort} ({summary.unmatchedEvents})
                  </button>
                </div>
              </div>

              {rightTab === "models" && (
                <div className="dx-mlist">
                  {(() => {
                    const maxShare = Math.max(0.01, ...summary.models.map((x) => x.costShare));
                    return summary.models.map((m) => {
                      const active = selectedModel === m.name;
                      const barPct = Math.max(3, (m.costShare / maxShare) * 96);
                      return (
                        <button
                          key={m.name}
                          type="button"
                          className={active ? "dx-mrow is-active" : "dx-mrow"}
                          onClick={() => { setSelectedDate(null); setSelectedModel(active ? null : m.name); }}
                        >
                          <div className="dx-mr-top">
                            <span className="dx-mr-name">
                              <i className={"dx-dot " + (m.pool === "fp" ? "is-fp" : "is-api")} />
                              {m.name}
                            </span>
                            <span className="dx-mr-cost">
                              <b>{d.formatUsd(m.cost)}</b>
                              <em>{d.formatPct(m.costShare)}</em>
                            </span>
                          </div>
                          <div className="dx-mr-bot">
                            <span className="dx-mr-track">
                              <span className={m.pool === "fp" ? "is-fp" : "is-api"} style={{ width: barPct + "%" }} />
                            </span>
                            <span className="dx-mr-meta">{d.formatInt(m.events)} {t.events} · {d.formatTokens(m.totalTokens)}</span>
                          </div>
                        </button>
                      );
                    });
                  })()}
                </div>
              )}

              {rightTab === "math" && (
                <div className="dx-math-pane">
                  <p className="dx-muted-xs">{t.auditNote}</p>
                  <table className="dx-table">
                    <thead>
                      <tr>
                        <th>{t.modelsShort}</th>
                        <th className="num">{t.parts.cacheRead}</th>
                        <th className="num">{t.parts.output}</th>
                        <th className="num">{t.costMetric}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.models.map((m) => (
                        <tr key={m.name}>
                          <td>{m.name}</td>
                          <td className="num">{d.formatUsd(m.parts.cacheRead)}</td>
                          <td className="num">{d.formatUsd(m.parts.output)}</td>
                          <td className="num dx-b">{d.formatUsd(m.cost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {rightTab === "unmatched" && (
                <div className="dx-unmatched-pane">
                  <p className="dx-muted-xs">{t.unmatchedNote}</p>
                  {summary.unmatched.map((u) => (
                    <div className="dx-u-card" key={u.name}>
                      <b>{u.name}</b>
                      <span>{u.events} {t.events} · {d.formatTokens(u.totalTokens)} tokens · $0.00</span>
                    </div>
                  ))}
                  <p className="dx-policy-xs">{t.policyNote}</p>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

window.DirectionC = DirectionC;
