/** Bundled source files and their unmodified generation sidecars live under public/library. */
export interface LibraryItem {
	id: string;
	kind: "sfx" | "music";
	/** Actual MP3 container duration measured with ffprobe, in seconds. */
	duration: number;
	file: string;
	licence: string;
	/** Pins imported bytes to this manifest version. */
	sha256: string;
}

export const MEDIA_LIBRARY: readonly LibraryItem[] = [
	{
		"id": "air-swell",
		"kind": "sfx",
		"duration": 1.227755,
		"file": "/library/sfx/air-swell.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "b5a0754a10b05f8712fcf5145f25fc160b1cd4661b2876f83fcce7a4fbbbc476"
	},
	{
		"id": "bass-drop",
		"kind": "sfx",
		"duration": 1.227755,
		"file": "/library/sfx/bass-drop.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "1b3958059f79ee423e64b2cdfcc8ef036616298d06f1b5138a39d0f68fd12236"
	},
	{
		"id": "camera-shutter",
		"kind": "sfx",
		"duration": 0.522449,
		"file": "/library/sfx/camera-shutter.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "6f4b71afed91f00e7e3966a6b7c9ad88f953f0eb2f264f7f24f521d666977249"
	},
	{
		"id": "click-cut",
		"kind": "sfx",
		"duration": 0.522449,
		"file": "/library/sfx/click-cut.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "2b2db9f8ba7ac644a37b08e40e02a9fde00f34fc698d2f6a4b5d015f0746b6b2"
	},
	{
		"id": "counter-tick",
		"kind": "sfx",
		"duration": 1.227755,
		"file": "/library/sfx/counter-tick.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "f81783c9d5fa13ebccafe984610cea1219051b4ecdef319fc4b96456dcb3eb45"
	},
	{
		"id": "glass-shatter",
		"kind": "sfx",
		"duration": 1.515102,
		"file": "/library/sfx/glass-shatter.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "0341d55e3fc830082d996ce6cbaa064c8777344ca0146b7d509818116e136b0e"
	},
	{
		"id": "glitch-stutter",
		"kind": "sfx",
		"duration": 0.835918,
		"file": "/library/sfx/glitch-stutter.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "5d1f1000dfbfe1827eb3dd5b952c703f533aba6cf0ffbbaaee43cdde0935025b"
	},
	{
		"id": "heartbeat-slow",
		"kind": "sfx",
		"duration": 1.802449,
		"file": "/library/sfx/heartbeat-slow.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "84cea0909cd09c547cdab2835a8f2057b4b56726e7e7428853dff83ab53b07cc"
	},
	{
		"id": "impact-hit",
		"kind": "sfx",
		"duration": 1.515102,
		"file": "/library/sfx/impact-hit.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "b38e56c2f9d405b780da9c5a7773c6611d956fc1c7141f8603ae76e4bdfde037"
	},
	{
		"id": "notify-ding",
		"kind": "sfx",
		"duration": 0.626939,
		"file": "/library/sfx/notify-ding.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "45961e28f525025ebde0bdc6295d3edf01584b0d6a427b961707a0cc10dfc0c1"
	},
	{
		"id": "paper-swipe",
		"kind": "sfx",
		"duration": 0.626939,
		"file": "/library/sfx/paper-swipe.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "53d3040c1d4d04ae47f8c95e95f31ec3d014cbf816edaca195718dfd4a592525"
	},
	{
		"id": "pop-text",
		"kind": "sfx",
		"duration": 0.522449,
		"file": "/library/sfx/pop-text.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "cd315a000e7a652e90042997ba44f5d05394f78b5610afec435dffb83a0d56dc"
	},
	{
		"id": "riser-2s",
		"kind": "sfx",
		"duration": 2.037551,
		"file": "/library/sfx/riser-2s.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "ec272fd18583dfe35e0b72faec1b47ff16ab1bd0288ac5fddc7f8d98b0504210"
	},
	{
		"id": "spin-whoosh-3d",
		"kind": "sfx",
		"duration": 1.044898,
		"file": "/library/sfx/spin-whoosh-3d.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "d7761e57139804e11787f18e8e28b1d13e899f04d12079963cf348bb11451d75"
	},
	{
		"id": "swoosh-card-in",
		"kind": "sfx",
		"duration": 0.626939,
		"file": "/library/sfx/swoosh-card-in.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "e220e5149c39a06f2db2bc2eb164769853adcfedce4d58381cfd5e3a8aadcf3a"
	},
	{
		"id": "typing-comment",
		"kind": "sfx",
		"duration": 1.044898,
		"file": "/library/sfx/typing-comment.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "721b270e641c31ca4e9338d56dcad19dccbc8af4caa1bad1fb563a8ff73ad43f"
	},
	{
		"id": "whoosh-transition",
		"kind": "sfx",
		"duration": 0.835918,
		"file": "/library/sfx/whoosh-transition.mp3",
		"licence": "Unknown — supplied sidecar records ElevenLabs generation, not redistribution rights",
		"sha256": "feac2274a511c0dfc927de5b085b0bf5796d73414b9522512a6bf3fa042226dc"
	}
];

export function findLibraryItem({ id }: { id: string }): LibraryItem | undefined {
	return MEDIA_LIBRARY.find((item) => item.id === id);
}

/** Return detached records so a tool consumer cannot mutate the manifest. */
export function listLibrary(): LibraryItem[] {
	return MEDIA_LIBRARY.map((item) => ({ ...item }));
}
