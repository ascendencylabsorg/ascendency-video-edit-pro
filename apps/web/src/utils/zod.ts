import { z } from "zod";

// The editor's Content Security Policy forbids eval. Left alone, zod probes for it once with Function("") (it catches
// the refusal, but the browser still reports a policy violation). Jitless mode never probes and validates the same way.
z.config({ jitless: true });

export { z };
