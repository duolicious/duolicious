import { useState } from 'react';
import { View } from 'react-native';
import { AppStoreBadges } from '../../badges/app-store/app-store';
import { LEGAL_LINKS } from '../../../constants/constants';
import type { WebBarFooterProps } from './web-bar-footer';

const SOCIAL_LINKS = [
  ['X', 'https://twitter.com/duoliciousapp'],
  ['Reddit', 'https://www.reddit.com/r/duolicious'],
  ['GitHub', 'https://github.com/duolicious/duolicious'],
] as const;

const LINKS = [...LEGAL_LINKS, ...SOCIAL_LINKS];

const Links = () => {
  const [hoveredHref, setHoveredHref] = useState<string | null>(null);

  return (
    <ul
      style={{
        boxSizing: 'border-box',
        flexWrap: 'wrap',
        listStyleType: 'none',
        width: '100%',
        justifyContent: 'center',
        display: 'flex',
        gap: '4px 12px',
        border: 'none',
        padding: '0',
        margin: '0',
        fontFamily: 'MontserratRegular',
        fontSize: '12px',
        lineHeight: '18px',
      }}
    >
      {LINKS.map(([label, href]) =>
        <li key={href}>
          <a
            target="_blank"
            href={href}
            onMouseEnter={() => setHoveredHref(href)}
            onMouseLeave={() => setHoveredHref(null)}
            style={{
              color: 'white',
              textDecoration: hoveredHref === href ? 'underline' : 'none',
            }}
          >
            {label}
          </a>
        </li>
      )}
    </ul>
  );
};

const WebBarFooter = ({
  showStoreBadges = true,
  onStoreBadgesHeight,
}: WebBarFooterProps) => {
  return (
    <div
      style={{
        width: '100%',
        marginLeft: '15px',
        marginRight: '15px',
        justifyContent: 'center',
        alignItems: 'center',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {showStoreBadges &&
        <View
          onLayout={(e) => onStoreBadgesHeight?.(e.nativeEvent.layout.height)}
        >
          <AppStoreBadges/>
        </View>
      }
      <Links/>
    </div>
  );
};

export {
  WebBarFooter,
}
