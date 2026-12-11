

LM Studio Context Deduper

A lightweight LM Studio plugin that shrinks bloated chat history (context) before it hits your GPU. It swaps repeated lines or quotes for short [REF:n] tags (i.e., dictionary compression), while leaving your visible chat history untouched.
Intercepts your "chat and tool history" before inference, uses lossless [REF:n] dictionary compression—without modifying your saved chat on disk.

Quick Setup

• LM Studio installed and open
• LM Studio CLI (lms) enabled (in LM Studio, open the Developer tab on the left and click Install CLI if you haven't already)
• Node.js (v20 or newer)

3-Step Install

1. Download or clone this repo into a folder on your PC (click Code -> Download ZIP and unzip it, or run git clone https://github.com/wisc7/LM-Studio-context-dictionary-dedupe.git).
2. Open a terminal inside that folder and run:bash
lms dev -i -y
Use code with caution.
Once it says Successfully installed local/context-deduper, press Ctrl + C to close it.
3. Turn it on in LM Studio:
	• Load your normal LLM at the top of LM Studio.
	• In your chat's Model dropdown, pick local/context-deduper (under Your Generators).

Settings & Tips
Open the right-hand Settings sidebar in your chat to tweak how it behaves:
• Enable Context Deduplication: Flip it ON or OFF anytime mid-chat.
• Superseded Block Overlap Threshold: How similar an older chunk of text has to be to get dropped when a newer copy is loaded (default 0.65).
• Min Paragraph Length: Shortest line length that gets turned into a [REF:n] tag (default 45 characters).


instructions - AI more details:
LM Studio Context Dictionary Deduper

An LM Studio generator plugin (@lmstudio/sdk) that reduces prompt bloat in long, tool-heavy sessions using lossless dictionary interning ([REF:n]) and superseded block detection—without altering your visible chat history on disk.
Unlike summarization or compaction plugins that paraphrase text (destroying exact wording, line numbers, or edit markers), this plugin keeps active content verbatim while stripping redundant reads and compressing repeated lines or quoted spans in-flight before inference.

Key Features

• Superseded Block Removal: Automatically detects when a large block (> 300 chars) from an earlier turn or MCP tool call (read_docx, file reads, logs) is superseded by a newer, overlapping revision (>= 65% shared paragraphs by default) and drops the stale copy.
• 2-Pass Dictionary Interning ([REF:n]): Scans non-superseded user messages and tool outputs across the entire chat. Spans that appear 2 or more times are defined once on their first appearance ([REF:1] <text>) and replaced with compact [REF:1] pointers on every repeat—leaving unique lines completely untouched.
• Automatic System Legend: Dynamically prepends a decoding instruction to the system prompt only when [REF:n] substitutions are active so the model resolves references accurately.
• Native LM Studio UI Controls: Exposes per-chat settings in LM Studio's right-hand sidebar to toggle compression on/off and adjust thresholds live.
• Non-Destructive: Rewrites the prompt payload in-flight (withGenerator), keeping your saved conversation transcript intact.

How It Works

1. Pass 1 (Overlap Detection): Hashes paragraphs across large user and tool blocks (SHA-256). If an older block's paragraphs overlap with a newer block at or above the Superseded Block Overlap Threshold, the older block is replaced with a compact stub.
2. Pass 2 (Frequency Counting): Counts occurrences of quoted strings (>= 15 chars) and lines/paragraphs (>= minLineChars) across the remaining conversation—splitting on both standard newlines (\n) and JSON-escaped newlines (\\n).
3. Pass 3 (Dictionary Substitution): Assigns sequential [REF:n] IDs strictly to spans with a frequency >= 2 and injects the [REF:n] expansion legend into the system prompt.

Installation


Prerequisites

• LM Studio with the lms CLI installed
• Node.js (v20+ LTS recommended)

Setup

1. Clone this repository:bash
git clone https://github.com/wisc7/LM-Studio-context-dictionary-dedupe.git
cd LM-Studio-context-dictionary-dedupe
Use code with caution.
2. Install dependencies and register the plugin permanently with LM Studio:bash
lms dev -i -y
Use code with caution.
Once the terminal prints Successfully installed local/context-deduper, press Ctrl + C to exit dev mode.

Usage

1. Load your base LLM (e.g., Qwen, Llama, Mistral) in LM Studio as usual.
2. In your chat window's Model Selector dropdown, choose local/context-deduper under Your Generators.
3. Open the chat's right-hand Settings / Inspector sidebar to configure per-chat options:
	• Enable Context Deduplication: Toggle compression ON or OFF mid-session.
	• Superseded Block Overlap Threshold: Adjust the matching paragraph ratio required to drop an older duplicate block (0.50 – 1.00, default 0.65).
	• Min Paragraph Length for [REF] Compression: Minimum character length before a repeated line gets interned (15 – 120, default 45).
Tip: In LM Studio's Model / Inference settings, set Context Overflow to Rolling Window (rather than Stop at Limit). LM Studio's UI percentage badge measures your raw saved transcript, whereas the model only receives the smaller deduplicated payload.

Project Structure

• manifest.json — LM Studio Node plugin manifest (local/context-deduper)
• src/index.ts — Registers per-chat configSchematics and the generator entry point
• src/generator.ts — Implements superseded-block detection, 2-pass [REF:n] dictionary interning, and streaming/tool-call forwarding

License

MIT
