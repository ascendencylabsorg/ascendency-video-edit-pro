"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";

/** Explains, on screen, why a change to protected work was refused. */
export function useProtectionNotices(): void {
	const editor = useEditor();
	useEffect(
		() =>
			editor.scenes.onRejection((messages) => {
				toast.error("That change affects protected work, so it was not made", {
					description: `${messages[0]}${messages.length > 1 ? ` (and ${messages.length - 1} more)` : ""}. Change or remove the protection in the Director panel first.`,
				});
			}),
		[editor],
	);
}
