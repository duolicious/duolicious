import jsxRuntime from 'react/jsx-runtime';
import { TextInput } from 'react-native';
import { SCREENSHOT_MODE } from '../env/env';
import { steadyRandom } from './steady-random';
import { steadyText } from './steady-text';

type Jsx = typeof jsxRuntime.jsx;

const STEADY_ACTIVE_MEMBERS = 1234;

const steadyChildren = (children: unknown): unknown => {
  if (typeof children === 'string') {
    return steadyText(children);
  } else if (Array.isArray(children)) {
    return children.map(steadyChildren);
  } else {
    return children;
  }
};

const steadyProps = (type: unknown, props: unknown): unknown => {
  if (typeof props !== 'object' || props === null) {
    return props;
  }

  return {
    ...props,
    ...('children' in props ? { children: steadyChildren(props.children) } : {}),
    ...(type === TextInput ? { caretHidden: true } : {}),
  };
};

const steadyJsx = (jsx: Jsx): Jsx =>
  (type, props, key) => jsx(type, steadyProps(type, props), key);

const steadyStatsFetch = (realFetch: typeof fetch): typeof fetch =>
  async (input, init) => {
    const response = await realFetch(input, init);

    if (typeof input !== 'string' || !/\/stats([?#]|$)/.test(input) || !response.ok) {
      return response;
    }

    return new Response(
      JSON.stringify({
        ...await response.json(),
        num_active_users: STEADY_ACTIVE_MEMBERS,
      }),
      { status: response.status, headers: response.headers },
    );
  };

if (SCREENSHOT_MODE) {
  Math.random = steadyRandom();
  globalThis.fetch = steadyStatsFetch(globalThis.fetch);
  jsxRuntime.jsx = steadyJsx(jsxRuntime.jsx);
  jsxRuntime.jsxs = steadyJsx(jsxRuntime.jsxs);
}
