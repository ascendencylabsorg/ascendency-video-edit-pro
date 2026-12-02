"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { FIRST_PROJECT_ID, editorHref } from "@/editor/routes";
import { HelpPanel } from "./help";
import { Tour } from "./tour";
import { Welcome } from "./welcome";
import { useOnboardingStore } from "./store";

/**
 * Mounts the welcome, the What to do panel and (in the editor) the guided tour. Outside the editor, "Show me how"
 * starts a first project and the tour opens as soon as the editor does.
 *
 * Nothing here may import the editor engine statically: the engine waits for the 3 MB renderer (WebAssembly), and the
 * welcome, help and header must work on first open without it. "Show me how" goes straight to the editor, which
 * creates the first project once its engine is ready.
 */
export function OnboardingHost({ inEditor }: { inEditor: boolean }) {
	const router = useRouter();
	const startTour = useOnboardingStore((state) => state.startTour);
	const tourPending = useOnboardingStore((state) => state.tourPending);
	const setTourPending = useOnboardingStore((state) => state.setTourPending);
	const closeWelcome = useOnboardingStore((state) => state.closeWelcome);
	const editorReady = useOnboardingStore((state) => state.editorReady);
	const canTour = inEditor && editorReady;

	useEffect(() => {
		if (canTour && tourPending) {
			const timer = window.setTimeout(startTour, 900);
			return () => window.clearTimeout(timer);
		}
	}, [canTour, tourPending, startTour]);

	const showMeHow = () => {
		if (inEditor) {
			// While the viewer is still being prepared, the tour waits for it and starts when it is ready.
			if (editorReady) startTour();
			else {
				closeWelcome();
				setTourPending(true);
			}
			return;
		}
		closeWelcome();
		setTourPending(true);
		router.push(editorHref(FIRST_PROJECT_ID));
	};

	return (
		<>
			<Welcome onShowMeHow={showMeHow} />
			<HelpPanel onTakeTour={showMeHow} />
			{canTour && <Tour />}
		</>
	);
}
