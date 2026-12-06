import { formatChapterTime } from "@/timeline/bookmarks/chapters";
import { BOOKMARKS_CSV_HEADER } from "@/timeline/bookmarks/csv";

const TICKS_PER_SECOND = 120_000;

/** Project text that ends up on the page, escaped for both markup and attributes. */
function escapeHtml({ value }: { value: string }): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function noteItemHtml({
	time,
	note,
	color,
}: {
	time: number;
	note?: string;
	color?: string;
}): string {
	const stamp = formatChapterTime({ seconds: time / TICKS_PER_SECOND });
	const colorAttribute = color
		? ` data-color="${escapeHtml({ value: color })}"`
		: "";
	return `\t\t\t\t\t<li><button type="button" class="note" data-time="${time}"${colorAttribute}><span class="stamp">${stamp}</span><span class="note-text">${escapeHtml({ value: note ?? "" })}</span></button></li>`;
}

/**
 * A watch-only review page for one export: one self-contained HTML file that
 * travels beside the video, with the director's comments as a starting list.
 * Nothing is loaded from anywhere else, so it opens offline and on a phone.
 */
export function reviewPageHtml({
	title,
	videoFileName,
	notes,
}: {
	title: string;
	videoFileName: string;
	notes: readonly { time: number; note?: string; color?: string }[];
}): string {
	const safeTitle = escapeHtml({ value: title });
	const safeVideoFileName = escapeHtml({ value: videoFileName });
	const sortedNotes = [...notes].sort((a, b) => a.time - b.time);
	const noteItems = sortedNotes.map(noteItemHtml).join("\n");
	const emptyHidden = sortedNotes.length > 0 ? " hidden" : "";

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
	.notes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
	.note { width: 100%; display: flex; gap: 12px; align-items: baseline; text-align: left; background: #1e1e1e; color: inherit; border: 1px solid #2e2e2e; border-radius: 8px; padding: 10px 12px; font: inherit; cursor: pointer; }
	.note:hover, .note:focus-visible { border-color: #4d4d4d; background: #262626; }
	.stamp { flex: none; font-variant-numeric: tabular-nums; color: #8ab4f8; }
	.note-text { white-space: pre-wrap; overflow-wrap: anywhere; }
	.empty { color: #a3a3a3; margin: 0 0 12px; }
	.composer { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; }
	label { font-size: 0.875rem; color: #a3a3a3; }
	textarea { width: 100%; min-height: 72px; resize: vertical; background: #1e1e1e; color: inherit; border: 1px solid #2e2e2e; border-radius: 8px; padding: 10px 12px; font: inherit; }
	textarea:focus-visible { outline: 2px solid #8ab4f8; outline-offset: 1px; }
	button.action { align-self: flex-start; background: #f2f2f2; color: #121212; border: 0; border-radius: 8px; padding: 10px 16px; font: inherit; font-weight: 600; cursor: pointer; }
	button.action.secondary { background: #2e2e2e; color: #f2f2f2; }
	@media (max-width: 480px) { body { padding: 16px 12px 40px; } }
</style>
</head>
<body>
<main>
	<h1>${safeTitle}</h1>
	<p class="hint">Watch-only review. Put this page in the same folder as ${safeVideoFileName}.</p>
	<video id="player" controls preload="metadata" src="${safeVideoFileName}"></video>
	<h2>Comments</h2>
	<p id="empty" class="empty"${emptyHidden}>No comments yet. Play the video, then add one.</p>
	<ol id="notes" class="notes">
${noteItems}
	</ol>
	<div class="composer">
		<label for="comment">New comment</label>
		<textarea id="comment" placeholder="What needs changing here?"></textarea>
		<button type="button" id="add" class="action">Add comment at this time</button>
	</div>
	<div class="composer">
		<button type="button" id="download" class="action secondary">Download comments</button>
	</div>
</main>
<script>
(function () {
	var TICKS_PER_SECOND = 120000;
	var HEADER = "${BOOKMARKS_CSV_HEADER}";
	var player = document.getElementById("player");
	var list = document.getElementById("notes");
	var box = document.getElementById("comment");
	var empty = document.getElementById("empty");

	function pad(value) {
		return value < 10 ? "0" + value : String(value);
	}

	function timecode(ticks) {
		var whole = Math.max(0, Math.floor(ticks / TICKS_PER_SECOND));
		var hours = Math.floor(whole / 3600);
		var minutes = Math.floor((whole % 3600) / 60);
		var seconds = whole % 60;
		if (hours > 0) {
			return hours + ":" + pad(minutes) + ":" + pad(seconds);
		}
		return pad(minutes) + ":" + pad(seconds);
	}

	function escapedField(value) {
		if (/[",\\n\\r]/.test(value)) {
			return '"' + value.replace(/"/g, '""') + '"';
		}
		return value;
	}

	function seek(ticks) {
		player.currentTime = ticks / TICKS_PER_SECOND;
		player.focus();
	}

	function rowOf(item) {
		var button = item.querySelector("button.note");
		if (!button) {
			return "";
		}
		var ticks = Number(button.getAttribute("data-time"));
		var color = button.getAttribute("data-color") || "";
		var body = button.querySelector(".note-text");
		var text = body ? body.textContent || "" : "";
		return [
			(ticks / TICKS_PER_SECOND).toFixed(3),
			timecode(ticks),
			escapedField(text),
			escapedField(color)
		].join(",");
	}

	list.addEventListener("click", function (event) {
		var target = event.target;
		var button = target && target.closest ? target.closest("button.note") : null;
		if (!button) {
			return;
		}
		seek(Number(button.getAttribute("data-time")));
	});

	document.getElementById("add").addEventListener("click", function () {
		var text = box.value.trim();
		if (text === "") {
			box.focus();
			return;
		}

		var ticks = Math.round((player.currentTime || 0) * TICKS_PER_SECOND);
		var item = document.createElement("li");
		var button = document.createElement("button");
		button.type = "button";
		button.className = "note";
		button.setAttribute("data-time", String(ticks));
		var stamp = document.createElement("span");
		stamp.className = "stamp";
		stamp.textContent = timecode(ticks);
		var body = document.createElement("span");
		body.className = "note-text";
		body.textContent = text;
		button.appendChild(stamp);
		button.appendChild(body);
		item.appendChild(button);

		var placed = false;
		var items = list.children;
		for (var index = 0; index < items.length; index += 1) {
			var next = items[index].querySelector("button.note");
			if (next && Number(next.getAttribute("data-time")) > ticks) {
				list.insertBefore(item, items[index]);
				placed = true;
				break;
			}
		}
		if (!placed) {
			list.appendChild(item);
		}

		box.value = "";
		if (empty) {
			empty.hidden = true;
		}
	});

	document.getElementById("download").addEventListener("click", function () {
		var rows = [HEADER];
		var items = list.children;
		for (var index = 0; index < items.length; index += 1) {
			var row = rowOf(items[index]);
			if (row !== "") {
				rows.push(row);
			}
		}

		var blob = new Blob([rows.join("\\n") + "\\n"], { type: "text/csv" });
		var url = URL.createObjectURL(blob);
		var link = document.createElement("a");
		link.href = url;
		link.download = "comments.csv";
		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);
		setTimeout(function () {
			URL.revokeObjectURL(url);
		}, 0);
	});
})();
</script>
</body>
</html>
`;
}
