import { auth, Character, Story } from "../lib/firebase";

export type DubbingVoice = "Puck" | "Charon" | "Kore" | "Fenrir" | "Zephyr";
export type DubbingLanguage = "hi-IN" | "en-US";
export type CameraMotion = "zoom-in" | "zoom-out" | "pan-left" | "pan-right";
export type SceneSetting =
  | "night-city"
  | "forest"
  | "temple"
  | "classroom"
  | "sunset-rooftop"
  | "ocean"
  | "mountain"
  | "battlefield"
  | "storm"
  | "sakura-park"
  | "space";
export type SceneMood =
  | "calm"
  | "dramatic"
  | "action"
  | "romantic"
  | "mysterious"
  | "joyful"
  | "epic"
  | "sad";
export type TimeOfDay = "dawn" | "day" | "sunset" | "night";
export type SceneAction =
  | "talking"
  | "walking"
  | "running"
  | "fighting"
  | "thinking"
  | "surprised"
  | "smiling"
  | "crying"
  | "power-up"
  | "dramatic-reveal";
export type HairStyle = "spiky" | "long" | "bob" | "ponytail" | "short" | "samurai";
export type CharacterAccessory =
  | "none"
  | "sword"
  | "scarf"
  | "glasses"
  | "headband"
  | "cape"
  | "wand";

export interface CharacterDesign {
  name: string;
  hairColor: string;
  hairStyle: HairStyle;
  eyeColor: string;
  outfitColor: string;
  accentColor: string;
  skinTone: string;
  accessory: CharacterAccessory;
}

export interface SceneCastMember {
  name: string;
  position: "left" | "center" | "right";
  role: "speaking" | "listening";
}

export interface DubbingSceneScript {
  id: string;
  sceneNumber: number;
  speaker: string;
  voice: DubbingVoice;
  emotion: string;
  hindiLine: string;
  englishLine: string;
  visualPrompt: string;
  cameraMotion: CameraMotion;
  setting: SceneSetting;
  mood: SceneMood;
  timeOfDay: TimeOfDay;
  action: SceneAction;
  charactersInScene: SceneCastMember[];
}

export interface DubbingScript {
  titleHindi: string;
  titleEnglish: string;
  characterDesigns: CharacterDesign[];
  scenes: DubbingSceneScript[];
}

export const SCENE_SETTINGS: Array<{ value: SceneSetting; label: string }> = [
  { value: "sunset-rooftop", label: "Sunset Rooftop" },
  { value: "night-city", label: "Night City" },
  { value: "sakura-park", label: "Sakura Park" },
  { value: "temple", label: "Torii Temple" },
  { value: "forest", label: "Sunlit Forest" },
  { value: "ocean", label: "Ocean Horizon" },
  { value: "mountain", label: "Mountain Peak" },
  { value: "battlefield", label: "Battlefield" },
  { value: "storm", label: "Rain & Storm" },
  { value: "classroom", label: "School Classroom" },
  { value: "space", label: "Starlit Space" },
];

export const SCENE_MOODS: Array<{ value: SceneMood; label: string }> = [
  { value: "dramatic", label: "Dramatic" },
  { value: "action", label: "Action" },
  { value: "epic", label: "Epic" },
  { value: "calm", label: "Calm" },
  { value: "romantic", label: "Romantic" },
  { value: "mysterious", label: "Mysterious" },
  { value: "joyful", label: "Joyful" },
  { value: "sad", label: "Emotional / Sad" },
];

export const SCENE_ACTIONS: Array<{ value: SceneAction; label: string }> = [
  { value: "talking", label: "Talking" },
  { value: "walking", label: "Walking" },
  { value: "running", label: "Running" },
  { value: "fighting", label: "Fighting" },
  { value: "power-up", label: "Power Up" },
  { value: "dramatic-reveal", label: "Dramatic Reveal" },
  { value: "surprised", label: "Surprised" },
  { value: "smiling", label: "Smiling" },
  { value: "thinking", label: "Thinking" },
  { value: "crying", label: "Crying" },
];

export const DUBBING_VOICES: Array<{ value: DubbingVoice; label: string }> = [
  { value: "Kore", label: "Kore (Clear / Expressive)" },
  { value: "Puck", label: "Puck (Energetic / Youth)" },
  { value: "Charon", label: "Charon (Deep / Narrator)" },
  { value: "Fenrir", label: "Fenrir (Bold / Heroic)" },
  { value: "Zephyr", label: "Zephyr (Soft / Warm)" },
];

export class ApiRequestError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiRequestError("Please sign in to use AI features.", 401, "UNAUTHENTICATED");
  }
  const token = await user.getIdToken();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

export async function generateSceneImage(sceneDescription: string, characters: Character[]) {
  const headers = await getAuthHeaders();
  const response = await fetch("/api/gemini/scene-image", {
    method: "POST",
    headers,
    body: JSON.stringify({ sceneDescription, characters }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiRequestError(
      data.error || `Image generation failed (${response.status})`,
      response.status,
      typeof data.code === "string" ? data.code : undefined
    );
  }

  return typeof data.imageUrl === "string" ? data.imageUrl : null;
}

export async function suggestCharacters(storyContent: string) {
  try {
    const headers = await getAuthHeaders();
    const response = await fetch("/api/gemini/suggest-characters", {
      method: "POST",
      headers,
      body: JSON.stringify({ storyContent }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ApiRequestError(
        data.error || `AI character suggestion failed (${response.status})`,
        response.status,
        typeof data.code === "string" ? data.code : undefined
      );
    }

    return Array.isArray(data.characters) ? data.characters : [];
  } catch (error) {
    console.error("AI character suggestion failed:", error);
    return [];
  }
}

export async function generateDubbingScript(story: Story, sceneCount = 4): Promise<DubbingScript> {
  const headers = await getAuthHeaders();
  const response = await fetch("/api/gemini/dubbing-script", {
    method: "POST",
    headers,
    body: JSON.stringify({
      title: story.title,
      storyContent: story.content,
      characters: story.characters,
      sceneCount,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.dubbingScript) {
    throw new ApiRequestError(
      data.error || `Dubbing script generation failed (${response.status})`,
      response.status,
      typeof data.code === "string" ? data.code : undefined
    );
  }

  return data.dubbingScript as DubbingScript;
}

export async function generateDubbingAudio(params: {
  text: string;
  language: DubbingLanguage;
  voice: DubbingVoice;
  emotion: string;
}): Promise<ArrayBuffer> {
  const headers = await getAuthHeaders();
  const response = await fetch("/api/gemini/dubbing-audio", {
    method: "POST",
    headers,
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiRequestError(
      data.error || `Dubbing audio generation failed (${response.status})`,
      response.status,
      typeof data.code === "string" ? data.code : undefined
    );
  }

  return response.arrayBuffer();
}
