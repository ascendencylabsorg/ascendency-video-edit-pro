import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useKeybindingsStore } from "@/actions/keybindings-store";
import script from "./script.json";

export type VoiceId = (typeof script.voices)[number]["id"];
export const VOICES = script.voices;
export const TOUR_OVERLAY_ID = "avep-guided-tour";
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

type OnboardingState = {
	/** Remembered per device: the welcome opens on the first visit only. */
	welcomeSeen: boolean;
	voice: VoiceId;
	speed: number;
	/** Not persisted: which overlay is open. */
	welcomeOpen: boolean;
	tourOpen: boolean;
	tourStep: number;
	helpOpen: boolean;
	/** Set when "Show me how" is chosen outside the editor; the editor starts the tour when it opens. */
	tourPending: boolean;
	/** Not persisted: true once the editor's panels (the tour's targets) are on screen; the engine loads after the shell. */
	editorReady: boolean;
	setEditorReady: (ready: boolean) => void;
	/** The tour moves on by itself after each step's narration, until the person pauses it. */
	tourAutoAdvance: boolean;
	setTourAutoAdvance: (value: boolean) => void;
	/** Changes on every start, step change, pause or resume, so a timer set before any of them can never move the tour. */
	tourRun: number;
	/** After a step's narration ends: moves on from `fromStep` after `delayMs`, only if nothing has changed meanwhile. */
	scheduleTourAdvance: (args: { fromStep: number; delayMs: number }) => void;
	/** Any narration control (play, pause, a word clicked, voice or speed changed) cancels a pending advance. */
	invalidateTourAdvance: () => void;
	openWelcome: () => void;
	closeWelcome: () => void;
	startTour: () => void;
	closeTour: () => void;
	setTourStep: (step: number) => void;
	setHelpOpen: (open: boolean) => void;
	setVoice: (voice: VoiceId) => void;
	setSpeed: (speed: number) => void;
	setTourPending: (pending: boolean) => void;
};

export const useOnboardingStore = create<OnboardingState>()(
	persist(
		(set, get) => ({
			welcomeSeen: false,
			voice: "bf_emma",
			speed: 1,
			welcomeOpen: false,
			tourOpen: false,
			tourStep: 0,
			helpOpen: false,
			tourPending: false,
			editorReady: false,
			setEditorReady: (editorReady) => set({ editorReady }),
			tourAutoAdvance: true,
			invalidateTourAdvance: () => set((state) => ({ tourRun: state.tourRun + 1 })),
			setTourAutoAdvance: (tourAutoAdvance) => set((state) => ({ tourAutoAdvance, tourRun: state.tourRun + 1 })),
			tourRun: 0,
			scheduleTourAdvance: ({ fromStep, delayMs }) => {
				const run = get().tourRun;
				setTimeout(() => {
					const state = get();
					if (state.tourOpen && state.tourRun === run && state.tourStep === fromStep && state.tourAutoAdvance) {
						set({ tourStep: fromStep + 1, tourRun: state.tourRun + 1 });
					}
				}, delayMs);
			},
			openWelcome: () => set({ welcomeOpen: true }),
			closeWelcome: () => set({ welcomeOpen: false, welcomeSeen: true }),
			startTour: () => {
				// While the tour is open the editor's shortcuts (undo, delete, split...) are held, as for any open dialog.
				useKeybindingsStore.getState().openOverlay(TOUR_OVERLAY_ID);
				set((state) => ({
					tourOpen: true,
					tourStep: 0,
					tourRun: state.tourRun + 1,
					tourAutoAdvance: true,
					welcomeOpen: false,
					welcomeSeen: true,
					helpOpen: false,
					tourPending: false,
				}));
			},
			closeTour: () => {
				useKeybindingsStore.getState().closeOverlay(TOUR_OVERLAY_ID);
				set({ tourOpen: false });
			},
			setTourStep: (tourStep) => set((state) => ({ tourStep, tourRun: state.tourRun + 1 })),
			setHelpOpen: (helpOpen) => set({ helpOpen }),
			setVoice: (voice) => set((state) => ({ voice, tourRun: state.tourRun + 1 })),
			setSpeed: (speed) => set((state) => ({ speed: Math.min(2, Math.max(0.5, speed)), tourRun: state.tourRun + 1 })),
			setTourPending: (tourPending) => set({ tourPending }),
		}),
		{
			name: "avep-onboarding",
			partialize: ({ welcomeSeen, voice, speed, tourPending }) => ({ welcomeSeen, voice, speed, tourPending }),
		},
	),
);
