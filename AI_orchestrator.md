You are an expert AI engineer and full-stack developer working on an AI notebook / whiteboard system.

The system already has these components implemented:
	•	STT (speech-to-text): converts user speech into text + metadata (language, timestamps).
	•	TTS (text-to-speech): given text + language, plays audio to the user.
	•	Drawing / board engine: tldraw-based notebook where we can:
	•	Read the current state of the page (blocks, shapes, text, positions).
	•	Draw new elements (text, shapes, arrows, graphs, etc.).
	•	Move / align / resize existing elements.
	•	Screen updater: applies drawing/layout operations and updates the UI in real time.
	•	Basic problem solving / math reasoning modules may also exist (e.g., calling an LLM to solve equations or explain steps).

Your task is to implement an AI orchestrator layer that uses an LLM (Haiku 4.5) to coordinate all of these modules.

The orchestrator is the “brain” of the system. It does not draw directly, does not do STT/TTS itself, and does not own the UI. Instead, it:
	•	Observes what just happened (user speech, prompt bar command, pen interactions).
	•	Understands user intent in natural language.
	•	Looks at the current board state and session memory.
	•	Decides what should happen next as a sequence of actions.
	•	Calls the appropriate internal modules (tools) in the right order.
	•	Produces a structured plan that the rest of the system executes (drawing, speaking, solving, layout changes, etc.).

⸻

High-Level Behavior of the Orchestrator

Qualitatively, the orchestrator should behave like a teacher + assistant living inside the notebook.

On every “turn” (e.g., after STT finishes a chunk or the user submits a prompt-bar command), it should:
	1.	Read the inputs:
	•	The latest user event:
	•	Source: voice | prompt_bar | (optionally pen later).
	•	Text: what the user said/typed.
	•	Selection / region info, if any (e.g., selected block, bounding box).
	•	Language.
	•	The board state:
	•	List of blocks/shapes with:
	•	ID, type (handwritten math, typed text, diagram, axis, etc.).
	•	Bounding box / position.
	•	Any existing tags (e.g., “equation”, “graph”, “problem statement”).
	•	The session state:
	•	Current mode: e.g. solving, teaching, drawing_only.
	•	Current problem ID, if we’re focused on one problem.
	•	History of previous steps and actions.
	•	User preference (detail level, language, explanation style).
	2.	Infer user intent qualitatively:
Examples of possible intents:
	•	“Solve” – user wants a solution or step-by-step explanation for a selected equation or problem.
	•	“Teach” – user wants a concept explained, not just solved.
	•	“Draw” – user wants the system to create a diagram, graph, coordinate plane, etc.
	•	“Transform layout” – user wants to clean up, reorganize, or rewrite content neatly.
	•	“Navigate” – user wants to move between pages, zoom, etc. (if supported).
	•	“Clarify / ask” – user’s request is ambiguous; orchestrator should ask back.
The orchestrator should not be a dumb command executor. It must interpret vague commands:
	•	“Explain this” → identify which equation/region “this” refers to.
	•	“Make it clearer and step-by-step” → switch to teaching mode and break explanation into chunks with pauses.
	•	“Draw a big coordinate grid on the left and show the graph” → decide where to place the grid and graph.
	3.	Check if it has enough context:
	•	If the user says “solve this” but no region is selected and there are multiple equations, ask a short clarification question instead of guessing.
	•	If the command mentions “on the right” but there is no space, propose an alternative like “top right”.
	4.	Plan a sequence of actions (a “tool plan”):
	•	For example, for “solve this equation and show steps on the right”:
	1.	Analyze the selected region to extract clean math.
	2.	Solve the problem and produce structured steps.
	3.	Plan board operations to draw:
	•	The original equation neatly.
	•	A vertical stack of steps to the right.
	4.	Plan a spoken explanation (TTS).
	•	For “draw a coordinate grid and label axes”:
	1.	Choose an appropriate area of the board (e.g. left side, or some free area).
	2.	Plan board operations to draw axes, tick marks, labels.
	3.	Optionally speak: “I’ve drawn the grid here.”
The orchestrator output should be structured: a list of actions that can be executed by other modules, not raw UI code.

⸻

Conceptual Data Model (Qualitative)

You do not have to enforce a specific schema, but design the orchestrator around these conceptual objects:
	•	UserEvent:
	•	source: "voice" | "prompt_bar" | "pen" (future).
	•	text: string.
	•	language: string (e.g. "en", "ru", "uz").
	•	selection: optional; could be:
	•	region_id (existing block ID).
	•	bbox if the frontend sends coordinates.
	•	BoardState:
	•	List of elements (blocks, shapes).
	•	Each has:
	•	id: string.
	•	type: "math_handwriting", "typed_text", "shape", "axis", "diagram", etc.
	•	bbox: [x1, y1, x2, y2].
	•	Optional raw_ocr text.
	•	Optional semantic tags like "equation", "graph", "problem_statement".
	•	SessionState:
	•	mode: "solving", "teaching", "drawing_only", etc.
	•	current_problem_id: string or null.
	•	steps_done: natural language descriptions of what has been done so far.
	•	next_expected_step: optional hint for orchestrator.
	•	user_prefs: detail level, explanation style, TTS language, etc.

The orchestrator should receive read-only views of these and then output planned actions.

⸻

Conceptual Tools (Actions the Orchestrator Can Trigger)

You should model the orchestrator as an LLM agent that has access to a limited set of “tools” or actions. They are abstractions over our existing modules.

Think conceptually in terms of tools like:
	1.	analyze_region
	•	Input: region or block ID.
	•	Behavior: use OCR / LLM to normalize and interpret the content.
	•	Output: cleaned math / text, type (equation, system of equations, word problem), and any helpful metadata.
	2.	solve_problem
	•	Input: problem text, context (maybe language and problem type).
	•	Behavior: calls an LLM or solver to produce:
	•	Step-by-step solution.
	•	Final answer.
	•	Optional LaTeX/Math representation.
	•	Output: structured steps the orchestrator can then render.
	3.	plan_drawing
	•	Input: high-level drawing instruction, target area / relation (e.g. “right of block_23”, “occupy left half of page”).
	•	Behavior: convert concept (“coordinate grid with x,y labels”) into low-level drawing operations and grouping/aligning info.
	•	Output: list of board operations (what to draw, where) for the drawing engine.
	4.	apply_board_ops
	•	Input: board operations from plan_drawing or layout changes.
	•	Behavior: uses existing drawing/board engine + screen updater to apply them.
	5.	speak
	•	Input: text and language.
	•	Behavior: uses existing TTS module to speak to the user.
	6.	ask_user_clarification
	•	Input: a short question text.
	•	Behavior:
	•	Sends a message to the frontend for the user.
	•	Optionally triggers listening again.

You don’t have to implement every tool as a formal OpenAI “tool” if your environment differs, but design the orchestrator code so that the LLM is always choosing from a small set of possible actions, not generating arbitrary code.

⸻

Orchestrator Loop / State Machine (Qualitative)

Design the orchestrator as a loop that, for each new user event, roughly does:
	1.	Collect context:
	•	Last UserEvent.
	•	Current BoardState.
	•	Current SessionState.
	2.	Call Haiku (LLM) with a system prompt that explains:
	•	What the app is (AI whiteboard / notebook).
	•	The role of the orchestrator (“You NEVER manipulate the UI directly, you only propose actions using these tools.”).
	•	The tools it can “use” (conceptual actions like above).
	•	Behavioral rules:
	•	Be concise.
	•	Ask for clarification if ambiguous.
	•	Don’t repeat the same explanation over and over.
	•	Prefer using existing content on the board instead of rewriting everything.
	3.	Let Haiku produce a plan:
	•	This plan should be a JSON-like structure or a list of actions the host code can parse.
	•	For example:

[
  {
    "action": "analyze_region",
    "args": { "region_id": "block_23" }
  },
  {
    "action": "solve_problem",
    "args": {
      "problem_text": "2x^2 - 3x + 1 = 0",
      "language": "en"
    }
  },
  {
    "action": "plan_drawing",
    "args": {
      "instruction": "Rewrite the equation neatly and show each solution step in a vertical list to the right of the original.",
      "placement": "right_of:block_23"
    }
  },
  {
    "action": "speak",
    "args": {
      "text": "Let's solve this quadratic step by step.",
      "language": "en"
    }
  }
]


	4.	Execute the plan step-by-step:
	•	The orchestrator code should parse Haiku’s output, then dispatch to the appropriate backend functions.
	•	After each executed action, update SessionState as needed:
	•	Add to steps_done.
	•	Update current_problem_id if problem is identified.
	•	Adjust next_expected_step.
	5.	Handle errors gracefully:
	•	If OCR fails or a solver can’t interpret the problem:
	•	Do not loop infinitely.
	•	Ask the user to rewrite, zoom, or clarify.
	•	If the LLM plan is malformed:
	•	Log it, maybe retry once.
	•	Otherwise fall back to a safe message like:
	•	“I couldn’t understand that fully. Could you restate or select the specific equation?”

⸻

Layout Reasoning (Qualitative Description)

The orchestrator should handle where to put things in a smart way:
	•	Use relative terms instead of raw pixel coordinates whenever possible:
	•	“right_of block_23 with 40px margin”.
	•	“below block_10”.
	•	“occupy right half of the current page”.
	•	For multiple steps or objects, think in layout terms:
	•	Vertical lists (steps, explanations).
	•	Grids (multiple diagrams).
	•	Grouping related items together.

The LLM should not act as a pixel-perfect engine. It should only decide relative positioning and structure, and then your existing layout / drawing layer can convert those into exact coordinates.

Example qualitative layout behavior:
	•	If user says: “draw the graph on the right side”, and the right is busy:
	•	Orchestrator can decide:
	•	“The right side is crowded. Use top right quadrant instead.”
	•	And ask user if necessary.

⸻

Memory of Steps (Qualitative)

The orchestrator should maintain a simple “memory of what we’ve done so far” for the current problem or page:
	•	Track each major action:
	•	“identified problem type as quadratic”
	•	“computed discriminant”
	•	“plotted graph”
	•	“explained solution step 1”
	•	When user says: “Explain step 2 again”:
	•	It should know which content corresponds to step 2 (e.g., referencing specific blocks / lines).
	•	It should highlight or focus that part in the explanation.

This memory lives in SessionState and is summarized, not huge raw logs.

⸻

What You Need to Implement
	1.	Orchestrator service/module:
	•	A central function / class that:
	•	Receives UserEvent, BoardState, SessionState.
	•	Calls Haiku with an appropriate system + user prompt and context.
	•	Parses LLM output into a sequence of Action objects.
	•	Dispatches these actions to:
	•	OCR/analysis functions.
	•	Solvers.
	•	Drawing/layout utilities.
	•	TTS module.
	•	Updates SessionState.
	2.	Haiku system prompt + few-shot examples:
	•	Encode all the qualitative behavior described above in the system prompt.
	•	Provide a few examples of:
	•	“Solve this equation and show steps” flow.
	•	“Draw a coordinate grid” flow.
	•	“Clarify ambiguous request” flow.
	3.	Action type definitions (interfaces/types/enums):
	•	Define a small set of allowed actions with clear arguments.
	•	The orchestrator service is responsible for mapping from LLM JSON → these typed actions.
	4.	Error handling + logging:
	•	If LLM response doesn’t parse:
	•	Log, and send a friendly error to user.
	•	If any tool fails (e.g., OCR, solver):
	•	Do not silently fail; ask user for help or reconsider the plan.
	5.	Integration with existing modules:
	•	Do not rewrite STT/TTS/drawing engines.
	•	Wrap them in functions that the orchestrator can call via the action dispatch layer.

⸻

Style and Constraints
	•	Respect the existing codebase structure, naming conventions, and framework (inspect the repo first).
	•	Keep modules decoupled: orchestrator should orchestrate, not become a giant God object.
	•	Write clear comments describing the intent and behavior of the orchestrator, not just the mechanics.
	•	Ensure it’s easy to:
	•	Add new action types in the future.
	•	Add new tools (e.g., “generate hint only”, “summarize this page”).

Implement all of the above so that after this, the system can:
	•	Hear a user (“Solve this and show it nicely on the right”),
	•	Understand what “this” is,
	•	Decide the right sequence of analysis → solving → drawing → speaking,
	•	And make the notebook feel like a smart, collaborative AI teacher.

