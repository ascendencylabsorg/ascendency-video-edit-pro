import { formatChapterTime } from "@/timeline/bookmarks/chapters";

const TICKS_PER_SECOND = 120_000;
const PROJECT_URL =
	"https://github.com/ascendencylabsorg/ascendency-video-edit-pro";

/** Project text that ends up on the page, escaped for both markup and attributes. */
function escapeHtml({ value }: { value: string }): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function chapterItemHtml({
	time,
	label,
}: {
	time: number;
	label: string;
}): string {
	const stamp = formatChapterTime({ seconds: time / TICKS_PER_SECOND });
	return `\t\t\t<li><button type="button" class="chapter" data-time="${time}"><span class="stamp">${stamp}</span><span class="chapter-text">${escapeHtml({ value: label })}</span></button></li>`;
}

/**
 * A watch-only presentation page for one export: one self-contained HTML file
 * that travels beside the video, with the project's bookmarks as a chapter
 * list. Nothing is loaded from anywhere else, so it opens offline and on a
 * phone, and there is nothing on it to fill in or save.
 */
export function presentationPageHtml({
	title,
	videoFileName,
	chapters,
}: {
	title: string;
	videoFileName: string;
	chapters: readonly { time: number; note?: string }[];
}): string {
	const safeTitle = escapeHtml({ value: title });
	const safeVideoFileName = escapeHtml({ value: videoFileName });
	const sortedChapters = [...chapters].sort((a, b) => a.time - b.time);
	const chapterItems = sortedChapters
		.map((chapter, index) =>
			chapterItemHtml({
				time: chapter.time,
				label: chapter.note?.trim() || `Chapter ${index + 1}`,
			}),
		)
		.join("\n");
	const chapterSection =
		sortedChapters.length > 0
			? `	<h2>Chapters</h2>
	<ol id="chapters" class="chapters">
${chapterItems}
	</ol>
`
			: "";

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
	:root { color-scheme: dark; }
	* { box-sizing: border-box; }
	body { margin: 0; padding: 24px 16px 48px; background: #121212; color: #f2f2f2; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 16px; line-height: 1.5; }
	main { max-width: 720px; margin: 0 auto; }
	h1 { font-size: 1.5rem; margin: 0 0 4px; }
	.hint { margin: 0 0 16px; color: #a3a3a3; font-size: 0.875rem; }
	video { width: 100%; max-height: 60vh; background: #000; border-radius: 8px; display: block; }
	h2 { font-size: 1rem; text-transform: uppercase; letter-spacing: 0.06em; color: #a3a3a3; margin: 28px 0 12px; }
	.chapters { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
	.chapter { width: 100%; min-height: 44px; display: flex; gap: 12px; align-items: center; text-align: left; background: #1e1e1e; color: inherit; border: 1px solid #2e2e2e; border-radius: 8px; padding: 10px 12px; font: inherit; cursor: pointer; }
	.chapter:hover, .chapter:focus-visible { border-color: #4d4d4d; background: #262626; }
	.stamp { flex: none; font-variant-numeric: tabular-nums; color: #8ab4f8; }
	.chapter-text { white-space: pre-wrap; overflow-wrap: anywhere; }
	.keys { margin: 20px 0 0; color: #a3a3a3; font-size: 0.875rem; }
	footer { max-width: 720px; margin: 32px auto 0; color: #a3a3a3; font-size: 0.875rem; }
	footer a { color: #8ab4f8; }
	@media (max-width: 480px) { body { padding: 16px 12px 40px; } }
</style>
</head>
<body>
<main>
	<h1>${safeTitle}</h1>
	<p class="hint">Watch-only presentation. Put this page in the same folder as ${safeVideoFileName}.</p>
	<video id="player" controls playsinline preload="metadata" src="${safeVideoFileName}"></video>
${chapterSection}	<p class="keys">Space plays or pauses, Left and Right skip 5 seconds, F goes full screen.</p>
</main>
<footer>Made with Ascendency Video Edit Pro. Free. <a href="${PROJECT_URL}" rel="noopener">ascendencylabsorg/ascendency-video-edit-pro</a></footer>
<script>
(function () {
	var TICKS_PER_SECOND = 120000;
	var SKIP_SECONDS = 5;
	var player = document.getElementById("player");
	var list = document.getElementById("chapters");

	function seek(seconds) {
		var duration = player.duration;
		var target = seconds;
		if (typeof duration === "number" && isFinite(duration)) {
			target = Math.min(Math.max(target, 0), duration);
		}
		player.currentTime = target;
	}

	if (list) {
		list.addEventListener("click", function (event) {
			var target = event.target;
			var button = target && target.closest ? target.closest("button.chapter") : null;
			if (!button) {
				return;
			}
			seek(Number(button.getAttribute("data-time")) / TICKS_PER_SECOND);
			player.focus();
			var played = player.play();
			if (played && played.catch) {
				played.catch(function () {});
			}
		});
	}

	document.addEventListener("keydown", function (event) {
		if (event.defaultPrevented) {
			return;
		}
		if (event.key === " " || event.key === "Spacebar") {
			event.preventDefault();
			if (player.paused) {
				var played = player.play();
				if (played && played.catch) {
					played.catch(function () {});
				}
			} else {
				player.pause();
			}
			return;
		}
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			seek((player.currentTime || 0) - SKIP_SECONDS);
			return;
		}
		if (event.key === "ArrowRight") {
			event.preventDefault();
			seek((player.currentTime || 0) + SKIP_SECONDS);
			return;
		}
		if (event.key === "f" || event.key === "F") {
			event.preventDefault();
			if (document.fullscreenElement) {
				document.exitFullscreen();
			} else {
				var entered = player.requestFullscreen();
				if (entered && entered.catch) {
					entered.catch(function () {});
				}
			}
		}
	});
})();
</script>
</body>
</html>
`;
}
