import {
  artifactReceiptSchema,
  type ArtifactReceipt,
  type NodeKey,
} from "./contracts";
import {
  acquirePreparation,
  cancelRun,
  publishRun,
  resolvePublishedPreparation,
  StoreError,
  type PublishArtifact,
  type RunClaim,
} from "./store";

export type ReportStatus = "complete" | "partial" | "failed";

function artifactIdFor(runId: string, kind: string): string {
  return `${runId}.${kind}`;
}

export type V2Content = {
  summary: string;
  ledger: string;
  reportHtml: string;
  status: ReportStatus;
};

/** Callers hold the consent lock; an unfinished claim is from a crash or older version, and nobody waits for it. */
export async function prepareV2(
  request: { root: string; main: NodeKey; checkpointId: string },
  content: V2Content,
  signal: AbortSignal,
  options?: {
    labels?: { title?: string; project?: string };
    guard?: () => Promise<void>;
  },
): Promise<{ receipt: ArtifactReceipt; joined: boolean }> {
  signal.throwIfAborted();
  const access = await acquirePreparation(
    request.root,
    request.main,
    request.checkpointId,
    { layout: "v2" },
  );
  if (access.role === "join") {
    const resolution = await resolvePublishedPreparation(
      request.root,
      request.main,
      request.checkpointId,
      { layout: "v2" },
    );
    if (resolution.status !== "published") throw new StoreError("RUN_ACTIVE");
    return { receipt: resolution.receipt, joined: true };
  }

  const claim: RunClaim = access.claim;
  let published = false;
  try {
    const summaryId = artifactIdFor(claim.runId, "summary");
    const ledgerId = artifactIdFor(claim.runId, "ledger");
    const htmlId = artifactIdFor(claim.runId, "html");
    const artifacts: PublishArtifact[] = [
      { artifactId: summaryId, kind: "summary", content: content.summary },
      { artifactId: ledgerId, kind: "ledger", content: content.ledger },
      { artifactId: htmlId, kind: "html", content: content.reportHtml },
    ];
    // The choices are compared once more under the store lock, directly
    // before anything is written: a consent that changed while this run was
    // reading stops here instead of saving a report it no longer covers.
    const result = await publishRun(claim, artifacts, {
      status: content.status,
      layout: "v2",
      schemaVersion: 2,
      ...(options?.labels === undefined ? {} : { labels: options.labels }),
      ...(options?.guard === undefined ? {} : { guard: options.guard }),
    });
    published = true;
    return {
      receipt: artifactReceiptSchema.parse({
        schemaVersion: 1,
        artifactId: summaryId,
        runId: claim.runId,
        status: result.status,
        modelCalls: 0,
        outboundRequests: 0,
      }),
      joined: false,
    };
  } finally {
    if (!published) await cancelRun(claim).catch(() => undefined);
  }
}
