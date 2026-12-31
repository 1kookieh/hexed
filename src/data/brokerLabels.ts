/** File with what the mod writes on the cards of Street Brawl and the Broker. A restart then makes the same mod, byte for byte. */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { BrokerLabels } from "../core/modPackage.ts";
import { GRADES } from "../core/tiers.ts";

const percent = z.number().min(0).max(100);
const idOf = z.record(z.string(), z.number().int());
const fileSchema = z.object({
  items: idOf,
  heroes: idOf,
  marks: z.record(z.string(), z.record(z.string(), z.tuple([z.enum([...GRADES, ""]), percent, percent.nullable()]))),
  skills: z.record(z.string(), z.string().regex(/^[1-4]*$/)).default({}), // Not there up to 2.2.5.
});

/** Null without the file, or with a damaged one: the mod then only imports builds. */
export async function readLabels(file: string): Promise<BrokerLabels | null> {
  try {
    return fileSchema.parse(JSON.parse(await readFile(file, "utf8")));
  } catch {
    return null;
  }
}

export async function writeLabels(file: string, labels: BrokerLabels | null): Promise<void> {
  if (!labels) return rm(file, { force: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  await mkdir(dirname(file), { recursive: true });
  try {
    await writeFile(temp, JSON.stringify(labels));
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}
