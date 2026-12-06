import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { requireAuthenticatedUser } from '@/lib/api/require-user';
import { AI_MODEL } from '@/lib/utils/constants';
import { AI_REFUSAL_ERROR, isRefusal } from '@/lib/utils/claude-blocks';

/**
 * AI-Powered Category and Season Suggestion API
 *
 * Why: Reduces manual categorization work for users by analyzing recipe
 * title and ingredients against seasonal reference data and existing categories.
 *
 * How: Uses Claude AI to suggest the most appropriate category and season
 * based on Italian culinary traditions and ingredient seasonality.
 */

// Italian-specific ingredients categorized by traditional growing season.
const ITALIAN_SEASONAL_INGREDIENTS = {
  primavera: ['asparagi', 'carciofi', 'fave', 'piselli', 'fragole', 'agretti', 'rucola', 'ravanelli', 'cipollotti', 'lattuga'],
  estate: ['pomodori', 'melanzane', 'zucchine', 'peperoni', 'basilico', 'cetrioli', 'pesche', 'albicocche', 'melone', 'anguria', 'fagiolini'],
  autunno: ['zucca', 'funghi', 'castagne', 'radicchio', 'cavolo', 'broccoli', 'uva', 'pere', 'mele', 'fichi'],
  inverno: ['cavolo nero', 'cavolfiore', 'finocchi', 'agrumi', 'arance', 'mandarini', 'limoni', 'cime di rapa', 'porri', 'rape']
};

/**
 * Builds structured prompt for AI-powered recipe categorization.
 *
 * @param recipeTitle - Title of the recipe to categorize
 * @param ingredients - List of ingredient names for seasonal analysis
 * @param userCategories - User's existing categories for matching consistency
 * @returns Prompt string requesting strict JSON format (no markdown wrappers)
 *
 * Logic: AI first attempts to match existing categories to maintain consistency.
 * If no match, suggests new appropriate category name.
 */
function createCategorizationPrompt(recipeTitle: string, ingredients: string[], userCategories: { name: string }[]): string {
  const categoryList = userCategories.length > 0
    ? userCategories.map(c => c.name).join(', ')
    : 'Nessuna categoria esistente';

  const seasonalInfo = Object.entries(ITALIAN_SEASONAL_INGREDIENTS)
    .map(([season, items]) => `${season}: ${items.join(', ')}`)
    .join('\n');

  return `Analizza questa ricetta italiana e fornisci suggerimenti per categorie e stagionalità.

**Ricetta:** ${recipeTitle}
**Ingredienti principali:** ${ingredients.join(', ')}

**Categorie esistenti dell'utente:** ${categoryList}

**Ingredienti stagionali italiani di riferimento:**
${seasonalInfo}

**Regole per le categorie:**
- Una ricetta può appartenere a più categorie (es. "Primi piatti" + "Vegetariano"): proponi da 1 a 3 nomi, in ordine di pertinenza
- Se la ricetta corrisponde a categorie esistenti, usa ESATTAMENTE quei nomi
- Se non corrisponde a nessuna categoria esistente, proponi nomi nuovi appropriati (es: "Primi piatti", "Dolci", "Secondi piatti", "Antipasti", "Contorni", ecc.)

**Regole per la stagione:**
- Analizza gli ingredienti principali e determina la stagione più appropriata
- Se la ricetta contiene ingredienti specifici di una stagione, usa quella stagione
- Se la ricetta usa ingredienti disponibili tutto l'anno o di stagioni diverse, usa "tutte_stagioni"
- Considera la tradizione culinaria italiana (es: "pasta al forno" è più invernale, "pasta fredda" è estiva)`;
}

/**
 * Response schema, enforced by the API rather than by parsing.
 *
 * This replaces a hand-rolled "strip the backticks and hope" step: the prompt used to ask
 * for bare JSON and the handler stripped markdown fences defensively, because models wrap
 * JSON in code blocks regardless of instructions. With a schema the shape is guaranteed,
 * so both the instruction and the stripping become dead weight.
 *
 * Duplicate categories are prevented downstream by createCategoryIfNotExists, which
 * matches on name — nothing here needs to flag a category as new.
 *
 * WARNING: structured outputs reject array length constraints — `minItems`/`maxItems` on
 * an array return a 400 for the whole request ("property 'maxItems' is not supported"),
 * which fails the call rather than degrading it. The same goes for numeric bounds
 * (`minimum`/`maximum`) and string lengths (`minLength`/`maxLength`). Constraints like
 * "1 to 3 categories" belong in the prompt; the schema enforces shape and types only.
 */
const CATEGORY_SUGGESTION_SCHEMA = {
  type: 'object',
  properties: {
    categories: {
      type: 'array',
      items: { type: 'string' },
      description: 'Da 1 a 3 nomi di categoria, in ordine di pertinenza.',
    },
    season: {
      type: 'string',
      enum: ['primavera', 'estate', 'autunno', 'inverno', 'tutte_stagioni'],
    },
  },
  required: ['categories', 'season'],
  additionalProperties: false,
} as const;

/**
 * POST /api/suggest-category
 *
 * Suggests category and season for a recipe using Claude AI.
 *
 * Validation:
 * - Requires: recipeTitle and ingredients
 * - Optional: userCategories (for matching existing categories)
 *
 * Error handling: the json_schema output format guarantees the shape; JSON.parse runs as is.
 *
 * Returns: Structured suggestion object with categoryNames (1-3) and season.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await requireAuthenticatedUser(request);
    if (authResult.response) {
      return authResult.response;
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: 'API key di Anthropic non configurata' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const { recipeTitle, ingredients, userCategories } = body;

    if (!recipeTitle || !ingredients) {
      return NextResponse.json(
        { error: 'Parametri mancanti: recipeTitle e ingredients sono richiesti' },
        { status: 400 }
      );
    }

    const anthropic = new Anthropic({
      apiKey: apiKey,
    });

    const prompt = createCategorizationPrompt(recipeTitle, ingredients, userCategories || []);

    const message = await anthropic.messages.create({
      model: AI_MODEL,
      // 700 -> 1200: thinking tokens count within max_tokens, and a truncated JSON would
      // fail the parse below. Output tokens are paid only when produced.
      max_tokens: 1200,
      // A simple classification: adaptive thinking at low effort, where the model skips
      // thinking on most simple requests. `disabled` is a 400 on Sonnet 5.5.
      thinking: { type: 'adaptive' },
      output_config: {
        effort: 'low',
        format: { type: 'json_schema', schema: CATEGORY_SUGGESTION_SCHEMA },
      },
      messages: [
        {
          role: 'user',
          content: prompt,
        },
      ],
    });

    // Per-route token accounting (Vercel logs): the baseline for any prompt or effort change.
    console.info('[ai-usage] suggest-category', message.usage);

    // A refusal arrives on HTTP 200 with no usable text: answer it explicitly.
    if (isRefusal(message.stop_reason)) {
      return NextResponse.json({ error: AI_REFUSAL_ERROR }, { status: 422 });
    }

    const responseText = message.content
      .filter((block) => block.type === 'text')
      .map((block) => (block as any).text)
      .join('\n')
      .trim();

    // The schema guarantees the shape, so no fence-stripping is needed here.
    const suggestion = JSON.parse(responseText);

    // The "at most 3" part is enforced here rather than in the schema, which rejects
    // array length constraints outright (see CATEGORY_SUGGESTION_SCHEMA). Truncating a
    // too-long list is the graceful failure; a 400 on the whole request is not.
    const categoryNames = Array.isArray(suggestion.categories)
      ? suggestion.categories.filter((name: unknown) => typeof name === 'string' && name.trim()).slice(0, 3)
      : [];

    return NextResponse.json({
      success: true,
      suggestion: {
        categoryNames,
        season: suggestion.season,
      }
    });
  } catch (error: any) {
    console.error('Error getting AI suggestion:', error);

    return NextResponse.json(
      {
        error: 'Errore durante il suggerimento AI',
        details: error.message
      },
      { status: 500 }
    );
  }
}
