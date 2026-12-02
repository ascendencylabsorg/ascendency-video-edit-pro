/** URL of the editor for one project. The editor is a single static page that reads the project from the query string. */
export function editorHref(projectId: string): string {
	return `/editor?project=${encodeURIComponent(projectId)}`;
}

/**
 * The project id that asks the editor to create the first project itself ("Show me how" on the welcome). The welcome
 * goes to the editor at once, and the editor makes the project once its engine has loaded, so nobody waits on a page
 * where nothing happens.
 */
export const FIRST_PROJECT_ID = "new-first-video";
export const FIRST_PROJECT_NAME = "My first video";
