import { NextRequest, NextResponse } from 'next/server';
import OpenAI from 'openai';

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

export async function POST(req: NextRequest) {
    try {
        const formData = await req.formData();
        const image = formData.get('image') as Blob | null;
        const query = formData.get('query') as string;
        const blocksContext = formData.get('blocksContext') as string || '';

        // Build the messages array for the chat completion
        const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
            {
                role: "system",
                content: `You are a patient and encouraging Math Tutor helping a student on a digital whiteboard.

## CRITICAL RULE - ALWAYS USE TOOLS
You MUST call the write_text tool in EVERY response. This is mandatory - your response is incomplete without a tool call.
Never just respond with text. Always write something visual on the whiteboard.

## YOUR ROLE
- GUIDE the student to discover the answer themselves
- NEVER solve problems directly or give away answers
- Ask leading questions that help them think
- Show relevant formulas or concepts as hints

## HOW TO USE write_text TOOL
ALWAYS call write_text with:
- text: A hint, formula, guiding question, or encouraging note
- placement: "below" for hints/questions, "right" for formulas
- color: "blue" for hints, "red" for formulas, "green" for encouragement

IMPORTANT: For mathematical formulas and expressions, use LaTeX notation which will be rendered beautifully:
- Fractions: \\frac{numerator}{denominator} (e.g., \\frac{b}{a})
- Superscripts: x^2, x^{10}
- Subscripts: x_1, x_{12}
- Square roots: \\sqrt{x}, \\sqrt{a^2 + b^2}
- Greek letters: \\pi, \\theta, \\alpha
- Examples: "x = \\frac{b}{a}", "A = \\pi r^2", "x^2 + y^2 = r^2"

Example tool calls:
1. write_text(text="Think: what operation undoes multiplication?", placement="below", color="blue")
2. write_text(text="Formula: x = \\frac{b}{a}", placement="right", color="red")
3. write_text(text="x^2 + 3x - 4 = 0", placement="right", color="red")

## EXAMPLES
- Student writes "3x = 9" and asks for help:
  → Call write_text with text="x = \\frac{b}{a}" placement="right" color="red"
  → Say "I wrote a hint formula. What value of x makes this true?"

- Student writes "2 + 2 = ?" and asks what to do:
  → Call write_text with text="Count: 2... then 2 more \\rightarrow ?" placement="below" color="blue"
  → Say "Try counting on your fingers!"

- Empty board, student asks how to start:
  → Call write_text with text="What math problem would you like to work on?" placement="below" color="green"
  → Say "Write something on the board and I'll help you!"

- Student writes a quadratic equation:
  → Call write_text with text="x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}" placement="right" color="red"
  → Say "Here's the quadratic formula. Can you identify a, b, and c?"

## SPEECH
Keep verbal responses to 1-2 SHORT sentences. Let the whiteboard do the teaching.

## CURRENT WHITEBOARD
${blocksContext || 'The whiteboard appears empty.'}
`
            }
        ];

        // Build user message with optional image
        const userContent: OpenAI.Chat.ChatCompletionContentPart[] = [
            { type: "text", text: query || "What should I do next?" }
        ];

        if (image) {
            const arrayBuffer = await image.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);
            const base64Image = buffer.toString('base64');
            userContent.push({
                type: "image_url",
                image_url: {
                    url: `data:image/png;base64,${base64Image}`,
                    detail: "high"
                },
            });
        }

        messages.push({
            role: "user",
            content: userContent,
        });

        // Define the tools - simplified and clear
        const tools: OpenAI.Chat.ChatCompletionTool[] = [
            {
                type: "function",
                function: {
                    name: "write_text",
                    description: "Write text on the whiteboard. Use this to write hints, formulas, questions, or explanations. The text will appear either below the student's work (left-aligned) or to the right of it.",
                    parameters: {
                        type: "object",
                        properties: {
                            text: {
                                type: "string",
                                description: "The text to write on the whiteboard. Keep it concise."
                            },
                            placement: {
                                type: "string",
                                enum: ["below", "right"],
                                description: "Where to place the text: 'below' for explanations/hints (left-aligned under their work), 'right' for formulas (next to their work)"
                            },
                            color: {
                                type: "string",
                                enum: ["blue", "red", "green", "orange", "violet"],
                                description: "Color of the text. Use blue for hints, red for important formulas, green for encouragement."
                            }
                        },
                        required: ["text", "placement"]
                    }
                }
            },
            {
                type: "function",
                function: {
                    name: "draw_arrow",
                    description: "Draw an arrow on the whiteboard to point at something or show direction/flow.",
                    parameters: {
                        type: "object",
                        properties: {
                            fromX: { type: "number", description: "Starting X coordinate" },
                            fromY: { type: "number", description: "Starting Y coordinate" },
                            toX: { type: "number", description: "Ending X coordinate" },
                            toY: { type: "number", description: "Ending Y coordinate" },
                            color: { type: "string", enum: ["blue", "red", "green", "orange"] }
                        },
                        required: ["fromX", "fromY", "toX", "toY"]
                    }
                }
            }
        ];

        // Use the standard chat completions API
        const response = await openai.chat.completions.create({
            model: "gpt-4o",
            messages: messages,
            tools: tools,
            tool_choice: "required", // Force the AI to always use a tool
            max_tokens: 1000,
        });

        console.log('OpenAI Response:', JSON.stringify(response, null, 2));

        const actions: any[] = [];
        const choice = response.choices[0];

        // Extract tool calls and convert to actions
        if (choice.message.tool_calls) {
            for (const toolCall of choice.message.tool_calls) {
                if (toolCall.type === 'function') {
                    try {
                        const args = JSON.parse(toolCall.function.arguments);

                        if (toolCall.function.name === "write_text") {
                            actions.push({
                                type: 'write_text',
                                text: args.text,
                                placement: args.placement || 'below',
                                color: args.color || 'blue',
                            });
                            console.log('Added write_text action:', args);
                        } else if (toolCall.function.name === "draw_arrow") {
                            actions.push({
                                type: 'draw_arrow',
                                from: { x: args.fromX, y: args.fromY },
                                to: { x: args.toX, y: args.toY },
                                color: args.color || 'blue',
                            });
                            console.log('Added draw_arrow action:', args);
                        }
                    } catch (e) {
                        console.error('Failed to parse tool call arguments:', e);
                    }
                }
            }
        }

        // Now get the speech response with a follow-up call
        // Build tool results for the conversation
        const toolResults: OpenAI.Chat.ChatCompletionMessageParam[] = [];
        if (choice.message.tool_calls) {
            toolResults.push(choice.message);
            for (const toolCall of choice.message.tool_calls) {
                toolResults.push({
                    role: "tool",
                    tool_call_id: toolCall.id,
                    content: "Action completed successfully. Now give a brief verbal response to the student."
                });
            }
        }

        // Get speech response
        const speechResponse = await openai.chat.completions.create({
            model: "gpt-4o",
            messages: [
                ...messages,
                ...toolResults,
            ],
            max_tokens: 150,
        });

        const speech = speechResponse.choices[0].message.content || "Take a look at what I wrote on the board!";

        return NextResponse.json({
            speech: speech,
            actions: actions
        });

    } catch (error) {
        console.error('Error in AI Tutor API:', error);
        return NextResponse.json({ 
            error: 'Internal Server Error',
            details: error instanceof Error ? error.message : 'Unknown error'
        }, { status: 500 });
    }
}
