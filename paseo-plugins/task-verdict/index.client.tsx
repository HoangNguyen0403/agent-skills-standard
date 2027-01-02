import type { PluginCleanup } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { VerdictPill } from "./client/verdict-pill";

export default function contribute(client: PluginClientContext): PluginCleanup {
  return client.addComposerPillItem({
    id: "task-verdict",
    title: "Task verdict",
    Component: VerdictPill,
  });
}
