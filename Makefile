# The commands CI runs, so a local run and CI run the same thing.
# `make help` lists the targets.
.PHONY: help install check backend-typecheck backend-unit backend-functionality \
	e2e-backend frontend-lint frontend-typecheck frontend-test frontend-e2e \
	android-apk android-e2e android-gestures

help:  ## List the targets
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "} {printf "  %-24s %s\n", $$1, $$2}'

install:  ## Install the frontend's packages and Playwright's Chromium
	cd frontend && npm ci && npx playwright install --with-deps chromium

check: backend-typecheck frontend-lint frontend-typecheck frontend-test  ## Every check that needs no test stack

backend-typecheck:  ## mypy
	cd backend && ./mypy.sh

backend-unit:  ## Backend unit tests in a fresh test stack
	cd backend && ./test/util/with-container.sh ./test/unit/unit.sh --no-sudo

backend-functionality:  ## One functionality suite in a fresh test stack, e.g. SUITE=4
	cd backend && ./test/util/with-container.sh ./test/functionality.sh $(or $(SUITE),$(error Set SUITE, e.g. SUITE=4))

e2e-backend:  ## Start the backend test stack Playwright runs against, with rate limits off
	cd backend && mkdir -p test/input \
		&& for f in enable-mocking disable-ip-rate-limit disable-account-rate-limit; do echo 1 > test/input/$$f; done \
		&& docker compose -f docker-compose.test.yml up -d --build api status s3mock smtp redis rekognitionmock

frontend-lint:  ## ESLint
	cd frontend && npm run lint

frontend-typecheck:  ## TypeScript type checks
	cd frontend && npm run typecheck

frontend-test:  ## Jest
	cd frontend && npm test

frontend-e2e:  ## Playwright, once e2e-backend is healthy; PROJECTS='desktop phone' picks projects
	curl --silent --fail --retry 300 --retry-delay 1 --retry-all-errors --output /dev/null http://localhost:5000/health \
		|| { echo 'No healthy API at localhost:5000 after 300 tries: start it with make e2e-backend, or if it is running, see its log' >&2; exit 1; }
	cd frontend && npx playwright test $(foreach p,$(PROJECTS),--project $(p))

android-apk: export DUO_STATUS_URL = http://localhost:8080
android-apk: export DUO_API_URL = http://localhost:5000
android-apk: export DUO_CHAT_URL = ws://localhost:5000/chat
android-apk: export DUO_IMAGES_URL = http://localhost:9090/s3-mock-bucket
android-apk: export DUO_AUDIO_URL = http://localhost:9090/s3-mock-audio-bucket
android-apk: export DUO_SCREENSHOT_MODE = 1
android-apk:  ## Build a release APK for an x86_64 Android emulator that talks to the test stack
	cd frontend && npx expo prebuild --platform android --clean --no-install
	cd frontend/android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64 -x lintVitalRelease

android-e2e:  ## Maestro tests and screenshots on a running Android emulator, once e2e-backend is healthy and android-apk is built
	$(MAKE) frontend-e2e PROJECTS=seed
	for port in 5000 8080 9090; do adb reverse tcp:$$port tcp:$$port; done
	for setting in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $$setting 0; done
	adb shell settings put secure spell_checker_enabled 0
	adb shell settings put global hide_error_dialogs 1
	adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS
	adb shell settings put global auto_time 0
	adb shell settings put global auto_time_zone 0
	adb install -r frontend/android/app/build/outputs/apk/release/app-release.apk
	rm -rf frontend/maestro-output
	cd frontend && npx playwright test --config maestro/playwright.config.ts --project clock
	cd frontend && { maestro test --test-output-dir maestro-output maestro; tests=$$?; npx playwright test --config maestro/playwright.config.ts --project screenshots && exit $$tests; }

android-gestures:  ## Maestro's gesture tests, once android-e2e has set up the emulator
	cd frontend && npx playwright test --config maestro/playwright.config.ts --project gesture-chat
	cd frontend && maestro test --test-output-dir maestro-output/gestures maestro/gestures
