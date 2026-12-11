import { createHash } from "crypto";
import { Chat, type GeneratorController } from "@lmstudio/sdk";
import { configSchematics } from "./index";

const MIN_QUOTE_CHARS = 15;

const REF_LEGEND =
  "[Context Compression Active: Repeated text spans are interned as [REF:n]. " +
  "When you see [REF:n] alone, expand it using the exact text defined where [REF:n] <text> first appeared.]";

function sha256(text: string): string {
  const normalized = text
    .replace(/\\"/g, '"')
    .replace(/^\[?P\d+\]?:?\s*/i, "")
    .trim();
  return createHash("sha256").update(normalized).digest("hex").slice(0, 12);
}

export async function generate(ctl: GeneratorController, history: Chat) {
  const config = ctl.getPluginConfig(configSchematics);
  const enabled = config.get("enabled");
  const OVERLAP_THRESHOLD = config.get("overlapThreshold");
  const MIN_LINE_CHARS = config.get("minLineChars");

  const model = await ctl.client.llm.model();
  const tools = ctl.getToolDefinitions();

  const respondCallbacks = {
    rawTools: tools.length > 0 ? { type: "toolArray" as const, tools } : undefined,
    onPredictionFragment: (fragment: any) =>
      ctl.fragmentGenerated(fragment.content, {
        reasoningType: fragment.reasoningType,
      }),
    onToolCallRequestStart: (callId: number | string) =>
      ctl.toolCallGenerationStarted({ toolCallId: String(callId) }),
    onToolCallRequestNameReceived: (_callId: number | string, name: string) =>
      ctl.toolCallGenerationNameReceived(name),
    onToolCallRequestArgumentFragmentGenerated: (_callId: number | string, content: string) =>
      ctl.toolCallGenerationArgumentFragmentGenerated(content),
    onToolCallRequestEnd: (_callId: number | string, info: any) =>
      ctl.toolCallGenerationEnded(info?.toolCallRequest ?? info),
    onToolCallRequestFailure: (_callId: number | string, error: Error) =>
      ctl.toolCallGenerationFailed(error),
  };


  if (!enabled) {
    console.log("[context-deduper] Disabled via UI toggle — passing raw history through.");
    await model.respond(history, respondCallbacks);
    return;
  }

  const getLineHashes = (text: string): Set<string> => {
    const hashes = new Set<string>();
    for (const seg of text.split(/(\r?\n|\\n)/)) {
      const clean = seg.trim();
      if (clean.length >= MIN_LINE_CHARS) {
        hashes.add(sha256(clean));
      }
    }
    return hashes;
  };

  const messages = Array.from(history);

  // Pass 1: Drop older blocks (> 300 chars) whose paragraphs are covered by a newer block
  const blockHashes: Array<Set<string> | null> = messages.map((m) => {
    const combined =
      m.getRole() === "tool"
        ? m.getToolCallResults().map((r) => r.content).join("\n")
        : m.getRole() === "user"
          ? m.getText()
          : "";
    return combined.length > 300 ? getLineHashes(combined) : null;
  });

  const supersededIndices = new Set<number>();
  for (let i = 0; i < blockHashes.length; i++) {
    const older = blockHashes[i];
    if (!older || older.size < 2) continue;

    for (let j = i + 1; j < blockHashes.length; j++) {
      const newer = blockHashes[j];
      if (!newer || newer.size < 2) continue;

      let overlap = 0;
      for (const h of older) {
        if (newer.has(h)) overlap++;
      }
      if (overlap / older.size >= OVERLAP_THRESHOLD) {
        supersededIndices.add(i);
        break;
      }
    }
  }

  // Pass 2: Count span frequencies across non-superseded messages
  const spanCounts = new Map<string, number>();
  const countSpans = (text: string) => {
    for (const m of text.matchAll(/"([^"\r\n\\]{15,})"/g)) {
      const h = sha256(m[1].trim());
      spanCounts.set(h, (spanCounts.get(h) ?? 0) + 1);
    }
    for (const seg of text.split(/(\r?\n|\\n)/)) {
      const clean = seg.trim();
      if (clean.length >= MIN_LINE_CHARS) {
        const h = sha256(clean);
        spanCounts.set(h, (spanCounts.get(h) ?? 0) + 1);
      }
    }
  };

  for (let i = 0; i < messages.length; i++) {
    if (supersededIndices.has(i)) continue;
    const role = messages[i].getRole();
    if (role === "tool") {
      messages[i].getToolCallResults().forEach((r) => countSpans(r.content));
    } else if (role === "user") {
      countSpans(messages[i].getText());
    }
  }

  // Pass 3: Intern ONLY spans with count >= 2
  const refTable = new Map<string, number>();
  let nextRefId = 1;
  let refHits = 0;
  let totalBefore = 0;
  let totalAfter = 0;

  const internText = (text: string): string => {
    let out = text.replace(/"([^"\r\n\\]{15,})"/g, (full, inner: string) => {
      const clean = inner.trim();
      const h = sha256(clean);
      if ((spanCounts.get(h) ?? 0) < 2) return full;

      if (!refTable.has(h)) {
        const id = nextRefId++;
        refTable.set(h, id);
        return `"[REF:${id}] ${inner}"`;
      }
      refHits++;
      return `"[REF:${refTable.get(h)}]"`;
    });

    out = out
      .split(/(\r?\n|\\n)/)
      .map((seg) => {
        if (seg === "\n" || seg === "\r\n" || seg === "\\n") return seg;
        const clean = seg.trim();
        if (clean.length < MIN_LINE_CHARS) return seg;
        if (/^"?\[REF:\d+\]"?$/.test(clean)) return seg;

        const h = sha256(clean);
        if ((spanCounts.get(h) ?? 0) < 2) return seg;

        if (!refTable.has(h)) {
          const id = nextRefId++;
          refTable.set(h, id);
          return `[REF:${id}] ${seg}`;
        }
        refHits++;
        return `[REF:${refTable.get(h)}]`;
      })
      .join("");

    return out;
  };

  const rebuiltItems: Array<
    | { kind: "raw"; msg: (typeof messages)[number] }
    | { kind: "tool"; parts: Array<{ type: "toolCallResult"; content: string; toolCallId?: string }> }
    | { kind: "user"; text: string }
    | { kind: "system"; text: string }
  > = [];

  let systemIndex = -1;

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const role = msg.getRole();

    if (role === "system") {
      if (systemIndex === -1) systemIndex = rebuiltItems.length;
      rebuiltItems.push({ kind: "system", text: msg.getText() });
    } else if (role === "tool") {
      const newParts = msg.getToolCallResults().map((res) => {
        totalBefore += res.content.length;
        const updated = supersededIndices.has(i)
          ? `[Dropped superseded duplicate block (${res.content.length} chars)]`
          : internText(res.content);
        totalAfter += updated.length;
        return {
          type: "toolCallResult" as const,
          content: updated,
          toolCallId: res.toolCallId,
        };
      });
      rebuiltItems.push({ kind: "tool", parts: newParts });
    } else if (role === "user") {
      const text = msg.getText();
      totalBefore += text.length;
      if (supersededIndices.has(i)) {
        const stub = `[Dropped superseded duplicate paste (${text.length} chars)]`;
        totalAfter += stub.length;
        rebuiltItems.push({ kind: "user", text: stub });
      } else if (text.length >= MIN_QUOTE_CHARS) {
        const updated = internText(text);
        totalAfter += updated.length;
        rebuiltItems.push({ kind: "user", text: updated });
      } else {
        totalAfter += text.length;
        rebuiltItems.push({ kind: "raw", msg });
      }
    } else {
      rebuiltItems.push({ kind: "raw", msg });
    }
  }

  if (refHits > 0) {
    if (systemIndex !== -1 && rebuiltItems[systemIndex].kind === "system") {
      rebuiltItems[systemIndex].text = `${REF_LEGEND}\n\n${rebuiltItems[systemIndex].text}`;
    } else {
      rebuiltItems.unshift({ kind: "system", text: REF_LEGEND });
    }
  }

  const cleanedChat = Chat.empty();
  for (const item of rebuiltItems) {
    if (item.kind === "system") cleanedChat.append("system", item.text);
    else if (item.kind === "user") cleanedChat.append("user", item.text);
    else if (item.kind === "tool") cleanedChat.append({ role: "tool", content: item.parts });
    else cleanedChat.append(item.msg);
  }

  console.log(
    `[context-deduper] Superseded ${supersededIndices.size} blocks | ${refTable.size} active refs | ${refHits} hits | ${totalBefore} -> ${totalAfter} chars`
  );

  await model.respond(cleanedChat, respondCallbacks);
}
