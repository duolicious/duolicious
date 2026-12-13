import {
  ClientChallenge,
  LivenessRequestStream,
  LivenessResponseStream,
  RekognitionStreamingClient,
  StartFaceLivenessSessionCommand,
} from '@aws-sdk/client-rekognitionstreaming';
import { ready, setBackend } from '@tensorflow/tfjs-core';
import { setWasmPaths, version_wasm } from '@tensorflow/tfjs-backend-wasm';
import {
  Face,
  FaceDetector,
  SupportedModels,
  createDetector,
} from '@tensorflow-models/face-detection';
import { v4 as uuid } from 'uuid';
import { LivenessMessage, LivenessViewProps } from './liveness-session';

const CDN = 'https://cdn.liveness.rekognition.amazonaws.com/face-detection';

type Point = [number, number];

type DetectedFace = {
  leftEye: Point
  rightEye: Point
  nose: Point
  mouth: Point
  leftEar: Point
  rightEar: Point
  timestamp: number
};

type Oval = {
  centerX: number
  flippedCenterX: number
  centerY: number
  width: number
  height: number
};

type Box = { left: number, top: number, right: number, bottom: number };

class FaceCheckError extends Error {
  constructor(readonly state: string) {
    super(state);
  }
}

const need = <T>(value: T | undefined): T => {
  if (value === undefined) {
    throw new FaceCheckError('SERVER_ERROR');
  }
  return value;
};

const loadDetector = async () => {
  setWasmPaths(`${CDN}/tensorflow/tfjs-backend-wasm/${version_wasm}/`);
  await setBackend('wasm');
  await ready();
  return createDetector(SupportedModels.MediaPipeFaceDetector, {
    runtime: 'tfjs',
    detectorModelUrl: `${CDN}/tensorflow-models/blazeface/1.0.2/model/model.json`,
  });
};

const keypoint = (face: Face, name: string): Point => {
  const found = face.keypoints.find((k) => k.name === name);
  if (!found) {
    throw new FaceCheckError('RUNTIME_ERROR');
  }
  return [found.x, found.y];
};

const detectFaces = async (
  detector: FaceDetector,
  video: HTMLVideoElement,
): Promise<DetectedFace[]> => {
  const faces = await detector.estimateFaces(video, { flipHorizontal: true });
  const timestamp = Date.now();
  return faces.map((face) => ({
    leftEye: keypoint(face, 'leftEye'),
    rightEye: keypoint(face, 'rightEye'),
    nose: keypoint(face, 'noseTip'),
    mouth: keypoint(face, 'mouthCenter'),
    leftEar: keypoint(face, 'leftEarTragion'),
    rightEar: keypoint(face, 'rightEarTragion'),
    timestamp,
  }));
};

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const midpoint = (a: Point, b: Point): Point =>
  [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

const ocularWidth = (face: DetectedFace) => (
  2.0 * distance(face.leftEye, face.rightEye) +
  1.8 * distance(midpoint(face.leftEye, face.rightEye), face.mouth)
) / 2;

const faceBox = (
  face: DetectedFace,
  oval: Oval,
  ratio: number,
  frameHeight: number,
): Box => {
  const eyes = midpoint(face.leftEye, face.rightEye);
  const ovalTop = oval.centerY - oval.height / 2;
  const [x, y] = eyes[1] <= (ovalTop + oval.height) / 2
    ? midpoint(eyes, face.nose)
    : eyes;
  const width = ocularWidth(face);
  const height = ratio * width;
  return {
    left: Math.min(x - width / 2, face.rightEar[0]),
    right: Math.max(x + width / 2, face.leftEar[0]),
    top: Math.max(y - height / 2, 0),
    bottom: Math.min(y + height / 2, frameHeight),
  };
};

const ovalBox = (oval: Oval): Box => ({
  left: oval.flippedCenterX - oval.width / 2,
  right: oval.flippedCenterX + oval.width / 2,
  top: oval.centerY - oval.height / 2,
  bottom: oval.centerY + oval.height / 2,
});

const intersectionOverUnion = (a: Box, b: Box) => {
  const width = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const height = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  const area = (box: Box) => (box.right - box.left) * (box.bottom - box.top);
  return width * height / (area(a) + area(b) - width * height);
};

const rgb = (color: number[]) => `rgb(${color.join(',')})`;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const startFaceCheck = (
  container: HTMLElement,
  { session, theme }: Omit<LivenessViewProps, 'onMessage'>,
  onMessage: (message: LivenessMessage) => void,
) => {
  const challengeId = uuid();

  const root = document.createElement('div');
  const video = document.createElement('video');
  const canvas = document.createElement('canvas');
  const flash = document.createElement('div');
  const hint = document.createElement('div');

  Object.assign(root.style, {
    position: 'relative',
    flex: '1 1 0',
    minHeight: '0',
    overflow: 'hidden',
    backgroundColor: theme.primaryColor,
  });
  for (const layer of [video, canvas, flash]) {
    Object.assign(layer.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
    });
  }
  Object.assign(video.style, { opacity: '0' });
  Object.assign(flash.style, { display: 'none', opacity: '0.9' });
  Object.assign(hint.style, {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translateX(-50%)',
    padding: '6px 14px',
    borderRadius: '999px',
    whiteSpace: 'nowrap',
    backgroundColor: theme.primaryColor,
    fontFamily: 'MontserratRegular, sans-serif',
    fontSize: '18px',
    color: theme.secondaryColor,
  });
  video.muted = true;
  video.playsInline = true;
  root.append(video, canvas, flash, hint);
  container.append(root);

  const showHint = (text: string, top = '50%') => {
    hint.textContent = text;
    hint.style.top = top;
  };

  const videoLayout = () => {
    const scale = Math.min(
      root.clientWidth / video.videoWidth,
      root.clientHeight / video.videoHeight,
    );
    return {
      scale,
      left: (root.clientWidth - video.videoWidth * scale) / 2,
      top: (root.clientHeight - video.videoHeight * scale) / 2,
    };
  };

  let stopped = false;
  let previewing = false;
  let shownOval: Oval | undefined;
  let camera: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;

  const queue: (LivenessRequestStream | Blob)[] = [];
  let wake = () => {};
  const send = (event: LivenessRequestStream | Blob) => {
    queue.push(event);
    wake();
  };
  const sendChallenge = (challenge: ClientChallenge) =>
    send({ ClientSessionInformationEvent: { Challenge: challenge } });
  async function* requests(): AsyncGenerator<LivenessRequestStream> {
    while (!stopped || queue.length) {
      const event = queue.shift();
      if (event instanceof Blob) {
        yield {
          VideoEvent: {
            VideoChunk: new Uint8Array(await event.arrayBuffer()),
            TimestampMillis: Date.now(),
          },
        };
      } else if (event) {
        yield event;
      } else {
        await new Promise<void>((resolve) => { wake = resolve; });
      }
    }
  }

  const until = async <T>(step: () => Promise<T | null>): Promise<T> => {
    while (!stopped) {
      const result = await step();
      if (result !== null) {
        return result;
      }
      await nextFrame();
    }
    throw new FaceCheckError('CANCELLED');
  };

  const drawPreview = () => {
    if (stopped) {
      return;
    }
    requestAnimationFrame(drawPreview);
    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }
    const pixelWidth = Math.round(canvas.clientWidth * devicePixelRatio);
    const pixelHeight = Math.round(canvas.clientHeight * devicePixelRatio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    context.fillStyle = theme.primaryColor;
    context.fillRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    if (!previewing) {
      return;
    }
    const { scale, left, top } = videoLayout();
    const ellipse = new Path2D();
    if (shownOval) {
      ellipse.ellipse(
        left + shownOval.flippedCenterX * scale,
        top + shownOval.centerY * scale,
        shownOval.width * scale / 2,
        shownOval.height * scale / 2,
        0,
        0,
        2 * Math.PI,
      );
    }
    context.save();
    if (shownOval) {
      context.clip(ellipse);
    }
    context.translate(left + video.videoWidth * scale, top);
    context.scale(-scale, scale);
    context.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
    context.restore();
    if (shownOval) {
      context.strokeStyle = theme.secondaryColor;
      context.lineWidth = 3;
      context.stroke(ellipse);
    }
  };

  const run = async () => {
    showHint('Connecting…');

    const openCamera = (deviceId?: string) => navigator.mediaDevices.getUserMedia({
      video: {
        width: { min: 320, ideal: 640 },
        height: { min: 240, ideal: 480 },
        frameRate: { min: 15, ideal: 30, max: 60 },
        facingMode: 'user',
        deviceId: deviceId && { exact: deviceId },
      },
      audio: false,
    }).catch(() => {
      throw new FaceCheckError('CAMERA_ACCESS_ERROR');
    });
    const isVirtual = (label: string) => label.toLowerCase().includes('virtual');

    camera = await openCamera();
    if (camera.getVideoTracks().some((track) => isVirtual(track.label))) {
      camera.getTracks().forEach((track) => track.stop());
      const realCamera = (await navigator.mediaDevices.enumerateDevices())
        .find((device) => device.kind === 'videoinput' && !isVirtual(device.label));
      if (!realCamera) {
        throw new FaceCheckError('CAMERA_ACCESS_ERROR');
      }
      camera = await openCamera(realCamera.deviceId);
    }
    video.srcObject = camera;
    await video.play();
    const { videoWidth: width, videoHeight: height } = video;
    video.width = width;
    video.height = height;

    const detector = loadDetector();

    const client = new RekognitionStreamingClient({
      region: session.region,
      credentials: {
        accessKeyId: session.credentials.access_key_id,
        secretAccessKey: session.credentials.secret_access_key,
        sessionToken: session.credentials.session_token,
        expiration: new Date(session.credentials.expiration),
      },
    });
    const response = await client.send(new StartFaceLivenessSessionCommand({
      SessionId: session.session_id,
      ChallengeVersions: 'FaceMovementAndLightChallenge_2.0.0',
      VideoWidth: String(width),
      VideoHeight: String(height),
      LivenessRequestStream: requests(),
    }));
    const events = need(response.LivenessResponseStream)[Symbol.asyncIterator]();
    const waitFor = async <K extends 'ServerSessionInformationEvent' | 'DisconnectionEvent'>(
      key: K,
    ): Promise<NonNullable<LivenessResponseStream[K]>> => {
      for (;;) {
        const { done, value } = await events.next();
        if (done) {
          throw new FaceCheckError('SERVER_ERROR');
        }
        const event = value[key];
        if (event) {
          return event;
        }
      }
    };

    const challenge = need(
      (await waitFor('ServerSessionInformationEvent'))
        .SessionInformation?.Challenge?.FaceMovementAndLightChallenge,
    );
    const config = need(challenge.ChallengeConfig);
    const ratio = need(config.OvalHeightWidthRatio);
    const parameters = need(challenge.OvalParameters);
    const oval: Oval = {
      centerX: need(parameters.CenterX),
      flippedCenterX: width - need(parameters.CenterX),
      centerY: need(parameters.CenterY),
      width: need(parameters.Width),
      height: need(parameters.Height),
    };

    const ovalHintTop = () => {
      const { scale, top } = videoLayout();
      return `${top + (oval.centerY - oval.height / 2) * scale + 24}px`;
    };

    const faceDetector = await detector;
    previewing = true;
    const oneFace = async () => {
      const faces = await detectFaces(faceDetector, video);
      if (faces.length !== 1) {
        showHint(faces.length ? 'Only one face, please' : 'Look at the camera');
        return null;
      }
      return faces[0];
    };

    const startOvalWidth = 0.8 * (width >= height ? 0.75 * height : width);
    await until(async () => {
      const face = await oneFace();
      if (face && ocularWidth(face) / 2 / startOvalWidth >= need(config.FaceDistanceThresholdMin)) {
        showHint('Move back');
        return null;
      }
      return face;
    });

    const activeRecorder = new MediaRecorder(camera, { bitsPerSecond: 1_000_000 });
    recorder = activeRecorder;
    const requestedAt = Date.now();
    const startedAt = new Promise<number>((resolve) => {
      activeRecorder.onstart = () => resolve(
        Math.round(0.73 * (Date.now() - requestedAt) + requestedAt));
    });
    const endedAt = new Promise<number>((resolve) => {
      activeRecorder.onstop = () => resolve(Date.now());
    });
    const firstChunk = new Promise<void>((resolve) => {
      activeRecorder.ondataavailable = ({ data }) => {
        if (data.size) {
          send(data);
          resolve();
        }
      };
    });
    activeRecorder.start(1000);

    const initialFace = await until(oneFace);
    const initialBox = faceBox(initialFace, oval, ratio, height);
    const InitialFace = {
      InitialFaceDetectedTimestamp: initialFace.timestamp,
      BoundingBox: {
        Width: (initialBox.right - initialBox.left) / width,
        Height: (initialBox.bottom - initialBox.top) / height,
        Top: initialBox.top / height,
        Left: (width - initialBox.right) / width,
      },
    };
    shownOval = oval;
    await firstChunk;
    sendChallenge({
      FaceMovementAndLightChallenge: {
        ChallengeId: challengeId,
        VideoStartTimestamp: await startedAt,
        InitialFace,
      },
    });

    const target = ovalBox(oval);
    const heightSlack = oval.height * need(config.FaceIouHeightThreshold);
    const widthSlack = oval.width * need(config.FaceIouWidthThreshold);
    const deadline = Date.now() + (config.OvalFitTimeout ?? 7000);
    const matchedFace = await until(async () => {
      if (Date.now() > deadline) {
        throw new FaceCheckError('TIMEOUT');
      }
      const face = await oneFace();
      if (!face) {
        return null;
      }
      const box = faceBox(face, oval, ratio, height);
      if (intersectionOverUnion(box, target) > need(config.OvalIouThreshold)) {
        return face;
      }
      if (
        (target.left > box.left && target.right > box.right) ||
        (box.left > target.left && box.right > target.right)
      ) {
        showHint('Center your face in the oval', ovalHintTop());
        return null;
      }
      if (
        target.top - box.top > heightSlack ||
        box.bottom - target.bottom > heightSlack ||
        (target.left - box.left > widthSlack && box.right - target.right > widthSlack)
      ) {
        return face;
      }
      showHint('Move closer', ovalHintTop());
      return null;
    });

    showHint('Hold still', ovalHintTop());
    await delay(1000);

    const colors = need(challenge.ColorSequences).map((color) => ({
      rgb: need(color.FreshnessColor?.RGB),
      scroll: need(color.DownscrollDuration),
      flat: need(color.FlatDisplayDuration),
    }));
    const stages = colors.flatMap((color, index) => [
      ...(index > 0
        ? [{ index, previous: colors[index - 1].rgb, duration: color.scroll }]
        : []),
      ...(index === 0 || color.flat > 0
        ? [{ index, previous: color.rgb, duration: color.flat }]
        : []),
    ]);
    flash.style.display = 'block';
    for (const { index, previous, duration } of stages) {
      const current = colors[index].rgb;
      const start = Date.now();
      sendChallenge({
        FaceMovementAndLightChallenge: {
          ChallengeId: challengeId,
          ColorDisplayed: {
            CurrentColor: { RGB: current },
            PreviousColor: { RGB: previous },
            SequenceNumber: index,
            CurrentColorStartTimestamp: start,
          },
        },
      });
      await until(async () => {
        const fraction = Math.min(1, (Date.now() - start) / duration);
        const split = `${fraction * 100}%`;
        flash.style.background =
          `linear-gradient(${rgb(current)} ${split}, ${rgb(previous)} ${split})`;
        return fraction >= 1 ? true : null;
      });
    }
    flash.style.display = 'none';

    showHint('Verifying…');
    activeRecorder.stop();
    sendChallenge({
      FaceMovementAndLightChallenge: {
        ChallengeId: challengeId,
        InitialFace,
        TargetFace: {
          FaceDetectedInTargetPositionStartTimestamp: matchedFace.timestamp,
          FaceDetectedInTargetPositionEndTimestamp: matchedFace.timestamp,
          BoundingBox: {
            Width: oval.width / width,
            Height: oval.height / height,
            Top: (oval.centerY - oval.height / 2) / height,
            Left: (oval.centerX - oval.width / 2) / width,
          },
        },
        VideoEndTimestamp: await endedAt,
      },
    });
    send({ VideoEvent: { VideoChunk: new Uint8Array(), TimestampMillis: Date.now() } });

    await waitFor('DisconnectionEvent');
  };

  const stop = () => {
    stopped = true;
    wake();
    if (recorder?.state === 'recording') {
      recorder.stop();
    }
    camera?.getTracks().forEach((track) => track.stop());
    root.remove();
  };

  drawPreview();
  run().then(
    () => onMessage({ type: 'complete' }),
    (error) => stopped || onMessage({
      type: 'error',
      state: error instanceof FaceCheckError ? error.state : 'RUNTIME_ERROR',
    }),
  ).finally(stop);

  return stop;
};

export {
  startFaceCheck,
};
