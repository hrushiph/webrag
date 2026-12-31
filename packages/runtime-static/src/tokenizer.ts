export interface CompactVocab {
  tokens: string[];
  unkId: number;
  prefix: string;
  lowercase: boolean;
  stripAccents: boolean;
}

const SPECIAL_TOKENS = new Set(['[PAD]', '[UNK]', '[CLS]', '[SEP]', '[MASK]']);

function isPunctuation(cp: number): boolean {
  // ASCII punctuation ranges matching HuggingFace BertPreTokenizer
  if (
    (cp >= 33 && cp <= 47) ||
    (cp >= 58 && cp <= 64) ||
    (cp >= 91 && cp <= 96) ||
    (cp >= 123 && cp <= 126)
  ) {
    return true;
  }
  const ch = String.fromCodePoint(cp);
  return /\p{P}/u.test(ch);
}

function isWhitespace(cp: number): boolean {
  if (cp === 32 || cp === 9 || cp === 10 || cp === 13) return true;
  return /\s/u.test(String.fromCodePoint(cp));
}

function isControl(cp: number): boolean {
  if (cp === 9 || cp === 10 || cp === 13) return false;
  return cp === 0 || cp === 0xfffd || (cp < 32) || (cp >= 0x7f && cp <= 0x9f);
}

function isCjk(cp: number): boolean {
  return (
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x20000 && cp <= 0x2a6df) ||
    (cp >= 0x2a700 && cp <= 0x2b73f) ||
    (cp >= 0x2b740 && cp <= 0x2b81f) ||
    (cp >= 0x2b820 && cp <= 0x2ceaf) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x2f800 && cp <= 0x2fa1f)
  );
}

/**
 * Pure TypeScript BertNormalizer + BertPreTokenizer + WordPiece tokenizer.
 * Matches Hugging Face `tokenizer.json` for BGE / BERT / Model2Vec Potion models.
 */
export class WordPieceTokenizer {
  public readonly tokens: string[];
  public readonly vocab: Map<string, number>;
  public readonly unkId: number;
  public readonly prefix: string;
  public readonly lowercase: boolean;
  public readonly stripAccents: boolean;
  public readonly maxInputCharsPerWord = 100;

  constructor(config: CompactVocab) {
    this.tokens = config.tokens;
    this.unkId = config.unkId;
    this.prefix = config.prefix || '##';
    this.lowercase = config.lowercase;
    this.stripAccents = config.stripAccents;
    this.vocab = new Map<string, number>();
    for (let i = 0; i < config.tokens.length; i++) {
      this.vocab.set(config.tokens[i], i);
    }
  }

  /** Build a CompactVocab directly from a Hugging Face `tokenizer.json` object. */
  static fromHuggingFaceJson(json: Record<string, unknown>): WordPieceTokenizer {
    const model = json.model as {
      vocab: Record<string, number>;
      unk_token?: string;
      continuing_subword_prefix?: string;
    };
    const normalizer = (json.normalizer ?? {}) as {
      lowercase?: boolean;
      strip_accents?: boolean | null;
    };
    const entries = Object.entries(model.vocab);
    let maxId = -1;
    for (const [, id] of entries) if (id > maxId) maxId = id;
    const tokens = new Array<string>(maxId + 1).fill('[UNK]');
    for (const [tok, id] of entries) tokens[id] = tok;

    const lowercase = normalizer.lowercase !== false;
    const stripAccents = normalizer.strip_accents ?? lowercase;
    const unkToken = model.unk_token ?? '[UNK]';
    const unkId = model.vocab[unkToken] ?? 1;

    return new WordPieceTokenizer({
      tokens,
      unkId,
      prefix: model.continuing_subword_prefix ?? '##',
      lowercase,
      stripAccents
    });
  }

  toCompact(): CompactVocab {
    return {
      tokens: this.tokens,
      unkId: this.unkId,
      prefix: this.prefix,
      lowercase: this.lowercase,
      stripAccents: this.stripAccents
    };
  }

  /** BertNormalizer + BertPreTokenizer -> pre-tokenized word chunks. */
  preTokenize(text: string): string[] {
    let normalized = text;
    if (this.lowercase) normalized = normalized.toLowerCase();
    if (this.stripAccents) {
      normalized = normalized.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    const words: string[] = [];
    let current = '';
    for (const ch of normalized) {
      const cp = ch.codePointAt(0)!;
      if (isControl(cp)) continue;
      if (isWhitespace(cp)) {
        if (current) {
          words.push(current);
          current = '';
        }
      } else if (isPunctuation(cp) || isCjk(cp)) {
        if (current) {
          words.push(current);
          current = '';
        }
        words.push(ch);
      } else {
        current += ch;
      }
    }
    if (current) words.push(current);
    return words;
  }

  /** Encode text to content token IDs (skips [CLS]/[SEP]/[PAD]/[MASK]/[UNK] for Model2Vec pooling). */
  encodeIds(text: string, options: { skipUnknown?: boolean } = {}): number[] {
    const skipUnknown = options.skipUnknown ?? true;
    const words = this.preTokenize(text);
    const ids: number[] = [];

    for (const word of words) {
      if (word.length > this.maxInputCharsPerWord) {
        if (!skipUnknown) ids.push(this.unkId);
        continue;
      }
      // Fast path for exact full-word match
      const direct = this.vocab.get(word);
      if (direct !== undefined) {
        const tok = this.tokens[direct];
        if (!SPECIAL_TOKENS.has(tok) && (!skipUnknown || direct !== this.unkId)) {
          ids.push(direct);
        }
        continue;
      }

      // Greedy longest-match WordPiece
      const subIds: number[] = [];
      let isBad = false;
      let start = 0;
      while (start < word.length) {
        let end = word.length;
        let foundId: number | undefined;
        while (start < end) {
          const piece = start > 0 ? this.prefix + word.slice(start, end) : word.slice(start, end);
          const id = this.vocab.get(piece);
          if (id !== undefined) {
            foundId = id;
            break;
          }
          end--;
        }
        if (foundId === undefined) {
          isBad = true;
          break;
        }
        subIds.push(foundId);
        start = end;
      }
      if (isBad) {
        if (!skipUnknown) ids.push(this.unkId);
      } else {
        for (const sid of subIds) {
          if (!SPECIAL_TOKENS.has(this.tokens[sid]) && (!skipUnknown || sid !== this.unkId)) {
            ids.push(sid);
          }
        }
      }
    }

    return ids;
  }
}
