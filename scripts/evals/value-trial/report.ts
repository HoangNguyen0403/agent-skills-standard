import fs from "fs-extra";
import path from "node:path";
import {
  COHORTS,
  normalizeRunRecord,
  renderReport,
  type Cohort,
  type RunRecord,
  type TaskDefinition,
  type Tier,
} from "./core";
import { readJson, runRoot } from "./data";

interface RunManifest {
  runId: string;
  model: string;
  tier: Tier;
  reps: number;
  capUsd: number;
  seed: string;
  tasks?: TaskDefinition[];
  createdAt: string;
}

async function loadRecords(runRootDir: string): Promise<RunRecord[]> {
  const records: RunRecord[] = [];
  for (const task of await fs.readdir(runRootDir)) {
    const taskDir = path.join(runRootDir, task);
    if (!(await fs.stat(taskDir)).isDirectory()) continue;
    for (const cohort of await fs.readdir(taskDir)) {
      if (!COHORTS.includes(cohort as Cohort)) continue;
      const cohortDir = path.join(taskDir, cohort);
      for (const rep of await fs.readdir(cohortDir)) {
        const file = path.join(cohortDir, rep, "record.json");
        if (await fs.pathExists(file)) {
          records.push(normalizeRunRecord(await readJson(file)));
        }
      }
    }
  }
  return records;
}

export async function writeRunReport(runId: string): Promise<string> {
  const runRootDir = runRoot(runId);
  const manifestFile = path.join(runRootDir, "run.json");
  if (!(await fs.pathExists(manifestFile))) {
    throw new Error(`Run not found: ${runRootDir}`);
  }
  const manifest = await readJson<RunManifest>(manifestFile);
  const records = await loadRecords(runRootDir);
  if (records.length === 0) {
    throw new Error(`Run ${runId} has no completed records.`);
  }
  const tasks = manifest.tasks ?? [];
  const markdown = renderReport(records, {
    runId,
    capUsd: manifest.capUsd,
    model: manifest.model,
    tier: manifest.tier,
    tasks,
  });
  const output = path.join(runRootDir, "report.md");
  await fs.outputFile(output, markdown);
  return output;
}
