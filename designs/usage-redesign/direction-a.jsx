// Direction A: Studio Dark — Cursor / Linear-inspired two-column dark cockpit.

function DirectionA({ initialView = "analysis", screenLabel = "A · 暗夜工作台" }) {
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
  const [rankBy, setRankBy] = React.useState("cost");
  const [selectedModel, setSelectedModel] = React.useState(null);
  const [selectedDate, setSelectedDate] = React.useState(null);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [loginHint, setLoginHint] = React.useState(false);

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

  const inspectedModel = selectedModel
    ? summary.models.find((m) => m.name === selectedModel) || null
    : null;
  const inspectedDay = selectedDate
    ? summary.daily.find((day) => day.date === selectedDate) || null
    : null;

  const sortedModels = React.useMemo(() => {
    const list = summary.models.slice();
    if (rankBy === "tokens") list.sort((a, b) => b.totalTokens - a.totalTokens);
    return list;
  }, [summary.models, rankBy]);

  const chartColors = {
    fp: "#E68A52",
    api: "#6097CE",
    line: "#E68A52",
    area: "rgba(230, 138, 82, 0.16)",
    grid: "rgba(255, 255, 255, 0.06)",
    axis: "#6F7785",
    hair: "rgba(255, 255, 255, 0.35)",
    dotStroke: "#13151B",
    tipBg: "#1C1F27",
    tipInk: "#F3F4F6",
    tipSub: "#9CA3AF",
    tipBorder: "rgba(255, 255, 255, 0.14)"
  };

  function handleRangeChange(next) {
    setRange(next);
    setSelectedDate(null);
  }

  function toggleModel(name) {
    setSelectedDate(null);
    setSelectedModel((prev) => (prev === name ? null : name));
  }

  function handleSelectDate(iso) {
    setSelectedModel(null);
    setSelectedDate(iso);
  }

  const exportUrl = d.buildCursorExportUrl(dlRange.start, dlRange.end);

  return (
    <div className={view === "entry" ? "da-shell is-entry" : "da-shell"} data-screen-label={screenLabel} lang={lang === "zh" ? "zh-CN" : "en"}>
      <header className="da-bar">
        <div className="da-bar-left">
          <span className="da-dot" aria-hidden="true" />
          <span className="da-brand">{t.brand}</span>
          {view === "analysis" && (
            <span className="da-file-pill">{d.FILE_NAME}</span>
          )}
        </div>

        <div className="da-bar-right">
          {view === "analysis" && (
            <div className="da-time-group" ref={calWrapRef}>
              <div className="da-seg" role="group" aria-label="Range presets">
                {presetIds.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={activePreset === id ? "is-on" : ""}
                    onClick={() => {
                      handleRangeChange(d.presetRange(id, d.CSV_BOUNDS, d.TODAY));
                      setCalOpen(false);
                    }}
                  >
                    {t.presets[id]}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={calOpen ? "da-cal-btn is-open" : "da-cal-btn"}
                aria-expanded={calOpen}
                onClick={() => setCalOpen((v) => !v)}
              >
                <S.IconCalendar size={13} />
                <span>{d.formatRange(range.start, range.end, lang)}</span>
                <S.IconChevron size={11} dir={calOpen ? "up" : "down"} />
              </button>
              {calOpen && (
                <S.RangePopover
                  theme="dark"
                  lang={lang}
                  range={range}
                  bounds={d.CSV_BOUNDS}
                  presetIds={presetIds}
                  align="right"
                  onChange={handleRangeChange}
                  onClose={() => setCalOpen(false)}
                />
              )}
            </div>
          )}

          <div className="da-seg da-lang" role="group" aria-label="Language">
            <button type="button" className={lang === "zh" ? "is-on" : ""} onClick={() => setLang("zh")}>中</button>
            <button type="button" className={lang === "en" ? "is-on" : ""} onClick={() => setLang("en")}>EN</button>
          </div>

          {view === "analysis" ? (
            <React.Fragment>
              <button type="button" className="da-btn">
                <S.IconImage size={13} />
                <span>{t.exportImg}</span>
              </button>
              <button type="button" className="da-btn" onClick={() => { setView("entry"); setDrawerOpen(false); }}>
                <span>{t.replaceCsv}</span>
              </button>
            </React.Fragment>
          ) : (
            <button type="button" className="da-btn da-btn-accent" onClick={() => setView("analysis")}>
              <span>{t.backToAnalysis}</span>
            </button>
          )}
        </div>
      </header>

      {view === "entry" ? (
        <div className="da-entry">
          <div className="da-entry-head">
            <h2>{t.brand}</h2>
            <p>{t.tagline}</p>
          </div>

          <div className="da-entry-grid">
            <div className="da-step-card">
              <div className="da-step-num">01</div>
              <h3>{t.step1Title.replace(/^1\.\s*/, "")}</h3>
              <p className="da-step-sub">{t.step1Sub}</p>

              <div className="da-dl-picker" ref={dlCalWrapRef}>
                <div className="da-seg da-seg-full">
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
                  className={dlCalOpen ? "da-cal-btn da-cal-wide is-open" : "da-cal-btn da-cal-wide"}
                  onClick={() => setDlCalOpen((v) => !v)}
                >
                  <S.IconCalendar size={14} />
                  <span>{d.formatRange(dlRange.start, dlRange.end, lang)}</span>
                  <span className="da-cal-days">{d.diffDaysInclusive(dlRange.start, dlRange.end)} {t.days}</span>
                  <S.IconChevron size={11} dir={dlCalOpen ? "up" : "down"} />
                </button>
                {dlCalOpen && (
                  <S.RangePopover
                    theme="dark"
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

              <a className="da-primary-cta" href={exportUrl} target="_blank" rel="noopener noreferrer">
                <S.IconDownload size={14} />
                <span>{t.downloadBtn}</span>
              </a>

              <div className="da-url-preview" title={exportUrl}>
                <span>cursor.com/.../export-usage-events-csv?</span>
                <b>{dlRange.start} → {dlRange.end}</b>
              </div>

              <button type="button" className="da-ghost-link" onClick={() => setLoginHint((v) => !v)}>
                <span>{t.notLoggedIn}</span>
                <S.IconArrowUpRight size={12} />
              </button>
              {loginHint && (
                <p className="da-login-tip">
                  {lang === "zh"
                    ? "前往 cursor.com/dashboard/usage 登录后，选择对应时间范围点击 Export CSV 即可。"
                    : "Sign in at cursor.com/dashboard/usage, pick your range, and click Export CSV."}
                </p>
              )}
            </div>

            <div className="da-step-card da-drop-card">
              <div className="da-step-num">02</div>
              <h3>{t.step2Title.replace(/^2\.\s*/, "")}</h3>
              <p className="da-step-sub">{t.step2Sub}</p>

              <button type="button" className="da-dropzone" onClick={() => setView("analysis")}>
                <span className="da-drop-icon"><S.IconUpload size={20} /></span>
                <span className="da-drop-title">{t.dropPrompt}</span>
                <span className="da-drop-meta">{t.trySample}</span>
              </button>

              <p className="da-entry-foot">{t.disclaimer}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="da-body">
          <aside className="da-left">
            <div className="da-hero">
              <div className="da-k-row">
                <span className="da-k">{t.totalSpend}</span>
                <span className="da-span-tag">{summary.dayCount} {t.days} · {d.formatInt(summary.matchedEvents)} {t.events}</span>
              </div>
              <div className="da-total">{d.formatUsd(summary.total)}</div>

              <div className="da-pool-bar" aria-hidden="true">
                <span className="da-pool-fp" style={{ width: (summary.fpShare * 100) + "%" }} />
                <span className="da-pool-api" style={{ width: (summary.apiShare * 100) + "%" }} />
              </div>

              <div className="da-pools">
                <div className="da-pool-item">
                  <div className="da-pool-lbl"><i className="da-sw is-fp" />{t.fpPool}</div>
                  <div className="da-pool-val">{d.formatUsd(summary.fp)} <span>{d.formatPct(summary.fpShare)}</span></div>
                  <div className="da-pool-sub">{t.fpSub}</div>
                </div>
                <div className="da-pool-item">
                  <div className="da-pool-lbl"><i className="da-sw is-api" />{t.apiPool}</div>
                  <div className="da-pool-val">{d.formatUsd(summary.api)} <span>{d.formatPct(summary.apiShare)}</span></div>
                  <div className="da-pool-sub">{t.apiSub}</div>
                </div>
              </div>

              <div className="da-mini-stats">
                <div>
                  <span>{t.dailyAvg}</span>
                  <b>{d.formatUsd(summary.dailyAvg)}</b>
                </div>
                <div>
                  <span>{t.perEvent}</span>
                  <b>{d.formatUsd(summary.eventAvg)}</b>
                </div>
                <div>
                  <span>{t.maxMode}</span>
                  <b>{d.formatPct(summary.maxShare)}</b>
                </div>
              </div>
            </div>

            <div className="da-inspector">
              {inspectedModel ? (
                <div className="da-insp-inner">
                  <div className="da-insp-head">
                    <div>
                      <span className="da-k">{t.billingMath}</span>
                      <h4>{inspectedModel.name}</h4>
                    </div>
                    <button type="button" className="da-clear" onClick={() => setSelectedModel(null)}>
                      <S.IconX size={12} /> {t.clearFilter}
                    </button>
                  </div>
                  <div className="da-insp-summary">
                    <b>{d.formatUsd(inspectedModel.cost)}</b>
                    <span>{d.formatInt(inspectedModel.events)} {t.events} · {d.formatTokens(inspectedModel.totalTokens)} tokens</span>
                  </div>
                  <div className="da-math-list">
                    {["cacheRead", "output", "input", "cacheWrite"].map((k) => {
                      const cost = inspectedModel.parts[k];
                      const toks = inspectedModel.tokens[k];
                      const rate = k === "cacheWrite" && inspectedModel.price.cacheWrite == null
                        ? inspectedModel.price.input
                        : inspectedModel.price[k];
                      if (inspectedModel.price.isAuto && k === "cacheWrite") return null;
                      return (
                        <div className="da-math-row" key={k}>
                          <span>{t.parts[k]}</span>
                          <span className="da-mono">{d.formatTokens(toks)} × ${rate}</span>
                          <b className="da-mono">{d.formatUsd(cost)}</b>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : inspectedDay ? (
                <div className="da-insp-inner">
                  <div className="da-insp-head">
                    <div>
                      <span className="da-k">{d.formatDay(inspectedDay.date, lang)}</span>
                      <h4>{d.formatUsd(inspectedDay.cost)}</h4>
                    </div>
                    <button type="button" className="da-clear" onClick={() => setSelectedDate(null)}>
                      <S.IconX size={12} /> {t.clearFilter}
                    </button>
                  </div>
                  <div className="da-insp-summary">
                    <span>{d.formatInt(inspectedDay.events)} {t.events} · {d.formatTokens(inspectedDay.tokens)} tokens</span>
                  </div>
                  <div className="da-math-list">
                    {inspectedDay.models.slice(0, 5).map((m) => (
                      <div className="da-math-row" key={m.name}>
                        <span><i className={"da-sw " + (m.pool === "fp" ? "is-fp" : "is-api")} />{m.name}</span>
                        <span className="da-mono">{m.events} {t.events}</span>
                        <b className="da-mono">{d.formatUsd(m.cost)}</b>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="da-insp-inner">
                  <p className="da-verdict">{d.buildVerdict(summary, lang)}</p>
                  <div className="da-anatomy">
                    <div className="da-k-row">
                      <span className="da-k">{t.costAnatomy}</span>
                      <span className="da-k">{t.cacheHit} {d.formatPct(summary.cacheHitRate)}</span>
                    </div>
                    <div className="da-anat-bar">
                      {summary.composition.map((c) => (
                        <span key={c.key} className={"da-anat-seg is-" + c.key} style={{ width: (c.costShare * 100) + "%" }} />
                      ))}
                    </div>
                    <div className="da-anat-legend">
                      {summary.composition.map((c) => (
                        <span key={c.key}>
                          <i className={"da-anat-dot is-" + c.key} />
                          {t.parts[c.key]} <b>{d.formatPct(c.costShare)}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div className="da-insp-foot">
                <span className="da-hint">{t.clickInspect}</span>
                <button type="button" className="da-audit-btn" onClick={() => setDrawerOpen(true)}>
                  {t.auditLink} · {summary.unmatchedEvents} {t.unmatchedShort}
                  <S.IconArrowUpRight size={12} />
                </button>
              </div>
            </div>
          </aside>

          <main className="da-right">
            <section className="da-panel da-chart-panel">
              <div className="da-panel-head">
                <div className="da-panel-title">
                  <h3>{selectedModel ? `${selectedModel} · ${t.trend}` : t.trend}</h3>
                  {summary.peakDay && !selectedModel && (
                    <span className="da-peak">{t.peakDay} {d.formatDay(summary.peakDay.date, lang)} {d.formatUsd(summary.peakDay.cost)}</span>
                  )}
                </div>
                <div className="da-panel-tools">
                  <div className="da-seg">
                    <button type="button" className={chartMode === "daily" ? "is-on" : ""} onClick={() => setChartMode("daily")}>{t.daily}</button>
                    <button type="button" className={chartMode === "cumulative" ? "is-on" : ""} onClick={() => setChartMode("cumulative")}>{t.cumulative}</button>
                  </div>
                  <div className="da-seg">
                    <button type="button" className={metric === "cost" ? "is-on" : ""} onClick={() => setMetric("cost")}>{t.costMetric}</button>
                    <button type="button" className={metric === "tokens" ? "is-on" : ""} onClick={() => setMetric("tokens")}>{t.tokenMetric}</button>
                  </div>
                </div>
              </div>
              <S.InteractiveChart
                days={summary.daily}
                metric={metric}
                mode={chartMode}
                filterModel={selectedModel}
                selectedDate={selectedDate}
                onSelectDate={handleSelectDate}
                lang={lang}
                colors={chartColors}
                width={640}
                height={188}
              />
            </section>

            <section className="da-panel da-models-panel">
              <div className="da-panel-head">
                <h3>{t.models}</h3>
                <div className="da-seg">
                  <button type="button" className={rankBy === "cost" ? "is-on" : ""} onClick={() => setRankBy("cost")}>{t.byCost}</button>
                  <button type="button" className={rankBy === "tokens" ? "is-on" : ""} onClick={() => setRankBy("tokens")}>{t.byTokens}</button>
                </div>
              </div>
              <div className="da-model-list">
                {(() => {
                  const maxShare = Math.max(0.01, ...sortedModels.map((x) => (rankBy === "tokens" ? x.tokenShare : x.costShare)));
                  return sortedModels.map((m) => {
                    const share = rankBy === "tokens" ? m.tokenShare : m.costShare;
                    const barPct = Math.max(3, (share / maxShare) * 96);
                    const active = selectedModel === m.name;
                    return (
                      <button
                        key={m.name}
                        type="button"
                        className={active ? "da-mrow is-active" : "da-mrow"}
                        onClick={() => toggleModel(m.name)}
                      >
                        <span className="da-mname">
                          <i className={"da-sw " + (m.pool === "fp" ? "is-fp" : "is-api")} />
                          <span>{m.name}</span>
                        </span>
                        <span className="da-mbar">
                          <span className={"da-mfill " + (m.pool === "fp" ? "is-fp" : "is-api")} style={{ width: barPct + "%" }} />
                        </span>
                        <span className="da-mval">
                          <b>{rankBy === "tokens" ? d.formatTokens(m.totalTokens) : d.formatUsd(m.cost)}</b>
                          <span>{d.formatPct(share)}</span>
                        </span>
                        <span className="da-mev">{d.formatInt(m.events)} {t.events}</span>
                      </button>
                    );
                  });
                })()}
              </div>
            </section>
          </main>

          {drawerOpen && (
            <div className="da-drawer-backdrop" onClick={() => setDrawerOpen(false)}>
              <div className="da-drawer" role="dialog" aria-label={t.auditTitle} onClick={(e) => e.stopPropagation()}>
                <div className="da-drawer-head">
                  <div>
                    <h3>{t.auditTitle}</h3>
                    <p>{t.auditNote}</p>
                  </div>
                  <button type="button" className="da-icon-close" onClick={() => setDrawerOpen(false)} aria-label="Close">
                    <S.IconX size={15} />
                  </button>
                </div>
                <div className="da-drawer-body">
                  <table className="da-table">
                    <thead>
                      <tr>
                        <th>{t.modelsShort}</th>
                        <th className="num">{t.parts.input}</th>
                        <th className="num">{t.parts.cacheWrite}</th>
                        <th className="num">{t.parts.cacheRead}</th>
                        <th className="num">{t.parts.output}</th>
                        <th className="num">{t.costMetric}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.models.map((m) => (
                        <tr key={m.name}>
                          <td>{m.name}</td>
                          <td className="num">{d.formatUsd(m.parts.input)}</td>
                          <td className="num">{d.formatUsd(m.parts.cacheWrite)}</td>
                          <td className="num">{d.formatUsd(m.parts.cacheRead)}</td>
                          <td className="num">{d.formatUsd(m.parts.output)}</td>
                          <td className="num da-b">{d.formatUsd(m.cost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {summary.unmatched.length > 0 && (
                    <div className="da-unmatched">
                      <h4>{t.unmatchedShort} ({summary.unmatchedEvents} {t.events})</h4>
                      <p>{t.unmatchedNote}</p>
                      {summary.unmatched.map((u) => (
                        <div className="da-u-row" key={u.name}>
                          <span>{u.name}</span>
                          <span>{u.events} {t.events} · {d.formatTokens(u.totalTokens)} tokens · $0.00</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="da-policy-foot">{t.policyNote}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

window.DirectionA = DirectionA;
