import { CSSProperties, ReactNode, useEffect, useState } from 'react';
import {
  JURISDICTIONS,
  KidAgeGate,
  KidAgeGateError,
  KidAgeGateFail,
  KidAgeGatePass,
  KidAgeGatePending,
  KidAgeGateProhibited,
  KidCoreProvider,
  KidSessionProvider,
  useKidAgeGate,
} from '@k-id/core-react';
import { KID_PUBLISHABLE_KEY } from '../env/env';
import { AgeCheckViewProps } from './age-check-session';

const KID_API_URL = KID_PUBLISHABLE_KEY.startsWith('kgp_live_')
  ? 'https://kai-api.k-id.com/fapi/v1'
  : 'https://kai-api.test.k-id.com/fapi/v1';

const THEMES = {
  light: { background: '#ffffff', muted: '#eeeeee', text: '#000000', hint: '#999999' },
  dark: { background: '#1a1a1e', muted: '#222327', text: '#ffffff', hint: '#999999' },
};

const jurisdiction = (countryCode: string, subdivisionCode: string | null) =>
  JURISDICTIONS.find(({ code }) => code === subdivisionCode)?.code
  ?? countryCode;

const PURPLE = '#7700ff';

const FONT = 'MontserratRegular, sans-serif';

const TITLE: CSSProperties = {
  fontFamily: 'MontserratBold, sans-serif',
  fontSize: 22,
};

const HINT: CSSProperties = { fontSize: 14 };

const textStyle = (theme: { text: string }): CSSProperties => ({
  fontFamily: FONT,
  fontSize: 16,
  lineHeight: 1.4,
  textAlign: 'center',
  color: theme.text,
});

const OnMount = ({ f }: { f: () => void }) => {
  useEffect(f, []);
  return null;
};

type Theme = typeof THEMES[keyof typeof THEMES];

const SPINNER_CSS =
  '@keyframes duo-age-check-spin { to { transform: rotate(360deg); } }';

const Spinner = ({ theme }: { theme: Theme }) => (
  <>
    <style>{SPINNER_CSS}</style>
    <div
      style={{
        width: 16,
        height: 16,
        borderRadius: '50%',
        border: `2px solid ${theme.muted}`,
        borderTopColor: PURPLE,
        animation: 'duo-age-check-spin 0.8s linear infinite',
      }}
    />
  </>
);

const Envelope = () => (
  <svg width={56} height={56} viewBox="0 0 24 24" fill="none" stroke={PURPLE}
    strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
    <rect x={3} y={5} width={18} height={14} rx={2} />
    <path d="M3 7l9 6 9-6" />
  </svg>
);

const Centered = ({ children }: { children: ReactNode }) => (
  <div
    style={{
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 20,
    }}
  >
    {children}
  </div>
);

const CheckYourEmail = (
  { email, theme }: { email: string, theme: Theme }
) => (
  <Centered>
    <Envelope />
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ ...textStyle(theme), ...TITLE }}>Check Your Email</div>
      <div style={textStyle(theme)}>
        We sent a link to <strong>{email}</strong>. Open it to confirm
        you’re 18 or older.
      </div>
    </div>
    <div style={{ ...textStyle(theme), ...HINT, color: theme.hint }}>
      The email is from k-ID, our age verification partner. It can take a
      minute to arrive, so check your spam folder too.
    </div>
    <div
      style={{
        ...textStyle(theme),
        ...HINT,
        color: theme.hint,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <Spinner theme={theme} />
      This screen updates when you’re done
    </div>
  </Centered>
);

const Problem = ({ theme }: { theme: Theme }) => (
  <Centered>
    <div style={{ ...textStyle(theme), ...TITLE }}>Something Went Wrong</div>
    <div style={textStyle(theme)}>Close this and try again.</div>
  </Centered>
);

const SendLink = ({ theme }: { theme: Theme }) => {
  const { status, challengeId, submit } = useKidAgeGate();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (status !== 'running' || !challengeId) {
      return;
    }
    submit().then(({ ok }) => setFailed(!ok));
  }, [status, challengeId]);

  if (failed) {
    return <Problem theme={theme} />;
  }

  return status === 'running'
    ? <Centered><Spinner theme={theme} /></Centered>
    : null;
};

const KidAgeCheck = ({ session, themeName, onMessage }: AgeCheckViewProps) => {
  const theme = THEMES[themeName];
  const done = () => onMessage({ type: 'done' });

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        overflowY: 'auto',
        backgroundColor: theme.background,
        padding: '60px 20px',
      }}
    >
      <div style={{ width: '100%', maxWidth: 420, margin: '0 auto' }}>
        <KidCoreProvider
          publishableKey={KID_PUBLISHABLE_KEY}
          baseUrl={KID_API_URL}
          appearance={{
            variables: {
              colorPrimary: PURPLE,
              colorOnPrimary: '#ffffff',
              colorText: theme.text,
              colorTextMuted: theme.hint,
              colorSurface: theme.background,
              colorSurfaceMuted: theme.muted,
              colorBorder: theme.muted,
              fontFamily: FONT,
            },
          }}
        >
          <KidSessionProvider
            jurisdiction={jurisdiction(session.country_code, session.subdivision_code)}
            age={{ dateOfBirth: session.date_of_birth }}
            email={session.email}
            challengeId={session.challenge_id ?? undefined}
            onClaim={(claimToken) => onMessage({ type: 'claim', claimToken })}
          >
            <SendLink theme={theme} />
            <KidAgeGate>
              <KidAgeGatePending>
                <CheckYourEmail email={session.email} theme={theme} />
              </KidAgeGatePending>
              <KidAgeGatePass><OnMount f={done} /></KidAgeGatePass>
              <KidAgeGateFail><OnMount f={done} /></KidAgeGateFail>
              <KidAgeGateProhibited><OnMount f={done} /></KidAgeGateProhibited>
              <KidAgeGateError><Problem theme={theme} /></KidAgeGateError>
            </KidAgeGate>
          </KidSessionProvider>
        </KidCoreProvider>
      </div>
    </div>
  );
};

export { KidAgeCheck };
