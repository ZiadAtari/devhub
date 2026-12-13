/* Generates schema/devhub-pack.schema.json (JSON Schema for Style Pack JSON) from the same option
   lists the validator uses, so editors can autocomplete and flag errors while authoring a pack.
   Usage: node scripts/pack-schema.mjs [--check] */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_TOKENS,
  APPEARANCE_OPTIONS,
  CHROME_OPTIONS,
  DYNAMIC_OPTIONS,
  MATERIAL_OPTIONS,
  TEXTURE_OPTIONS,
  TYPOGRAPHY_OPTIONS,
} from '../src/core/theme-schema.js';
import {
  ANIMATIONS,
  BACKGROUND_ZONES,
  BLENDS,
  COMPONENT_PARTS,
  COMPONENT_STATES,
  KIT_IDS,
  TEXTURE_PATTERNS,
} from '../src/core/pack-v3.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SCHEMA_PATH = resolve(ROOT, 'schema/devhub-pack.schema.json');

const enumOf = list => ({ enum: [...list] });
const color = {
  type: 'string',
  description:
    'Hex (#rgb/#rrggbb/#rrggbbaa), {paletteName}, var(--token), or mix(a, b, 40%) / alpha(a, .2) / lighten(a, 20%) / darken(a, 20%)',
};
const hexOrRef = { type: 'string', description: 'Hex colour or a palette expression that resolves to one' };
const num = (min, max, description) => ({
  type: 'number',
  minimum: min,
  maximum: max,
  ...(description ? { description } : {}),
});
const shadowList = {
  oneOf: [{ const: 'none' }, { type: 'string' }, { type: 'array', items: { type: 'string' }, maxItems: 6 }],
  description: '"[inset] x y [blur [spread]] <colour>" or a list of them',
};
const gradient = {
  oneOf: [
    { type: 'string', pattern: '^(linear|radial|conic)\\(', description: 'e.g. linear(135deg, {teal}, {coral} 60%)' },
    {
      type: 'object',
      required: ['type', 'stops'],
      properties: {
        type: enumOf(['linear', 'radial', 'conic']),
        angle: { type: 'number' },
        at: { type: 'string' },
        shape: enumOf(['circle', 'ellipse']),
        repeating: { type: 'boolean' },
        stops: {
          type: 'array',
          minItems: 2,
          maxItems: 10,
          items: {
            oneOf: [
              color,
              { type: 'array' },
              {
                type: 'object',
                required: ['color'],
                properties: { color, pos: { oneOf: [{ type: 'number' }, { type: 'string' }] } },
                additionalProperties: false,
              },
            ],
          },
        },
      },
      additionalProperties: false,
    },
  ],
};
const layer = {
  oneOf: [
    color,
    {
      type: 'object',
      properties: {
        color,
        gradient,
        image: { type: 'string', description: 'Name of an entry in "assets"' },
        pattern: enumOf(TEXTURE_PATTERNS.filter(p => p !== 'none')),
        pitch: num(3, 64),
        patternColor: color,
        opacity: num(0, 1),
        size: { oneOf: [enumOf(['cover', 'contain', 'auto']), { type: 'number' }] },
        position: { type: 'string' },
        repeat: enumOf(['repeat', 'no-repeat', 'repeat-x', 'repeat-y', 'space', 'round']),
        blend: enumOf(BLENDS),
        attachment: enumOf(['scroll', 'fixed', 'local']),
      },
      additionalProperties: false,
    },
  ],
};
const paint = { oneOf: [layer, { type: 'array', items: layer, maxItems: 4 }] };
const border = { type: 'string', description: '"<width>px <solid|dashed|dotted|double|none> <colour>" or "none"' };
const animationRef = {
  oneOf: [
    enumOf(ANIMATIONS),
    {
      type: 'object',
      required: ['name'],
      properties: {
        name: enumOf(ANIMATIONS),
        duration: num(100, 20000, 'ms'),
        delay: num(0, 10000, 'ms'),
        iterations: { oneOf: [{ const: 'infinite' }, { type: 'integer', minimum: 1, maximum: 50 }] },
      },
    },
  ],
};
const props = {
  type: 'object',
  properties: {
    background: paint,
    color,
    border,
    borderTop: border,
    borderRight: border,
    borderBottom: border,
    borderLeft: border,
    radius: { oneOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' }, maxItems: 4 }] },
    shadow: shadowList,
    textShadow: shadowList,
    font: enumOf(['sans', 'mono', 'display']),
    weight: num(100, 900),
    size: num(8, 64, 'px'),
    case: enumOf(['upper', 'lower', 'capitalize', 'none']),
    tracking: num(-0.1, 0.4, 'em'),
    italic: { type: 'boolean' },
    underline: { type: 'boolean' },
    padding: { oneOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' }, maxItems: 4 }] },
    height: num(12, 160, 'px'),
    opacity: num(0, 1),
    blur: num(0, 40, 'backdrop blur in px'),
    lift: num(-12, 12, 'px, positive moves up'),
    effect: enumOf(['glow', 'bloom', 'none']),
    animation: animationRef,
  },
  additionalProperties: false,
};
const partKeys = Object.keys(COMPONENT_PARTS);
const parts = { oneOf: [enumOf(partKeys), { type: 'string', pattern: '^tool:[a-z][a-z0-9-]{0,31}$' }] };
const partNamePattern = `^(${partKeys.map(p => p.replace('.', '\\.')).join('|')}|tool:[a-z][a-z0-9-]{0,31})$`;
const targetList = { oneOf: [parts, { type: 'array', items: parts }] };
const zones = enumOf(Object.keys(BACKGROUND_ZONES));
const zoneList = { oneOf: [zones, { type: 'array', items: zones }] };
const tokens = {
  type: 'object',
  propertyNames: enumOf(ALLOWED_TOKENS),
  additionalProperties: { type: 'string' },
};
const enumBlock = (options, extra = {}) => ({
  type: 'object',
  properties: { ...Object.fromEntries(Object.entries(options).map(([k, v]) => [k, enumOf(v)])), ...extra },
  additionalProperties: false,
});

const defs = {
  palette: { type: 'object', propertyNames: { pattern: '^[a-z][a-z0-9-]{0,31}$' }, additionalProperties: color },
  materials: enumBlock(MATERIAL_OPTIONS, {
    radius: {
      oneOf: [
        enumOf(['sharp', 'rounded', 'soft']),
        { type: 'object', properties: { sm: num(0, 16), md: num(0, 20), lg: num(0, 24) } },
      ],
    },
    depth: num(0, 1),
  }),
  textures: {
    type: 'array',
    maxItems: 5,
    items: {
      type: 'object',
      required: ['zone', 'pattern'],
      properties: {
        zone: enumOf(TEXTURE_OPTIONS.zone),
        pattern: enumOf(TEXTURE_OPTIONS.pattern),
        pitch: num(3, 48),
        opacity: num(0, 0.45),
        height: num(4, 32),
        color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
      },
    },
  },
  typography: enumBlock(TYPOGRAPHY_OPTIONS, {
    sans: { type: 'string' },
    mono: { type: 'string' },
    display: { type: 'string' },
    baseSize: num(12, 17),
    codeSize: num(11, 16),
    labelTracking: num(0, 0.2),
  }),
  chrome: enumBlock(CHROME_OPTIONS, {
    sidebarWidth: num(180, 320),
    density: enumOf(APPEARANCE_OPTIONS.density),
    showToolDescriptions: { type: 'boolean' },
    compactHomeHeader: { type: 'boolean' },
    brandLogo: { type: 'string', maxLength: 6 },
  }),
  dynamic: {
    type: 'object',
    properties: {
      focusDimming: enumOf(DYNAMIC_OPTIONS.focusDimming),
      kitAccents: {
        oneOf: [
          { type: 'boolean' },
          { type: 'object', properties: Object.fromEntries(KIT_IDS.map(k => [k, color])), additionalProperties: false },
        ],
      },
    },
    additionalProperties: false,
  },
  components: {
    type: 'object',
    description: `Keys are "part", "part:state", or "tool:<id>[:state]". Parts: ${partKeys.join(', ')}. States: ${COMPONENT_STATES.join(', ')}.`,
    propertyNames: {
      pattern: `^(${partKeys.map(p => p.replace('.', '\\.')).join('|')}|tool:[a-z][a-z0-9-]{0,31})(:(${COMPONENT_STATES.join('|')}))?$`,
    },
    additionalProperties: {
      ...props,
      properties: { ...props.properties, ...Object.fromEntries(COMPONENT_STATES.map(st => [st, props])) },
    },
  },
  backgrounds: { type: 'object', propertyNames: zones, additionalProperties: paint },
  effects: {
    type: 'object',
    properties: {
      glow: {
        type: 'object',
        properties: { color, radius: num(0, 48), strength: num(0, 1), targets: targetList },
      },
      bloom: {
        type: 'object',
        properties: { color, radius: num(0, 48), strength: num(0, 1), targets: targetList },
      },
      grain: {
        type: 'object',
        properties: {
          opacity: num(0, 0.4),
          size: num(64, 512),
          frequency: num(0.2, 2),
          blend: enumOf(BLENDS),
          zones: zoneList,
        },
      },
      vignette: { type: 'object', properties: { opacity: num(0, 0.9), color, zones: zoneList } },
      backdrop: {
        type: 'object',
        properties: { blur: num(0, 40), saturate: num(0.5, 2), targets: targetList },
      },
      glass: {
        type: 'object',
        description:
          'Liquid glass: refraction through a generated displacement map (Chromium), frosted glass elsewhere, solid under reduced transparency.',
        properties: {
          targets: targetList,
          refraction: num(0, 120, 'displacement strength in px'),
          aberration: num(0, 24, 'chromatic aberration spread in px'),
          bevel: num(2, 64, 'rim band that bends light, in px'),
          frost: num(0, 12, 'blur after refraction, in px'),
          saturate: num(0.5, 3),
          brightness: num(0.5, 1.5),
          specular: num(0, 1, 'rim highlight strength'),
          fallbackBlur: num(0, 40, 'blur in px where refraction is not supported'),
          opaque: color,
          scrim: color,
          refract: {
            oneOf: [enumOf(['overlays', 'all']), { type: 'array', items: parts }],
            description:
              'Which glass targets use SVG displacement refraction (defaults to overlays: modal, menu, toast)',
          },
          parts: {
            type: 'object',
            description: 'Per-part overrides of refraction, aberration, bevel, frost and specular.',
            propertyNames: { pattern: partNamePattern },
            additionalProperties: {
              type: 'object',
              properties: {
                refraction: num(0, 120),
                aberration: num(0, 24),
                bevel: num(2, 64),
                frost: num(0, 12),
                specular: num(0, 1),
              },
              additionalProperties: false,
            },
          },
        },
      },
    },
    additionalProperties: false,
  },
  motion: {
    type: 'object',
    properties: {
      duration: num(0, 800, 'ms for hover/press transitions'),
      easing: {
        oneOf: [
          enumOf(['linear', 'ease', 'ease-out', 'ease-in-out', 'spring', 'snap']),
          { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
        ],
      },
      hoverLift: num(0, 8),
      pressDepth: num(0, 6),
      animations: {
        oneOf: [
          {
            type: 'array',
            maxItems: 12,
            items: {
              type: 'object',
              required: ['target', 'name'],
              properties: { target: parts, ...animationRef.oneOf[1].properties },
            },
          },
          {
            type: 'object',
            description: 'Map of part to animation',
            propertyNames: { pattern: partNamePattern },
            additionalProperties: animationRef,
          },
        ],
      },
    },
    additionalProperties: false,
  },
  brand: {
    type: 'object',
    properties: {
      name: { type: 'string', maxLength: 24 },
      logo: { type: 'string', description: '1–6 characters, or "asset:<name>" for an image from "assets"' },
      hideName: { type: 'boolean' },
    },
    additionalProperties: false,
  },
};

const layerRefs = Object.fromEntries(
  [
    'materials',
    'textures',
    'typography',
    'chrome',
    'dynamic',
    'components',
    'backgrounds',
    'effects',
    'motion',
    'brand',
  ].map(k => [k, { $ref: `#/$defs/${k}` }]),
);
const scheme = {
  type: 'object',
  properties: {
    palette: { $ref: '#/$defs/palette' },
    accent: hexOrRef,
    seed: {
      type: 'object',
      properties: {
        ...Object.fromEntries(['canvas', 'rail', 'panel', 'ink', 'accent', 'accent2'].map(k => [k, hexOrRef])),
        accents: { type: 'array', items: hexOrRef, maxItems: 4 },
      },
      additionalProperties: false,
    },
    tokens,
    overrides: tokens,
    ...layerRefs,
    customCss: { type: 'string', maxLength: 16384 },
  },
  additionalProperties: false,
};

export function buildSchema() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://raw.githubusercontent.com/ZiadAtari/devhub/main/schema/devhub-pack.schema.json',
    title: 'DevHub Style Pack',
    description: 'Theme pack for DevHub (Customize > Appearance > Import pack). Generated by scripts/pack-schema.mjs.',
    type: 'object',
    required: ['schemaVersion', 'id', 'name'],
    properties: {
      $schema: { type: 'string' },
      schemaVersion: enumOf([1, 2, 3]),
      id: { type: 'string', pattern: '^[a-z0-9-]+$' },
      name: { type: 'string', minLength: 1 },
      colorScheme: enumOf(['dark', 'light', 'dual']),
      pairWith: { type: 'string', pattern: '^[a-z0-9-]+$' },
      extends: { type: 'string', pattern: '^[a-z0-9-]+$' },
      meta: {
        type: 'object',
        properties: {
          author: { type: 'string', maxLength: 64 },
          version: { type: 'string', maxLength: 24 },
          description: { type: 'string', maxLength: 240 },
          tags: { type: 'array', items: { type: 'string', maxLength: 24 }, maxItems: 8 },
        },
      },
      tokens,
      schemes: { type: 'object', properties: { dark: scheme, light: scheme }, additionalProperties: false },
      palette: { $ref: '#/$defs/palette' },
      assets: {
        type: 'object',
        maxProperties: 12,
        propertyNames: { pattern: '^[a-z][a-z0-9-]{0,31}$' },
        additionalProperties: { type: 'string', pattern: '^data:image/(png|jpeg|webp|avif|gif|svg\\+xml)[;,]' },
      },
      appearance: {
        type: 'object',
        properties: {
          ...Object.fromEntries(Object.entries(APPEARANCE_OPTIONS).map(([k, v]) => [k, enumOf(v)])),
          accent: { oneOf: [{ type: 'string' }, { type: 'object', properties: { dark: hexOrRef, light: hexOrRef } }] },
        },
        additionalProperties: false,
      },
      workspace: {
        type: 'object',
        properties: {
          shell: enumOf(APPEARANCE_OPTIONS.shell),
          sidebar: enumOf(APPEARANCE_OPTIONS.sidebar),
          homeSlots: {
            type: 'object',
            additionalProperties: {
              type: 'object',
              properties: {
                span: enumOf(['auto', 'full', 'wide', 'half', 'mid', 'third', 'narrow']),
                hidden: { type: 'boolean' },
              },
            },
          },
        },
      },
      fonts: {
        type: 'array',
        maxItems: 3,
        items: {
          type: 'object',
          required: ['role', 'family', 'dataUri'],
          properties: {
            role: enumOf(['sans', 'mono', 'display']),
            family: { type: 'string', pattern: '^[a-zA-Z0-9 _-]{1,48}$' },
            dataUri: { type: 'string', pattern: '^data:font/woff2;base64,' },
            weight: { oneOf: [{ type: 'number' }, { type: 'string', pattern: '^\\d{1,4}(\\s+\\d{1,4})?$' }] },
            style: enumOf(['normal', 'italic']),
          },
        },
      },
      ...layerRefs,
      customCss: { type: 'string', maxLength: 16384 },
    },
    additionalProperties: false,
    $defs: defs,
  };
}

export function schemaText() {
  return JSON.stringify(buildSchema(), null, 2) + '\n';
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const text = schemaText();
  if (process.argv.includes('--check')) {
    let cur = '';
    try {
      cur = readFileSync(SCHEMA_PATH, 'utf8');
    } catch (e) {}
    if (cur !== text) {
      console.error('schema/devhub-pack.schema.json is out of date. Run: npm run pack-schema');
      process.exit(1);
    }
    console.log('Pack schema is up to date.');
  } else {
    mkdirSync(dirname(SCHEMA_PATH), { recursive: true });
    writeFileSync(SCHEMA_PATH, text);
    console.log('Wrote ' + SCHEMA_PATH);
  }
}
