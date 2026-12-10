import { CSSProperties, ReactNode, useEffect, useState } from 'react';
import {
  JURISDICTIONS,
  KidAgeGate,
  KidAgeGateError,
  KidAgeGatePending,
  KidCoreProvider,
  KidSessionProvider,
  useKidAgeGate,
} from '@k-id/core-react';
import type { AppTheme } from '../app-theme/app-theme';
import { KID_FRONTEND_API_URL, KID_PUBLISHABLE_KEY } from '../env/env';
import { AgeCheckMessage, AgeCheckViewProps } from './age-check-session';

const PURPLE = '#7700ff';

const FONT = 'MontserratRegular, sans-serif';

const TITLE: CSSProperties = {
  fontFamily: 'MontserratBold, sans-serif',
  fontSize: 22,
};

const SPINNER_CSS =
  '@keyframes duo-age-check-spin { to { transform: rotate(360deg); } }';

const FINISHED = ['pass', 'fail', 'prohibited'];

const jurisdiction = (countryCode: string, subdivisionCode: string | null) =>
  JURISDICTIONS.find(({ code }) => code === subdivisionCode)?.code
  ?? countryCode;

const textStyle = (theme: AppTheme): CSSProperties => ({
  fontFamily: FONT,
  fontSize: 16,
  lineHeight: 1.4,
  textAlign: 'center',
  color: theme.secondaryColor,
});

const hintStyle = (theme: AppTheme): CSSProperties => ({
  ...textStyle(theme),
  fontSize: 14,
  color: theme.hintColor,
});

const Spinner = ({ theme }: { theme: AppTheme }) => (
  <>
    <style>{SPINNER_CSS}</style>
    <div
      style={{
        width: 16,
        height: 16,
        borderRadius: '50%',
        border: `2px solid ${theme.inputColor}`,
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
  { email, theme }: { email: string, theme: AppTheme }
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
    <div style={hintStyle(theme)}>
      The email is from k-ID, our age verification partner. It can take a
      minute to arrive, so check your spam folder too.
    </div>
    <div
      style={{
        ...hintStyle(theme),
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

const Problem = ({ theme }: { theme: AppTheme }) => (
  <Centered>
    <div style={{ ...textStyle(theme), ...TITLE }}>Something Went Wrong</div>
    <div style={textStyle(theme)}>Close this and try again.</div>
  </Centered>
);

const SendLink = (
  { theme, onMessage }: {
    theme: AppTheme
    onMessage: (message: AgeCheckMessage) => void
  }
) => {
  const { status, challengeId, submit } = useKidAgeGate();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (status !== 'running' || !challengeId) {
      return;
    }
    submit().then(({ ok }) => setFailed(!ok));
  }, [status, challengeId]);

  useEffect(() => {
    if (FINISHED.includes(status)) {
      onMessage({ type: 'done' });
    }
  }, [status, onMessage]);

  if (failed) {
    return <Problem theme={theme} />;
  }

  return status === 'running'
    ? <Centered><Spinner theme={theme} /></Centered>
    : null;
};

const KidAgeCheck = ({ session, theme, onMessage }: AgeCheckViewProps) => (
  <div
    style={{
      flex: 1,
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      overflowY: 'auto',
      backgroundColor: theme.primaryColor,
      padding: '60px 20px',
    }}
  >
    <div style={{ width: '100%', maxWidth: 420, margin: '0 auto' }}>
      <KidCoreProvider
        publishableKey={KID_PUBLISHABLE_KEY}
        baseUrl={KID_FRONTEND_API_URL}
        appearance={{
          variables: {
            colorPrimary: PURPLE,
            colorOnPrimary: '#ffffff',
            colorText: theme.secondaryColor,
            colorTextMuted: theme.hintColor,
            colorSurface: theme.primaryColor,
            colorSurfaceMuted: theme.inputColor,
            colorBorder: theme.inputColor,
            fontFamily: FONT,
          },
        }}
      >
        <KidSessionProvider
          jurisdiction={
            jurisdiction(session.country_code, session.subdivision_code)}
          age={{ dateOfBirth: session.date_of_birth }}
          email={session.email}
          challengeId={session.challenge_id ?? undefined}
          onClaim={(claimToken) => onMessage({ type: 'claim', claimToken })}
        >
          <SendLink theme={theme} onMessage={onMessage} />
          <KidAgeGate>
            <KidAgeGatePending>
              <CheckYourEmail email={session.email} theme={theme} />
            </KidAgeGatePending>
            <KidAgeGateError><Problem theme={theme} /></KidAgeGateError>
          </KidAgeGate>
        </KidSessionProvider>
      </KidCoreProvider>
    </div>
  </div>
);

export { KidAgeCheck };
