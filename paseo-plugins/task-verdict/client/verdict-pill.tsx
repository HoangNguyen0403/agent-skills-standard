import {
  type PluginComposerPillItemProps,
  type PluginComposerPillPopoverProps,
  useAgent,
  useRpc,
} from "@getpaseo/plugin/client";
import {
  ComposerPill,
  ScrollView,
  TextInput,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { addReasonRpc, getVerdictsRpc, saveVerdictRpc } from "../shared/rpc";
import {
  type ChatVerdictState,
  isMainChat,
  type ResolvedVerdict,
  VERDICT_LABELS,
  type VerdictValue,
} from "../shared/verdicts";

type SaveMode = "new" | "correct";

interface SelectedChoice {
  readonly mode: SaveMode;
  readonly lineId: string | null;
}

interface SaveVerdictVars {
  readonly value: VerdictValue;
  readonly mode?: SaveMode;
  readonly expectedLatestLineId: string | null;
}

const VERDICT_OPTIONS: readonly {
  readonly value: VerdictValue;
  readonly label: string;
}[] = [
  { value: "accepted", label: VERDICT_LABELS.accepted },
  { value: "needs_fix", label: VERDICT_LABELS.needs_fix },
  { value: "failed", label: VERDICT_LABELS.failed },
];

function verdictQueryKey(agentId: string): readonly [string, string] {
  return ["task-verdict", agentId];
}

function formatVerdictTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const time = date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (isToday) return time;
  const day = date.toLocaleDateString([], { month: "short", day: "numeric" });
  return `${day}, ${time}`;
}

function formatError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (
    /permission|denied|unauthorized|forbidden|daemon\.manage/i.test(message)
  ) {
    return `Permission denied: ${message}`;
  }
  return message || "Something went wrong.";
}

function pillIconForValue(value: VerdictValue | undefined): string {
  if (value === "accepted") return "CircleCheck";
  if (value === "needs_fix") return "CircleAlert";
  if (value === "failed") return "CircleX";
  return "ListChecks";
}

function ReasonForm({
  agentId,
  verdict,
  draft,
  onDraftChange,
  isOlderVerdict,
  fontSizeSm,
  theme,
}: {
  readonly agentId: string;
  readonly verdict: ResolvedVerdict;
  readonly draft: ReasonDraft | null;
  readonly onDraftChange: (draft: ReasonDraft | null) => void;
  readonly isOlderVerdict: boolean;
  readonly fontSizeSm: number;
  readonly theme: PluginComposerPillPopoverProps["theme"];
}) {
  const queryClient = useQueryClient();
  const addReason = useRpc(addReasonRpc);
  const [reasonFeedback, setReasonFeedback] = useState<string | null>(null);

  const reasonMutation = useMutation({
    mutationFn: (input: { verdictId: string; reason: string }) =>
      addReason({
        agentId,
        verdictId: input.verdictId,
        reason: input.reason,
      }),
    onSuccess: async (result) => {
      await queryClient.cancelQueries({ queryKey: verdictQueryKey(agentId) });
      queryClient.setQueryData<ChatVerdictState>(
        verdictQueryKey(agentId),
        result.state,
      );
      void queryClient.invalidateQueries({
        queryKey: verdictQueryKey(agentId),
      });
      if (result.ok) {
        onDraftChange(null);
        setReasonFeedback("Reason saved.");
      } else {
        setReasonFeedback(
          result.reason === "empty_reason"
            ? "Enter a reason before saving."
            : "Verdict not found.",
        );
      }
    },
  });

  const reasonText =
    draft?.verdictId === verdict.id ? draft.text : (verdict.reason ?? "");
  const trimmedDraft = reasonText.trim();
  const storedReason = (verdict.reason ?? "").trim();
  const canSaveReason =
    !reasonMutation.isPending &&
    trimmedDraft.length > 0 &&
    trimmedDraft !== storedReason;

  return (
    <View
      style={{
        gap: 6,
        paddingTop: 6,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
      }}
    >
      <Text
        style={{ color: theme.colors.foregroundMuted, fontSize: fontSizeSm }}
      >
        Optional reason (for {isOlderVerdict ? "older verdict: " : ""}
        {VERDICT_LABELS[verdict.value]} at {formatVerdictTime(verdict.at)})
      </Text>
      {reasonMutation.error ? (
        <Text
          style={{ color: theme.colors.statusDanger, fontSize: fontSizeSm }}
        >
          {formatError(reasonMutation.error)}
        </Text>
      ) : null}
      <TextInput
        value={reasonText}
        editable={!reasonMutation.isPending}
        onFocus={() => {
          if (draft?.verdictId !== verdict.id) {
            onDraftChange({
              verdictId: verdict.id,
              text: verdict.reason ?? "",
            });
          }
        }}
        onBlur={() => {
          if (
            draft?.verdictId === verdict.id &&
            draft.text.trim() === storedReason
          ) {
            onDraftChange(null);
          }
        }}
        onChangeText={(text) => {
          onDraftChange({ verdictId: verdict.id, text });
          setReasonFeedback(null);
        }}
        placeholder="Why did you choose this verdict?"
        placeholderTextColor={theme.colors.foregroundMuted}
        multiline
        style={{
          minHeight: 56,
          padding: 8,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          color: theme.colors.foreground,
          fontSize: fontSizeSm,
          textAlignVertical: "top",
        }}
      />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSaveReason }}
          disabled={!canSaveReason}
          onPress={() => {
            reasonMutation.mutate({
              verdictId: verdict.id,
              reason: reasonText,
            });
          }}
          style={{
            paddingVertical: 7,
            paddingHorizontal: 12,
            borderRadius: 6,
            backgroundColor: theme.colors.accent,
            opacity: canSaveReason ? 1 : 0.45,
          }}
        >
          <Text
            style={{
              color: theme.colors.accentForeground,
              fontSize: fontSizeSm,
              fontWeight: "600",
            }}
          >
            {reasonMutation.isPending ? "Saving..." : "Save reason"}
          </Text>
        </Pressable>
        {reasonFeedback ? (
          <Text
            style={{
              color: theme.colors.foregroundMuted,
              fontSize: fontSizeSm,
            }}
          >
            {reasonFeedback}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

interface ReasonDraft {
  readonly verdictId: string;
  readonly text: string;
}

function VerdictPopover({
  theme,
  layout,
  agentId,
  workspaceId,
}: PluginComposerPillPopoverProps) {
  const queryClient = useQueryClient();
  const getVerdicts = useRpc(getVerdictsRpc);
  const saveVerdict = useRpc(saveVerdictRpc);

  const [choice, setChoice] = useState<SelectedChoice | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reasonDraft, setReasonDraft] = useState<ReasonDraft | null>(null);

  const query = useQuery({
    queryKey: verdictQueryKey(agentId),
    queryFn: () => getVerdicts({ agentId }),
    refetchInterval: 30_000,
  });

  const lastVerdict = query.data?.lastVerdict ?? null;
  const reasonVerdict = reasonDraft
    ? (query.data?.verdicts.find(({ id }) => id === reasonDraft.verdictId) ??
      null)
    : lastVerdict;
  const currentLineId = query.data?.latestLineId ?? null;
  const choiceStale = choice !== null && choice.lineId !== currentLineId;
  const effectiveMode: SaveMode | null = choiceStale
    ? null
    : (choice?.mode ?? null);
  const activeNotice = choiceStale
    ? "This chat's verdicts changed. Reloaded the latest state. Choose again."
    : notice;

  const saveMutation = useMutation({
    mutationFn: (vars: SaveVerdictVars) =>
      saveVerdict({
        agentId,
        workspaceId,
        value: vars.value,
        ...(vars.mode !== undefined ? { mode: vars.mode } : {}),
        expectedLatestLineId: vars.expectedLatestLineId,
      }),
    onSuccess: async (result) => {
      await queryClient.cancelQueries({ queryKey: verdictQueryKey(agentId) });
      queryClient.setQueryData<ChatVerdictState>(
        verdictQueryKey(agentId),
        result.state,
      );
      void queryClient.invalidateQueries({
        queryKey: verdictQueryKey(agentId),
      });
      setChoice(null);
      if (result.ok) {
        setNotice(null);
      } else if (result.reason === "stale") {
        setNotice("Another window saved a verdict. Reloaded the latest state.");
      } else if (result.reason === "mode_required") {
        setNotice("Choose New verdict or Fix my last one before saving.");
      } else {
        setNotice("Nothing to fix yet. Pick a verdict to save.");
      }
    },
  });

  const fontSizeBase = theme.fontSize?.base ?? 14;
  const fontSizeSm = theme.fontSize?.sm ?? 12;
  const pad = layout.compact ? 16 : 14;

  const canSaveVerdict =
    !query.isLoading &&
    !saveMutation.isPending &&
    (lastVerdict === null || effectiveMode !== null);

  const activeError = query.error ?? saveMutation.error ?? null;

  return (
    <View
      style={{ flex: 1, minHeight: 0, backgroundColor: theme.colors.surface0 }}
    >
      <ScrollView
        contentContainerStyle={{
          padding: pad,
          gap: 12,
        }}
      >
        {query.data ? (
          <View style={{ gap: 2 }}>
            <Text
              style={{
                color: theme.colors.foreground,
                fontSize: fontSizeBase,
                fontWeight: "600",
              }}
            >
              Task verdict
            </Text>
            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: fontSizeSm,
              }}
            >
              {lastVerdict
                ? `Last: ${VERDICT_LABELS[lastVerdict.value]} at ${formatVerdictTime(lastVerdict.at)}`
                : "No verdict recorded for this chat yet."}
            </Text>
          </View>
        ) : null}

        {!query.data && query.isLoading ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingVertical: 8,
            }}
          >
            <ActivityIndicator size="small" color={theme.colors.accent} />
            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: fontSizeSm,
              }}
            >
              Loading verdicts...
            </Text>
          </View>
        ) : null}

        {activeError ? (
          <View
            style={{
              padding: 10,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.colors.statusDanger,
              backgroundColor: theme.colors.surface1,
              gap: 6,
            }}
          >
            <Text
              style={{ color: theme.colors.statusDanger, fontSize: fontSizeSm }}
            >
              {formatError(activeError)}
            </Text>
            {query.isError ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void query.refetch()}
                style={{
                  alignSelf: "flex-start",
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 6,
                  backgroundColor: theme.colors.surface2,
                }}
              >
                <Text
                  style={{
                    color: theme.colors.foreground,
                    fontSize: fontSizeSm,
                  }}
                >
                  Retry
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {activeNotice ? (
          <View
            style={{
              padding: 10,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: theme.colors.statusWarning,
              backgroundColor: theme.colors.surface1,
            }}
          >
            <Text
              style={{
                color: theme.colors.statusWarning,
                fontSize: fontSizeSm,
              }}
            >
              {activeNotice}
            </Text>
          </View>
        ) : null}

        {query.data ? (
          <>
            {lastVerdict ? (
              <View style={{ gap: 6 }}>
                <Text
                  style={{
                    color: theme.colors.foregroundMuted,
                    fontSize: fontSizeSm,
                    fontWeight: "500",
                  }}
                >
                  Is this for new work or a fix?
                </Text>

                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected: effectiveMode === "new" }}
                  onPress={() => {
                    setChoice({ mode: "new", lineId: currentLineId });
                    setNotice(null);
                  }}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor:
                      effectiveMode === "new"
                        ? theme.colors.accent
                        : theme.colors.border,
                    backgroundColor:
                      effectiveMode === "new"
                        ? theme.colors.surface2
                        : theme.colors.surface1,
                    gap: 2,
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontSize: fontSizeBase,
                      fontWeight: "500",
                    }}
                  >
                    New verdict
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: fontSizeSm,
                    }}
                  >
                    There has been new work since the last verdict
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected: effectiveMode === "correct" }}
                  onPress={() => {
                    setChoice({ mode: "correct", lineId: currentLineId });
                    setNotice(null);
                  }}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor:
                      effectiveMode === "correct"
                        ? theme.colors.accent
                        : theme.colors.border,
                    backgroundColor:
                      effectiveMode === "correct"
                        ? theme.colors.surface2
                        : theme.colors.surface1,
                    gap: 2,
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontSize: fontSizeBase,
                      fontWeight: "500",
                    }}
                  >
                    Fix my last one
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: fontSizeSm,
                    }}
                  >
                    Change {VERDICT_LABELS[lastVerdict.value]} (
                    {formatVerdictTime(lastVerdict.at)})
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {VERDICT_OPTIONS.map((option) => {
                const toneColor =
                  option.value === "accepted"
                    ? theme.colors.statusSuccess
                    : option.value === "needs_fix"
                      ? theme.colors.statusWarning
                      : theme.colors.statusDanger;

                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !canSaveVerdict }}
                    disabled={!canSaveVerdict}
                    onPress={() =>
                      saveMutation.mutate({
                        value: option.value,
                        ...(effectiveMode !== null
                          ? { mode: effectiveMode }
                          : {}),
                        expectedLatestLineId:
                          effectiveMode !== null && choice
                            ? choice.lineId
                            : currentLineId,
                      })
                    }
                    style={{
                      flex: 1,
                      minWidth: 88,
                      paddingVertical: 10,
                      paddingHorizontal: 10,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: canSaveVerdict
                        ? toneColor
                        : theme.colors.border,
                      backgroundColor: theme.colors.surface1,
                      alignItems: "center",
                      opacity: canSaveVerdict ? 1 : 0.45,
                    }}
                  >
                    <Text
                      style={{
                        color: canSaveVerdict
                          ? toneColor
                          : theme.colors.foregroundMuted,
                        fontSize: fontSizeSm,
                        fontWeight: "600",
                      }}
                    >
                      {saveMutation.isPending ? "Saving..." : option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {reasonVerdict ? (
              <ReasonForm
                agentId={agentId}
                verdict={reasonVerdict}
                draft={reasonDraft}
                onDraftChange={setReasonDraft}
                isOlderVerdict={reasonVerdict.id !== lastVerdict?.id}
                fontSizeSm={fontSizeSm}
                theme={theme}
              />
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function MainChatVerdictPill({
  agentId,
  openPopover,
}: {
  readonly agentId: string;
  readonly openPopover: PluginComposerPillItemProps["openPopover"];
}) {
  const getVerdicts = useRpc(getVerdictsRpc);

  const query = useQuery({
    queryKey: verdictQueryKey(agentId),
    queryFn: () => getVerdicts({ agentId }),
    refetchInterval: 30_000,
  });

  const lastVerdict = query.data?.lastVerdict ?? null;
  const label = lastVerdict
    ? `${VERDICT_LABELS[lastVerdict.value]} · ${formatVerdictTime(lastVerdict.at)}`
    : "Rate";

  return (
    <ComposerPill
      icon={pillIconForValue(lastVerdict?.value)}
      label={label}
      title={`Task verdict: ${label}`}
      onPress={() => openPopover(VerdictPopover)}
    />
  );
}

export function VerdictPill({
  agentId,
  openPopover,
}: PluginComposerPillItemProps) {
  const agentSnapshot = useAgent(agentId, (agent) => ({
    parentAgentId: agent.parentAgentId,
    background: agent.background,
  }));

  if (!isMainChat(agentSnapshot)) {
    return null;
  }

  return <MainChatVerdictPill agentId={agentId} openPopover={openPopover} />;
}
