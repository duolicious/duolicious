import { ColorValue } from 'react-native';
import Svg, { ClipPath, Defs, G, Path, SvgProps } from 'react-native-svg';

const SIZE = 18;

const outline = (color: ColorValue): SvgProps => ({
  width: SIZE,
  height: SIZE,
  viewBox: '0 0 512 512',
  fill: 'none',
  stroke: color,
  strokeWidth: 32,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
});

const RudeMessageIcon = ({ color }: { color: ColorValue }) =>
  <Svg {...outline(color)}>
    <Path d="M408 64H104a56 56 0 0 0-56 56v192a56 56 0 0 0 56 56h40v80l93-72a40 40 0 0 1 24-8h147a56 56 0 0 0 56-56V120a56 56 0 0 0-56-56z" />
    <Path
      strokeWidth={26}
      d="M178 146l-16 140M242 146l-16 140M140 190h124M134 242h124M338 146v76"
    />
    <Path strokeWidth={34} d="M338 278h.01" />
  </Svg>;

const HiddenWordsIcon = ({ color }: { color: ColorValue }) =>
  <Svg {...outline(color)}>
    <Defs>
      <ClipPath id="hidden-words-slash-gap">
        <Path d="M0 0H501L0 524zM512 512H94L512 75z" />
      </ClipPath>
    </Defs>
    <G clipPath="url(#hidden-words-slash-gap)">
      <Path d="M32 415.5l120-320 120 320M230 303.5H74M326 239.5c12.19-28.69 41-48 74-48 46 0 80 32 80 80v144" />
      <Path d="M320 358.5c0 36 26.86 58 60 58 54 0 100-27 100-106v-15c-20 0-58 1-92 5-32.77 3.86-68 19-68 58z" />
    </G>
    <Path d="M80 440L432 72" />
  </Svg>;

export {
  HiddenWordsIcon,
  RudeMessageIcon,
};
