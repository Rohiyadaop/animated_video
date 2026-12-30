import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const ALLOWED_ART_STYLES = new Set([
  'Studio Ghibli',
  'Makoto Shinkai',
  'Retro 90s Anime',
  'Cyberpunk',
  'Modern Shonen',
  'Classic 80s Anime',
  'Samurai Style',
  'Magical Girl',
]);

const ALLOWED_TTS_VOICES = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
const ALLOWED_TTS_LANGUAGES = new Set(['hi-IN', 'en-US']);
const ALLOWED_CAMERA_MOTIONS = new Set(['zoom-in', 'zoom-out', 'pan-left', 'pan-right']);
const ALLOWED_SETTINGS = new Set([
  'night-city',
  'forest',
  'temple',
  'classroom',
  'sunset-rooftop',
  'ocean',
  'mountain',
  'battlefield',
  'storm',
  'sakura-park',
  'space',
]);
const ALLOWED_MOODS = new Set([
  'calm',
  'dramatic',
  'action',
  'romantic',
  'mysterious',
  'joyful',
  'epic',
  'sad',
]);
const ALLOWED_TIMES = new Set(['dawn', 'day', 'sunset', 'night']);
const ALLOWED_ACTIONS = new Set([
  'talking',
  'walking',
  'running',
  'fighting',
  'thinking',
  'surprised',
  'smiling',
  'crying',
  'power-up',
  'dramatic-reveal',
]);
const ALLOWED_HAIR_STYLES = new Set(['spiky', 'long', 'bob', 'ponytail', 'short', 'samurai']);
const ALLOWED_ACCESSORIES = new Set([
  'none',
  'sword',
  'scarf',
  'glasses',
  'headband',
  'cape',
  'wand',
]);
const ALLOWED_POSITIONS = new Set(['left', 'center', 'right']);

function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

interface CharacterInput {
  id?: unknown;
  name?: unknown;
  description?: unknown;
  artStyle?: unknown;
}

interface SanitizedCharacter {
  name: string;
  description: string;
  artStyle: string;
}

interface FirebaseConfig {
  apiKey?: string;
  projectId?: string;
}

function loadFirebaseConfig(): FirebaseConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  return JSON.parse(raw) as FirebaseConfig;
}

const firebaseConfig = loadFirebaseConfig();

let cachedAiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Server is missing GEMINI_API_KEY configuration.');
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
}

let cachedAudioAiClient: GoogleGenAI | null = null;
function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Server is missing GEMINI_API_KEY configuration.');
  }
  if (!cachedAudioAiClient) {
    cachedAudioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioAiClient;
}

async function verifyFirebaseAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 8192) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }

  if (!firebaseConfig.apiKey) {
    res.status(500).json({ error: 'Server authentication configuration is missing.' });
    return;
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
      return;
    }

    const payload = (await verifyRes.json()) as { users?: Array<{ localId?: string }> };
    if (!payload.users?.[0]?.localId) {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
      return;
    }

    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(502).json({ error: 'Unable to verify authentication right now.' });
  }
}

function getErrorStatusAndMessage(error: unknown): {
  status: number;
  code?: string;
  message: string;
} {
  if (error instanceof Error) {
    const maybeStatus = (error as { status?: unknown }).status;
    const rawMessage = error.message || 'Unexpected server error.';
    const lower = rawMessage.toLowerCase();
    const isQuota =
      maybeStatus === 429 ||
      lower.includes('resource_exhausted') ||
      lower.includes('too_many_requests') ||
      lower.includes('rate limit exceeded') ||
      rawMessage.includes('"code":429');

    if (isQuota) {
      const retryMatch = rawMessage.match(/retry in\s+([0-9a-z.\s]+?)(?:\s+or\s+|\.)/i);
      const retryText = retryMatch ? ` Retry in ${retryMatch[1].trim()}.` : '';
      const isTts = lower.includes('flash-lite-tts') || lower.includes('flash-tts');
      const isImage = lower.includes('flash-preview-image') || lower.includes('flash-image');

      if (isTts) {
        return {
          status: 429,
          code: 'QUOTA_EXCEEDED',
          message: `Gemini TTS voiceover daily limit reached (10 requests/day on Free Tier).${retryText} Select a billing-enabled API key in Settings > Secrets for higher limits, or use Browser Voice preview while watching the animated video.`,
        };
      }
      if (isImage) {
        return {
          status: 429,
          code: 'QUOTA_EXCEEDED',
          message: `AI image generation quota is 0 on the current Free Tier API key.${retryText} Select a billing-enabled API key in Settings > Secrets, or use the built-in animated characters / upload your own frames.`,
        };
      }

      return {
        status: 429,
        code: 'QUOTA_EXCEEDED',
        message: `Gemini API rate limit reached on the current Free Tier key.${retryText} Select a billing-enabled API key in Settings > Secrets to increase your quota.`,
      };
    }

    if (typeof maybeStatus === 'number' && maybeStatus >= 400 && maybeStatus < 600) {
      return { status: maybeStatus, message: rawMessage };
    }
    return { status: 500, message: rawMessage };
  }
  return { status: 500, message: 'Unexpected server error.' };
}

function sanitizeCharacters(input: unknown): SanitizedCharacter[] | null {
  if (!Array.isArray(input) || input.length > 10) {
    return null;
  }

  const sanitized: SanitizedCharacter[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      return null;
    }
    const char = item as CharacterInput;
    if (
      typeof char.name !== 'string' ||
      char.name.length > 100 ||
      typeof char.description !== 'string' ||
      char.description.length > 500 ||
      typeof char.artStyle !== 'string' ||
      !ALLOWED_ART_STYLES.has(char.artStyle)
    ) {
      return null;
    }
    sanitized.push({
      name: char.name.trim(),
      description: char.description.trim(),
      artStyle: char.artStyle,
    });
  }

  return sanitized;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.post('/api/gemini/scene-image', verifyFirebaseAuth, async (req, res) => {
    const body = req.body as { sceneDescription?: unknown; characters?: unknown };
    const sceneDescription = body?.sceneDescription;
    if (
      typeof sceneDescription !== 'string' ||
      sceneDescription.trim().length === 0 ||
      sceneDescription.length > 1000
    ) {
      res.status(400).json({ error: 'sceneDescription must be a non-empty string up to 1000 characters.' });
      return;
    }

    const characters = sanitizeCharacters(body?.characters);
    if (characters === null) {
      res.status(400).json({ error: 'characters must be an array of up to 10 valid character objects.' });
      return;
    }

    const charactersContext = characters
      .map((c) => `${c.name} (${c.description}) in ${c.artStyle} style`)
      .join(', ');
    const prompt = `Anime scene illustration: ${sceneDescription.trim()}. 
  Characters involved: ${charactersContext}. 
  The overall visual style should be consistent with anime art, high quality, vibrant colors. 
  Focus on the emotional beat of the scene.`;

    try {
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [{ text: prompt }],
        },
        config: {
          imageConfig: {
            aspectRatio: '16:9',
          },
        },
      });

      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData?.data) {
          const mimeType = part.inlineData.mimeType || 'image/png';
          res.json({ imageUrl: `data:${mimeType};base64,${part.inlineData.data}` });
          return;
        }
      }

      res.json({ imageUrl: null });
    } catch (error) {
      const { status, code, message } = getErrorStatusAndMessage(error);
      if (status === 429) {
        console.warn('Image generation quota reached (429): returning clean quota response.');
      } else {
        console.error('Image generation failed:', message);
      }
      res.status(status).json({ error: message, code });
    }
  });

  app.post('/api/gemini/suggest-characters', verifyFirebaseAuth, async (req, res) => {
    const body = req.body as { storyContent?: unknown };
    const storyContent = body?.storyContent;
    if (
      typeof storyContent !== 'string' ||
      storyContent.trim().length === 0 ||
      storyContent.length > 10000
    ) {
      res.status(400).json({ error: 'storyContent must be a non-empty string up to 10000 characters.' });
      return;
    }

    const prompt = `Given the following short story content, identify the 1-3 main characters. 
  For each character, provide:
  - name
  - brief visual description (for anime generation)
  - a recommended anime art style (from: Studio Ghibli, Makoto Shinkai, Retro 90s Anime, Cyberpunk, Modern Shonen, Classic 80s Anime, Samurai Style, Magical Girl)
  
  Return ONLY a valid JSON array of objects with the keys: name, description, artStyle.
  
  Story: ${storyContent.trim()}`;

    try {
      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
        },
      });

      const parsed = JSON.parse(response.text || '[]') as unknown;
      const characters = Array.isArray(parsed)
        ? parsed
            .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
            .slice(0, 10)
            .map((item) => ({
              name: typeof item.name === 'string' ? item.name.slice(0, 100) : '',
              description: typeof item.description === 'string' ? item.description.slice(0, 500) : '',
              artStyle:
                typeof item.artStyle === 'string' && ALLOWED_ART_STYLES.has(item.artStyle)
                  ? item.artStyle
                  : 'Modern Shonen',
            }))
        : [];

      res.json({ characters });
    } catch (error) {
      console.error('AI character suggestion failed:', error);
      const { status, message } = getErrorStatusAndMessage(error);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/dubbing-script', verifyFirebaseAuth, async (req, res) => {
    const body = req.body as {
      title?: unknown;
      storyContent?: unknown;
      characters?: unknown;
      sceneCount?: unknown;
    };

    const title = body?.title;
    const storyContent = body?.storyContent;
    if (typeof title !== 'string' || title.trim().length === 0 || title.length > 200) {
      res.status(400).json({ error: 'title must be a non-empty string up to 200 characters.' });
      return;
    }
    if (
      typeof storyContent !== 'string' ||
      storyContent.trim().length === 0 ||
      storyContent.length > 10000
    ) {
      res.status(400).json({ error: 'storyContent must be a non-empty string up to 10000 characters.' });
      return;
    }

    const characters = sanitizeCharacters(body?.characters ?? []);
    if (characters === null) {
      res.status(400).json({ error: 'characters must be an array of up to 10 valid character objects.' });
      return;
    }

    const rawSceneCount = typeof body?.sceneCount === 'number' ? Math.round(body.sceneCount) : 4;
    const sceneCount = Math.min(Math.max(rawSceneCount, 2), 6);

    const charactersSummary =
      characters.length > 0
        ? characters
            .map((c) => `- ${c.name} (${c.artStyle}): ${c.description}`)
            .join('\n')
        : 'No explicit characters listed; use a cinematic Narrator.';

    const prompt = `You are a veteran anime director and dubbing lead creating a bilingual Hindi (Devanagari script) and English animated episode.

Episode Title: ${title.trim()}
Characters:
${charactersSummary}

Story:
${storyContent.trim()}

Return:
1. characterDesigns: a visual design for each character in the story (at least 1 protagonist even if the story has no explicit character list, named "Hero"). Pick hex colors and anime accessories that match their description and artStyle!
2. Exactly ${sceneCount} sequential cinematic anime scenes adapting the full story from opening to finale.

Rules:
- For each scene, write BOTH a natural, expressive Hindi dubbing line (STRICTLY in Devanagari script, NOT Roman Hinglish) AND a matching expressive English dubbing line.
- Assign a consistent voice per speaker from ONLY: Puck, Charon, Kore, Fenrir, Zephyr.
- Keep each spoken line punchy (1 to 2 short sentences).
- Match setting, mood, timeOfDay, action, and cameraMotion precisely to what happens in the story beat!
- Put 1 to 2 characters into charactersInScene (matching names in characterDesigns) with position (left, center, right) and role (speaking or listening). Use "speaking" for the active speaker when they are on screen.`;

    try {
      const ai = getAiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              titleHindi: {
                type: 'string',
                description: 'Episode title in natural Hindi Devanagari script.',
              },
              titleEnglish: {
                type: 'string',
                description: 'Episode title in English.',
              },
              characterDesigns: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    hairColor: { type: 'string', description: '6-digit hex color like #1e293b' },
                    hairStyle: {
                      type: 'string',
                      enum: ['spiky', 'long', 'bob', 'ponytail', 'short', 'samurai'],
                    },
                    eyeColor: { type: 'string', description: '6-digit hex color like #3b82f6' },
                    outfitColor: { type: 'string', description: '6-digit hex color like #0f172a' },
                    accentColor: { type: 'string', description: '6-digit hex color like #ea580c' },
                    skinTone: { type: 'string', description: '6-digit hex color like #f5d0b5' },
                    accessory: {
                      type: 'string',
                      enum: ['none', 'sword', 'scarf', 'glasses', 'headband', 'cape', 'wand'],
                    },
                  },
                  required: [
                    'name',
                    'hairColor',
                    'hairStyle',
                    'eyeColor',
                    'outfitColor',
                    'accentColor',
                    'skinTone',
                    'accessory',
                  ],
                },
              },
              scenes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    sceneNumber: { type: 'integer' },
                    speaker: { type: 'string' },
                    voice: {
                      type: 'string',
                      enum: ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'],
                    },
                    emotion: { type: 'string' },
                    hindiLine: { type: 'string' },
                    englishLine: { type: 'string' },
                    visualPrompt: { type: 'string' },
                    cameraMotion: {
                      type: 'string',
                      enum: ['zoom-in', 'zoom-out', 'pan-left', 'pan-right'],
                    },
                    setting: {
                      type: 'string',
                      enum: [
                        'night-city',
                        'forest',
                        'temple',
                        'classroom',
                        'sunset-rooftop',
                        'ocean',
                        'mountain',
                        'battlefield',
                        'storm',
                        'sakura-park',
                        'space',
                      ],
                    },
                    mood: {
                      type: 'string',
                      enum: [
                        'calm',
                        'dramatic',
                        'action',
                        'romantic',
                        'mysterious',
                        'joyful',
                        'epic',
                        'sad',
                      ],
                    },
                    timeOfDay: {
                      type: 'string',
                      enum: ['dawn', 'day', 'sunset', 'night'],
                    },
                    action: {
                      type: 'string',
                      enum: [
                        'talking',
                        'walking',
                        'running',
                        'fighting',
                        'thinking',
                        'surprised',
                        'smiling',
                        'crying',
                        'power-up',
                        'dramatic-reveal',
                      ],
                    },
                    charactersInScene: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          name: { type: 'string' },
                          position: { type: 'string', enum: ['left', 'center', 'right'] },
                          role: { type: 'string', enum: ['speaking', 'listening'] },
                        },
                        required: ['name', 'position', 'role'],
                      },
                    },
                  },
                  required: [
                    'sceneNumber',
                    'speaker',
                    'voice',
                    'emotion',
                    'hindiLine',
                    'englishLine',
                    'visualPrompt',
                    'cameraMotion',
                    'setting',
                    'mood',
                    'timeOfDay',
                    'action',
                    'charactersInScene',
                  ],
                },
              },
            },
            required: ['titleHindi', 'titleEnglish', 'characterDesigns', 'scenes'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText) as {
        titleHindi?: unknown;
        titleEnglish?: unknown;
        characterDesigns?: unknown;
        scenes?: unknown;
      };

      const defaultPalettes = [
        { hairColor: '#1e293b', hairStyle: 'spiky', eyeColor: '#38bdf8', outfitColor: '#0f172a', accentColor: '#ea580c', skinTone: '#f3cfb3', accessory: 'scarf' },
        { hairColor: '#7c2d12', hairStyle: 'long', eyeColor: '#fbbf24', outfitColor: '#1c1917', accentColor: '#f43f5e', skinTone: '#f6d7be', accessory: 'sword' },
        { hairColor: '#312e81', hairStyle: 'ponytail', eyeColor: '#a78bfa', outfitColor: '#1e1b4b', accentColor: '#22d3ee', skinTone: '#e8c1a0', accessory: 'headband' },
        { hairColor: '#4c0519', hairStyle: 'bob', eyeColor: '#fb7185', outfitColor: '#27272a', accentColor: '#facc15', skinTone: '#f4d3b8', accessory: 'cape' },
      ];

      const rawDesigns = Array.isArray(parsed.characterDesigns) ? parsed.characterDesigns : [];
      const characterDesigns = rawDesigns
        .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
        .slice(0, 10)
        .map((d, idx) => {
          const fallback = defaultPalettes[idx % defaultPalettes.length];
          return {
            name: typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 60) : `Character ${idx + 1}`,
            hairColor: sanitizeHexColor(d.hairColor, fallback.hairColor),
            hairStyle:
              typeof d.hairStyle === 'string' && ALLOWED_HAIR_STYLES.has(d.hairStyle)
                ? d.hairStyle
                : fallback.hairStyle,
            eyeColor: sanitizeHexColor(d.eyeColor, fallback.eyeColor),
            outfitColor: sanitizeHexColor(d.outfitColor, fallback.outfitColor),
            accentColor: sanitizeHexColor(d.accentColor, fallback.accentColor),
            skinTone: sanitizeHexColor(d.skinTone, fallback.skinTone),
            accessory:
              typeof d.accessory === 'string' && ALLOWED_ACCESSORIES.has(d.accessory)
                ? d.accessory
                : fallback.accessory,
          };
        });

      // Ensure at least every story character has a design
      for (let i = 0; i < characters.length; i++) {
        const storyChar = characters[i];
        if (!storyChar.name) continue;
        const exists = characterDesigns.some(
          (d) => d.name.toLowerCase() === storyChar.name.toLowerCase()
        );
        if (!exists && characterDesigns.length < 10) {
          const fallback = defaultPalettes[characterDesigns.length % defaultPalettes.length];
          characterDesigns.push({ name: storyChar.name, ...fallback });
        }
      }
      if (characterDesigns.length === 0) {
        characterDesigns.push({ name: 'Hero', ...defaultPalettes[0] });
      }

      const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
      const motionOrder = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left'];
      const scenes = rawScenes
        .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object')
        .slice(0, 6)
        .map((s, idx) => {
          const speaker =
            typeof s.speaker === 'string' && s.speaker.trim()
              ? s.speaker.trim().slice(0, 60)
              : 'Narrator';
          const rawCast = Array.isArray(s.charactersInScene) ? s.charactersInScene : [];
          let charactersInScene = rawCast
            .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object')
            .slice(0, 2)
            .map((c, ci) => ({
              name:
                typeof c.name === 'string' && c.name.trim()
                  ? c.name.trim().slice(0, 60)
                  : characterDesigns[ci % characterDesigns.length].name,
              position:
                typeof c.position === 'string' && ALLOWED_POSITIONS.has(c.position)
                  ? c.position
                  : ci === 0
                  ? 'center'
                  : 'right',
              role: c.role === 'speaking' || c.role === 'listening' ? c.role : ci === 0 ? 'speaking' : 'listening',
            }));

          if (charactersInScene.length === 0) {
            const matched =
              characterDesigns.find((d) => d.name.toLowerCase() === speaker.toLowerCase()) ??
              characterDesigns[0];
            charactersInScene = [{ name: matched.name, position: 'center', role: 'speaking' }];
          }

          return {
            id: `dub-${idx + 1}`,
            sceneNumber: idx + 1,
            speaker,
            voice:
              typeof s.voice === 'string' && ALLOWED_TTS_VOICES.has(s.voice)
                ? s.voice
                : 'Kore',
            emotion:
              typeof s.emotion === 'string' && s.emotion.trim()
                ? s.emotion.trim().slice(0, 160)
                : 'Warm cinematic anime narrator',
            hindiLine: typeof s.hindiLine === 'string' ? s.hindiLine.trim().slice(0, 600) : '',
            englishLine: typeof s.englishLine === 'string' ? s.englishLine.trim().slice(0, 600) : '',
            visualPrompt:
              typeof s.visualPrompt === 'string' && s.visualPrompt.trim()
                ? s.visualPrompt.trim().slice(0, 800)
                : `${title.trim()} anime scene ${idx + 1}`,
            cameraMotion:
              typeof s.cameraMotion === 'string' && ALLOWED_CAMERA_MOTIONS.has(s.cameraMotion)
                ? s.cameraMotion
                : motionOrder[idx % motionOrder.length],
            setting:
              typeof s.setting === 'string' && ALLOWED_SETTINGS.has(s.setting)
                ? s.setting
                : 'sunset-rooftop',
            mood:
              typeof s.mood === 'string' && ALLOWED_MOODS.has(s.mood)
                ? s.mood
                : 'dramatic',
            timeOfDay:
              typeof s.timeOfDay === 'string' && ALLOWED_TIMES.has(s.timeOfDay)
                ? s.timeOfDay
                : 'sunset',
            action:
              typeof s.action === 'string' && ALLOWED_ACTIONS.has(s.action)
                ? s.action
                : 'talking',
            charactersInScene,
          };
        })
        .filter((s) => s.hindiLine.length > 0 || s.englishLine.length > 0);

      if (scenes.length === 0) {
        res.status(502).json({ error: 'Could not generate dubbing scenes from this story.' });
        return;
      }

      res.json({
        dubbingScript: {
          titleHindi:
            typeof parsed.titleHindi === 'string' && parsed.titleHindi.trim()
              ? parsed.titleHindi.trim().slice(0, 160)
              : title.trim(),
          titleEnglish:
            typeof parsed.titleEnglish === 'string' && parsed.titleEnglish.trim()
              ? parsed.titleEnglish.trim().slice(0, 160)
              : title.trim(),
          characterDesigns,
          scenes,
        },
      });
    } catch (error) {
      const { status, code, message } = getErrorStatusAndMessage(error);
      if (status === 429) {
        console.warn('Dubbing script rate limit reached (429): returning clean quota response.');
      } else {
        console.error('Dubbing script generation failed:', message);
      }
      res.status(status).json({ error: message, code });
    }
  });

  app.post('/api/gemini/dubbing-audio', verifyFirebaseAuth, async (req, res) => {
    const body = req.body as {
      text?: unknown;
      language?: unknown;
      voice?: unknown;
      emotion?: unknown;
    };

    const text = body?.text;
    const language = body?.language;
    const voice = typeof body?.voice === 'string' && ALLOWED_TTS_VOICES.has(body.voice) ? body.voice : 'Kore';
    const emotion =
      typeof body?.emotion === 'string' && body.emotion.trim().length > 0
        ? body.emotion.trim().slice(0, 200)
        : 'Expressive anime voice acting';

    if (typeof text !== 'string' || text.trim().length === 0 || text.length > 1000) {
      res.status(400).json({ error: 'text must be a non-empty string up to 1000 characters.' });
      return;
    }
    if (typeof language !== 'string' || !ALLOWED_TTS_LANGUAGES.has(language)) {
      res.status(400).json({ error: 'language must be either hi-IN or en-US.' });
      return;
    }

    try {
      const audioAi = getAudioAiClient();
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.trim(),
            annotations: [
              {
                type: 'speech_metadata',
                style: emotion,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language,
              voice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: `No dubbing audio returned (${interaction.status ?? 'unknown'}).` });
        return;
      }

      const wavBuffer = Buffer.from(audio.data, 'base64');
      res.setHeader('Content-Type', audio.mime_type || 'audio/wav');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(wavBuffer);
    } catch (error) {
      const { status, code, message } = getErrorStatusAndMessage(error);
      if (status === 429) {
        console.warn('Dubbing audio rate limit reached (429): returning clean quota response.');
      } else {
        console.error('Dubbing audio generation failed:', message);
      }
      res.status(status).json({ error: message, code });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${port}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
