/** File with what all heroes buy against each enemy. The daily run writes it, and a match only reads it. */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { Pool } from "../core/pool.ts";

const id = z.number().int();
const amount = z.number().nonnegative();
/** Enemy, and for each item: purchases, expected purchases and matches. */
export const poolSchema = z
  .object({
    schema: z.literal(1),
    enemies: z.array(z.tuple([id, z.array(z.tuple([id, amount, z.number().positive(), amount]))])),
  })
  .transform(
    ({ enemies }): Pool =>
      new Map(
        enemies.map(([enemy, items]) => [
          enemy,
          new Map(items.map(([item, bought, expected, matches]) => [item, { bought, expected, matches }])),
        ]),
      ),
  );

export const poolFile = (pool: Pool): z.input<typeof poolSchema> => ({
  schema: 1,
  enemies: [...pool].map(([enemy, items]) => [
    enemy,
    [...items].map(([item, { bought, expected, matches }]) => [item, bought, Math.round(expected), matches]),
  ]),
});

/** Undefined when the file is missing or damaged: the match then uses only the numbers of its hero. */
export async function readPool(file: string): Promise<Pool | undefined> {
  try {
    return poolSchema.parse(JSON.parse(await readFile(file, "utf8")));
  } catch {
    return undefined;
  }
}

export async function writePool(file: string, pool: Pool): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`;
  await mkdir(dirname(file), { recursive: true });
  try {
    await writeFile(temp, JSON.stringify(poolFile(pool)));
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}
