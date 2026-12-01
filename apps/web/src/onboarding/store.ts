import { create } from "zustand";
import { persist } from "zustand/middleware";
import script from "./script.json";

export type VoiceId = (typeof script.voices)[number]["id"];
export const VOICES = script.voices;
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
	/** The tour moves on by itself after each step's narration, until the person pauses it. */
	tourAutoAdvance: boolean;
	setTourAutoAdvance: (value: boolean) => void;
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
		(set) => ({
			welcomeSeen: false,
			voice: "bf_emma",
			speed: 1,
			welcomeOpen: false,
			tourOpen: false,
			tourStep: 0,
			helpOpen: false,
			tourPending: false,
			tourAutoAdvance: true,
			setTourAutoAdvance: (tourAutoAdvance) => set({ tourAutoAdvance }),
			openWelcome: () => set({ welcomeOpen: true }),
			closeWelcome: () => set({ welcomeOpen: false, welcomeSeen: true }),
			startTour: () =>
				set({ tourOpen: true, tourStep: 0, tourAutoAdvance: true, welcomeOpen: false, welcomeSeen: true, helpOpen: false, tourPending: false }),
			closeTour: () => set({ tourOpen: false }),
			setTourStep: (tourStep) => set({ tourStep }),
			setHelpOpen: (helpOpen) => set({ helpOpen }),
			setVoice: (voice) => set({ voice }),
			setSpeed: (speed) => set({ speed: Math.min(2, Math.max(0.5, speed)) }),
			setTourPending: (tourPending) => set({ tourPending }),
		}),
		{
			name: "avep-onboarding",
			partialize: ({ welcomeSeen, voice, speed, tourPending }) => ({ welcomeSeen, voice, speed, tourPending }),
		},
	),
);
