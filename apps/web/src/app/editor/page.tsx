"use client";

import dynamic from "next/dynamic";
import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { EditorLoadingShell } from "@/components/editor/editor-loading-shell";
import { MobileGate } from "@/components/editor/mobile-gate";
import { OnboardingHost } from "@/onboarding/host";

/**
 * The editor route is a light shell: the header, clock, welcome, tour and help start at once, and the workspace (which
 * needs the 3 MB WebAssembly engine) loads separately, showing "Preparing the viewer" until it is ready. Nothing this
 * file imports statically may reach `opencut-wasm`.
 */
const EditorWorkspace = dynamic(() => import("./workspace").then((module) => module.EditorWorkspace), {
	ssr: false,
	loading: () => <EditorLoadingShell message="Preparing the viewer…" />,
});

export default function EditorPage() {
	// useSearchParams needs a Suspense boundary in a statically exported page.
	return (
		<Suspense fallback={null}>
			<Editor />
		</Suspense>
	);
}

function Editor() {
	const router = useRouter();
	const projectId = useSearchParams().get("project");

	useEffect(() => {
		if (!projectId) router.replace("/projects");
	}, [projectId, router]);

	if (!projectId) return null;

	return (
		<MobileGate>
			<EditorWorkspace projectId={projectId} />
			<OnboardingHost inEditor />
		</MobileGate>
	);
}
