import { createConfigSchematics, type PluginContext } from "@lmstudio/sdk";
import { generate } from "./generator";

export const configSchematics = createConfigSchematics()
  .field("enabled", "boolean", {
    displayName: "Enable Context Deduplication",
    subtitle: "Strip superseded duplicate blocks and compress repeated spans before inference",
  }, true)
  .field("overlapThreshold", "numeric", {
    displayName: "Superseded Block Overlap Threshold",
    subtitle: "Fraction of matching paragraphs required to drop an older duplicate block (0.5 - 1.0)",
    min: 0.5,
    max: 1.0,
    step: 0.05,
  }, 0.65)
  .field("minLineChars", "numeric", {
    displayName: "Min Paragraph Length for [REF] Compression",
    subtitle: "Minimum line length in characters to assign a [REF:n] pointer",
    min: 15,
    max: 120,
    step: 5,
  }, 45)
  .build();

export async function main(context: PluginContext) {
  context.withConfigSchematics(configSchematics);
  context.withGenerator(generate);
}
