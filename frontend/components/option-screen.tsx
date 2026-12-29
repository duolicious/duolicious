import {
  ActivityIndicator,
  Animated,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  View,
  ViewStyle,
} from 'react-native';
import { Pressable } from './pressable';
import { IconButton } from './button/icon-button';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ForwardedRef,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  Fragment,
} from 'react';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { VerticalButtonGroup } from './vertical-button-group';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ButtonWithCenteredText } from './button/centered-text';
import { StatusBarSpacer } from './status-bar-spacer';
import {
  Slider as Slider_,
  SliderValue,
  isUnlimitedSliderValue,
  rangeSliderLabel,
  sliderLabel,
} from './slider';
import { Toggle } from './toggle';
import { DefaultText } from './default-text';
import { DefaultTextInput } from './default-text-input';
import { OtpInput } from './otp-input';
import { DatePicker } from './date-picker';
import { LocationSelector as LocationSelector_ } from './location-selector';
import { VerificationBadge } from './verification-badge';
import {
  VerificationEvent,
  dailyLimitMessage,
  listenUpdatedVerification,
  maxDailySelfies,
} from '../verification/verification';
import {
  OptionGroup,
  OptionGroupButtons,
  OptionGroupCheckChips,
  OptionGroupGivenName,
  LocationValue,
  OptionGroupInputs,
  OptionGroupLocationSelector,
  OptionGroupNone,
  OptionGroupOtp,
  OptionGroupRangeSlider,
  OptionGroupSlider,
  OptionGroupTextShort,
  OptionGroupThemePicker,
  OptionGroupVerificationChecker,
  getCurrentValue,
  isOptionGroupButtons,
  isOptionGroupCheckChips,
  isOptionGroupDate,
  isOptionGroupGivenName,
  isOptionGroupLocationSelector,
  isOptionGroupNone,
  isOptionGroupOtp,
  isOptionGroupRangeSlider,
  isOptionGroupSlider,
  isOptionGroupTextShort,
  isOptionGroupThemePicker,
  isOptionGroupVerificationChecker,
} from '../data/option-groups';
import { getProfileInfo } from '../events/profile-info';
import { descriptionStyle, noneFontSize } from './option-styles';
import { LinearGradient } from 'expo-linear-gradient';
import { CheckChip as CheckChip_, CheckChips as CheckChips_ } from './check-chip';
import { faArrowLeft } from '@fortawesome/free-solid-svg-icons/faArrowLeft'
import { faCaretDown } from '@fortawesome/free-solid-svg-icons/faCaretDown'
import { FontAwesomeIcon } from '@fortawesome/react-native-fontawesome'
import { japi } from '../api/api';
import { delay } from '../util/util';
import { onboardingQueue } from '../api/queue';
import * as _ from "lodash";
import { KeyboardDismissingView } from './keyboard-dismissing-view';
import { listen, notify } from '../events/events';
import { Title } from './title';
import { ShowColorPickerEvent } from './modal/color-picker-modal/color-picker-modal';
import { isMobile } from '../util/util';
import {
  listenLivenessResult,
  requestLivenessSession,
  showLivenessCheck,
} from '../verification/liveness';
import {
  AgeCheckResult,
  finishAgeCheck,
  listenAgeCheckClosed,
  startAgeCheck,
} from '../verification/age-check';
import { notifyUpdatedVerification } from '../verification/verification';
import {
  NavigationProp,
  ParamListBase,
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { useAppTheme } from '../app-theme/app-theme';
import { getSignedInUser } from '../events/signed-in-user';
import { showPointOfSale } from './modal/point-of-sale-modal';
import {
  clearOptionScreenPayload,
  getOptionScreenPayload,
  setOptionScreenPayload,
  type OptionScreenPayload,
} from '../navigation/option-screen-store';
import { INVITE_URL } from '../env/env';
import { RED } from '../constants/constants';

type InputProps<T extends OptionGroupInputs> = {
  input: T,
  isLoading: boolean
  setIsLoading: (isLoading: boolean) => void
  onSubmitSuccess: () => void
  title: string,
  showSkipButton: boolean
  color: string
  errorColor: string
};

type SubmitHandle = { submit: () => void; skip?: () => void };

const Buttons = forwardRef((props: InputProps<OptionGroupButtons>, ref) => {
  const [inputValue, setInputValue] = useState(
    props.input.buttons.currentValue ?? '');

  const selectedIndex = props.input.buttons.values.indexOf(inputValue);

  const onChangeInputValue = useCallback((index: number) => {
    setInputValue(props.input.buttons.values[index]);
  }, []);

  const submit = useCallback(async () => {
    props.setIsLoading(true);

    const ok = await props.input.buttons.submit(inputValue);
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, [inputValue]);

  const skip = useCallback(async () => {
    const clear = props.input.buttons.clear;
    if (!clear) return;

    props.setIsLoading(true);

    const ok = await clear();
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, []);

  useImperativeHandle(
    ref,
    () => ({ submit, ...(props.input.buttons.clear ? { skip } : {}) }),
    [submit],
  );

  return (
    <>
      <VerticalButtonGroup
        buttons={props.input.buttons.values}
        selectedIndex={selectedIndex}
        onPress={onChangeInputValue}
        containerStyle={{
          marginTop: 0,
          marginLeft: 20,
          marginRight: 20,
          marginBottom: 0,
          borderRadius: 10,
        }}
      />
      {props.showSkipButton &&
        <ButtonWithCenteredText
          loading={props.isLoading}
          onPress={submit}
          containerStyle={{
            marginTop: 30,
            marginLeft: 20,
            marginRight: 20,
          }}
        >
          Continue
        </ButtonWithCenteredText>
      }
    </>
  );
});

const Slider = forwardRef((props: InputProps<OptionGroupSlider>, ref) => {
  const { slider } = props.input;
  const [value, setValue] = useState(
    slider.currentValue ?? slider.defaultValue);

  const isUnlimited = isUnlimitedSliderValue(slider, value);

  const toggle = slider.toggle;
  const [toggleValue, setToggleValue] = useState(
    toggle?.currentValue ?? false);

  const onToggle = useCallback((value: boolean) => {
    setToggleValue(value);
    toggle?.submit(value);
  }, [toggle]);

  const submit = useCallback(async () => {
    props.setIsLoading(true);

    const ok = await slider.submit(isUnlimited ? null : value);
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, [value, isUnlimited]);

  const skip = useCallback(async () => {
    const clear = slider.clear;
    if (!clear) return;

    props.setIsLoading(true);

    const ok = await clear();
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, []);

  useImperativeHandle(
    ref,
    () => ({ submit, ...(slider.clear ? { skip } : {}) }),
    [submit],
  );

  return (
    <View style={{ marginLeft: 20, marginRight: 20 }}>
      <SliderValue label={sliderLabel(slider, value)} />
      <Slider_
        minimumValue={slider.sliderMin}
        maximumValue={slider.sliderMax}
        values={[value]}
        hollow={[isUnlimited]}
        onValuesChange={([v]) => setValue(v)}
        scale={slider.scale}
        title={props.title}
        units={slider}
      />
      {toggle &&
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 30,
          }}
        >
          <DefaultText>{toggle.label}</DefaultText>
          <Toggle
            value={toggleValue}
            onValueChange={onToggle}
            label={toggle.label}
          />
        </View>
      }
      {props.showSkipButton &&
        <ButtonWithCenteredText
          onPress={submit}
          loading={props.isLoading}
          containerStyle={{
            marginTop: 30,
          }}
        >
          Continue
        </ButtonWithCenteredText>
      }
    </View>
  );
});

const GivenName = forwardRef((props: InputProps<OptionGroupGivenName>, ref) => {
  const [isInvalid, setIsInvalid] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [slugPreview, setSlugPreview] = useState('');
  const [takenName, setTakenName] = useState<string | null>(null);
  const [name, setName] = useState('');

  // The backend is the source of truth for the slug and its availability (the
  // app deliberately doesn't recompute slug_base() here, so the two can't drift
  // apart). Debounce a best-effort check; it upserts the onboardee's name,
  // which is harmless before finish-onboarding. Routed through onboardingQueue
  // (same as submit()) so the writes stay ordered.
  useEffect(() => {
    // Nothing typed yet — no feedback (an empty name is "invalid" server-side,
    // but we don't want to nag before the user has entered anything).
    if (!name.trim()) return;

    type OnboardeeInfoResponse = {
      url_slug?: string,
      is_random?: boolean,
    };

    let isCancelled = false;

    const timeout = setTimeout(async () => {
      const response = await onboardingQueue.addTask(
        () => japi<OnboardeeInfoResponse>('patch', '/onboardee-info', { name }));
      // Drop a response the user has already typed past: a newer check is (or
      // will be) in flight for the current value.
      if (isCancelled) return;
      // The response settles the in-flight check, so the "checking" indicator can
      // give way to the validity error or slug preview below.
      setIsChecking(false);
      // Same response drives both the validity error and the slug preview: an
      // invalid name (too short/long, not a real name) comes back !ok, so we can
      // surface "not a real name" as the user types instead of only on submit.
      setIsInvalid(!response.ok);
      if (response.ok) {
        setSlugPreview(response.json?.url_slug ?? '');
        setTakenName(response.json?.is_random ? name : null);
      }
    }, 500);

    return () => {
      isCancelled = true;
      clearTimeout(timeout);
    };
  }, [name]);

  const onChangeInputValue = useCallback((value: string) => {
    if (value === name) return;
    setName(value);
    // Clear stale feedback immediately; the debounced check re-derives both the
    // validity error and the slug preview from the next server response.
    setIsInvalid(false);
    setSlugPreview('');
    setTakenName(null);
    // Show the "checking" indicator the moment there's something to check, so
    // the user gets immediate feedback through the debounce and network delay
    // (an empty name is never checked, so it shows nothing).
    setIsChecking(!!value.trim());
  }, [name]);

  const submit = useCallback(async () => {
    setIsInvalid(false);
    props.setIsLoading(true);

    const ok = await props.input.givenName.submit(name);
    setIsInvalid(!ok);
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, [name]);

  useImperativeHandle(ref, () => ({ submit }), [submit]);

  return (
    <>
      <DefaultTextInput
        autoFocus={true}
        placeholder="First name"
        textContentType="givenName"
        autoComplete="name-given"
        onChangeText={onChangeInputValue}
        onSubmitEditing={isMobile() ? undefined : () => submit()}
      />
      {/* Fixed-height slot for the (mutually exclusive) messages above: the
          invalid-name error takes precedence over the slug preview. It's always
          mounted and toggles opacity rather than mounting/unmounting, so the
          input above never jumps. The height holds three lines — enough for the
          longest "taken" message; numberOfLines caps very long slugs. */}
      <View style={{ height: 54, marginTop: 15, justifyContent: 'center' }}>
        {isChecking
          ? <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginHorizontal: 20,
              }}
            >
              <ActivityIndicator size="small" color="white" />
              <DefaultText
                style={{
                  fontSize: 14,
                  textAlign: 'center',
                  color: 'white',
                  lineHeight: 18,
                }}
              >
                Generating username…
              </DefaultText>
            </View>
          : <DefaultText
              numberOfLines={3}
              style={{
                fontSize: 14,
                textAlign: 'center',
                color: 'white',
                lineHeight: 18,
                marginHorizontal: 20,
                opacity: (isInvalid || !!slugPreview) ? 1 : 0,
              }}
            >
              {isInvalid
                ? 'That doesn’t look like a real name 🤨'
                : slugPreview
                  ? <>
                      Your profile will be at {}
                      <DefaultText style={{ fontWeight: 700 }} disableTheme={true}>
                        {INVITE_URL}/p/{slugPreview}
                      </DefaultText>
                      {takenName && ` (${takenName} is taken)`}
                    </>
                  : null}
            </DefaultText>}
      </View>
    </>
  );
});

const Otp = forwardRef((props: InputProps<OptionGroupOtp>, ref) => {
  const counterInit = 30;

  const [isLoadingResend, setIsLoadingResend] = useState(false);
  const [isInvalid, setIsInvalid] = useState(false);
  const [counter, setCounter] = useState(counterInit);
  const [numRejections, setNumRejections] = useState(0);
  const inputValueRef = useRef<string>('');
  const isSubmittingRef = useRef(false);

  const onChangeInputValue = useCallback((value: string) => {
    inputValueRef.current = value;
  }, []);

  const submit = useCallback(async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    setIsInvalid(false);
    props.setIsLoading(true);

    try {
      const result = await props.input.otp.submit(inputValueRef?.current);
      setIsInvalid(result === 'rejected');
      if (result === 'rejected') {
        inputValueRef.current = '';
        setNumRejections((n) => n + 1);
      }
      if (result === 'needs-onboarding') props.onSubmitSuccess();
    } finally {
      props.setIsLoading(false);
      isSubmittingRef.current = false;
    }
  }, []);

  useImperativeHandle(ref, () => ({ submit }), []);

  const resend = useCallback(async () => {
    setIsLoadingResend(true);
    await japi('post', '/resend-otp');
    setCounter(counterInit);
    setIsLoadingResend(false);
  }, []);

  useEffect(() => {
    (async () => {
      if (counter > 0) {
        await delay(1000);
        setCounter(counter - 1);
      }
    })();
  }, [counter]);

  return (
    <>
      <OtpInput key={numRejections} codeLength={6} submit={submit}
        onChangeOtp={onChangeInputValue}/>
      <DefaultText
        role="alert"
        aria-hidden={!isInvalid}
        style={{
          textAlign: 'center',
          color: 'white',
          opacity: isInvalid ? 1 : 0,
        }}
      >
        Incorrect code. Try Again.
      </DefaultText>
      <ButtonWithCenteredText
        containerStyle={{
          marginTop: 10,
          marginLeft: 20,
          marginRight: 20,
        }}
        fontSize={14}
        onPress={(isLoadingResend || counter > 0) ? undefined : resend}
        loading={isLoadingResend}
      >
        {counter >  0 && `${counter}s until you can resend password`}
        {counter <= 0 && `Resend password`}
      </ButtonWithCenteredText>
    </>
  );
});

const LocationSelector = forwardRef((props: InputProps<OptionGroupLocationSelector>, ref) => {
  const [invalidMsg, setInvalidMsg] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState<LocationValue>({
    text: props.input.locationSelector.currentValue ?? '',
  });

  const onChangeInputValue = useCallback((value: LocationValue) => {
    setInputValue(value);
    setInvalidMsg(null);
  }, []);

  const submit = useCallback(async () => {
    if (inputValue.text === '') {
      setInvalidMsg('Choose a location first');
      return;
    }

    setInvalidMsg(null);
    props.setIsLoading(true);

    const ok = await props.input.locationSelector.submit(inputValue);
    setInvalidMsg(ok ? null : 'Never heard of it! Try again?');
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, [inputValue]);

  useImperativeHandle(ref, () => ({ submit }), [submit]);

  return (
    <>
      <LocationSelector_
        onChange={onChangeInputValue}
        currentValue={inputValue}
        color={props.color}
      />
      <DefaultText
        role="alert"
        aria-hidden={invalidMsg === null}
        style={{
          zIndex: -1,
          elevation: -1,
          textAlign: 'center',
          color: props.errorColor,
          marginTop: 5,
          opacity: invalidMsg === null ? 0 : 1,
        }}
      >
        {invalidMsg}
      </DefaultText>
      {props.showSkipButton &&
        <ButtonWithCenteredText
          loading={props.isLoading}
          onPress={submit}
          containerStyle={{
            zIndex: -1,
            elevation: -1,
            marginTop: 30,
            marginLeft: 20,
            marginRight: 20,
          }}
        >
          Continue
        </ButtonWithCenteredText>
      }
    </>
  );
});

const TextShort = forwardRef((props: InputProps<OptionGroupTextShort>, ref) => {
  const [isInvalid, setIsInvalid] = useState(false);

  const inputValueRef = useRef<string>(props.input.textShort.currentValue ?? '');

  const onChangeInputValue = useCallback((value: string) => {
    inputValueRef.current = value;
  }, []);

  const submit = useCallback(async () => {
    setIsInvalid(false);
    props.setIsLoading(true);

    const ok = await props.input.textShort.submit(inputValueRef?.current);
    setIsInvalid(!ok);
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, []);

  const skip = useCallback(async () => {
    const clear = props.input.textShort.clear;
    if (!clear) return;

    setIsInvalid(false);
    props.setIsLoading(true);

    const ok = await clear();
    setIsInvalid(!ok);
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, []);

  useImperativeHandle(
    ref,
    () => ({ submit, ...(props.input.textShort.clear ? { skip } : {}) }),
    [],
  );

  return (
    <>
      <DefaultTextInput
        style={{
          marginLeft: 20,
          marginRight: 20,
        }}
        defaultValue={props.input.textShort.currentValue ?? ''}
        onChangeText={onChangeInputValue}
        onSubmitEditing={isMobile() ? undefined : () => submit()}
        placeholder="Type here..."
      />
      {props.input?.textShort?.invalidMsg &&
        <DefaultText
          role="alert"
          aria-hidden={!isInvalid}
          style={{
            marginTop: 5,
            textAlign: 'center',
            color: props.errorColor,
            opacity: isInvalid ? 1 : 0,
          }}
        >
          {props.input?.textShort?.invalidMsg}
        </DefaultText>
      }
      <ButtonWithCenteredText
        loading={props.isLoading}
        onPress={submit}
        containerStyle={{
          marginTop: 15,
          marginLeft: 20,
          marginRight: 20,
        }}
      >
        Continue
      </ButtonWithCenteredText>
    </>
  );
});

const CheckChips = forwardRef((props: InputProps<OptionGroupCheckChips>, ref) => {
  const [isInvalid, setIsInvalid] = useState(false);
  const inputValueRef = useRef(new Set<string>(
    props.input.checkChips.values.flatMap(
      (checkChip) => checkChip.checked ? [checkChip.label] : []
    )
  ));

  const submit = useCallback(async () => {
    setIsInvalid(false);
    props.setIsLoading(true);

    const ok = await props.input.checkChips.submit([...inputValueRef.current]);
    setIsInvalid(!ok);
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, []);

  useImperativeHandle(ref, () => ({ submit }), []);

  return (
    <>
      <CheckChips_
        style={{
          marginLeft: 20,
          marginRight: 20,
          alignSelf: 'center',
        }}
      >
        {
          props.input.checkChips.values.map((checkChip, i) =>
            <CheckChip_
              key={i}
              label={checkChip.label}
              initialCheckedState={checkChip.checked}
              onChange={(x: boolean) => {
                if (x) {
                  inputValueRef.current.add(checkChip.label);
                } else {
                  inputValueRef.current.delete(checkChip.label);
                }
              }}
            />
          )
        }
      </CheckChips_>
      <DefaultText
        role="alert"
        aria-hidden={!isInvalid}
        style={{
          textAlign: 'center',
          color: props.errorColor,
          opacity: isInvalid ? 1 : 0,
        }}
      >
        You need to select at least one option
      </DefaultText>
      {props.showSkipButton &&
        <ButtonWithCenteredText
          loading={props.isLoading}
          onPress={submit}
          containerStyle={{
            marginTop: 30,
            marginLeft: 20,
            marginRight: 20,
          }}
        >
          Continue
        </ButtonWithCenteredText>
      }
    </>
  );
});

const RangeSlider = forwardRef((props: InputProps<OptionGroupRangeSlider>, ref) => {
  const { rangeSlider } = props.input;
  const { sliderMin, sliderMax } = rangeSlider;

  const [values, setValues] = useState([
    rangeSlider.currentMin ?? sliderMin,
    rangeSlider.currentMax ?? sliderMax,
  ]);

  const submit = useCallback(async () => {
    props.setIsLoading(true);

    const [min, max] = values;
    const ok = await rangeSlider.submit(
      min === sliderMin ? null : min,
      max === sliderMax ? null : max,
    );
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, [values]);

  useImperativeHandle(ref, () => ({ submit }), [submit]);

  return (
    <View style={{ marginLeft: 20, marginRight: 20 }}>
      <SliderValue label={rangeSliderLabel(props.title, rangeSlider, values)} />
      <Slider_
        minimumValue={sliderMin}
        maximumValue={sliderMax}
        values={values}
        hollow={[values[0] === sliderMin, values[1] === sliderMax]}
        onValuesChange={setValues}
        scale={rangeSlider.scale}
        title={props.title}
        units={rangeSlider}
      />
      <ButtonWithCenteredText
        onPress={() => setValues([sliderMin, sliderMax])}
        containerStyle={{
          marginTop: 30,
        }}
        secondary={true}
      >
        Reset
      </ButtonWithCenteredText>
    </View>
  );
});

const BoldList = ({ items }: { items: string[] }) =>
  items.map((item, index) => (
    <Fragment key={item}>
      {index > 0 && (index === items.length - 1 ? ' and ' : ', ')}
      <DefaultText disableTheme style={{ fontWeight: '700' }}>
        {item}
      </DefaultText>
    </Fragment>
  ));

const VerificationText = ({
  verified,
  unverified
}: {
  verified: string[],
  unverified: string[],
}) => {
  return (
    <View style={{ gap: 15, flex: 1, width: '100%' }} >
      {verified.length > 0 &&
        <DefaultText
          style={{
            fontSize: 16,
            width: '100%',
            textAlign: 'center',
          }}
        >
          We were able to verify your <BoldList items={verified} />.
        </DefaultText>
      }
      {unverified.length > 0 &&
        <DefaultText
          style={{
            fontSize: 16,
            width: '100%',
            textAlign: 'center',
          }}
        >
          You can verify your <BoldList items={unverified} /> later.
        </DefaultText>
      }
    </View>
  );
};

const onAgeCheckResult = (result: AgeCheckResult | undefined) => {
  if (result?.status === 'queued') {
    notifyUpdatedVerification({ status: 'enqueued', message: result.message });
    notify('watch-verification');
    return;
  }

  if (result?.status === 'failure' || result?.status === 'rate-limited') {
    notifyUpdatedVerification({ status: result.status, message: result.message });
  }
};

const VerificationChecker = forwardRef((props: InputProps<OptionGroupVerificationChecker>, ref) => {
  const [status, setStatus] = useState<
    | 'uploading-photo'
    | 'enqueued'
    | 'running'
    | 'success'
    | 'failure'
    | 'age-check'
    | 'rate-limited'
  >('uploading-photo');
  const { appTheme } = useAppTheme();
  const [message, setMessage] = useState('Loading...');
  const [numChecks, setNumChecks] = useState(3);
  const [verifiedThings, setVerifiedThings] = useState<string[]>([]);
  const [unverifiedThings, setUnverifiedThings] = useState<string[]>([]);
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const isRateLimited = useRef(false);

  const isDone = (
    status === 'success' ||
    status === 'failure' ||
    status === 'rate-limited'
  );

  const submit = useCallback(async () => {
    if (status === 'age-check') {
      props.setIsLoading(true);
      onAgeCheckResult(await startAgeCheck());
      props.setIsLoading(false);
      return;
    }

    if (isDone) {
      props.onSubmitSuccess();
    }
  }, [isDone, status]);

  useImperativeHandle(ref, () => ({ submit }), [submit]);

  const onVerificationEvent = useCallback((e?: VerificationEvent) => {
    if (!e) {
      return;
    }

    const status = e.status;
    const message = e.message;

    const gender = e.gender;
    const age = e.age;
    const ethnicity = e.ethnicity;
    const photos = e.photos;

    if (status === undefined) {
      return;
    }
    if (message === undefined) {
      return;
    }
    if (isRateLimited.current) {
      return;
    }

    isRateLimited.current = status === 'rate-limited';

    const hasVerifiedPhotos = Object.values(photos ?? {}).some(Boolean);

    setStatus(status);
    setMessage(message);
    setNumChecks((n) => n + 1);

    const filter = (item: string | null): item is string => item !== null;

    setVerifiedThings([
      gender ? 'gender' : null,
      age ? 'age' : null,
      ethnicity ? 'ethnicity' : null,
      hasVerifiedPhotos ? 'photos' : null,
    ].filter(filter));

    setUnverifiedThings([
      !gender ? 'gender' : null,
      !age ? 'age' : null,
      !ethnicity ? 'ethnicity' : null,
      !hasVerifiedPhotos ? 'photos' : null,
    ].filter(filter));
  }, []);

  useEffect(() => {
    return listenUpdatedVerification(
      onVerificationEvent,
    );
  }, []);

  useEffect(() => {
    let isMounted = true;

    requestLivenessSession().then((session) => {
      if (!isMounted) {
        return;
      }

      if (session === undefined) {
        navigation.goBack();
        return;
      }

      if (session === 'rate-limited') {
        notifyUpdatedVerification({
          status: 'rate-limited',
          message: dailyLimitMessage,
        });
        return;
      }

      showLivenessCheck(session);
    });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    return listenLivenessResult(async (result) => {
      if (result.type === 'cancel') {
        navigation.goBack();
        return;
      }

      if (result.type === 'error') {
        notifyUpdatedVerification({
          status: 'failure',
          message: result.state === 'CAMERA_ACCESS_ERROR'
            ? 'Allow camera access to do the face check.'
            : 'The face check didn’t finish. Try again.',
        });
        return;
      }

      notifyUpdatedVerification({
        status: 'uploading-photo',
        message: 'Uploading photo',
      });

      const response = await japi<{ status: string, message: string }>(
        'post',
        `/liveness-session/${result.sessionId}/verify`,
        undefined,
        { maxRetries: 0 },
      );

      if (response.json?.status === 'queued') {
        notify('watch-verification');
        return;
      }

      notifyUpdatedVerification({
        status: 'failure',
        message: response.json?.message ?? 'Something went wrong. Try again.',
      });
    });
  }, []);

  useEffect(() => {
    return listenAgeCheckClosed(async () => {
      onAgeCheckResult(await finishAgeCheck());
    });
  }, []);

  return (
    <>
      {status === 'age-check' &&
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            gap: 20,
            marginLeft: 20,
            marginRight: 20,
          }}
        >
          <View style={{ gap: 10 }}>
            <DefaultText
              style={{
                fontWeight: 700,
                fontSize: 22,
                textAlign: 'center',
              }}
            >
              One More Step
            </DefaultText>
            <DefaultText
              style={{
                fontSize: 16,
                textAlign: 'center',
              }}
            >
              {message}
            </DefaultText>
          </View>
          <DefaultText
            style={{
              color: appTheme.hintColor,
              textAlign: 'center',
            }}
          >
            k-ID, our age verification partner, runs this check. Duolicious
            never sees your card details or a copy of your ID, and only keeps
            whether you passed.
          </DefaultText>
        </View>
      }
      {isDone &&
        <View
          style={{
            backgroundColor: appTheme.inputColor,
            borderRadius: 10,
            flex: 1,
            marginLeft: 10,
            marginRight: 10,
            paddingTop: 10,
            paddingBottom: 10,
            paddingLeft: 20,
            paddingRight: 20,
            justifyContent: 'space-around',
            alignItems: 'center',
          }}
        >
          {status === 'success' && <>
              <View
                style={{
                  alignItems: 'center',
                  gap: 10,
                  flex: 1,
                  justifyContent: 'center',
                }}
              >
                <VerificationBadge size={40}/>
                <DefaultText
                  style={{
                    fontWeight: 700,
                    fontSize: 22,
                  }}
                >
                  You’re Verified!
                </DefaultText>
              </View>
              <VerificationText
                verified={verifiedThings}
                unverified={unverifiedThings}
              />
            </>
          }
          {(status === 'failure' || status === 'rate-limited') && <>
              <View
                style={{
                  alignItems: 'center',
                  gap: 10,
                  flex: 1,
                  justifyContent: 'center',
                }}
              >
                <Ionicons
                  style={{
                    fontSize: 55,
                    color: RED,
                  }}
                  name="close-circle"
                />
                <DefaultText
                  style={{
                    fontWeight: 700,
                    fontSize: 22,
                  }}
                >
                  {status === 'failure'
                    ? 'We Couldn’t Verify You'
                    : 'Daily Limit Reached'}
                </DefaultText>
              </View>
              <View style={{ gap: 15, flex: 1, width: '100%' }}>
                <DefaultText
                  style={{
                    fontSize: 16,
                    width: '100%',
                    textAlign: 'center',
                  }}
                >
                  {message}
                </DefaultText>

                {status === 'failure' &&
                  <DefaultText
                    style={{
                      fontSize: 16,
                      width: '100%',
                      textAlign: 'center',
                    }}
                  >
                    Not to worry! You can try up to {maxDailySelfies} times per day.
                  </DefaultText>
                }
              </View>
            </>
          }
        </View>
      }
      {!isDone && status !== 'age-check' &&
        <DefaultText
          style={{
            fontSize: 22,
            padding: 20,
            textAlign: 'center',
            width: '100%',
          }}
        >
          {message}
          {'\n'}
          {'.'.repeat(Math.max(0, numChecks + 1))}
        </DefaultText>
      }
    </>
  );
});

const ColorPickerButton = ({
  selectSetter,
  currentColor,
  setColor,
  style = {},
}: {
  selectSetter: (setColor: (c: string) => void) => void,
  currentColor: string
  setColor: (c: string) => void,
  style?: ViewStyle,
}) => {
  const [opacity] = useState(() => new Animated.Value(1));

  const fadeIn = useCallback(() => {
    Animated.timing(opacity, {
      toValue: 0.5,
      duration: 0,
      useNativeDriver: false,
    }).start();
  }, []);

  const fadeOut = useCallback(() => {
    Animated.timing(opacity, {
      toValue: 1,
      duration: 150,
      useNativeDriver: false,
    }).start();
  }, []);

  const onPress = useCallback(() => {
    const { hasGold = false } = getSignedInUser() ?? {};
    if (!hasGold) {
      showPointOfSale('profile-theme');
      return;
    }

    selectSetter(setColor);
    notify<ShowColorPickerEvent>('show-color-picker', currentColor);
  }, [selectSetter, setColor, currentColor]);

  return (
    <Pressable
      role="button"
      aria-label="Choose color"
      style={{
        backgroundColor: 'white',
        width: 55,
        height: 30,
        borderRadius: 3,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        shadowOffset: {
          width: 0,
          height: 2,
        },
        shadowOpacity: 0.4,
        shadowRadius: 4,
        elevation: 4,
        ...style,
      }}
      onPress={onPress}
      onPressIn={fadeIn}
      onPressOut={fadeOut}
    >
      <Animated.View
        style={{
          backgroundColor: currentColor,
          width: 20,
          height: 20,
          borderRadius: 3,
          borderColor: 'black',
          borderWidth: 1,
          opacity: opacity,
        }}
      />
      <FontAwesomeIcon
        style={{ width: 20 }}
        icon={faCaretDown}
        size={20}
        color="black"
      />
    </Pressable>
  );
};

const ThemePicker = forwardRef((props: InputProps<OptionGroupThemePicker>, ref) => {
  const [titleColor, setTitleColor] = useState(
    props.input.themePicker.currentTitleColor ?? '#000000');
  const [bodyColor, setBodyColor] = useState(
    props.input.themePicker.currentBodyColor ?? '#000000');
  const [backgroundColor, setBackgroundColor] = useState(
    props.input.themePicker.currentBackgroundColor ?? '#ffffff');

  const lastSetter = useRef<(c: string) => void>(setTitleColor);

  const selectSetter = useCallback((setColor: (c: string) => void) => {
    lastSetter.current = setColor;
  }, []);

  const submit = useCallback(async () => {
    props.setIsLoading(true);

    const ok = await props.input.themePicker.submit(
      titleColor, bodyColor, backgroundColor
    );
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, [titleColor, bodyColor, backgroundColor]);

  useImperativeHandle(ref, () => ({ submit }), [submit]);

  useEffect(() => {
    return listen('color-picked', (c: string) => lastSetter.current(c));
  }, [lastSetter]);

  return (
    <View
      style={{
        marginLeft: 10,
        marginRight: 10,
        padding: 10,
        backgroundColor: backgroundColor,
        borderRadius: 10,
        shadowOffset: {
          width: 0,
          height: 2,
        },
        shadowOpacity: 0.4,
        shadowRadius: 4,
        elevation: 4,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          gap: 10,
          alignItems: 'center',
          marginBottom: 10,
        }}
      >
        <Title style={{ color: titleColor, marginTop: 0, marginBottom: 0 }} >
          Example Heading
        </Title>
        <ColorPickerButton
          selectSetter={selectSetter}
          currentColor={titleColor}
          setColor={setTitleColor}
        />
      </View>
      <View
        style={{
          flexDirection: 'row',
          gap: 10,
          alignItems: 'center',
        }}
      >
        <DefaultText
          style={{
            color: bodyColor,
            fontSize: 16,
          }}
        >
          Your profile will look like this.
        </DefaultText>
        <ColorPickerButton
          selectSetter={selectSetter}
          currentColor={bodyColor}
          setColor={setBodyColor}
        />
      </View>
      <ColorPickerButton
        selectSetter={selectSetter}
        currentColor={backgroundColor}
        setColor={setBackgroundColor}
        style={{
          marginTop: 10,
          marginLeft: 'auto',
        }}
      />
    </View>
  );
});

const None = forwardRef((props: InputProps<OptionGroupNone>, ref) => {
  const submit = useCallback(async () => {
    props.setIsLoading(true);

    const ok = await props.input.none.submit();
    ok && props.onSubmitSuccess();

    props.setIsLoading(false);
  }, []);

  useImperativeHandle(ref, () => ({ submit }), []);

  const Description = props.input.none.description;

  const style = {
    textAlign: props.input.none.textAlign ?? 'center',
    paddingHorizontal: 20,
    fontSize: noneFontSize,
  };

  if (!Description) {
    return null;
  } else if (typeof Description === 'string') {
    return (
      <DefaultText style={style}>
        {Description}
      </DefaultText>
    );
  } else {
    return (
      <KeyboardDismissingView style={style}>
        <Description/>
      </KeyboardDismissingView>
    );
  }
});

const InputElement = forwardRef((props: InputProps<OptionGroupInputs>, ref: ForwardedRef<SubmitHandle>) => {
  if (isOptionGroupButtons(props.input)) {
    return <Buttons {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupSlider(props.input)) {
    return <Slider {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupGivenName(props.input)) {
    return <GivenName {...{ref, ...props, input: props.input}}/>
  } else if (isOptionGroupOtp(props.input)) {
    return <Otp {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupDate(props.input)) {
    return <DatePicker {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupLocationSelector(props.input)) {
    return <LocationSelector {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupTextShort(props.input)) {
    return <TextShort {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupCheckChips(props.input)) {
    return <CheckChips {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupRangeSlider(props.input)) {
    return <RangeSlider {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupVerificationChecker(props.input)) {
    return <VerificationChecker {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupThemePicker(props.input)) {
    return <ThemePicker {...{ref, ...props, input: props.input}}/>;
  } else if (isOptionGroupNone(props.input)) {
    return <None {...{ref, ...props, input: props.input}}/>;
  } else {
    throw Error('Unhandled input: ' + JSON.stringify(props.input));
  }
});

const exitWizard = (
  navigation: NativeStackNavigationProp<ParamListBase>,
  routeName: string,
) => {
  const routes = navigation.getState().routes;
  const firstStep = routes.findLastIndex((route) => route.name !== routeName) + 1;
  navigation.pop(routes.length - firstStep);
};

const OptionScreenHeader = ({
  title,
  description: Description,
  color,
  showCloseButton = true,
  showBackButton = false,
  closeButtonSide = 'left',
}: {
  title: string
  description: OptionGroup<OptionGroupInputs>['description']
  color: string
  showCloseButton?: boolean
  showBackButton?: boolean
  closeButtonSide?: 'left' | 'right'
}) => {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const route = useRoute();
  const { appTheme } = useAppTheme();

  return (
    <>
      <StatusBarSpacer/>
      <View
        style={{
          width: '100%',
          maxWidth: 600,
          alignSelf: 'center',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 1,
          paddingTop: 10,
          paddingBottom: 20,
        }}
      >
        {showCloseButton &&
          <IconButton
            label="Close"
            onPress={() => exitWizard(navigation, route.name)}
            padding={10}
            style={{
              position: 'absolute',
              top: 1,
              ...(closeButtonSide === 'right' ? { right: 0 } : { left: 0 }),
              zIndex: 99,
            }}
          >
            <Ionicons
              style={{
                fontSize: 30,
                lineHeight: 30,
                color: appTheme.secondaryColor,
              }}
              name="close"
            />
          </IconButton>
        }
        {showBackButton &&
          <IconButton
            label="Back"
            onPress={() => navigation.goBack()}
            padding={15}
            style={{position: 'absolute', top: 0, left: 0, zIndex: 99}}
          >
            <FontAwesomeIcon
              icon={faArrowLeft}
              size={24}
              color="white"
            />
          </IconButton>
        }
        <DefaultText
          disableTheme
          style={{
            textAlign: 'center',
            fontWeight: '700',
            fontSize: 28,
            color: color,
            paddingLeft: 40,
            paddingRight: 40,
          }}
        >
          {title}
        </DefaultText>
        {typeof Description === 'string' && <DefaultText
          disableTheme
          style={{
            ...descriptionStyle.style,
            ...(color ? { color } : { }),
          }}
        >
          {Description}
        </DefaultText>}
        {typeof Description !== 'string' && <Description/>}
      </View>
    </>
  );
};

const OptionScreen = ({navigation, route}: NativeStackScreenProps<ParamListBase>) => {
  const [isLoading, setIsLoading] = useState(false);

  const [isBottom, setIsBottom] = useState(true);
  const [contentHeight, setContentHeight] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const { appTheme } = useAppTheme();

  // When the screen is nested under a bottom tab navigator the tab bar already
  // reserves the system nav bar inset; applying it again here would
  // double-pad the bottom.
  const isInTabNav = useContext(BottomTabBarHeightContext) != null;

  // Non-serializable state (option-group definitions, callbacks) is handed off
  // through an in-memory store keyed by route name. We snapshot it on mount
  // and immediately clear the store entry so the next push (used for
  // multi-step wizards - see `_onSubmitSuccess`) starts from a clean slot.
  const [payload] = useState<OptionScreenPayload | undefined>(
    () => getOptionScreenPayload(route.name));
  const optionGroups: OptionGroup<OptionGroupInputs>[] = payload?.optionGroups ?? [];

  useEffect(() => {
    clearOptionScreenPayload(route.name);
  }, [route.name]);

  useEffect(() => {
    // If the user deep-linked straight to this screen (no payload registered),
    // there's nothing meaningful to render. Send them to the parent stack's
    // root - the payload is normally populated synchronously by whichever
    // button navigated here, so this only fires on hard refresh / cold-start
    // deep links to wizard URLs (e.g. `/sign-in`, `/profile/settings`,
    // `/search/filters/edit`). Each parent navigator's `initialRouteName`
    // ensures `popToTop` lands the user on a sensible parent screen
    // (Welcome, Profile Tab, Search Filter Tab respectively).
    if (optionGroups.length === 0) {
      navigation.popToTop();
    }
  }, [optionGroups.length]);

  const showSkipButton: boolean = payload?.showSkipButton ?? true;
  const onSubmitSuccess: (() => void) | undefined = payload?.onSubmitSuccess;

  const backgroundColor = payload?.backgroundColor ?? appTheme.primaryColor;
  const color = payload?.color ?? appTheme.secondaryColor;
  const errorColor = payload?.color ?? appTheme.errorColor;

  const transparentBackgroundColor = `${backgroundColor}00`;

  // Each instance of the screen renders one step. To advance, we push another
  // copy of the same screen onto the stack with a sliced option-groups list.
  // That keeps the wizard's back button (both the in-screen one and the
  // browser/system back gesture) working naturally - each step is its own
  // history entry that you can pop off.
  const thisOptionGroup = optionGroups[0];

  // The bottom button doubles as "Skip" (advance without changing anything) and
  // a destructive "Clear answer". Only treat it as a clear when the field
  // actually supports clearing *and* currently holds a value to lose, so we
  // don't mislabel a no-op or wipe data the user didn't mean to touch.
  const thisInput = thisOptionGroup?.input;

  let clearField: (() => Promise<boolean>) | undefined = undefined;
  if (thisInput && isOptionGroupButtons(thisInput)) {
    clearField = thisInput.buttons.clear;
  } else if (thisInput && isOptionGroupSlider(thisInput)) {
    clearField = thisInput.slider.clear;
  } else if (thisInput && isOptionGroupTextShort(thisInput)) {
    clearField = thisInput.textShort.clear;
  }

  const currentValue = thisInput ? getCurrentValue(thisInput) : undefined;

  let fieldHasValue = false;
  if (typeof currentValue === 'number') {
    fieldHasValue = true;
  } else if (typeof currentValue === 'string') {
    fieldHasValue = currentValue !== '' && currentValue !== 'Unanswered';
  }

  const canClearField = clearField !== undefined;
  const isClearAction = showSkipButton && canClearField && fieldHasValue;

  const inputRef = useRef<SubmitHandle | null>(null);
  const hasAdvanced = useRef(false);

  useFocusEffect(useCallback(() => {
    hasAdvanced.current = false;
  }, []));

  const _onSubmitSuccess = useCallback(async () => {
    if (hasAdvanced.current) {
      return;
    }
    hasAdvanced.current = true;

    onSubmitSuccess && onSubmitSuccess();

    // Successful submits update the profile-info store, so reading from it
    // here gives us the just-submitted Public Profile value.
    const publicProfileIsYes = getProfileInfo()?.public_profile === 'Yes';

    const nextOptionGroups = optionGroups.slice(1).filter(
      (og) =>
        !publicProfileIsYes ||
        (og.title !== 'Verification Level' &&
          og.title !== 'Hide Me From Strangers')
    );

    if (nextOptionGroups.length === 0) {
      exitWizard(navigation, route.name);
    } else {
      setOptionScreenPayload(route.name, {
        ...(payload as OptionScreenPayload),
        optionGroups: nextOptionGroups,
      });
      navigation.push(route.name);
    }
  }, [optionGroups, payload, onSubmitSuccess, navigation, route.name]);

  const onPressContinue = useCallback(() => {
    const submit = inputRef.current?.submit;
    !isLoading && submit && submit();
  }, [isLoading, inputRef.current]);

  const onPressSkip = useCallback(() => {
    if (isLoading) {
      return;
    }
    const skip = inputRef.current?.skip;
    if (skip && isClearAction) {
      skip();
    } else {
      _onSubmitSuccess();
    }
  }, [isLoading, inputRef.current, isClearAction, _onSubmitSuccess]);

  const checkIsBottom = useCallback((nativeEvent: NativeScrollEvent) => {
    const isCloseToBottom = (
      nativeEvent.layoutMeasurement.height +
      nativeEvent.contentOffset.y) >= nativeEvent.contentSize.height - 10;
    setIsBottom(isCloseToBottom);
  }, [setIsBottom]);

  const onScroll = useCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    checkIsBottom(nativeEvent);
  }, [checkIsBottom]);

  const onContentSizeChange = useCallback((width: number, height: number) =>
    setContentHeight(height), []);

  const onLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) =>
    setContainerHeight(nativeEvent.layout.height), []);

  // Compare the heights to determine if there is more content offscreen when
  // either one changes.
  useEffect(() => {
    if (containerHeight > 0 && contentHeight > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsBottom(containerHeight >= contentHeight);
    }
  }, [containerHeight, contentHeight]);

  if (!thisOptionGroup) {
    return null;
  }

  const {
    title,
    description: Description,
    input,
    scrollView,
    buttonLabel,
    closeButtonSide,
  } = thisOptionGroup;

  if (!input) {
    throw Error('Expected input to be defined');
  }

  let bottomButtonLabel = 'Continue';
  if (buttonLabel) {
    bottomButtonLabel = buttonLabel;
  } else if (!showSkipButton) {
    bottomButtonLabel = 'Continue';
  } else if (isClearAction) {
    bottomButtonLabel = 'Clear answer';
  } else {
    bottomButtonLabel = 'Skip';
  }

  return (
    <SafeAreaView
      edges={isInTabNav ? ['left', 'right'] : ['bottom', 'left', 'right']}
      style={{
        backgroundColor: backgroundColor,
        width: '100%',
        height: '100%',
      }}
    >
      <KeyboardDismissingView enabled={scrollView === false}
        style={{
          height: '100%',
          width: '100%',
          maxWidth: 600,
          alignSelf: 'center',
        }}
      >
        <OptionScreenHeader
          title={title}
          description={Description}
          color={color}
          showCloseButton={payload?.showCloseButton}
          showBackButton={payload?.showBackButton}
          closeButtonSide={closeButtonSide}
        />
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            overflow: 'visible',
            zIndex: 999,
          }}
        >
          {scrollView === false &&
            <InputElement
              ref={inputRef}
              input={input}
              isLoading={isLoading}
              setIsLoading={setIsLoading}
              onSubmitSuccess={_onSubmitSuccess}
              title={title}
              showSkipButton={showSkipButton}
              color={color}
              errorColor={errorColor}
            />
          }
          {scrollView !== false && <>
              <ScrollView
                onScroll={onScroll}
                onContentSizeChange={onContentSizeChange}
                onLayout={onLayout}
                contentContainerStyle={{
                  flexGrow: 1,
                  justifyContent: 'center',
                }}
                bounces={false}
                overScrollMode="never"
                keyboardShouldPersistTaps="handled"
              >
                <View style={{height: 20}}/>
                <InputElement
                  ref={inputRef}
                  input={input}
                  isLoading={isLoading}
                  setIsLoading={setIsLoading}
                  onSubmitSuccess={_onSubmitSuccess}
                  title={title}
                  showSkipButton={showSkipButton}
                  color={color}
                  errorColor={errorColor}
                />
                <View style={{height: 20}}/>
              </ScrollView>
              <LinearGradient
                colors={[backgroundColor, transparentBackgroundColor]}
                style={{
                  position: 'absolute',
                  height: 20,
                  top: 0,
                  left: 10,
                  right: 10,
                }}
              />
              <LinearGradient
                colors={[
                  transparentBackgroundColor,
                  isBottom ? backgroundColor : '#00000033'
                ]}
                style={{
                  position: 'absolute',
                  height: 10,
                  bottom: 0,
                  left: 10,
                  right: 10,
                  borderBottomLeftRadius: 5,
                  borderBottomRightRadius: 5,
                }}
              />
            </>
          }
        </View>
        <View
          style={{
            flexShrink: 1,
            justifyContent: 'flex-end',
            alignItems: 'center',
            padding: 10,
            paddingBottom: 20,
          }}
        >
          <ButtonWithCenteredText
            secondary={showSkipButton || backgroundColor === '#7700ff'}
            onPress={showSkipButton ? onPressSkip : onPressContinue}
            loading={isLoading}
            containerStyle={{
              width: '90%',
            }}
          >
            {bottomButtonLabel}
          </ButtonWithCenteredText>
        </View>
      </KeyboardDismissingView>
    </SafeAreaView>
  );
};

export {
  OptionScreen,
  OptionScreenHeader,
  noneFontSize,
  descriptionStyle,
};
export type { InputProps, SubmitHandle };
