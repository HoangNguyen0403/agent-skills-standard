import path from "node:path";
import type { PluginCleanup } from "@getpaseo/plugin";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { VerdictStore } from "./server/store";
import { addReasonRpc, getVerdictsRpc, saveVerdictRpc } from "./shared/rpc";

export default function contribute(server: PluginServerContext): PluginCleanup {
  const store = new VerdictStore(path.join(server.dataDir, "verdicts.jsonl"));

  server.handle(getVerdictsRpc, ({ agentId }) => store.getChatState(agentId));

  server.handle(
    saveVerdictRpc,
    ({ agentId, workspaceId, value, mode, expectedLatestLineId }) =>
      store.saveVerdict({
        agentId,
        workspaceId,
        value,
        mode,
        expectedLatestLineId,
      }),
  );

  server.handle(addReasonRpc, ({ agentId, verdictId, reason }) =>
    store.addReason({
      agentId,
      verdictId,
      reason,
    }),
  );

  return () => {};
}
