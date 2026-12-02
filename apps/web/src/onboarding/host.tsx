"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { EditorCore } from "@/core";
import { editorHref } from "@/editor/routes";
import { HelpPanel } from "./help";
import { Tour } from "./tour";
import { Welcome } from "./welcome";
import { useOnboardingStore } from "./store";

/**
 * Mounts the welcome, the What to do panel and (in the editor) the guided tour. Outside the editor, "Show me how"
 * starts a first project and the tour opens as soon as the editor does.
 */
export function OnboardingHost({ inEditor }: { inEditor: boolean }) {
	const router = useRouter();
	const startTour = useOnboardingStore((state) => state.startTour);
	const tourPending = useOnboardingStore((state) => state.tourPending);
	const setTourPending = useOnboardingStore((state) => state.setTourPending);
	const closeWelcome = useOnboardingStore((state) => state.closeWelcome);

	useEffect(() => {
		if (inEditor && tourPending) {
			const timer = window.setTimeout(startTour, 900);
			return () => window.clearTimeout(timer);
		}
	}, [inEditor, tourPending, startTour]);

	const showMeHow = async () => {
		if (inEditor) {
			startTour();
			return;
		}
		closeWelcome();
		setTourPending(true);
		const projectId = await EditorCore.getInstance().project.createNewProject({ name: "My first video" });
		router.push(editorHref(projectId));
	};

	return (
		<>
			<Welcome onShowMeHow={() => void showMeHow()} />
			<HelpPanel onTakeTour={() => void showMeHow()} />
			{inEditor && <Tour />}
		</>
	);
}
