# 🌐 Universal Web Agent

An AI agent that lives in your browser. It reads the page you are on, answers questions about it, and can plan and carry out multi-step tasks — such as finding the same product on Amazon and Flipkart and comparing prices — asking for your approval before it does anything beyond reading.

Built as a Manifest V3 extension for Chrome and Edge, in plain JavaScript, HTML and CSS: no build step, no backend server.

---

## ✨ Features

- **Chat with any page**: summarize, explain, or ask questions about the content of the current tab.
- **Plan-and-execute agent**: for action requests, the agent drafts a step-by-step plan (navigate, search, extract, analyze) that you confirm before it runs, and you can stop it at any time.
- **Price comparison**: extracts products from the current page, searches Amazon.in and Flipkart, and builds a side-by-side comparison.
- **Learning sites**: pulls structured content from GeeksforGeeks, Udemy, Coursera, YouTube, Medium and generic article pages.
- **Voice input**: speak your question in the side panel (uses the browser's speech recognition).
- **Bring your own model**: Groq, OpenAI, Google Gemini, or a local model through Ollama or any OpenAI-compatible server.
- **Safety tiers**: reading the page (Tier 1) is separate from interacting with it (Tier 2: clicking, scrolling, typing), which needs your explicit approval. Trusted domains and an audit log of every action are kept.
- **Multi-language replies**: English, Spanish, French, German, Chinese or Japanese.
- **Chat history** saved locally in the browser.

---

## 🚀 Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/DhanushN2005/Universal-Web-Agent.git
   ```

2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the cloned folder.
5. Pin the extension, then open its **Options** page and add an API key for your chosen provider.

---

## ⚙️ Configuration

| Provider | What you need | Example models |
|---|---|---|
| Groq | API key | `llama-3.3-70b-versatile`, `llama-3.1-8b-instant` |
| OpenAI | API key | `gpt-4o`, `gpt-4o-mini` |
| Google Gemini | API key | `gemini-1.5-pro`, `gemini-1.5-flash` |
| Ollama / local | Server URL (default `http://localhost:11434/v1`) | any model you have pulled |

Keys are stored in the browser's extension storage and sent only to the provider you choose.

---

## 💬 Example prompts

```
summarize this page
what are the key points of this article?
compare this phone on Flipkart
find phones under 25000
list the courses on this page with their ratings
```

---

## 📁 Project structure

```
.
├── manifest.json        # Extension manifest (MV3)
├── background.js        # Service worker: LLM calls, planner, executor, audit log
├── content.js           # Runs in pages: reads text and extracts products/courses
├── popup.html / .js     # Toolbar popup
├── sidepanel.html / .js # Main chat UI, with voice input
├── options.html / .js   # Provider settings, language, chat history
├── icons/               # Extension icons
├── test_agent.js        # Console script for checking the agent's state
└── docs/                # Development notes
```

---

## 🛠️ Troubleshooting

- **Comparison shows no table**: open DevTools (F12) and check the console for `Extracted N items` messages; a more capable model (for example `llama-3.3-70b-versatile` or `gpt-4o`) follows the comparison instructions more reliably. See [docs/DEBUGGING_COMPARISON.md](docs/DEBUGGING_COMPARISON.md).
- **After changing code**: click the reload button on the extension's card in `chrome://extensions`.

---

## 📝 License

Open source, for educational and development use.
