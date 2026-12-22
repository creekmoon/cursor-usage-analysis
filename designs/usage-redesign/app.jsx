function App() {
  const DirectionA = window.DirectionA;
  const DirectionB = window.DirectionB;
  const DirectionC = window.DirectionC;

  return (
    <DesignCanvas>
      <DCSection
        id="analysis"
        title="彻底改版 · 三个方向（分析主界面）"
        subtitle="跳出旧长报表，把「花了多少、两池占比、钱怎么烧掉的」收束到一屏内。每张画板都可实时切时间范围、点模型/日期联动查账、点击「更换 CSV」切换导入态。"
        gap={56}
      >
        <DCArtboard
          id="studio-dark"
          label="A · 暗夜工作台（Cursor 双栏联动）"
          width={1140}
          height={760}
          style={{ height: "auto", overflow: "visible", background: "#0B0C10", borderRadius: 12 }}
        >
          <DirectionA initialView="analysis" screenLabel="A 暗夜工作台" />
        </DCArtboard>

        <DCArtboard
          id="editorial-ledger"
          label="B · 暖纸账单（苹果卡收据感 / 适合分享）"
          width={860}
          height={760}
          style={{ height: "auto", overflow: "visible", background: "#F2EDE4", borderRadius: 12 }}
        >
          <DirectionB initialView="analysis" screenLabel="B 暖纸账单" />
        </DCArtboard>

        <DCArtboard
          id="swiss-bento"
          label="C · 极简一屏 Bento（瑞士黑白 + 信号橙）"
          width={1140}
          height={760}
          style={{ height: "auto", overflow: "visible", background: "#F1F3F6", borderRadius: 12 }}
        >
          <DirectionC initialView="analysis" screenLabel="C 极简一屏 Bento" />
        </DCArtboard>
      </DCSection>

      <DCSection
        id="entry"
        title="导入前 · 选时间直接下载 CSV"
        subtitle="两步直达：先选时间区间（自动拼接 Cursor 导出链接的 UTC 起止时间），下载完拖入即算。"
        gap={56}
      >
        <DCArtboard
          id="entry-dark"
          label="A · 导入与选区间下载"
          width={1140}
          height={540}
          style={{ height: "auto", overflow: "visible", background: "#0B0C10", borderRadius: 12 }}
        >
          <DirectionA initialView="entry" screenLabel="A 导入下载" />
        </DCArtboard>

        <DCArtboard
          id="entry-warm"
          label="B · 导入与选区间下载"
          width={860}
          height={540}
          style={{ height: "auto", overflow: "visible", background: "#F2EDE4", borderRadius: 12 }}
        >
          <DirectionB initialView="entry" screenLabel="B 导入下载" />
        </DCArtboard>

        <DCArtboard
          id="entry-swiss"
          label="C · 导入与选区间下载"
          width={1140}
          height={540}
          style={{ height: "auto", overflow: "visible", background: "#F1F3F6", borderRadius: 12 }}
        >
          <DirectionC initialView="entry" screenLabel="C 导入下载" />
        </DCArtboard>
      </DCSection>
    </DesignCanvas>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App />);
