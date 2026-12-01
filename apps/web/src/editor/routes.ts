/** URL of the editor for one project. The editor is a single static page that reads the project from the query string. */
export function editorHref(projectId: string): string {
	return `/editor?project=${encodeURIComponent(projectId)}`;
}
