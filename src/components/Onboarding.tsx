/**
 * 首次启动引导页：介绍产品六大功能，提供三条路径——
 * 开始填写档案（onStart）、加载演示数据（onDemo）、导入备份文件（onImportFile）。
 * App.tsx 依据 localStorage 的完成标记决定显示它还是主界面。
 */
import { useRef } from 'react';
import type { ThemeMode } from '../types';
import { Badge, Button, Disclaimer } from '../components/ui';
import { Icon, LogoMark, type IconName } from '../components/Icons';
import { ScoreRing, Sparkline } from '../components/Charts';

interface Props {
  theme: ThemeMode;
  onStart: () => void;
  onDemo: () => void;
  onImportFile: (file: File) => void;
  onAccount?: () => void;
}

const FEATURES: Array<{ icon: IconName; title: string; desc: string }> = [
  { icon: 'activity', title: '体检报告健康评分', desc: '按体格、代谢、肝肾、血液与生活方式加权，给出综合评分和维度表现。' },
  { icon: 'user', title: '标准化健康问卷', desc: '疾病史、吸烟饮酒、运动饮食、睡眠心理与健康目标，形成完整档案。' },
  { icon: 'upload', title: '报告归档与识别', desc: '拍照、上传或粘贴报告文字，自动识别常见指标，统一归档到健康记录。' },
  { icon: 'trend', title: '历年趋势与预测', desc: '把历次体检连成趋势线，计算年均变化，并预测未来 1–3 年走向。' },
  { icon: 'shield', title: '风险评估与筛查', desc: '识别可干预风险因素，给出预防建议、复查频率与个体化筛查计划。' },
  { icon: 'plan', title: '12 周干预计划', desc: '运动、饮食、睡眠、戒烟限酒与监测复查，按周打卡并跟踪执行情况。' },
];

export default function Onboarding({ theme, onStart, onDemo, onImportFile, onAccount }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="onboard">
      <div className="onboard-top">
        <div className="brand">
          <span className="brand-mark">
            <LogoMark size={20} />
          </span>
          <div>
            <div className="brand-name">康迹</div>
            <div className="brand-sub">个人健康管家</div>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Badge tone="neutral" dot={false}>
            <Icon name="lock" size={12} /> 本地优先
          </Badge>
          <Button variant="ghost" size="sm" icon="upload" onClick={() => fileRef.current?.click()}>
            导入备份
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportFile(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <div className="onboard-hero">
        <div>
          <span className="onboard-kicker">
            <Icon name="spark" size={13} />
            体检数据 · 风险评估 · 干预计划
          </span>
          <h1>
            把每一次体检，
            <br />
            变成看得见的<em>健康轨迹</em>。
          </h1>
          <p className="onboard-desc">
            上传体检报告、完成一次健康问卷，康迹会为你计算健康评分、分析历年指标变化、评估可干预风险，并生成一份能真正执行的 12 周健康计划。
          </p>
          <div className="onboard-actions">
            <Button variant="primary" icon="user" onClick={onStart}>
              开始建立健康档案
            </Button>
            <Button variant="outline" icon="eye" onClick={onDemo}>
              先看看示例
            </Button>
            {onAccount && (
              <Button variant="ghost" icon="lock" onClick={onAccount}>
                已有账号，登录同步
              </Button>
            )}
          </div>
          <div className="onboard-privacy">
            <Icon name="lock" />
            {onAccount
              ? '默认只保存在本机浏览器，无需注册账号；也可以登录账号，在多台设备间端到端加密同步。'
              : '所有数据只保存在本机浏览器，无需注册账号，也不会上传任何内容。'}
          </div>
        </div>

        <div className="onboard-visual" aria-hidden="true">
          <div className="visual-card visual-main">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <span className="tiny muted" style={{ fontWeight: 600 }}>
                综合健康评分
              </span>
              <Badge tone="good">良好</Badge>
            </div>
            <div className="visual-score">
              <ScoreRing score={82} grade="良好" theme={theme} size={132} />
              <div style={{ flex: 1, minWidth: 0 }}>
                {[
                  { label: '代谢健康', value: 78 },
                  { label: '心脑血管', value: 71 },
                  { label: '生活方式', value: 86 },
                ].map((d) => (
                  <div key={d.label} style={{ marginBottom: 8 }}>
                    <div className="row-between tiny muted" style={{ marginBottom: 3 }}>
                      <span>{d.label}</span>
                      <span className="tnum">{d.value}</span>
                    </div>
                    <div className="bar">
                      <div className="bar-fill" style={{ width: `${d.value}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="visual-mini">
              <div className="row-between tiny muted" style={{ marginBottom: 4 }}>
                <span>低密度脂蛋白趋势</span>
                <span>近 4 年</span>
              </div>
              <Sparkline values={[3.9, 3.6, 3.3, 3.1]} tone="good" width={262} height={38} />
            </div>
          </div>
          <div className="visual-card visual-float">
            <div className="row-between" style={{ marginBottom: 4 }}>
              <span className="tiny muted">本周运动</span>
              <Badge tone="good">已达标</Badge>
            </div>
            <div style={{ fontSize: 22, fontWeight: 740, letterSpacing: '-0.02em' }}>
              160
              <span className="unit" style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 500 }}>
                {' '}
                分钟
              </span>
            </div>
            <div className="tiny muted">目标 150 分钟 / 周</div>
          </div>
        </div>
      </div>

      <div className="onboard-features">
        <div className="feature-grid">
          {FEATURES.map((f) => (
            <div className="feature" key={f.title}>
              <div className="feature-icon">
                <Icon name={f.icon} />
              </div>
              <div className="feature-title">{f.title}</div>
              <div className="feature-desc">{f.desc}</div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 18 }}>
          <Disclaimer />
        </div>
      </div>
    </div>
  );
}
