import React from 'react';
import {Icon, type IconName} from './Icon';
import {answer, citations, documentPreview, question as defaultQuestion, recentDocs, sources, suggestions, tenant, type SourceKind} from './data';
import {APP_HEIGHT, APP_WIDTH, theme} from './theme';

/**
 * Demo app "Wissensdatenbank" (made up). Shows only what it is told and moves nothing by itself,
 * so that a photo of it always looks the same.
 */
export type KnowledgeAppView = 'sources' | 'ask' | 'answer';

export type KnowledgeAppProps = {
  readonly view: KnowledgeAppView;
  /** Text in the search field. Parts of it look like typing. */
  readonly query?: string;
  readonly showCaret?: boolean;
  /** The search field has the focus (ring). */
  readonly inputFocused?: boolean;
  /** The button "Fragen" is pressed. */
  readonly submitPressed?: boolean;
  /** 0..1: how far the documents are read in (view of the sources). */
  readonly indexProgress?: number;
  /** 0..1: how much of the answer is visible. */
  readonly answerProgress?: number;
  /** How many sources are visible (0..2). */
  readonly visibleCitations?: number;
  /** The source that is lit, counted from 1. */
  readonly activeCitation?: number | null;
  /** 0..1: how far the marker in the document has come. */
  readonly highlightProgress?: number;
  readonly onQueryChange?: (q: string) => void;
  readonly onSubmit?: () => void;
  readonly onNavigate?: (view: KnowledgeAppView) => void;
};

const kindIcon: Record<SourceKind, IconName> = {mail: 'mail', contract: 'contract', manual: 'manual', sheet: 'sheet'};
const fmt = (n: number) => n.toLocaleString('de-DE');
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const KnowledgeApp: React.FC<KnowledgeAppProps> = (props) => {
  const {view} = props;
  return (
    <div
      style={{
        width: APP_WIDTH,
        height: APP_HEIGHT,
        display: 'flex',
        background: theme.appBg,
        color: theme.text,
        fontFamily: theme.font,
        fontSize: 15,
        overflow: 'hidden',
        WebkitFontSmoothing: 'antialiased',
      }}
    >
      <Sidebar view={view} onNavigate={props.onNavigate} />
      <div style={{flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0}}>
        <TopBar view={view} />
        <div style={{flex: 1, minHeight: 0, position: 'relative'}}>
          {view === 'sources' ? <SourcesView {...props} /> : null}
          {view === 'ask' ? <AskView {...props} /> : null}
          {view === 'answer' ? <AnswerView {...props} /> : null}
        </div>
      </div>
    </div>
  );
};

const Sidebar: React.FC<{view: KnowledgeAppView; onNavigate?: (v: KnowledgeAppView) => void}> = ({view, onNavigate}) => {
  const items: Array<{label: string; icon: IconName; target?: KnowledgeAppView; active: boolean}> = [
    {label: 'Fragen', icon: 'search', target: 'ask', active: view === 'ask' || view === 'answer'},
    {label: 'Quellen', icon: 'database', target: 'sources', active: view === 'sources'},
    {label: 'Verlauf', icon: 'clock', active: false},
    {label: 'Einstellungen', icon: 'sliders', active: false},
  ];
  return (
    <div style={{width: 264, background: theme.sidebarBg, borderRight: `1px solid ${theme.border}`, display: 'flex', flexDirection: 'column', padding: '22px 16px'}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 12, padding: '0 8px 22px'}}>
        <div style={{width: 40, height: 40, borderRadius: 10, background: theme.text, color: '#fff', display: 'grid', placeItems: 'center', fontFamily: theme.fontDisplay, fontWeight: 700, fontSize: 18}}>M</div>
        <div style={{lineHeight: 1.2}}>
          <div style={{fontWeight: 600, fontSize: 15}}>{tenant.company}</div>
          <div style={{color: theme.textMuted, fontSize: 13}}>{tenant.product}</div>
        </div>
      </div>
      <div style={{display: 'flex', flexDirection: 'column', gap: 4}}>
        {items.map((it) => (
          <div
            key={it.label}
            onClick={it.target && onNavigate ? () => onNavigate(it.target!) : undefined}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '11px 12px',
              borderRadius: 8,
              cursor: it.target ? 'pointer' : 'default',
              background: it.active ? theme.primarySoft : 'transparent',
              color: it.active ? theme.primary : theme.textMuted,
              fontWeight: it.active ? 600 : 500,
            }}
          >
            <Icon name={it.icon} size={19} />
            {it.label}
          </div>
        ))}
      </div>
      <div style={{flex: 1}} />
      <div style={{border: `1px solid ${theme.border}`, borderRadius: theme.radius, padding: 14, background: theme.panelMuted}}>
        <div style={{display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13.5}}>
          <span style={{width: 8, height: 8, borderRadius: 99, background: theme.success, boxShadow: `0 0 0 3px ${theme.successSoft}`}} />
          {tenant.hosting}
        </div>
        <div style={{display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, color: theme.textMuted, fontSize: 12.5}}>
          <Icon name="server" size={15} />
          {tenant.model}
        </div>
        <div style={{display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, color: theme.textMuted, fontSize: 12.5}}>
          <Icon name="shield" size={15} />
          Keine Daten an KI-Anbieter
        </div>
      </div>
    </div>
  );
};

const TopBar: React.FC<{view: KnowledgeAppView}> = ({view}) => (
  <div style={{height: 64, borderBottom: `1px solid ${theme.border}`, background: theme.panel, display: 'flex', alignItems: 'center', padding: '0 32px', gap: 10}}>
    <span style={{color: theme.textMuted}}>{tenant.product}</span>
    <Icon name="chevronRight" size={16} color={theme.textSubtle} />
    <span style={{fontWeight: 600}}>{view === 'sources' ? 'Quellen' : 'Fragen'}</span>
    <div style={{flex: 1}} />
    <div style={{display: 'flex', alignItems: 'center', gap: 10, color: theme.textMuted, fontSize: 14}}>
      {tenant.user.name}
      <div style={{width: 34, height: 34, borderRadius: 99, background: theme.primarySoft, color: theme.primary, display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 13}}>{tenant.user.initials}</div>
    </div>
  </div>
);

const PageTitle: React.FC<{title: string; subtitle: string; action?: React.ReactNode}> = ({title, subtitle, action}) => (
  <div style={{display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 28}}>
    <div>
      <div style={{fontFamily: theme.fontDisplay, fontWeight: 700, fontSize: 34, letterSpacing: '-0.02em'}}>{title}</div>
      <div style={{color: theme.textMuted, fontSize: 16, marginTop: 6}}>{subtitle}</div>
    </div>
    {action}
  </div>
);

const SourcesView: React.FC<KnowledgeAppProps> = ({indexProgress = 1}) => {
  const total = sources.reduce((s, x) => s + x.count, 0);
  return (
    <div style={{padding: '36px 40px'}}>
      <PageTitle
        title="Quellen"
        subtitle="Alles an einem durchsuchbaren Ort."
        action={
          <div style={{display: 'flex', alignItems: 'center', gap: 8, background: theme.primary, color: '#fff', padding: '11px 18px', borderRadius: 8, fontWeight: 600}}>
            <Icon name="plus" size={18} />
            Quelle verbinden
          </div>
        }
      />
      <div style={{display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 20}}>
        {sources.map((s, i) => {
          const p = clamp01(indexProgress * 1.6 - i * 0.2);
          const done = p >= 1;
          return (
            <div key={s.kind} style={{background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: theme.radius, padding: 22, boxShadow: theme.shadow}}>
              <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between'}}>
                <div style={{width: 46, height: 46, borderRadius: 12, background: theme.primarySoft, color: theme.primary, display: 'grid', placeItems: 'center'}}>
                  <Icon name={kindIcon[s.kind]} size={24} />
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 12.5,
                    fontWeight: 600,
                    padding: '5px 10px',
                    borderRadius: 99,
                    background: done ? theme.successSoft : theme.panelMuted,
                    color: done ? theme.success : theme.textMuted,
                  }}
                >
                  {done ? <Icon name="check" size={14} strokeWidth={2.4} /> : null}
                  {done ? 'Durchsuchbar' : 'Wird eingelesen'}
                </div>
              </div>
              <div style={{marginTop: 18, color: theme.textMuted, fontWeight: 500}}>{s.label}</div>
              <div style={{fontFamily: theme.fontDisplay, fontWeight: 700, fontSize: 34, letterSpacing: '-0.02em', marginTop: 2}}>
                {fmt(Math.round(s.count * p))}
              </div>
              <div style={{color: theme.textSubtle, fontSize: 13}}>{s.unit}</div>
              <div style={{height: 6, borderRadius: 99, background: theme.panelMuted, marginTop: 16, overflow: 'hidden'}}>
                <div style={{height: '100%', width: `${p * 100}%`, background: done ? theme.success : theme.primary, borderRadius: 99}} />
              </div>
            </div>
          );
        })}
      </div>
      <div style={{display: 'flex', alignItems: 'center', gap: 14, marginTop: 24, padding: '16px 20px', borderRadius: theme.radius, background: theme.primarySoft, color: theme.primary}}>
        <Icon name="database" size={22} />
        <div style={{fontWeight: 600}}>Ein durchsuchbarer Ort</div>
        <div style={{color: theme.textMuted}}>· {fmt(Math.round(total * clamp01(indexProgress)))} Einträge aus 4 Quellen</div>
      </div>
      <div style={{marginTop: 28, background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: theme.radius, boxShadow: theme.shadow}}>
        <div style={{padding: '16px 22px', fontWeight: 600, borderBottom: `1px solid ${theme.border}`}}>Zuletzt hinzugefügt</div>
        {recentDocs.map((d, i) => (
          <div key={d.name} style={{display: 'flex', alignItems: 'center', gap: 14, padding: '14px 22px', borderTop: i ? `1px solid ${theme.border}` : 'none'}}>
            <Icon name={kindIcon[d.kind]} size={20} color={theme.textMuted} />
            <div style={{flex: 1, fontWeight: 500}}>{d.name}</div>
            <div style={{width: 200, color: theme.textMuted}}>{d.meta}</div>
            <div style={{width: 140, color: theme.textMuted}}>{d.date}</div>
            <div style={{display: 'flex', alignItems: 'center', gap: 5, color: theme.success, fontWeight: 600, fontSize: 13}}>
              <Icon name="check" size={14} strokeWidth={2.4} />
              Durchsuchbar
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const SearchField: React.FC<KnowledgeAppProps & {compact?: boolean}> = ({query = '', showCaret, inputFocused, submitPressed, onQueryChange, onSubmit, compact}) => {
  const h = compact ? 58 : 76;
  const interactive = Boolean(onQueryChange);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        height: h,
        padding: `0 ${compact ? 8 : 10}px 0 22px`,
        background: theme.panel,
        border: `1.5px solid ${inputFocused ? theme.primary : theme.borderStrong}`,
        borderRadius: 14,
        boxShadow: inputFocused ? `0 0 0 4px ${theme.primarySoft}, ${theme.shadow}` : theme.shadow,
      }}
    >
      <Icon name="search" size={compact ? 20 : 24} color={theme.textMuted} />
      {interactive ? (
        <input
          value={query}
          placeholder="Frage stellen …"
          onChange={(e) => onQueryChange?.(e.target.value)}
          onKeyDown={(e) => (e.key === 'Enter' ? onSubmit?.() : undefined)}
          style={{flex: 1, border: 'none', outline: 'none', fontSize: compact ? 17 : 21, fontFamily: theme.font, color: theme.text, background: 'transparent'}}
        />
      ) : (
        <div style={{flex: 1, fontSize: compact ? 17 : 21, whiteSpace: 'nowrap', overflow: 'hidden', color: query ? theme.text : theme.textSubtle}}>
          {query || 'Frage stellen …'}
          {showCaret ? <span style={{display: 'inline-block', width: 2, height: compact ? 20 : 26, background: theme.primary, marginLeft: 2, verticalAlign: 'text-bottom'}} /> : null}
        </div>
      )}
      <div
        onClick={onSubmit}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          height: h - (compact ? 16 : 20),
          padding: '0 20px',
          borderRadius: 10,
          background: submitPressed ? '#0F3FB8' : theme.primary,
          color: '#fff',
          fontWeight: 600,
          fontSize: compact ? 15 : 17,
          cursor: 'pointer',
          scale: submitPressed ? '0.96' : '1',
        }}
      >
        Fragen
        <Icon name="arrowRight" size={18} strokeWidth={2.2} />
      </div>
    </div>
  );
};

const AskView: React.FC<KnowledgeAppProps> = (props) => (
  <div style={{position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 150}}>
    <div style={{width: 64, height: 64, borderRadius: 18, background: theme.primarySoft, color: theme.primary, display: 'grid', placeItems: 'center'}}>
      <Icon name="sparkles" size={32} />
    </div>
    <div style={{fontFamily: theme.fontDisplay, fontWeight: 700, fontSize: 44, letterSpacing: '-0.02em', marginTop: 24}}>Was möchten Sie wissen?</div>
    <div style={{color: theme.textMuted, fontSize: 18, marginTop: 10}}>Fragen Sie in normaler Sprache. Jede Antwort mit Fundstelle.</div>
    <div style={{width: 960, marginTop: 40}}>
      <SearchField {...props} />
    </div>
    <div style={{display: 'flex', gap: 10, marginTop: 20}}>
      {suggestions.map((s) => (
        <div key={s} style={{padding: '9px 16px', borderRadius: 99, border: `1px solid ${theme.border}`, background: theme.panel, color: theme.textMuted, fontSize: 14.5}}>
          {s}
        </div>
      ))}
    </div>
    <div style={{display: 'flex', alignItems: 'center', gap: 18, marginTop: 56, color: theme.textSubtle, fontSize: 14}}>
      Durchsucht:
      {sources.map((s) => (
        <span key={s.kind} style={{display: 'flex', alignItems: 'center', gap: 7, color: theme.textMuted}}>
          <Icon name={kindIcon[s.kind]} size={17} />
          {s.label}
        </span>
      ))}
    </div>
  </div>
);

const Marked: React.FC<{text: string; mark: string; progress: number; active: boolean}> = ({text, mark, progress, active}) => {
  const idx = text.indexOf(mark);
  if (idx < 0) return <>{text}</>;
  const p = clamp01(progress);
  return (
    <>
      {text.slice(0, idx)}
      <span
        style={{
          backgroundImage: `linear-gradient(${active ? theme.highlightStrong : theme.highlight}, ${active ? theme.highlightStrong : theme.highlight})`,
          backgroundRepeat: 'no-repeat',
          backgroundSize: `${p * 100}% 100%`,
          borderRadius: 3,
          padding: '1px 0',
          boxDecorationBreak: 'clone',
          WebkitBoxDecorationBreak: 'clone',
        }}
      >
        {mark}
      </span>
      {text.slice(idx + mark.length)}
    </>
  );
};

const AnswerView: React.FC<KnowledgeAppProps> = (props) => {
  const {answerProgress = 1, visibleCitations = citations.length, activeCitation = 1, highlightProgress = 1} = props;
  const full = answer.headline.length + 1 + answer.body.length;
  const shown = Math.round(clamp01(answerProgress) * full);
  const head = answer.headline.slice(0, Math.min(shown, answer.headline.length));
  const body = answer.body.slice(0, Math.max(0, shown - answer.headline.length - 1));
  const streaming = answerProgress < 1;
  return (
    <div style={{position: 'absolute', inset: 0, padding: '28px 40px', display: 'flex', flexDirection: 'column', gap: 24}}>
      <SearchField {...props} query={props.query ?? defaultQuestion} compact showCaret={false} />
      <div style={{flex: 1, minHeight: 0, display: 'flex', gap: 24}}>
        <div style={{width: 600, display: 'flex', flexDirection: 'column', gap: 18}}>
          <div style={{background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: theme.radius, padding: 26, boxShadow: theme.shadow}}>
            <div style={{display: 'flex', alignItems: 'center', gap: 8, color: theme.primary, fontWeight: 600, fontSize: 14, textTransform: 'uppercase', letterSpacing: '0.08em'}}>
              <Icon name="sparkles" size={18} />
              Antwort
            </div>
            <div style={{fontFamily: theme.fontDisplay, fontWeight: 700, fontSize: 32, letterSpacing: '-0.02em', marginTop: 14, minHeight: 40}}>
              {head}
              {streaming && body.length === 0 ? <Caret /> : null}
            </div>
            <div style={{color: theme.textMuted, fontSize: 17, lineHeight: 1.55, marginTop: 10, minHeight: 80}}>
              {body}
              {streaming && body.length > 0 ? <Caret /> : null}
              {!streaming ? (
                <>
                  {' '}
                  <CitationBadge n={1} active={activeCitation === 1} /> <CitationBadge n={2} active={activeCitation === 2} />
                </>
              ) : null}
            </div>
          </div>
          <div style={{fontWeight: 600, color: theme.textMuted, fontSize: 14, textTransform: 'uppercase', letterSpacing: '0.08em', marginTop: 6}}>Fundstellen</div>
          {citations.slice(0, visibleCitations).map((c) => {
            const active = activeCitation === c.id;
            return (
              <div
                key={c.id}
                style={{
                  background: theme.panel,
                  border: `1.5px solid ${active ? theme.primary : theme.border}`,
                  borderRadius: theme.radius,
                  padding: '16px 18px',
                  boxShadow: active ? `0 0 0 4px ${theme.primarySoft}` : theme.shadow,
                }}
              >
                <div style={{display: 'flex', alignItems: 'center', gap: 10}}>
                  <CitationBadge n={c.id} active={active} />
                  <Icon name={kindIcon[c.kind]} size={18} color={theme.textMuted} />
                  <div style={{fontWeight: 600, fontSize: 15}}>{c.doc}</div>
                </div>
                <div style={{color: theme.textSubtle, fontSize: 13, marginTop: 4, marginLeft: 34}}>{c.location}</div>
                <div style={{fontSize: 14.5, lineHeight: 1.5, color: theme.text, marginTop: 8, marginLeft: 34}}>
                  „<Marked text={c.quote} mark={c.mark} progress={active ? highlightProgress : 1} active={active} />“
                </div>
              </div>
            );
          })}
        </div>
        <DocPreview activeCitation={activeCitation} highlightProgress={highlightProgress} />
      </div>
    </div>
  );
};

const Caret: React.FC = () => <span style={{display: 'inline-block', width: 9, height: '0.95em', background: theme.primary, marginLeft: 3, verticalAlign: 'text-bottom', borderRadius: 1}} />;

const CitationBadge: React.FC<{n: number; active: boolean}> = ({n, active}) => (
  <span
    style={{
      display: 'inline-grid',
      placeItems: 'center',
      width: 24,
      height: 24,
      borderRadius: 6,
      fontSize: 13,
      fontWeight: 700,
      background: active ? theme.primary : theme.primarySoft,
      color: active ? '#fff' : theme.primary,
      verticalAlign: 'middle',
    }}
  >
    {n}
  </span>
);

const DocPreview: React.FC<{activeCitation: number | null; highlightProgress: number}> = ({activeCitation, highlightProgress}) => (
  <div style={{flex: 1, minWidth: 0, background: theme.panelMuted, border: `1px solid ${theme.border}`, borderRadius: theme.radius, display: 'flex', flexDirection: 'column', overflow: 'hidden'}}>
    <div style={{display: 'flex', alignItems: 'center', gap: 10, padding: '14px 20px', background: theme.panel, borderBottom: `1px solid ${theme.border}`}}>
      <Icon name="contract" size={19} color={theme.primary} />
      <div style={{fontWeight: 600}}>{documentPreview.title}</div>
      <div style={{flex: 1}} />
      <div style={{color: theme.textSubtle, fontSize: 13.5}}>{documentPreview.page}</div>
    </div>
    <div style={{flex: 1, padding: '26px 34px 0', overflow: 'hidden'}}>
      <div style={{background: theme.panel, borderRadius: 4, boxShadow: theme.shadowLg, padding: '40px 48px', fontFamily: 'Georgia, "Times New Roman", serif', fontSize: 16.5, lineHeight: 1.7, color: '#273142', height: '100%'}}>
        {documentPreview.paragraphs.map((p, i) => (
          <div key={i} style={{marginTop: p.head ? 22 : 10}}>
            {p.head ? <div style={{fontWeight: 700, fontFamily: theme.font, fontSize: 15.5, color: theme.text, marginBottom: 6}}>{p.head}</div> : null}
            {'citation' in p && p.citation ? (
              <div style={{position: 'relative'}}>
                <div style={{position: 'absolute', left: -30, top: 3}}>
                  <CitationBadge n={p.citation} active={activeCitation === p.citation} />
                </div>
                <Marked text={p.text} mark={citations[0].mark} progress={activeCitation === p.citation ? highlightProgress : 0} active />
              </div>
            ) : (
              p.text
            )}
          </div>
        ))}
      </div>
    </div>
  </div>
);
