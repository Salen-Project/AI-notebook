# AI Math Tutor Whiteboard

An intelligent digital whiteboard application that helps students learn mathematics through guided tutoring. The AI tutor watches what students write on the whiteboard, listens to their questions via voice, and provides hints and guidance—without giving away the answers.

## 🎯 What This Project Does

This is an **AI-powered math tutoring whiteboard** built for Salen Academy. Students can:

1. **Write math problems** on a digital whiteboard (equations, formulas, drawings)
2. **Ask questions verbally** using speech recognition ("How do I solve this?")
3. **Receive guided help** from an AI tutor that:
   - Sees what's written on the board
   - Speaks responses aloud
   - Writes hints, formulas, and guiding questions directly on the whiteboard
   - **Never solves problems directly**—instead guides students to discover answers themselves

## 🧠 Key Features

### Block-Based Content Recognition
The system parses whiteboard content into logical "blocks":
- Groups nearby shapes/text into blocks (e.g., "3x = 9" becomes one block)
- Organizes blocks into rows based on vertical position
- Extracts text values for AI context
- Tracks block bounds (position, size) for intelligent response placement

### Intelligent AI Response Positioning
When the AI writes on the board:
- **Hints/Explanations**: Appear **below** the student's work, left-aligned
- **Formulas**: Appear to the **right** of the student's work
- **Font size** matches the student's writing height for visual consistency

### Voice Interaction
- Speech-to-text for student questions
- Text-to-speech for AI responses
- Real-time processing indicator

### Pedagogical AI Behavior
The AI tutor is designed to:
- Show relevant formulas as hints (not solutions)
- Ask guiding questions ("What operation isolates x?")
- Encourage and be patient
- Use the whiteboard visually to explain concepts

## 🛠 Tech Stack

- **Frontend**: Next.js 16, React 19, TypeScript
- **Whiteboard**: [tldraw](https://tldraw.com) v4 (licensed)
- **AI**: OpenAI GPT-5-nano (vision + function calling)
- **Voice**: Web Speech API (recognition + synthesis)
- **Styling**: Tailwind CSS

## 📁 Project Structure

```
src/
├── app/
│   ├── api/tutor/route.ts    # AI backend endpoint
│   ├── page.tsx              # Main app page
│   └── globals.css           # Global styles
├── components/
│   ├── Whiteboard.tsx        # tldraw whiteboard wrapper
│   └── VoiceInterface.tsx    # Speech recognition/synthesis
└── lib/
    └── ai-tutor.ts           # Block parsing, AI actions, whiteboard capture
```

## 🚀 Getting Started

### Prerequisites
- Node.js 18+
- OpenAI API key
- tldraw license key (optional, for watermark removal)

### Installation

```bash
npm install
```

### Environment Variables

Create a `.env` file:

```env
OPENAI_API_KEY=your-openai-api-key
NEXT_PUBLIC_TLDRAW_LICENSE_KEY=your-tldraw-license-key
```

### Run Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## 🎮 How to Use

1. **Write** a math problem on the whiteboard (use the text tool or draw)
2. **Click the microphone** button and ask a question ("How do I solve this equation?")
3. **Listen** to the AI's verbal guidance
4. **See** the AI write hints or formulas on the board
5. **Continue** the conversation until you understand the solution

## 🔧 How It Works

### Flow
```
User writes on board → User speaks question
                              ↓
              System parses content into blocks
                              ↓
              Captures whiteboard as image
                              ↓
              Sends to AI: image + voice query + block context
                              ↓
              AI responds with speech + drawing actions
                              ↓
              System speaks response + draws on whiteboard
```

### Block Detection Algorithm
1. Get all shapes from tldraw editor
2. Sort by Y position, then X position
3. Group into rows (shapes within 30px vertical = same row)
4. Within rows, group into blocks (shapes within 50px horizontal = same block)
5. Extract text content and calculate bounds for each block

### AI Drawing Actions
The AI can:
- `write_text`: Write text at calculated position (below or right of content)
- `draw_arrow`: Point at specific elements

## 📝 License

This project is proprietary to Salen Academy.

## 🙏 Acknowledgments

- [tldraw](https://tldraw.com) for the excellent whiteboard library
- [OpenAI](https://openai.com) for GPT-4o vision and function calling
- [Vercel](https://vercel.com) for Next.js
